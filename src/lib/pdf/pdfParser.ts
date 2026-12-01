import { mapPdfFontToWebFont } from "@/lib/pdf/pdfFontMapper";
import type { BoundingBox, PdfPageRender, TextBoxItem } from "@/types/editor";

export interface ParsedPdfDocument {
  pages: PdfPageRender[];
  lineBoxesByPage: Record<number, TextBoxItem[]>;
}

const DEFAULT_EFFECTS = {
  opacity: 1,
  softness: 0,
  grain: 0,
  shadow: false,
  outline: false,
  outlineColor: "#FFFFFF",
};

/**
 * Parses a PDF byte array in browser RAM using pdfjs-dist.
 * Renders each page to an offscreen canvas and extracts native text/font metadata.
 */
export async function parsePdfInBrowser(pdfBytes: Uint8Array): Promise<ParsedPdfDocument> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  // Copy bytes so pdf.js worker transfer doesn't detach the caller's Uint8Array
  const dataCopy = new Uint8Array(pdfBytes);
  const loadingTask = pdfjs.getDocument({
    data: dataCopy,
    isEvalSupported: false,
  });
  const pdfDoc = await loadingTask.promise;

  const pages: PdfPageRender[] = [];
  const lineBoxesByPage: Record<number, TextBoxItem[]> = {};

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const pageIndex = p - 1;
    const page = await pdfDoc.getPage(p);
    const baseViewport = page.getViewport({ scale: 1.0 });
    // Target ~1190px width for crisp studio display
    const renderScale = Math.min(2.2, Math.max(1.5, 1190 / baseViewport.width));
    const viewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

    await page.render({ canvasContext: ctx, viewport }).promise;

    const textContent = await page.getTextContent();
    const styles = (textContent.styles ?? {}) as Record<
      string,
      { fontFamily?: string; ascent?: number; descent?: number }
    >;

    interface RawFragment {
      str: string;
      x: number;
      y: number;
      w: number;
      h: number;
      baselineY: number;
      fontSizePx: number;
      pdfPointSize: number;
      fontRaw: string;
    }

    const fragments: RawFragment[] = [];

    for (const item of textContent.items) {
      if (!("str" in item) || !item.str || !item.str.trim()) continue;
      const tx = pdfjs.Util.transform(viewport.transform, item.transform);
      const fontHeightPx = Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12 * renderScale;
      const pdfPointSize = fontHeightPx / renderScale;

      const x = tx[4];
      const baselineY = tx[5];
      const w = Math.max(4, item.width * renderScale);
      const h = Math.max(8, fontHeightPx * 1.18);
      const y = baselineY - fontHeightPx * 0.92;

      const styleInfo = styles[item.fontName];
      const fontRaw = styleInfo?.fontFamily || item.fontName || "Helvetica";

      fragments.push({
        str: item.str,
        x,
        y,
        w,
        h,
        baselineY,
        fontSizePx: fontHeightPx,
        pdfPointSize,
        fontRaw,
      });
    }

    // Group baseline-aligned fragments into lines
    fragments.sort((a, b) => a.baselineY - b.baselineY || a.x - b.x);
    const mergedLines: RawFragment[][] = [];

    for (const frag of fragments) {
      const lastLine = mergedLines[mergedLines.length - 1];
      if (lastLine) {
        const ref = lastLine[lastLine.length - 1];
        const sameBaseline = Math.abs(frag.baselineY - ref.baselineY) <= Math.max(4, ref.fontSizePx * 0.35);
        const horizontalGap = frag.x - (ref.x + ref.w);
        const closeEnough = horizontalGap < ref.fontSizePx * 1.8 && horizontalGap > -ref.fontSizePx * 0.5;
        const sameFont = frag.fontRaw === ref.fontRaw && Math.abs(frag.fontSizePx - ref.fontSizePx) < 2.5;
        if (sameBaseline && closeEnough && sameFont) {
          lastLine.push(frag);
          continue;
        }
      }
      mergedLines.push([frag]);
    }

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    const lineBoxes: TextBoxItem[] = mergedLines.map((group, idx) => {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let text = "";

      for (let i = 0; i < group.length; i++) {
        const g = group[i];
        if (i > 0) {
          const prev = group[i - 1];
          const gap = g.x - (prev.x + prev.w);
          if (gap > g.fontSizePx * 0.18 && !text.endsWith(" ") && !g.str.startsWith(" ")) {
            text += " ";
          }
        }
        text += g.str;
        minX = Math.min(minX, g.x);
        minY = Math.min(minY, g.y);
        maxX = Math.max(maxX, g.x + g.w);
        maxY = Math.max(maxY, g.y + g.h);
      }

      const lead = group[0];
      const mapped = mapPdfFontToWebFont(lead.fontRaw);
      const box: BoundingBox = {
        x: Math.max(0, Math.round(minX)),
        y: Math.max(0, Math.round(minY)),
        w: Math.max(8, Math.round(maxX - minX)),
        h: Math.max(8, Math.round(maxY - minY)),
      };

      const sampledColor = sampleDominantInkColor(imgData, box);

      return {
        id: `pdf-p${pageIndex}-l${idx}`,
        pageIndex,
        source: "pdf-native",
        originalText: text.trim(),
        text: text.trim(),
        originalBox: { ...box },
        box: { ...box },
        pdfFontRaw: lead.fontRaw,
        pdfFontMapped: mapped.family,
        pdfPointSize: Math.round(lead.pdfPointSize * 10) / 10,
        font: {
          family: mapped.family,
          weight: mapped.weight,
          style: mapped.style,
          sizePx: Math.round(lead.fontSizePx * 10) / 10,
          letterSpacingPx: 0,
          lineHeight: 1.18,
          color: sampledColor,
          align: "left",
        },
        eraseMode: "solid",
        effects: { ...DEFAULT_EFFECTS },
        isEdited: false,
        isDeleted: false,
      };
    });

    pages.push({
      pageIndex,
      width: canvas.width,
      height: canvas.height,
      pdfWidthPt: baseViewport.width,
      pdfHeightPt: baseViewport.height,
      renderScale,
      imageDataUrl: canvas.toDataURL("image/png"),
      hasNativeText: lineBoxes.length > 0,
    });

    lineBoxesByPage[pageIndex] = lineBoxes;
  }

  return { pages, lineBoxesByPage };
}

