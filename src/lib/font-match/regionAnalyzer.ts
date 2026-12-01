import { FONT_CATALOG, type CatalogFont } from "@/lib/font-match/fontCatalog";
import { preloadFontsForMatching } from "@/lib/font-match/customFonts";
import {
  computeDistanceTransform,
  computeSSIM,
  computeZNCC,
  extractEdgesAndHOG,
  extractTypographicProfile,
  segmentGlyphColumns,
  type TypographicProfile,
} from "@/lib/font-match/ssimChamfer";
import type {
  BoundingBox,
  CustomFontEntry,
  FontMatchCandidate,
  FontMatchResult,
} from "@/types/editor";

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
  profile: TypographicProfile;
  glyphs: Array<{ x0: number; x1: number; width: number }>;
}

/**
 * Extracts a contrast-normalized, tight-cropped foreground patch at TH=40 + 4px padding,
 * preserving exact aspect ratio and computing typographic features (serif, mono, x-height).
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
  const TH = 40;
  const padPx = 4;
  const TW = clamp(Math.round(TH * trueAspect), 24, 220);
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
  const profile = extractTypographicProfile(targetMap, CW, CH);
  const glyphs = segmentGlyphColumns(targetMap, CW, CH);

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
    profile,
    glyphs,
  };
}

/**
 * Renders a candidate font patch, tight-crops, and scales without aspect distortion.
 */
export function renderCandidatePatch(
  sampleText: string,
  fontName: string,
  weight: number,
  italic: boolean,
  target: NormalizedTargetPatch
): { map: Uint8ClampedArray; candAspect: number; inkDensity: number } | null {
  const testC = document.createElement("canvas");
  testC.width = 760;
  testC.height = 124;
  const tctx = testC.getContext("2d", { willReadFrequently: true });
  if (!tctx) return null;

  tctx.fillStyle = "#ffffff";
  tctx.textBaseline = "top";
  tctx.font = `${italic ? "italic " : ""}${weight} 62px "${fontName}", sans-serif`;
  tctx.fillText(sampleText, 18, 20);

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

/**
 * Generates target & matched patches for any chosen font so the Cyan/Magenta Glyph Diff
 * updates live when the user manually changes font family, weight, or italic.
 */
export function buildFontDiffPreviewPatches(
  sourceCanvas: HTMLCanvasElement,
  sampleBox: BoundingBox,
  sampleText: string,
  family: string,
  weight: number,
  style: "normal" | "italic"
): {
  targetPatch: { width: number; height: number; alpha: Uint8ClampedArray };
  matchedPatch: { width: number; height: number; alpha: Uint8ClampedArray };
} | null {
  const clean = (sampleText || "").trim().slice(0, 22);
  if (clean.length < 1) return null;
  const target = extractNormalizedTargetPatch(sourceCanvas, sampleBox);
  if (!target) return null;
  const cand = renderCandidatePatch(clean, family, weight, style === "italic", target);
  if (!cand) return null;
  return {
    targetPatch: { width: target.CW, height: target.CH, alpha: target.map },
    matchedPatch: { width: target.CW, height: target.CH, alpha: cand.map },
  };
}

/**
 * Pure metric scaling helper: derives exact CSS font-size from tight foreground pixel height
 * and reference-rendered glyph pixel height.
 */
export function calibrateFontSizeFromDimensions(
  targetFgH: number,
  targetFgW: number,
  refSizePx: number,
  candH: number,
  candW: number
): number {
  if (candH <= 0 || targetFgH <= 0) return clamp(Math.round(targetFgH * 1.24), 6, 240);
  const byHeight = refSizePx * (targetFgH / candH);
  // Subtle blend with width only when aspect is well-behaved (single word / clean line)
  const raw =
    candW > 4 && targetFgW > 4 && Math.abs(targetFgW / targetFgH - candW / candH) < 0.25
      ? byHeight * 0.85 + refSizePx * (targetFgW / candW) * 0.15
      : byHeight;
  return clamp(Math.round(raw * 2) / 2, 6, 240);
}

function measureTightForegroundDims(
  sourceCanvas: HTMLCanvasElement,
  cropBox: BoundingBox
): { fgW: number; fgH: number } | null {
  const ctx = sourceCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  const cw = sourceCanvas.width;
  const ch = sourceCanvas.height;
  const x = clamp(Math.floor(cropBox.x), 0, cw - 1);
  const y = clamp(Math.floor(cropBox.y), 0, ch - 1);
  const w = clamp(Math.ceil(cropBox.w), 4, cw - x);
  const h = clamp(Math.ceil(cropBox.h), 4, ch - y);

  const pad = 3;
  const bx = clamp(x - pad, 0, cw - 1);
  const by = clamp(y - pad, 0, ch - 1);
  const bw = clamp(w + pad * 2, 4, cw - bx);
  const bh = clamp(h + pad * 2, 4, ch - by);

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
  let maxD = 0;
  const dists = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const d = colorDist({ r: id[i * 4], g: id[i * 4 + 1], b: id[i * 4 + 2] }, bgCol);
    dists[i] = d;
    if (d > maxD) maxD = d;
  }
  if (maxD < 18) return null;

  const thresh = Math.max(22, maxD * 0.36);
  let minFx = w,
    maxFx = 0,
    minFy = h,
    maxFy = 0,
    fgCount = 0;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      if (dists[py * w + px] >= thresh) {
        fgCount++;
        if (px < minFx) minFx = px;
        if (px > maxFx) maxFx = px;
        if (py < minFy) minFy = py;
        if (py > maxFy) maxFy = py;
      }
    }
  }
  if (fgCount < 8) return null;
  return {
    fgW: Math.max(2, maxFx - minFx + 1),
    fgH: Math.max(4, maxFy - minFy + 1),
  };
}

