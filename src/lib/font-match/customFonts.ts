import opentype from "opentype.js";
import { findCatalogFont } from "@/lib/font-match/fontCatalog";
import { sanitizeFontName } from "@/lib/security/sanitize";
import type { CustomFontEntry } from "@/types/editor";

const loadedGoogleFamilies = new Set<string>();
const customFontBufferMap = new Map<string, ArrayBuffer>();

/**
 * Dynamically injects a Google Fonts stylesheet for a catalog font (no dangerouslySetInnerHTML).
 */
export function ensureGoogleFontLoaded(family: string): void {
  if (typeof document === "undefined") return;
  const clean = sanitizeFontName(family);
  if (loadedGoogleFamilies.has(clean)) return;

  const entry = findCatalogFont(clean);
  if (!entry) return;

  const linkId = `kerno-gf-${clean.toLowerCase().replace(/\s+/g, "-")}`;
  if (document.getElementById(linkId)) {
    loadedGoogleFamilies.add(clean);
    return;
  }

  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${entry.googleFamily}&display=swap`;
  document.head.appendChild(link);
  loadedGoogleFamilies.add(clean);
}

/**
 * Parses an uploaded .ttf / .otf / .woff font file with opentype.js,
 * sanitizes its family name, registers it via the browser FontFace API,
 * and stores its raw bytes in RAM for @pdf-lib/fontkit embedding.
 */
export async function loadCustomFontFile(file: File): Promise<CustomFontEntry> {
  const bytes = await file.arrayBuffer();
  const parsed = opentype.parse(bytes);

  const rawFamily =
    parsed.names?.fontFamily?.en ||
    file.name.replace(/\.(ttf|otf|woff2?)$/i, "");
  const family = sanitizeFontName(rawFamily, "CustomFont");

  const subfamily = (parsed.names?.fontSubfamily?.en || "").toLowerCase();
  const isItalic = subfamily.includes("italic") || subfamily.includes("oblique");
  const weight = subfamily.includes("bold") ? 700 : 400;

  const face = new FontFace(family, bytes, {
    weight: String(weight),
    style: isItalic ? "italic" : "normal",
  });
  await face.load();
  document.fonts.add(face);

  const key = makeFontKey(family, weight, isItalic ? "italic" : "normal");
  customFontBufferMap.set(key, bytes);

  return {
    id: key,
    family,
    weight,
    style: isItalic ? "italic" : "normal",
    source: "uploaded",
    bytes,
  };
}

/**
 * Fetches TTF bytes for a Google/metric-compatible font from Google Fonts CSS2 API
 * so @pdf-lib/fontkit can embed the true font in exported PDFs.
 */
export async function fetchFontBytesForPdf(
  family: string,
  weight = 400,
  style: "normal" | "italic" = "normal"
): Promise<ArrayBuffer | null> {
  const clean = sanitizeFontName(family);
  const key = makeFontKey(clean, weight, style);
  const cached = customFontBufferMap.get(key);
  if (cached) return cached;

  const catalog = findCatalogFont(clean);
  if (!catalog) return null;

  try {
    // Request CSS2 without modern User-Agent woff2 so Google Fonts returns TTF URLs when possible,
    // or fetch the font file directly.
    const italicFlag = style === "italic" ? 1 : 0;
    const cssUrl = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(clean).replace(/%20/g, "+")}:ital,wght@${italicFlag},${weight}&display=swap`;
    const res = await fetch(cssUrl);
    if (!res.ok) return null;
    const cssText = await res.text();
    const urlMatch = cssText.match(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/);
    if (!urlMatch) return null;

    const fontRes = await fetch(urlMatch[1]);
    if (!fontRes.ok) return null;
    const buf = await fontRes.arrayBuffer();
    customFontBufferMap.set(key, buf);
    return buf;
  } catch {
    return null;
  }
}

export function clearCustomFontMemory(): void {
  customFontBufferMap.clear();
}

function makeFontKey(family: string, weight: number, style: "normal" | "italic"): string {
  return `${family.toLowerCase()}::${weight}::${style}`;
}
