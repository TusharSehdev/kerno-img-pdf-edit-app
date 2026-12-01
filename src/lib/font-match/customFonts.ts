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
 * Ensures candidate Google Fonts are injected AND actually loaded via document.fonts.load
 * before canvas glyph rendering, with a bounded timeout so offline mode never stalls.
 */
export async function preloadFontsForMatching(
  specs: Array<{ family: string; weight: number; style: "normal" | "italic" }>,
  timeoutMs = 1500
): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return;

  const uniqueFamilies = Array.from(new Set(specs.map((s) => s.family)));
  for (const fam of uniqueFamilies) {
    ensureGoogleFontLoaded(fam);
  }

  const loadPromises = specs.map((s) =>
    document.fonts
      .load(`${s.style === "italic" ? "italic " : ""}${s.weight} 48px "${s.family}"`)
      .catch(() => [])
  );

  await Promise.race([
    Promise.allSettled(loadPromises),
    new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

/**
 * Dynamically loads any Google Font by family name (e.g. "Syne", "Instrument Serif").
 */
export async function loadArbitraryGoogleFont(rawFamily: string): Promise<CustomFontEntry | null> {
  if (typeof document === "undefined") return null;
  const clean = sanitizeFontName(rawFamily, "");
  if (!clean) return null;

  const linkId = `kerno-gf-${clean.toLowerCase().replace(/\s+/g, "-")}`;
  if (!document.getElementById(linkId)) {
    const link = document.createElement("link");
    link.id = linkId;
    link.rel = "stylesheet";
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(clean).replace(/%20/g, "+")}:ital,wght@0,400;0,600;0,700;1,400&display=swap`;
    document.head.appendChild(link);
  }
  loadedGoogleFamilies.add(clean);

  try {
    await document.fonts.load(`16px "${clean}"`);
  } catch {
    // Font will still apply once stylesheet finishes loading
  }

  return {
    id: `google::${clean.toLowerCase()}`,
    family: clean,
    weight: 400,
    style: "normal",
    source: "google",
  };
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