function measureRenderedTextPixelDims(
  text: string,
  family: string,
  weight: number,
  style: "normal" | "italic",
  sizePx: number
): { w: number; h: number } | null {
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const fontStr = `${style === "italic" ? "italic " : ""}${weight} ${sizePx}px "${family}", sans-serif`;
  ctx.font = fontStr;
  const metrics = ctx.measureText(text);
  c.width = clamp(Math.ceil(metrics.width) + 40, 64, 1400);
  c.height = clamp(Math.ceil(sizePx * 1.8) + 24, 48, 480);

  ctx.clearRect(0, 0, c.width, c.height);
  ctx.font = fontStr;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  ctx.fillText(text, 12, 10);

  const img = ctx.getImageData(0, 0, c.width, c.height).data;
  let minX = c.width,
    maxX = 0,
    minY = c.height,
    maxY = 0,
    on = 0;
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (img[(y * c.width + x) * 4 + 3] > 50) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        on++;
      }
    }
  }
  if (on < 6) return null;
  return { w: Math.max(2, maxX - minX + 1), h: Math.max(2, maxY - minY + 1) };
}

/**
 * Measures the exact CSS font-size (to 0.5px precision) so the chosen font's rendered
 * glyph height matches the actual foreground pixel height in the source document.
 */
export async function measureExactFontSize(
  sourceCanvas: HTMLCanvasElement,
  cropBox: BoundingBox,
  sampleText: string,
  family: string,
  weight: number,
  style: "normal" | "italic"
): Promise<number | null> {
  const fg = measureTightForegroundDims(sourceCanvas, cropBox);
  if (!fg) return null;

  const clean = (sampleText || "").trim().slice(0, 32) || "Hg";
  await preloadFontsForMatching([{ family, weight, style }], 1200);

  const refSize = 64;
  const refDims = measureRenderedTextPixelDims(clean, family, weight, style, refSize);
  if (!refDims) return clamp(Math.round(fg.fgH * 1.24 * 2) / 2, 6, 240);

  const baseSize = calibrateFontSizeFromDimensions(
    fg.fgH,
    fg.fgW,
    refSize,
    refDims.h,
    refDims.w
  );

  // Fine 0.5px refinement around baseSize
  let bestSize = baseSize;
  let bestErr = Infinity;
  for (let s = Math.max(6, baseSize - 2); s <= Math.min(240, baseSize + 2); s += 0.5) {
    const dims = measureRenderedTextPixelDims(clean, family, weight, style, s);
    if (!dims) continue;
    const err = Math.abs(dims.h - fg.fgH) + 0.15 * Math.abs(dims.w - fg.fgW);
    if (err < bestErr) {
      bestErr = err;
      bestSize = s;
    }
  }

  return Math.round(bestSize * 2) / 2;
}

export interface AnalyzedRegionStyle {
  textColor: string;
  fontSize: number;
  fontWeight: number;
  italic: boolean;
  grain: number;
  detectedCategory: "serif" | "sans" | "mono";
  matchResult: FontMatchResult | null;
}

/**
 * Computes per-glyph aligned similarity when target and candidate have matching glyph counts,
 * completely eliminating inter-character kerning drift.
 */
