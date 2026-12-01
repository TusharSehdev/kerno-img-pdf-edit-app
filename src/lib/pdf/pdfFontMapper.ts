export interface MappedPdfFont {
  rawName: string;
  strippedName: string;
  family: string;
  weight: number;
  style: "normal" | "italic";
}

const SUBSET_PREFIX_RE = /^[A-Z]{6}\+/;

const FONT_MAP_RULES: Array<{ match: RegExp; family: string }> = [
  { match: /^(arial|helvetica|helveticaneue|nimbus\s*sans|liberation\s*sans)/i, family: "Arimo" },
  { match: /^calibri/i, family: "Carlito" },
  { match: /^cambria/i, family: "Caladea" },
  { match: /^(times\s*new\s*roman|timesroman|times|nimbus\s*roman|liberation\s*serif)/i, family: "Tinos" },
  { match: /^(courier\s*new|courier|nimbus\s*mono|liberation\s*mono)/i, family: "Cousine" },
  { match: /^trebuchet/i, family: "Fira Sans" },
  { match: /^georgia/i, family: "Merriweather" },
  { match: /^(verdana|segoe\s*ui|tahoma)/i, family: "Open Sans" },
  { match: /^inter/i, family: "Inter" },
  { match: /^roboto/i, family: "Roboto" },
  { match: /^lato/i, family: "Lato" },
  { match: /^montserrat/i, family: "Montserrat" },
  { match: /^playfair/i, family: "Playfair Display" },
  { match: /^merriweather/i, family: "Merriweather" },
  { match: /^fira\s*sans/i, family: "Fira Sans" },
  { match: /^ibm\s*plex\s*sans/i, family: "IBM Plex Sans" },
  { match: /^ibm\s*plex\s*mono/i, family: "IBM Plex Mono" },
  { match: /^jetbrains\s*mono/i, family: "JetBrains Mono" },
];

export function stripPdfSubsetPrefix(rawName: string): string {
  return (rawName || "").replace(SUBSET_PREFIX_RE, "").trim();
}

export function mapPdfFontToWebFont(rawName: string): MappedPdfFont {
  const stripped = stripPdfSubsetPrefix(rawName);
  const lower = stripped.toLowerCase();

  const isItalic =
    lower.includes("italic") ||
    lower.includes("oblique") ||
    lower.includes("slant") ||
    /-it\b/i.test(stripped);

  let weight = 400;
  if (lower.includes("black") || lower.includes("heavy")) weight = 800;
  else if (lower.includes("bold")) weight = 700;
  else if (lower.includes("semibold") || lower.includes("demibold") || lower.includes("demi"))
    weight = 600;
  else if (lower.includes("medium")) weight = 500;
  else if (lower.includes("light")) weight = 300;

  // Normalize base name before matching
  const baseName = stripped
    .replace(/[-_,](Bold|Italic|Oblique|Regular|Medium|SemiBold|DemiBold|Light|Black|Heavy|MT|PS)+/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  let family = "Arimo";
  for (const rule of FONT_MAP_RULES) {
    if (rule.match.test(baseName) || rule.match.test(stripped)) {
      family = rule.family;
      break;
    }
  }

  return {
    rawName,
    strippedName: stripped || "Helvetica",
    family,
    weight,
    style: isItalic ? "italic" : "normal",
  };
}
