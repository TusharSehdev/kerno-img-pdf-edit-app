/**
 * Security sanitization helpers for untrusted font names, hex colors, and filenames.
 * Prevents CSS/font-family injection, invalid color strings, and path traversal.
 */

const SAFE_FONT_RE = /[^a-zA-Z0-9\s\-_]/g;
const HEX_6_RE = /^#([0-9a-fA-F]{6})$/;
const HEX_3_RE = /^#([0-9a-fA-F]{3})$/;

export function sanitizeFontName(raw: string, fallback = "Inter"): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(SAFE_FONT_RE, "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length > 64) return fallback;
  return cleaned;
}

export function sanitizeHexColor(raw: string, fallback = "#18181B"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (HEX_6_RE.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  const m3 = HEX_3_RE.exec(trimmed);
  if (m3) {
    const [r, g, b] = m3[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

export function sanitizeFilename(raw: string, fallback = "kerno-document"): string {
  if (typeof raw !== "string") return fallback;
  const base = raw.split(/[\\/]/).pop() ?? fallback;
  const cleaned = base
    .replace(/[^a-zA-Z0-9._\- ]/g, "_")
    .replace(/\.{2,}/g, ".")
    .trim();
  if (!cleaned || cleaned === ".") return fallback;
  return cleaned.slice(0, 120);
}