function computePerGlyphAlignedScore(
  target: NormalizedTargetPatch,
  candMap: Uint8ClampedArray
): number | null {
  const candGlyphs = segmentGlyphColumns(candMap, target.CW, target.CH);
  if (
    target.glyphs.length < 2 ||
    candGlyphs.length !== target.glyphs.length ||
    target.glyphs.length > 14
  ) {
    return null;
  }

  const GW = 24;
  const GH = target.CH;
  let scoreSum = 0;

  for (let g = 0; g < target.glyphs.length; g++) {
    const tg = target.glyphs[g];
    const cg = candGlyphs[g];
    const tPatch = new Uint8ClampedArray(GW * GH);
    const cPatch = new Uint8ClampedArray(GW * GH);

    for (let y = 0; y < GH; y++) {
      for (let x = 0; x < GW; x++) {
        const tx = tg.x0 + Math.min(tg.width - 1, Math.floor((x / GW) * tg.width));
        const cx = cg.x0 + Math.min(cg.width - 1, Math.floor((x / GW) * cg.width));
        tPatch[y * GW + x] = target.map[y * target.CW + tx];
        cPatch[y * GW + x] = candMap[y * target.CW + cx];
      }
    }

    const ssim = computeSSIM(tPatch, cPatch, GW, GH);
    const zncc = computeZNCC(tPatch, cPatch, GW, GH);
    const widthSim =
      1 - Math.min(1, Math.abs(tg.width - cg.width) / Math.max(tg.width, cg.width, 1));
    scoreSum += 0.45 * ssim + 0.35 * zncc + 0.2 * widthSim;
  }

  return scoreSum / target.glyphs.length;
}

function selectSmartShortlist(
  profile: TypographicProfile,
  customFonts: CustomFontEntry[]
): Array<{ family: string; category: CatalogFont["category"]; weights: number[]; hasItalic: boolean }> {
  const customEntries = customFonts.map((f) => ({
    family: f.family,
    category: "sans" as const,
    weights: [f.weight],
    hasItalic: f.style === "italic",
  }));

  // Score catalog categories against detected typographic profile
  const wantMono = profile.monoScore > 0.58;
  const wantSerif = profile.serifScore > 0.38;

  const scored = FONT_CATALOG.map((font) => {
    let prior = 0;
    if (wantMono && font.category === "mono") prior += 3;
    else if (wantSerif && font.category === "serif") prior += 2.5;
    else if (!wantSerif && !wantMono && (font.category === "sans" || font.category === "display"))
      prior += 2;
    // Always keep core office/editorial anchors in the pool
    if (
      [
        "Inter",
        "Arimo",
        "Merriweather",
        "Playfair Display",
        "Tinos",
        "Cousine",
        "Oswald",
        "Montserrat",
        "Open Sans",
        "Lora",
      ].includes(font.family)
    ) {
      prior += 1;
    }
    return { font, prior };
  });

  scored.sort((a, b) => b.prior - a.prior);
  const topCatalog = scored.slice(0, 22).map((s) => s.font);

  const seen = new Set<string>();
  const combined: Array<{
    family: string;
    category: CatalogFont["category"];
    weights: number[];
    hasItalic: boolean;
  }> = [];

  for (const item of [...customEntries, ...topCatalog]) {
    const key = item.family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    combined.push(item);
  }

  return combined;
}

/**
 * Full async region analyzer & visual font matcher:
 * 1. Analyzes foreground color, height, stroke weight, slant, grain, and typographic category.
 * 2. Preloads Google Fonts via document.fonts.load BEFORE rendering candidate patches.
 * 3. Scores candidates across weights & italics using shift-tolerant SSIM, Chamfer, ZNCC,
 *    per-glyph alignment, HOG, aspect ratio, and typographic category prior.
 */
