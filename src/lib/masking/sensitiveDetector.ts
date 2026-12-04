import type { BoundingBox, TextBoxItem } from "@/types/editor";

export type SensitiveCategory =
  | "ip"
  | "email"
  | "phone"
  | "card"
  | "ssn"
  | "key"
  | "iban";

export type MaskStyle =
  | "solid"
  | "blur"
  | "pixelate"
  | "crosshatch"
  | "pseudonym"
  | "whiteout";

export interface MaskRegion {
  id: string;
  pageIndex: number;
  box: BoundingBox;
  style: MaskStyle;
  /** Intensity: blur px (4..28) or pixelate block size (4..28) */
  intensity: number;
  /** Fill / pattern color for solid & crosshatch */
  color: string;
  /** Corner radius in px */
  radius: number;
  /** Optional label inside solid bar (e.g. "REDACTED") */
  label: string;
  /** Replacement string for pseudonym mode */
  replacementText: string;
  /** Font metadata inherited from source box when using pseudonym mode */
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  textColor: string;
  /** Category metadata if auto-detected */
  category?: SensitiveCategory | "manual";
  matchedValue?: string;
  sourceBoxId?: string;
}

export interface SensitiveMatch {
  id: string;
  category: SensitiveCategory;
  label: string;
  value: string;
  box: BoundingBox;
  sourceBoxId: string;
  maskedPreview: string;
  syntheticPreview: string;
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  textColor: string;
}

const CATEGORY_META: Record<SensitiveCategory, string> = {
  ip: "IP Address",
  email: "Email",
  phone: "Phone",
  card: "Payment Card",
  ssn: "SSN / Tax ID",
  key: "API Key / Secret",
  iban: "IBAN / Account",
};

const PATTERNS: Array<{ category: SensitiveCategory; regex: RegExp }> = [
  // IPv4 (strict 0-255 octets + optional CIDR/port)
  {
    category: "ip",
    regex:
      /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\/(?:3[0-2]|[12]?\d)|:\d{1,5})?\b/g,
  },
  // IPv6
  {
    category: "ip",
    regex:
      /\b(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{0,4}\b/g,
  },
  // Email
  {
    category: "email",
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  // Payment Card (13-19 digits with spaces or dashes)
  {
    category: "card",
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
  },
  // SSN / US Tax ID
  {
    category: "ssn",
    regex: /\b\d{3}-\d{2}-\d{4}\b/g,
  },
  // IBAN
  {
    category: "iban",
    regex: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g,
  },
  // Common API keys, tokens, JWTs
  {
    category: "key",
    regex:
      /\b(?:sk_(?:live|test)_[A-Za-z0-9]{8,}|pk_(?:live|test)_[A-Za-z0-9]{8,}|gh[pousr]_[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z\-_]{16,}|eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+)\b/g,
  },
  // Phone numbers (international / formatted)
  {
    category: "phone",
    regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}\b/g,
  },
];

export function formatMaskedValue(
  value: string,
  category: SensitiveCategory,
  synthetic = false
): string {
  if (synthetic) {
    switch (category) {
      case "ip":
        return value.includes(":") ? "2001:db8::1" : "192.0.2.1";
      case "email":
        return "user@example.com";
      case "phone":
        return "+1 (555) 010-0000";
      case "card":
        return "4000 0000 0000 0000";
      case "ssn":
        return "000-00-0000";
      case "iban":
        return "CH00 0000 0000 0000 0";
      case "key":
        return "sk_test_000000000000";
    }
  }

  switch (category) {
    case "ip": {
      if (value.includes(":")) return "••••:••••::••••";
      const parts = value.split(".");
      return parts.length === 4 ? `${parts[0]}.${parts[1]}.•••.•••` : "•••.•••.•••.•••";
    }
    case "email": {
      const [local, domain] = value.split("@");
      if (!domain) return "•••@•••";
      return `${local.slice(0, 1)}•••@${domain}`;
    }
    case "card": {
      const digits = value.replace(/\D/g, "");
      const last4 = digits.slice(-4) || "••••";
      return `•••• •••• •••• ${last4}`;
    }
    case "phone": {
      const last4 = value.replace(/\D/g, "").slice(-4) || "••••";
      return `••• ••• ${last4}`;
    }
    case "ssn":
      return `•••-••-${value.slice(-4)}`;
    case "iban":
      return `${value.slice(0, 4)} •••• •••• ${value.slice(-4)}`;
    case "key":
      return `${value.slice(0, 7)}••••••••`;
  }
}

/**
 * Luhn check for 13-19 digit sequences so random invoice numbers aren't flagged as cards.
 */
function passesLuhnOrCardFormatting(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  // If explicitly grouped in 4s (e.g. 4111-1111-1111-1111) or passes Luhn
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = parseInt(digits[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

/**
 * Scans TextBoxItem[] for IP addresses, emails, phones, cards, SSNs, IBANs, and API keys.
 * Computes exact proportional sub-bounding boxes for matched tokens inside multi-word lines.
 */
export function detectSensitiveDataInBoxes(
  boxes: TextBoxItem[],
  filterCategory?: SensitiveCategory | "all"
): SensitiveMatch[] {
  const matches: SensitiveMatch[] = [];

  for (const item of boxes) {
    if (item.isDeleted) continue;
    const text = item.text || item.originalText || "";
    if (!text.trim()) continue;

    const occupiedRanges: Array<[number, number]> = [];

    for (const { category, regex } of PATTERNS) {
      if (filterCategory && filterCategory !== "all" && category !== filterCategory) continue;

      regex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = regex.exec(text)) !== null) {
        const val = m[0];
        const start = m.index;
        const end = start + val.length;

        if (category === "card" && !passesLuhnOrCardFormatting(val)) {
          continue;
        }
        // Skip overlaps with higher-priority pattern matches in same string
        if (occupiedRanges.some(([s, e]) => start < e && end > s)) {
          continue;
        }
        occupiedRanges.push([start, end]);

        const totalLen = Math.max(1, text.length);
        const startRatio = start / totalLen;
        const widthRatio = val.length / totalLen;

        const subBox: BoundingBox = {
          x: Math.round(item.box.x + item.box.w * startRatio),
          y: item.box.y,
          w: Math.max(12, Math.round(item.box.w * widthRatio)),
          h: item.box.h,
        };

        matches.push({
          id: `sens-${item.id}-${start}-${category}`,
          category,
          label: CATEGORY_META[category],
          value: val,
          box: subBox,
          sourceBoxId: item.id,
          maskedPreview: formatMaskedValue(val, category, false),
          syntheticPreview: formatMaskedValue(val, category, true),
          fontFamily: item.font.family,
          fontSizePx: item.font.sizePx,
          fontWeight: item.font.weight,
          textColor: item.font.color,
        });
      }
    }
  }

  return matches;
}
