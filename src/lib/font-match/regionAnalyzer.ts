import { FONT_CATALOG } from "@/lib/font-match/fontCatalog";
import { ensureGoogleFontLoaded } from "@/lib/font-match/customFonts";
import {
  computeDistanceTransform,
  computeSSIM,
  extractEdgesAndHOG,
} from "@/lib/font-match/ssimChamfer";
import type { BoundingBox, FontMatchCandidate, FontMatchResult } from "@/types/editor";

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function colorDist(
  c1: { r: number; g: number; b: number },
  c2: { r: number; g: number; b: number }
): number {
  return Math.hypot(c1.r - c2.r, c1.g - c2.g, c1.b - c2.b);
}

export interface NormalizedTargetPatch {
  map: Uint8ClampedArray;
  edges: Uint8Array;
  edgeCount: number;
  distTransform: Float32Array;
  hog: Float32Array;
  CW: number;
  CH: number;
  TW: number;
  TH: number;
  padPx: number;
  trueAspect: number;
  inkDensity: number;
}

/**
 * Exact 1:1 port of extractNormalizedTargetPatch from reference HTML:
 * Computes perimeter median bgColor, Euclidean RGB distance, tight-crops foreground,
 * preserves true aspect ratio at TH=34 + 4px padding.
 */
export function extractNormalizedTargetPatch(
  sourceCanvas: HTMLCanvasElement,
  cropBox: BoundingBox
): NormalizedTargetPatch | null {
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;
  const x = clamp(Math.floor(cropBox.x), 0, cw - 1);
  const y = clamp(Math.floor(cropBox.y), 0, ch - 1);
  const w = clamp(Math.ceil(cropBox.w), 6, cw - x);
  const h = clamp(Math.ceil(cropBox.h), 6, ch - y);

  const pad = 3;
  const bx = clamp(x - pad, 0, cw - 1);
  const by = clamp(y - pad, 0, ch - 1);
  const bw = clamp(w + pad * 2, 6, cw - bx);
  const bh = clamp(h + pad * 2, 6, ch - by);

  const bd = ctx.getImageData(bx, by, bw, bh).data;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let py = 0; py < bh; py++) {
    for (let px = 0; px < bw; px++) {
      if (px < 2 || px >= bw - 2 || py < 2 || py >= bh - 2) {
        const i = (py * bw + px) * 4;
        rs.push(bd[i]);
        gs.push(bd[i + 1]);
        bs.push(bd[i + 2]);
      }
    }
  }
  const bgCol = { r: median(rs), g: median(gs), b: median(bs) };
  const id = ctx.getImageData(x, y, w, h).data;
  const dists = new Float32Array(w * h);
  let maxD = 0;
  for (let i = 0; i < w * h; i++) {
    const d = colorDist({ r: id[i * 4], g: id[i * 4 + 1], b: id[i * 4 + 2] }, bgCol);
    dists[i] = d;
    if (d > maxD) maxD = d;
  }
  if (maxD < 20) return null;

  const lo = maxD * 0.16;
  const hi = maxD * 0.72;
  const alpha = new Float32Array(w * h);
  let minFx = w,
    maxFx = 0,
    minFy = h,
    maxFy = 0,
    onCnt = 0;

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      const a = clamp((dists[i] - lo) / Math.max(1, hi - lo), 0, 1);
      alpha[i] = a;
      if (a > 0.35) {
        if (px < minFx) minFx = px;
        if (px > maxFx) maxFx = px;
        if (py < minFy) minFy = py;
        if (py > maxFy) maxFy = py;
        onCnt++;
      }
    }
  }
  if (onCnt < 12) return null;

  const fgW = Math.max(4, maxFx - minFx + 1);
  const fgH = Math.max(4, maxFy - minFy + 1);
  const trueAspect = fgW / fgH;
  const TH = 34;
  const padPx = 4;
  const TW = clamp(Math.round(TH * trueAspect), 24, 180);
  const CW = TW + padPx * 2;
  const CH = TH + padPx * 2;
  const targetMap = new Uint8ClampedArray(CW * CH);
  let inkSum = 0;

  for (let gy = 0; gy < TH; gy++) {
    const sy0 = clamp(Math.floor(minFy + (gy + 0.5) * (fgH / TH)), 0, h - 1);
    for (let gx = 0; gx < TW; gx++) {
      const sx0 = clamp(Math.floor(minFx + (gx + 0.5) * (fgW / TW)), 0, w - 1);
      const val = alpha[sy0 * w + sx0];
      targetMap[(gy + padPx) * CW + (gx + padPx)] = Math.round(val * 255);
      inkSum += val;
    }
  }

  const { edges, hog } = extractEdgesAndHOG(targetMap, CW, CH);
  let edgeCount = 0;
  for (let i = 0; i < edges.length; i++) if (edges[i]) edgeCount++;
  const distTransform = computeDistanceTransform(edges, CW, CH);

  return {
    map: targetMap,
    edges,
    edgeCount,
    distTransform,
    hog,
    CW,
    CH,
    TW,
    TH,
    padPx,
    trueAspect,
    inkDensity: inkSum / (TW * TH),
  };
}