export async function analyzeRegionAndMatchFont(
  sourceCanvas: HTMLCanvasElement,
  box: BoundingBox,
  sampleBox: BoundingBox,
  sampleText: string,
  customFonts: CustomFontEntry[] = []
): Promise<AnalyzedRegionStyle> {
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
  let detectedCategory: "serif" | "sans" | "mono" = "sans";

  if (cleanText.length >= 2) {
    const target = extractNormalizedTargetPatch(sourceCanvas, sampleBox);
    if (target) {
      if (target.profile.monoScore > 0.58) detectedCategory = "mono";
      else if (target.profile.serifScore > 0.38) detectedCategory = "serif";

      const shortlist = selectSmartShortlist(target.profile, customFonts);
      const preloadSpecs: Array<{ family: string; weight: number; style: "normal" | "italic" }> =
        [];

      for (const font of shortlist) {
        const sortedW = [...font.weights].sort(
          (a, b) => Math.abs(a - estWeight) - Math.abs(b - estWeight)
        );
        for (const wgt of sortedW.slice(0, 3)) {
          preloadSpecs.push({ family: font.family, weight: wgt, style: "normal" });
          if (estItalic && font.hasItalic) {
            preloadSpecs.push({ family: font.family, weight: wgt, style: "italic" });
          }
        }
      }

      // Critical fix: wait for fonts to actually load before canvas glyph rendering
      await preloadFontsForMatching(preloadSpecs, 1600);

      const candidates: FontMatchCandidate[] = [];

      for (const font of shortlist) {
        const sortedW = [...font.weights].sort(
          (a, b) => Math.abs(a - estWeight) - Math.abs(b - estWeight)
        );
        const testWeights = sortedW.slice(0, 3);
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

            const { edges: cEdges, hog: cHog } = extractEdgesAndHOG(
              cand.map,
              target.CW,
              target.CH
            );
            let cEdgeCnt = 0;
            for (let i = 0; i < cEdges.length; i++) if (cEdges[i]) cEdgeCnt++;
            const cDT = computeDistanceTransform(cEdges, target.CW, target.CH);

            // Shift-tolerant global SSIM + ZNCC + Bidirectional Chamfer
            let bestSsim = 0;
            let bestZncc = 0;
            let bestChamfer = 0;
            for (const dx of [-2, -1, 0, 1, 2]) {
              const s = computeSSIM(target.map, cand.map, target.CW, target.CH, dx);
              const z = computeZNCC(target.map, cand.map, target.CW, target.CH, dx);

              let fwdSum = 0;
              let bwdSum = 0;
              for (let py2 = 0; py2 < target.CH; py2++) {
                for (let px2 = 0; px2 < target.CW; px2++) {
                  const iA = py2 * target.CW + px2;
                  const pxB = px2 + dx;
                  if (cEdges[iA]) {
                    const d =
                      pxB >= 0 && pxB < target.CW ? target.distTransform[py2 * target.CW + pxB] : 8;
                    fwdSum += Math.min(8, d);
                  }
                  if (pxB >= 0 && pxB < target.CW && target.edges[py2 * target.CW + pxB]) {
                    bwdSum += Math.min(8, cDT[iA]);
                  }
                }
              }
              const chSim = Math.exp(
                -(
                  ((cEdgeCnt > 0 ? fwdSum / cEdgeCnt : 8) +
                    (target.edgeCount > 0 ? bwdSum / target.edgeCount : 8)) *
                  0.5
                ) / 2.2
              );

              if (s + z + chSim > bestSsim + bestZncc + bestChamfer) {
                bestSsim = s;
                bestZncc = z;
                bestChamfer = chSim;
              }
            }

            const perGlyphScore = computePerGlyphAlignedScore(target, cand.map);

            let hogDot = 0;
            for (let b = 0; b < 8; b++) hogDot += target.hog[b] * cHog[b];

            const densitySim =
              1 -
              Math.min(
                1,
                Math.abs(cand.inkDensity - target.inkDensity) / Math.max(0.15, target.inkDensity)
              );

            // Category agreement bonus (prevents sans winning over true serif/mono)
            let catBonus = 0;
            if (detectedCategory === "mono" && font.category === "mono") catBonus = 0.08;
            else if (detectedCategory === "serif" && font.category === "serif") catBonus = 0.06;
            else if (detectedCategory === "sans" && font.category === "sans") catBonus = 0.04;

            const baseVisual =
              perGlyphScore !== null
                ? 0.25 * perGlyphScore +
                  0.22 * bestSsim +
                  0.22 * bestChamfer +
                  0.13 * bestZncc +
                  0.1 * aspectSim +
                  0.04 * clamp(hogDot, 0, 1) +
                  0.04 * densitySim
                : 0.28 * bestSsim +
                  0.28 * bestChamfer +
                  0.16 * bestZncc +
                  0.14 * aspectSim +
                  0.07 * clamp(hogDot, 0, 1) +
                  0.07 * densitySim;

            const rawScore = baseVisual + catBonus;

            const entry: FontMatchCandidate = {
              family: font.family,
              weight: wgt,
              style: it ? "italic" : "normal",
              score: Math.round(clamp(rawScore * 100, 12, 99)),
              ssim: Math.round(bestSsim * 100),
              chamfer: Math.round(bestChamfer * 100),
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

  let calibratedSize = fontSize;
  if (matchResult?.best) {
    const exact = await measureExactFontSize(
      sourceCanvas,
      sampleBox,
      cleanText,
      matchResult.best.family,
      matchResult.best.weight,
      matchResult.best.style
    );
    if (exact !== null) calibratedSize = exact;
  }

  return {
    textColor,
    fontSize: calibratedSize,
    fontWeight: matchResult?.best.weight ?? estWeight,
    italic: matchResult ? matchResult.best.style === "italic" : estItalic,
    grain,
    detectedCategory,
    matchResult,
  };
}
