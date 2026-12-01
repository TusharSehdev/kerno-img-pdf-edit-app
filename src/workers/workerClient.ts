import { buildOcrTextBoxes, type OcrRawLine } from "@/lib/ocr/tesseractEngine";
import { detectTextRegionsLocalCv } from "@/lib/ocr/localCvFallback";
import { FONT_CATALOG } from "@/lib/font-match/fontCatalog";
import { ensureGoogleFontLoaded } from "@/lib/font-match/customFonts";
import { registerCleanupTask } from "@/lib/security/ephemeralCleanup";
import type { FontMatchCandidate, FontMatchResult, GranularityMode, TextBoxItem } from "@/types/editor";

let ocrWorker: Worker | null = null;
let fontWorker: Worker | null = null;

export function terminateAllWorkers(): void {
  if (ocrWorker) {
    ocrWorker.terminate();
    ocrWorker = null;
  }
  if (fontWorker) {
    fontWorker.terminate();
    fontWorker = null;
  }
}

if (typeof window !== "undefined") {
  registerCleanupTask(terminateAllWorkers);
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
    if (!ocrWorker) {
      ocrWorker = new Worker(new URL("../workers/ocr.worker.ts", import.meta.url));
    }

    const id = `ocr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const copyBuf = imgData.data.buffer.slice(0);

    const res = await new Promise<{
      id: string;
      rawLines: OcrRawLine[] | null;
      fallbackBoxes?: TextBoxItem[];
      usedFallback: boolean;
    }>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("OCR timeout")), 30000);
      const onMsg = (ev: MessageEvent) => {
        if (ev.data?.id !== id) return;
        clearTimeout(timeout);
        ocrWorker?.removeEventListener("message", onMsg);
        resolve(ev.data);
      };
      ocrWorker!.addEventListener("message", onMsg);
      ocrWorker!.postMessage(
        {
          id,
          rgba: copyBuf,
          width: canvas.width,
          height: canvas.height,
          pageIndex,
          granularity,
        },
        [copyBuf]
      );
    });

    if (res.rawLines && res.rawLines.length > 0) {
      const boxes = buildOcrTextBoxes(res.rawLines, pageIndex, granularity, defaultGrain);
      return { rawLines: res.rawLines, boxes, usedFallback: false };
    }

    const fallbackBoxes =
      res.fallbackBoxes ??
      detectTextRegionsLocalCv(imgData.data, canvas.width, canvas.height, pageIndex, granularity);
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

/**
 * Extracts a continuous anti-aliased foreground alpha patch at fixed 36px height
 * while preserving exact aspect ratio (no aspect-ratio stretching).
 */
export function extractForegroundAlphaPatch(
  sourceCanvas: HTMLCanvasElement,
  box: { x: number; y: number; w: number; h: number }
): { alpha: Uint8ClampedArray; width: number; height: number } {
  const targetH = 36;
  const aspect = Math.max(0.25, box.w / Math.max(1, box.h));
  const targetW = Math.max(12, Math.min(280, Math.round(targetH * aspect)));

  const patchCanvas = document.createElement("canvas");
  patchCanvas.width = targetW;
  patchCanvas.height = targetH;
  const pCtx = patchCanvas.getContext("2d", { willReadFrequently: true })!;
  pCtx.drawImage(
    sourceCanvas,
    box.x,
    box.y,
    Math.max(1, box.w),
    Math.max(1, box.h),
    0,
    0,
    targetW,
    targetH
  );

  const img = pCtx.getImageData(0, 0, targetW, targetH);
  const d = img.data;

  // Estimate background luminance from patch corners
  const corners = [0, (targetW - 1) * 4, (targetH - 1) * targetW * 4, (targetH * targetW - 1) * 4];
  let bgLum = 0;
  for (const c of corners) {
    bgLum += 0.299 * d[c] + 0.587 * d[c + 1] + 0.114 * d[c + 2];
  }
  bgLum /= 4;

  const alpha = new Uint8ClampedArray(targetW * targetH);
  for (let i = 0; i < targetW * targetH; i++) {
    const lum = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const contrast = Math.abs(lum - bgLum);
    // Soft threshold for continuous anti-aliased alpha
    alpha[i] = Math.min(255, Math.max(0, Math.round(contrast * 1.45)));
  }

  return { alpha, width: targetW, height: targetH };
}

/**
 * Renders a candidate font at 36px height preserving exact aspect ratio for SSIM + Chamfer scoring.
 */
function renderCandidateAlphaPatch(
  text: string,
  family: string,
  weight: number,
  style: "normal" | "italic",
  targetH = 36
): { alpha: Uint8ClampedArray; width: number; height: number } {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  const fontSize = Math.round(targetH * 0.78);
  const fontStr = `${style} ${weight} ${fontSize}px "${family}", sans-serif`;
  ctx.font = fontStr;
  const metrics = ctx.measureText(text || "Sample");
  const w = Math.max(16, Math.min(280, Math.ceil(metrics.width) + 6));

  c.width = w;
  c.height = targetH;
  ctx.clearRect(0, 0, w, targetH);
  ctx.font = fontStr;
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "middle";
  ctx.fillText(text || "Sample", 3, targetH / 2);

  const img = ctx.getImageData(0, 0, w, targetH);
  const alpha = new Uint8ClampedArray(w * targetH);
  for (let i = 0; i < w * targetH; i++) {
    alpha[i] = img.data[i * 4 + 3];
  }
  return { alpha, width: w, height: targetH };
}

export async function matchFontInWorker(
  sourceCanvas: HTMLCanvasElement,
  box: { x: number; y: number; w: number; h: number },
  sampleText: string
): Promise<FontMatchResult> {
  const target = extractForegroundAlphaPatch(sourceCanvas, box);

  // Use top representative catalog fonts across sans, serif, mono, display
  const shortlist = FONT_CATALOG.slice(0, 14);
  shortlist.forEach((f) => ensureGoogleFontLoaded(f.family));

  const candidateInputs: Array<{
    family: string;
    weight: number;
    style: "normal" | "italic";
    alpha: ArrayBuffer;
    width: number;
    height: number;
    rawAlpha: Uint8ClampedArray;
  }> = [];

  for (const font of shortlist) {
    for (const w of [400, 700]) {
      if (!font.weights.includes(w) && w === 700 && !font.weights.includes(600)) continue;
      const weight = font.weights.includes(w) ? w : font.weights[font.weights.length - 1];
      const rendered = renderCandidateAlphaPatch(sampleText, font.family, weight, "normal", 36);
      candidateInputs.push({
        family: font.family,
        weight,
        style: "normal",
        alpha: rendered.alpha.buffer.slice(0) as ArrayBuffer,
        width: rendered.width,
        height: rendered.height,
        rawAlpha: rendered.alpha,
      });
    }
  }

  if (!fontWorker) {
    fontWorker = new Worker(new URL("../workers/fontMatch.worker.ts", import.meta.url));
  }

  const id = `fm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const targetBuf = target.alpha.buffer.slice(0) as ArrayBuffer;
  const transferables = [targetBuf, ...candidateInputs.map((c) => c.alpha)];

  const results = await new Promise<FontMatchCandidate[]>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Font match timeout")), 15000);
    const onMsg = (ev: MessageEvent) => {
      if (ev.data?.id !== id) return;
      clearTimeout(timeout);
      fontWorker?.removeEventListener("message", onMsg);
      resolve(ev.data.results);
    };
    fontWorker!.addEventListener("message", onMsg);
    fontWorker!.postMessage(
      {
        id,
        targetAlpha: targetBuf,
        targetWidth: target.width,
        targetHeight: target.height,
        candidates: candidateInputs.map((c) => ({
          family: c.family,
          weight: c.weight,
          style: c.style,
          alpha: c.alpha,
          width: c.width,
          height: c.height,
        })),
      },
      transferables
    );
  });

  const best = results[0];
  const matchedPatchRendered = renderCandidateAlphaPatch(
    sampleText,
    best.family,
    best.weight,
    best.style,
    36
  );

  return {
    best,
    candidates: results.slice(0, 6),
    targetPatch: { width: target.width, height: target.height, alpha: target.alpha },
    matchedPatch: {
      width: matchedPatchRendered.width,
      height: matchedPatchRendered.height,
      alpha: matchedPatchRendered.alpha,
    },
  };
}