/**
 * Proportionally splits Line-level TextBoxItems into Word-level TextBoxItems.
 */
export function splitLinesToWords(lines: TextBoxItem[]): TextBoxItem[] {
  const words: TextBoxItem[] = [];

  for (const line of lines) {
    const raw = line.text;
    const tokens = raw.match(/\S+/g);
    if (!tokens || tokens.length <= 1) {
      words.push(line);
      continue;
    }

    const totalChars = Math.max(1, raw.length);
    let cursor = 0;

    tokens.forEach((token, wIdx) => {
      const idx = raw.indexOf(token, cursor);
      const startRatio = idx / totalChars;
      const widthRatio = token.length / totalChars;
      cursor = idx + token.length;

      const wx = Math.round(line.box.x + line.box.w * startRatio);
      const ww = Math.max(8, Math.round(line.box.w * widthRatio));
      const wordBox: BoundingBox = {
        x: wx,
        y: line.box.y,
        w: ww,
        h: line.box.h,
      };

      words.push({
        ...line,
        id: `${line.id}-w${wIdx}`,
        originalText: token,
        text: token,
        originalBox: { ...wordBox },
        box: { ...wordBox },
        font: { ...line.font },
        effects: { ...line.effects },
      });
    });
  }

  return words;
}

/**
 * Samples the most contrasting ink color inside a bounding box relative to its perimeter background.
 */
function sampleDominantInkColor(imgData: ImageData, box: BoundingBox): string {
  const { width, height, data } = imgData;
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width - 1, Math.ceil(box.x + box.w));
  const y1 = Math.min(height - 1, Math.ceil(box.y + box.h));

  // Estimate background luminance from box corners
  const corners = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ];
  let bgR = 0,
    bgG = 0,
    bgB = 0;
  for (const [cx, cy] of corners) {
    const idx = (cy * width + cx) * 4;
    bgR += data[idx];
    bgG += data[idx + 1];
    bgB += data[idx + 2];
  }
  bgR /= 4;
  bgG /= 4;
  bgB /= 4;

  let bestDist = 0;
  let bestR = 24,
    bestG = 24,
    bestB = 27;

  const step = Math.max(1, Math.floor(((x1 - x0) * (y1 - y0)) / 400));
  let count = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (count++ % step !== 0) continue;
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      if (dist > bestDist) {
        bestDist = dist;
        bestR = r;
        bestG = g;
        bestB = b;
      }
    }
  }

  if (bestDist < 25) return "#18181B";
  return `#${toHex(bestR)}${toHex(bestG)}${toHex(bestB)}`;
}

function toHex(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
}
