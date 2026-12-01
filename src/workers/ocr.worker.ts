import { createWorker } from "tesseract.js";
import {
  deduplicateOcrLines,
  prepareContrastNormalizedRgba,
  type OcrRawLine,
} from "@/lib/ocr/tesseractEngine";
import { detectTextRegionsLocalCv } from "@/lib/ocr/localCvFallback";
import type { GranularityMode, TextBoxItem } from "@/types/editor";

interface OcrRequest {
  id: string;
  rgba: ArrayBuffer;
  width: number;
  height: number;
  pageIndex: number;
  granularity: GranularityMode;
}

interface OcrResponse {
  id: string;
  rawLines: OcrRawLine[] | null;
  fallbackBoxes?: TextBoxItem[];
  usedFallback: boolean;
}

self.onmessage = async (e: MessageEvent<OcrRequest>) => {
  const { id, rgba, width, height, pageIndex, granularity } = e.data;
  const src = new Uint8ClampedArray(rgba);

  try {
    const primaryRgba = prepareContrastNormalizedRgba(src, width, height, false);
    const invertedRgba = prepareContrastNormalizedRgba(src, width, height, true);

    const primaryBlob = await rgbaToPngBlob(primaryRgba, width, height);
    const invertedBlob = await rgbaToPngBlob(invertedRgba, width, height);

    const worker = await createWorker("eng", 1, {
      workerPath: "/tesseract-worker.min.js",
      corePath: "/tesseract-core",
      workerBlobURL: false,
    });
    try {
      const res1 = await worker.recognize(primaryBlob, {}, { blocks: true });
      const res2 = await worker.recognize(invertedBlob, {}, { blocks: true });

      const lines1 = extractRawLines(res1.data);
      const lines2 = extractRawLines(res2.data);
      const merged = deduplicateOcrLines(lines1, lines2, 0.35);

      const response: OcrResponse = {
        id,
        rawLines: merged,
        usedFallback: false,
      };
      self.postMessage(response);
    } finally {
      await worker.terminate();
    }
  } catch {
    const fallbackBoxes = detectTextRegionsLocalCv(src, width, height, pageIndex, granularity);
    const response: OcrResponse = {
      id,
      rawLines: null,
      fallbackBoxes,
      usedFallback: true,
    };
    self.postMessage(response);
  }
};

async function rgbaToPngBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d")!;
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);
  return canvas.convertToBlob({ type: "image/png" });
}

interface TesseractLineLike {
  text?: string;
  confidence?: number;
  bbox?: { x0: number; y0: number; x1: number; y1: number };
  words?: Array<{
    text?: string;
    confidence?: number;
    bbox?: { x0: number; y0: number; x1: number; y1: number };
  }>;
}

function extractRawLines(data: unknown): OcrRawLine[] {
  const d = data as { lines?: TesseractLineLike[]; blocks?: Array<{ paragraphs?: Array<{ lines?: TesseractLineLike[] }> }> };
  const rawList: TesseractLineLike[] = [];

  if (Array.isArray(d?.lines)) {
    rawList.push(...d.lines);
  } else if (Array.isArray(d?.blocks)) {
    for (const b of d.blocks) {
      for (const p of b.paragraphs ?? []) {
        for (const l of p.lines ?? []) {
          rawList.push(l);
        }
      }
    }
  }

  const out: OcrRawLine[] = [];
  for (const l of rawList) {
    const text = (l.text ?? "").trim();
    if (!text || !l.bbox) continue;
    const box = {
      x: Math.round(l.bbox.x0),
      y: Math.round(l.bbox.y0),
      w: Math.max(4, Math.round(l.bbox.x1 - l.bbox.x0)),
      h: Math.max(4, Math.round(l.bbox.y1 - l.bbox.y0)),
    };
    const words = (l.words ?? [])
      .filter((w) => (w.text ?? "").trim() && w.bbox)
      .map((w) => ({
        text: (w.text ?? "").trim(),
        confidence: w.confidence ?? l.confidence ?? 70,
        box: {
          x: Math.round(w.bbox!.x0),
          y: Math.round(w.bbox!.y0),
          w: Math.max(4, Math.round(w.bbox!.x1 - w.bbox!.x0)),
          h: Math.max(4, Math.round(w.bbox!.y1 - w.bbox!.y0)),
        },
      }));

    out.push({
      text,
      confidence: l.confidence ?? 70,
      box,
      words,
    });
  }
  return out;
}
