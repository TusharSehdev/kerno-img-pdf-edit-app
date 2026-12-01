import type { BoundingBox, GranularityMode, TextBoxItem } from "@/types/editor";

export function boxIoU(a: BoundingBox, b: BoundingBox): number {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w);
  const y1 = Math.min(a.y + a.h, b.y + b.h);

  const interW = Math.max(0, x1 - x0);
  const interH = Math.max(0, y1 - y0);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(1, a.w * a.h);
  const areaB = Math.max(1, b.w * b.h);
  return interArea / (areaA + areaB - interArea);
}

export interface OcrRawWord {
  text: string;
  confidence: number;
  box: BoundingBox;
}

export interface OcrRawLine {
  text: string;
  confidence: number;
  box: BoundingBox;
  words: OcrRawWord[];
}

/**
 * Deduplicates OCR lines across primary & inverted polarity passes using IoU > 0.35.
 */
export function deduplicateOcrLines(
  primary: OcrRawLine[],
  inverted: OcrRawLine[],
  iouThreshold = 0.35
): OcrRawLine[] {
  const merged = [...primary];
  for (const inv of inverted) {
    let duplicateIdx = -1;
    for (let i = 0; i < merged.length; i++) {
      if (boxIoU(merged[i].box, inv.box) > iouThreshold) {
        duplicateIdx = i;
        break;
      }
    }
    if (duplicateIdx === -1) {
      merged.push(inv);
    } else if (inv.confidence > merged[duplicateIdx].confidence + 4) {
      merged[duplicateIdx] = inv;
    }
  }
  return merged;
}

/**
 * Converts OcrRawLine[] into TextBoxItem[] for either "lines" or "words" granularity,
 * preserving the highest-confidence word sub-box inside each line for zero-kerning-drift font matching.
 */
export function buildOcrTextBoxes(
  lines: OcrRawLine[],
  pageIndex: number,
  granularity: GranularityMode,
  defaultGrain = 4
): TextBoxItem[] {
  const items: TextBoxItem[] = [];

  if (granularity === "words") {
    let idx = 0;
    for (const line of lines) {
      for (const word of line.words) {
        const clean = word.text.trim();
        if (!clean) continue;
        const sizePx = Math.max(10, Math.round(word.box.h * 0.85));
        items.push({
          id: `ocr-p${pageIndex}-w${idx++}`,
          pageIndex,
          source: "ocr-tesseract",
          originalText: clean,
          text: clean,
          originalBox: { ...word.box },
          box: { ...word.box },
          matchSampleBox: { ...word.box },
          matchSampleText: clean,
          confidence: Math.round(word.confidence),
          font: {
            family: "Inter",
            weight: 600,
            style: "normal",
            sizePx,
            letterSpacingPx: 0,
            lineHeight: 1.15,
            color: "#18181B",
            align: "left",
          },
          eraseMode: "harmonic",
          effects: {
            opacity: 1,
            softness: 0.2,
            grain: defaultGrain,
            shadow: false,
            outline: false,
            outlineColor: "#FFFFFF",
          },
          isEdited: false,
          isDeleted: false,
        });
      }
    }
    return items;
  }

  lines.forEach((line, idx) => {
    const clean = line.text.trim();
    if (!clean) return;

    // Pick highest-confidence word sub-box for zero-kerning-drift font matching
    let bestWord: OcrRawWord | undefined;
    for (const w of line.words) {
      if (w.text.trim().length >= 2 && (!bestWord || w.confidence > bestWord.confidence)) {
        bestWord = w;
      }
    }

    const sizePx = Math.max(10, Math.round(line.box.h * 0.84));
    items.push({
      id: `ocr-p${pageIndex}-l${idx}`,
      pageIndex,
      source: "ocr-tesseract",
      originalText: clean,
      text: clean,
      originalBox: { ...line.box },
      box: { ...line.box },
      matchSampleBox: bestWord ? { ...bestWord.box } : { ...line.box },
      matchSampleText: bestWord ? bestWord.text.trim() : clean,
      confidence: Math.round(line.confidence),
      font: {
        family: "Inter",
        weight: 600,
        style: "normal",
        sizePx,
        letterSpacingPx: 0,
        lineHeight: 1.15,
        color: "#18181B",
        align: "left",
      },
      eraseMode: "harmonic",
      effects: {
        opacity: 1,
        softness: 0.2,
        grain: defaultGrain,
        shadow: false,
        outline: false,
        outlineColor: "#FFFFFF",
      },
      isEdited: false,
      isDeleted: false,
    });
  });

  return items;
}

/**
 * Produces a contrast-normalized (and optionally inverted) RGBA buffer for dual-pass OCR.
 */
export function prepareContrastNormalizedRgba(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  invert: boolean
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  let minL = 255;
  let maxL = 0;

  for (let i = 0; i < src.length; i += 4) {
    const lum = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    if (lum < minL) minL = lum;
    if (lum > maxL) maxL = lum;
  }

  const range = Math.max(1, maxL - minL);
  for (let i = 0; i < src.length; i += 4) {
    const lum = 0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2];
    let norm = ((lum - minL) / range) * 255;
    if (invert) norm = 255 - norm;
    const v = Math.max(0, Math.min(255, Math.round(norm)));
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }

  return out;
}