/**
 * Exact 1:1 port of renderCandidatePatch from reference HTML.
 */
export function renderCandidatePatch(
  sampleText: string,
  fontName: string,
  weight: number,
  italic: boolean,
  target: NormalizedTargetPatch
): { map: Uint8ClampedArray; candAspect: number; inkDensity: number } | null {
  const testC = document.createElement("canvas");
  testC.width = 640;
  testC.height = 110;
  const tctx = testC.getContext("2d", { willReadFrequently: true });
  if (!tctx) return null;

  tctx.fillStyle = "#ffffff";
  tctx.textBaseline = "top";
  tctx.font = `${italic ? "italic " : ""}${weight} 58px "${fontName}", sans-serif`;
  tctx.fillText(sampleText, 16, 18);

  const img = tctx.getImageData(0, 0, testC.width, testC.height).data;
  let cMinX = testC.width,
    cMaxX = 0,
    cMinY = testC.height,
    cMaxY = 0,
    cOn = 0;

  for (let y = 0; y < testC.height; y++) {
    for (let x = 0; x < testC.width; x++) {
      if (img[(y * testC.width + x) * 4 + 3] > 60) {
        if (x < cMinX) cMinX = x;
        if (x > cMaxX) cMaxX = x;
        if (y < cMinY) cMinY = y;
        if (y > cMaxY) cMaxY = y;
        cOn++;
      }
    }
  }
  if (cOn < 10) return null;

  const cw = Math.max(1, cMaxX - cMinX + 1);
  const ch = Math.max(1, cMaxY - cMinY + 1);
  const candAspect = cw / ch;
  const scaledW = Math.max(4, Math.round(target.TH * candAspect));
  const offsetX = Math.round((target.CW - scaledW) / 2);
  const candMap = new Uint8ClampedArray(target.CW * target.CH);
  let inkSum = 0;

  for (let gy = 0; gy < target.TH; gy++) {
    const sy = cMinY + Math.min(ch - 1, Math.floor((gy + 0.5) * (ch / target.TH)));
    for (let gx = 0; gx < scaledW; gx++) {
      const dx = offsetX + gx;
      if (dx < 0 || dx >= target.CW) continue;
      const sx = cMinX + Math.min(cw - 1, Math.floor((gx + 0.5) * (cw / scaledW)));
      const val = img[(sy * testC.width + sx) * 4 + 3] / 255;
      candMap[(gy + target.padPx) * target.CW + dx] = Math.round(val * 255);
      inkSum += val;
    }
  }

  return {
    map: candMap,
    candAspect,
    inkDensity: inkSum / Math.max(1, scaledW * target.TH),
  };
}

export interface AnalyzedRegionStyle {
  textColor: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  grain: number;
  matchResult: FontMatchResult | null;
}

/**
 * Exact 1:1 port of analyzeRegionStyle + matchFontVisually from reference HTML:
 * Extracts true foreground ink color, stroke-based font weight, slant-based italic,
 * fgHeight-based font size, perimeter film grain, and runs SSIM + Chamfer + HOG font match.
 */
