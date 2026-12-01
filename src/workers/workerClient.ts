import { createWorker, type Worker as TesseractWorker } from "tesseract.js";
import {
  buildOcrTextBoxes,
  deduplicateOcrLines,
  prepareContrastNormalizedRgba,
  type OcrRawLine,
} from "@/lib/ocr/tesseractEngine";
import { detectTextRegionsLocalCv } from "@/lib/ocr/localCvFallback";
import { registerCleanupTask } from "@/lib/security/ephemeralCleanup";
import type { GranularityMode, TextBoxItem } from "@/types/editor";

let sharedTesseractWorker: TesseractWorker | null = null;

export function terminateAllWorkers(): void {
  if (sharedTesseractWorker) {
    void sharedTesseractWorker.terminate();
    sharedTesseractWorker = null;
  }
}

if (typeof window !== "undefined") {
  registerCleanupTask(terminateAllWorkers);
}

async function getSharedTesseractWorker(): Promise<TesseractWorker> {
  if (sharedTesseractWorker) return sharedTesseractWorker;
  const worker = await createWorker("eng", 1, {
    workerPath: "/tesseract-worker.min.js",
    corePath: "/tesseract-core",
    workerBlobURL: false,
  });
  sharedTesseractWorker = worker;
  return worker;
}

export async function runDualPassOcrInWorker(
  canvas: HTMLCanvasElement,
  pageIndex: number,
  granularity: GranularityMode,
  defaultGrain = 4
): Promise<{ rawLines: OcrRawLine[] | null; boxes: TextBoxItem[]; usedFallback: boolean }> {
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  try {
    const primaryRgba = prepareContrastNormalizedRgba(
      imgData.data,
      canvas.width,
      canvas.height,
      false
    );
    const invertedRgba = prepareContrastNormalizedRgba(
      imgData.data,
      canvas.width,
      canvas.height,
      true
    );

    const primaryCanvas = rgbaToCanvas(primaryRgba, canvas.width, canvas.height);
    const invertedCanvas = rgbaToCanvas(invertedRgba, canvas.width, canvas.height);

    const worker = await getSharedTesseractWorker();
    const res1 = await worker.recognize(primaryCanvas, {}, { blocks: true });
    const res2 = await worker.recognize(invertedCanvas, {}, { blocks: true });

    const lines1 = extractRawLines(res1.data);
    const lines2 = extractRawLines(res2.data);
    const merged = deduplicateOcrLines(lines1, lines2, 0.35);

    if (merged.length > 0) {
      const boxes = buildOcrTextBoxes(merged, pageIndex, granularity, defaultGrain);
      return { rawLines: merged, boxes, usedFallback: false };
    }

    const fallbackBoxes = detectTextRegionsLocalCv(
      imgData.data,
      canvas.width,
      canvas.height,
      pageIndex,
      granularity
    );
    return { rawLines: null, boxes: fallbackBoxes, usedFallback: true };
  } catch {
    const fallbackBoxes = detectTextRegionsLocalCv(
      imgData.data,
      canvas.width,
      canvas.height,
      pageIndex,
      granularity
    );
    return { rawLines: null, boxes: fallbackBoxes, usedFallback: true };
  }
}

function rgbaToCanvas(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d")!;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return c;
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
  const d = data as {
    lines?: TesseractLineLike[];
    blocks?: Array<{ paragraphs?: Array<{ lines?: TesseractLineLike[] }> }>;
  };
  const rawList: TesseractLineLike[] = [];

  if (Array.isArray(d?.blocks)) {
    for (const b of d.blocks) {
      for (const p of b.paragraphs ?? []) {
        for (const l of p.lines ?? []) {
          rawList.push(l);
        }
      }
    }
  } else if (Array.isArray(d?.lines)) {
    rawList.push(...d.lines);
  }

  const out: OcrRawLine[] = [];
  for (const l of rawList) {
    const text = (l.text ?? "").replace(/\s+/g, " ").trim();
    if (!text || !l.bbox) continue;
    const conf = l.confidence ?? 70;
    if (conf < 38) continue;

    const bw = Math.max(4, Math.round(l.bbox.x1 - l.bbox.x0));
    const bh = Math.max(4, Math.round(l.bbox.y1 - l.bbox.y0));
    const box = {
      x: Math.round(l.bbox.x0),
      y: Math.round(l.bbox.y0),
      w: bw,
      h: bh,
    };

    const words = (l.words ?? [])
      .filter((w) => (w.text ?? "").trim() && w.bbox)
      .map((w) => ({
        text: (w.text ?? "").trim(),
        confidence: w.confidence ?? conf,
        box: {
          x: Math.round(w.bbox!.x0),
          y: Math.round(w.bbox!.y0),
          w: Math.max(4, Math.round(w.bbox!.x1 - w.bbox!.x0)),
          h: Math.max(4, Math.round(w.bbox!.y1 - w.bbox!.y0)),
        },
      }));

    out.push({
      text,
      confidence: conf,
      box,
      words,
    });
  }
  return out;
}