export function analyzeRegionAndMatchFont(
  sourceCanvas: HTMLCanvasElement,
  box: BoundingBox,
  sampleBox: BoundingBox,
  sampleText: string
): AnalyzedRegionStyle {
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true })!;
  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;

  const x = clamp(Math.floor(box.x), 0, cw - 1);
  const y = clamp(Math.floor(box.y), 0, ch - 1);
  const w = clamp(Math.ceil(box.w), 4, cw - x);
  const h = clamp(Math.ceil(box.h), 4, ch - y);

  const pad = 3;
  const bx = clamp(x - pad, 0, cw - 1);
  const by = clamp(y - pad, 0, ch - 1);
  const bw = clamp(w + pad * 2, 4, cw - bx);
  const bh = clamp(h + pad * 2, 4, ch - by);

  const bd = ctx.getImageData(bx, by, bw, bh).data;
  const bgRs: number[] = [];
  const bgGs: number[] = [];
  const bgBs: number[] = [];
  for (let py = 0; py < bh; py++) {
    for (let px = 0; px < bw; px++) {
      if (px < 2 || px >= bw - 2 || py < 2 || py >= bh - 2) {
        const i = (py * bw + px) * 4;
        bgRs.push(bd[i]);
        bgGs.push(bd[i + 1]);
        bgBs.push(bd[i + 2]);
      }
    }
  }
  const bgColor = { r: median(bgRs), g: median(bgGs), b: median(bgBs) };
  let bgVarSum = 0;
  for (let i = 0; i < bgRs.length; i++) {
    bgVarSum +=
      Math.abs(bgRs[i] - bgColor.r) +
      Math.abs(bgGs[i] - bgColor.g) +
      Math.abs(bgBs[i] - bgColor.b);
  }
  const grain = clamp(
    Math.round((bgRs.length ? bgVarSum / (bgRs.length * 3) : 0) * 1.3),
    0,
    20
  );

  const id = ctx.getImageData(x, y, w, h).data;
  const dists = new Float32Array(w * h);
  let maxDist = 0;
  for (let i = 0; i < w * h; i++) {
    const d = colorDist({ r: id[i * 4], g: id[i * 4 + 1], b: id[i * 4 + 2] }, bgColor);
    dists[i] = d;
    if (d > maxDist) maxDist = d;
  }

  const threshold = Math.max(24, maxDist * 0.38);
  const fgMask = new Uint8Array(w * h);
  const fgRs: number[] = [];
  const fgGs: number[] = [];
  const fgBs: number[] = [];
  let minFy = h,
    maxFy = 0,
    minFx = w,
    maxFx = 0,
    fgCount = 0;
  const strokeRuns: number[] = [];

  for (let py = 0; py < h; py++) {
    let runLen = 0;
    for (let px = 0; px < w; px++) {
      const i = py * w + px;
      if (dists[i] >= threshold) {
        fgMask[i] = 1;
        fgCount++;
        if (py < minFy) minFy = py;
        if (py > maxFy) maxFy = py;
        if (px < minFx) minFx = px;
        if (px > maxFx) maxFx = px;
        if (dists[i] >= Math.max(threshold, maxDist * 0.65)) {
          fgRs.push(id[i * 4]);
          fgGs.push(id[i * 4 + 1]);
          fgBs.push(id[i * 4 + 2]);
        }
        runLen++;
      } else {
        if (runLen >= 1 && runLen <= Math.max(4, h * 0.35)) strokeRuns.push(runLen);
        runLen = 0;
      }
    }
    if (runLen >= 1 && runLen <= Math.max(4, h * 0.35)) strokeRuns.push(runLen);
  }

  const textColor =
    fgRs.length > 0
      ? rgbToHex(median(fgRs), median(fgGs), median(fgBs))
      : 0.299 * bgColor.r + 0.587 * bgColor.g + 0.114 * bgColor.b > 128
      ? "#18181B"
      : "#F8FAFC";

  const fgHeight = fgCount > 10 ? Math.max(10, maxFy - minFy + 1) : Math.max(14, h * 0.72);
  const fontSize = clamp(Math.round(fgHeight * 1.24), 10, 150);

  const medStroke = strokeRuns.length ? median(strokeRuns) : fgHeight * 0.11;
  const strokeRatio = medStroke / Math.max(1, fgHeight);
  const estWeight =
    strokeRatio < 0.08
      ? 300
      : strokeRatio < 0.125
      ? 400
      : strokeRatio < 0.165
      ? 600
      : strokeRatio < 0.22
      ? 700
      : 800;

  let topSumX = 0,
    topCnt = 0,
    botSumX = 0,
    botCnt = 0;
  const midY = (minFy + maxFy) / 2;
  for (let py = minFy; py <= maxFy; py++) {
    for (let px = minFx; px <= maxFx; px++) {
      if (fgMask[py * w + px]) {
        if (py < midY) {
          topSumX += px;
          topCnt++;
        } else {
          botSumX += px;
          botCnt++;
        }
      }
    }
  }
  const estItalic =
    topCnt && botCnt ? topSumX / topCnt - botSumX / botCnt > fgHeight * 0.08 && fgHeight > 14 : false;

  const cleanText = (sampleText || "").trim().slice(0, 22);
  let matchResult: FontMatchResult | null = null;

  if (cleanText.length >= 2) {
    const target = extractNormalizedTargetPatch(sourceCanvas, sampleBox);
    if (target) {
      const candidates: FontMatchCandidate[] = [];
      const shortlist = FONT_CATALOG.slice(0, 16);
      shortlist.forEach((f) => ensureGoogleFontLoaded(f.family));

      for (const font of shortlist) {
        const sortedW = [...font.weights].sort(
          (a, b) => Math.abs(a - estWeight) - Math.abs(b - estWeight)
        );
        const testWeights = sortedW.slice(0, 2);
        const testItalics = estItalic && font.hasItalic ? [true, false] : [false];
        let bestForFamily: { cand: FontMatchCandidate; raw: number } | null = null;

        for (const wgt of testWeights) {
          for (const it of testItalics) {
            const cand = renderCandidatePatch(cleanText, font.family, wgt, it, target);
            if (!cand) continue;

            const aspectSim =
              1 -
              Math.min(
                1,
                Math.abs(cand.candAspect - target.trueAspect) /
                  Math.max(target.trueAspect, cand.candAspect)
              );
            const ssim = computeSSIM(target.map, cand.map, target.CW, target.CH);
            const { edges: cEdges, hog: cHog } = extractEdgesAndHOG(
              cand.map,
              target.CW,
              target.CH
            );

            let cEdgeCnt = 0;
            let fwdSum = 0;
            for (let i = 0; i < cEdges.length; i++) {
              if (cEdges[i]) {
                cEdgeCnt++;
                fwdSum += Math.min(8, target.distTransform[i]);
              }
            }
            const cDT = computeDistanceTransform(cEdges, target.CW, target.CH);
            let bwdSum = 0;
            for (let i = 0; i < target.edges.length; i++) {
              if (target.edges[i]) bwdSum += Math.min(8, cDT[i]);
            }

            const chamferSim = Math.exp(
              -(
                ((cEdgeCnt > 0 ? fwdSum / cEdgeCnt : 8) +
                  (target.edgeCount > 0 ? bwdSum / target.edgeCount : 8)) *
                0.5
              ) / 2.2
            );

            let hogDot = 0;
            for (let b = 0; b < 8; b++) hogDot += target.hog[b] * cHog[b];

            const densitySim =
              1 -
              Math.min(
                1,
                Math.abs(cand.inkDensity - target.inkDensity) / Math.max(0.15, target.inkDensity)
              );

            const rawScore =
              ssim * 0.34 +
              chamferSim * 0.34 +
              aspectSim * 0.16 +
              clamp(hogDot, 0, 1) * 0.08 +
              densitySim * 0.08;

            const entry: FontMatchCandidate = {
              family: font.family,
              weight: wgt,
              style: it ? "italic" : "normal",
              score: Math.round(clamp(rawScore * 100, 12, 99)),
              ssim: Math.round(ssim * 100),
              chamfer: Math.round(chamferSim * 100),
              aspectSim: Math.round(aspectSim * 100),
              hogSim: Math.round(clamp(hogDot, 0, 1) * 100),
              densitySim: Math.round(densitySim * 100),
            };

            if (!bestForFamily || rawScore > bestForFamily.raw) {
              bestForFamily = { cand: entry, raw: rawScore };
            }
          }
        }
        if (bestForFamily) candidates.push(bestForFamily.cand);
      }

      candidates.sort((a, b) => b.score - a.score);
      if (candidates.length > 0) {
        const best = candidates[0];
        const matched = renderCandidatePatch(
          cleanText,
          best.family,
          best.weight,
          best.style === "italic",
          target
        );
        matchResult = {
          best,
          candidates: candidates.slice(0, 6),
          targetPatch: { width: target.CW, height: target.CH, alpha: target.map },
          matchedPatch: matched
            ? { width: target.CW, height: target.CH, alpha: matched.map }
            : undefined,
        };
      }
    }
  }

  return {
    textColor,
    fontSize,
    fontWeight: matchResult?.best.weight ?? estWeight,
    italic: matchResult ? matchResult.best.style === "italic" : estItalic,
    grain,
    matchResult,
  };
}
