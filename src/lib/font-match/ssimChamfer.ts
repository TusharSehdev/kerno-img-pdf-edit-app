import type { FontMatchCandidate, FontMatchResult, FontMatcherProvider } from "@/types/editor";

/**
 * 2-pass Chamfer Distance Transform (3-4 Euclidean approximation scaled to pixels)
 * on a binary edge map.
 */
export function computeDistanceTransform(
  binaryEdges: Uint8Array,
  width: number,
  height: number
): Float32Array {
  const len = width * height;
  const dist = new Float32Array(len);
  const INF = width + height + 10;

  for (let i = 0; i < len; i++) {
    dist[i] = binaryEdges[i] > 0 ? 0 : INF;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) d = Math.min(d, dist[idx - width] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[idx - width - 1] + 1.414);
      if (x < width - 1 && y > 0) d = Math.min(d, dist[idx - width + 1] + 1.414);
      dist[idx] = d;
    }
  }

  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const idx = y * width + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x < width - 1) d = Math.min(d, dist[idx + 1] + 1);
      if (y < height - 1) d = Math.min(d, dist[idx + width] + 1);
      if (x < width - 1 && y < height - 1) d = Math.min(d, dist[idx + width + 1] + 1.414);
      if (x > 0 && y < height - 1) d = Math.min(d, dist[idx + width - 1] + 1.414);
      dist[idx] = d;
    }
  }

  return dist;
}

/**
 * Extracts binary Sobel edges and an 8-bin L2-normalized Histogram of Oriented Gradients (HOG)
 * from an anti-aliased alpha patch (0..255).
 */
export function extractEdgesAndHOG(
  alphaPatch: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  edgeThreshold = 42
): { edges: Uint8Array; hog: Float32Array; inkDensity: number } {
  const len = width * height;
  const edges = new Uint8Array(len);
  const hog = new Float32Array(8);
  let inkSum = 0;

  for (let i = 0; i < len; i++) {
    inkSum += alphaPatch[i] / 255;
  }

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      const tl = alphaPatch[(y - 1) * width + (x - 1)];
      const tc = alphaPatch[(y - 1) * width + x];
      const tr = alphaPatch[(y - 1) * width + (x + 1)];
      const ml = alphaPatch[y * width + (x - 1)];
      const mr = alphaPatch[y * width + (x + 1)];
      const bl = alphaPatch[(y + 1) * width + (x - 1)];
      const bc = alphaPatch[(y + 1) * width + x];
      const br = alphaPatch[(y + 1) * width + (x + 1)];

      const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
      const mag = Math.hypot(gx, gy) / 4;

      if (mag >= edgeThreshold) {
        edges[idx] = 1;
        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        const bin = Math.min(7, Math.floor((angle / Math.PI) * 8));
        hog[bin] += mag;
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < 8; i++) norm += hog[i] * hog[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < 8; i++) hog[i] /= norm;

  return {
    edges,
    hog,
    inkDensity: len > 0 ? inkSum / len : 0,
  };
}

/**
 * 4x4 windowed Structural Similarity Index (SSIM) over two alpha patches of equal dimensions.
 * Supports optional horizontal shift `dx` for sub-kerning alignment search.
 */
export function computeSSIM(
  patchA: Uint8ClampedArray | Uint8Array,
  patchB: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  shiftX = 0
): number {
  const C1 = 6.5025;
  const C2 = 58.5225;
  const win = 4;

  let ssimSum = 0;
  let winCount = 0;

  for (let wy = 0; wy + win <= height; wy += win) {
    for (let wx = 0; wx + win <= width; wx += win) {
      let meanA = 0;
      let meanB = 0;
      const n = win * win;

      for (let dy = 0; dy < win; dy++) {
        const y = wy + dy;
        for (let dx = 0; dx < win; dx++) {
          const xA = wx + dx;
          const xB = xA + shiftX;
          meanA += patchA[y * width + xA];
          meanB += xB >= 0 && xB < width ? patchB[y * width + xB] : 0;
        }
      }
      meanA /= n;
      meanB /= n;

      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let dy = 0; dy < win; dy++) {
        const y = wy + dy;
        for (let dx = 0; dx < win; dx++) {
          const xA = wx + dx;
          const xB = xA + shiftX;
          const da = patchA[y * width + xA] - meanA;
          const db = (xB >= 0 && xB < width ? patchB[y * width + xB] : 0) - meanB;
          varA += da * da;
          varB += db * db;
          cov += da * db;
        }
      }
      varA /= n;
      varB /= n;
      cov /= n;

      const num = (2 * meanA * meanB + C1) * (2 * cov + C2);
      const den = (meanA * meanA + meanB * meanB + C1) * (varA + varB + C2);
      ssimSum += den > 0 ? num / den : 1;
      winCount++;
    }
  }

  if (winCount === 0) return 0;
  return Math.max(0, Math.min(1, ssimSum / winCount));
}

/**
 * Zero-Mean Normalized Cross-Correlation (ZNCC) mapped to [0, 1].
 * Robust against minor stroke-thickness / anti-aliasing brightness differences.
 */
export function computeZNCC(
  patchA: Uint8ClampedArray | Uint8Array,
  patchB: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  shiftX = 0
): number {
  const n = width * height;
  if (n === 0) return 0;

  let meanA = 0;
  let meanB = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      meanA += patchA[y * width + x];
      const xb = x + shiftX;
      meanB += xb >= 0 && xb < width ? patchB[y * width + xb] : 0;
    }
  }
  meanA /= n;
  meanB /= n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const da = patchA[y * width + x] - meanA;
      const xb = x + shiftX;
      const db = (xb >= 0 && xb < width ? patchB[y * width + xb] : 0) - meanB;
      num += da * db;
      denA += da * da;
      denB += db * db;
    }
  }

  const den = Math.sqrt(denA * denB);
  if (den <= 1e-6) return 0;
  return Math.max(0, Math.min(1, (num / den + 1) * 0.5));
}

/**
 * Segments an alpha patch horizontally into discrete glyph column ranges [x0, x1]
 * using vertical projection profile valleys. Eliminates kerning drift during matching.
 */
export function segmentGlyphColumns(
  alpha: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  minColInk = 18
): Array<{ x0: number; x1: number; width: number }> {
  const colSums = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    let s = 0;
    for (let y = 0; y < height; y++) {
      s += alpha[y * width + x];
    }
    colSums[x] = s;
  }

  const glyphs: Array<{ x0: number; x1: number; width: number }> = [];
  let inGlyph = false;
  let startX = 0;

  for (let x = 0; x < width; x++) {
    if (colSums[x] > minColInk) {
      if (!inGlyph) {
        inGlyph = true;
        startX = x;
      }
    } else if (inGlyph) {
      inGlyph = false;
      if (x - startX >= 2) {
        glyphs.push({ x0: startX, x1: x - 1, width: x - startX });
      }
    }
  }
  if (inGlyph && width - startX >= 2) {
    glyphs.push({ x0: startX, x1: width - 1, width: width - startX });
  }

  return glyphs;
}

export interface TypographicProfile {
  /** 0..1: higher indicates serif feet / terminal horizontal density & high stroke contrast */
  serifScore: number;
  /** 0..1: higher indicates uniform character pitch & glyph width */
  monoScore: number;
  /** 0..1: stroke contrast (std / mean of horizontal stroke runs) */
  strokeContrast: number;
  /** 0..1: estimated x-height / cap-height ratio */
  xHeightRatio: number;
}

/**
 * Extracts explicit typographic features from an alpha patch:
 * - Serif score (terminal edge density at cap-line/baseline + stroke width variance)
 * - Monospace pitch uniformity across segmented glyphs
 * - Stroke contrast & x-height ratio
 */
export function extractTypographicProfile(
  alpha: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): TypographicProfile {
  // 1. Horizontal projection & tight vertical bounds
  const rowSums = new Float32Array(height);
  let minY = height;
  let maxY = 0;
  for (let y = 0; y < height; y++) {
    let rs = 0;
    for (let x = 0; x < width; x++) {
      const v = alpha[y * width + x];
      rs += v;
    }
    rowSums[y] = rs;
    if (rs > 60) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const fgH = Math.max(4, maxY - minY + 1);

  // 2. Stroke run statistics (to compute stroke contrast)
  const runs: number[] = [];
  for (let y = minY; y <= maxY; y++) {
    let run = 0;
    for (let x = 0; x < width; x++) {
      if (alpha[y * width + x] > 100) {
        run++;
      } else if (run > 0) {
        if (run <= fgH * 0.45) runs.push(run);
        run = 0;
      }
    }
    if (run > 0 && run <= fgH * 0.45) runs.push(run);
  }

  let strokeContrast = 0;
  if (runs.length >= 4) {
    const mean = runs.reduce((a, b) => a + b, 0) / runs.length;
    const variance = runs.reduce((a, b) => a + (b - mean) ** 2, 0) / runs.length;
    strokeContrast = Math.min(1, Math.sqrt(variance) / Math.max(0.5, mean));
  }

  // 3. Serif terminal flange detection:
  // Serifs concentrate horizontal ink density at the very bottom (~bottom 15%) and top (~top 15%)
  // relative to the middle stem body (~35%..65%).
  const topBandEnd = minY + Math.max(1, Math.floor(fgH * 0.16));
  const botBandStart = maxY - Math.max(1, Math.floor(fgH * 0.16));
  const midStart = minY + Math.floor(fgH * 0.35);
  const midEnd = minY + Math.floor(fgH * 0.65);

  let topMean = 0;
  let topCnt = 0;
  let botMean = 0;
  let botCnt = 0;
  let midMean = 0;
  let midCnt = 0;

  for (let y = minY; y <= maxY; y++) {
    if (y <= topBandEnd) {
      topMean += rowSums[y];
      topCnt++;
    }
    if (y >= botBandStart) {
      botMean += rowSums[y];
      botCnt++;
    }
    if (y >= midStart && y <= midEnd) {
      midMean += rowSums[y];
      midCnt++;
    }
  }
  topMean /= Math.max(1, topCnt);
  botMean /= Math.max(1, botCnt);
  midMean /= Math.max(1, midCnt);

  const terminalRatio = (0.5 * (topMean + botMean)) / Math.max(1, midMean);
  // Serif fonts typically have strong terminal spikes + higher stroke contrast
  const serifScore = Math.max(
    0,
    Math.min(1, (terminalRatio - 0.85) * 0.9 + strokeContrast * 0.55)
  );

  // 4. Monospace uniformity across segmented glyph columns
  const glyphs = segmentGlyphColumns(alpha, width, height);
  let monoScore = 0;
  if (glyphs.length >= 3) {
    const widths = glyphs.map((g) => g.width);
    const meanW = widths.reduce((a, b) => a + b, 0) / widths.length;
    const stdW = Math.sqrt(
      widths.reduce((a, b) => a + (b - meanW) ** 2, 0) / widths.length
    );
    const cvW = stdW / Math.max(1, meanW);

    const pitches: number[] = [];
    for (let i = 1; i < glyphs.length; i++) {
      const cPrev = (glyphs[i - 1].x0 + glyphs[i - 1].x1) * 0.5;
      const cCur = (glyphs[i].x0 + glyphs[i].x1) * 0.5;
      pitches.push(cCur - cPrev);
    }
    const meanP = pitches.reduce((a, b) => a + b, 0) / pitches.length;
    const stdP = Math.sqrt(
      pitches.reduce((a, b) => a + (b - meanP) ** 2, 0) / pitches.length
    );
    const cvP = stdP / Math.max(1, meanP);

    // Very low coefficient of variation in both width and pitch => monospace
    monoScore = Math.max(0, Math.min(1, 1 - (cvW * 1.4 + cvP * 1.6)));
  }

  // 5. x-height ratio estimate
  let xHeightStart = minY;
  const peakRow = Math.max(...Array.from(rowSums));
  for (let y = minY; y <= midEnd; y++) {
    if (rowSums[y] >= peakRow * 0.55) {
      xHeightStart = y;
      break;
    }
  }
  const xHeightRatio = Math.max(0.4, Math.min(0.95, (maxY - xHeightStart + 1) / fgH));

  return {
    serifScore,
    monoScore,
    strokeContrast,
    xHeightRatio,
  };
}

export function computeChamferSimilarity(
  edgesA: Uint8Array,
  distA: Float32Array,
  edgesB: Uint8Array,
  distB: Float32Array,
  width: number,
  height: number,
  shiftX = 0
): number {
  let sumAtoB = 0;
  let countA = 0;
  let sumBtoA = 0;
  let countB = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const iA = y * width + x;
      const xB = x + shiftX;
      if (edgesA[iA] > 0) {
        const d = xB >= 0 && xB < width ? distB[y * width + xB] : 8;
        sumAtoB += Math.min(8, d);
        countA++;
      }
      if (xB >= 0 && xB < width && edgesB[y * width + xB] > 0) {
        sumBtoA += Math.min(8, distA[iA]);
        countB++;
      }
    }
  }

  if (countA === 0 || countB === 0) return 0;
  const meanDist = 0.5 * (sumAtoB / countA + sumBtoA / countB);
  return Math.exp(-meanDist / 2.2);
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

export interface PatchMetricsInput {
  targetAlpha: Uint8ClampedArray;
  targetWidth: number;
  targetHeight: number;
  candidateAlpha: Uint8ClampedArray;
  candidateWidth: number;
  candidateHeight: number;
}

/**
 * Scores a candidate font patch using shift-tolerant SSIM + Bidirectional Chamfer + ZNCC + HOG + Aspect + Density.
 */
export function scoreCandidatePatch(
  family: string,
  weight: number,
  style: "normal" | "italic",
  input: PatchMetricsInput
): FontMatchCandidate {
  const w = Math.min(input.targetWidth, input.candidateWidth);
  const h = Math.min(input.targetHeight, input.candidateHeight);

  const cropTarget = cropAlpha(input.targetAlpha, input.targetWidth, input.targetHeight, w, h);
  const cropCand = cropAlpha(input.candidateAlpha, input.candidateWidth, input.candidateHeight, w, h);

  const tFeatures = extractEdgesAndHOG(cropTarget, w, h);
  const cFeatures = extractEdgesAndHOG(cropCand, w, h);
  const tDist = computeDistanceTransform(tFeatures.edges, w, h);
  const cDist = computeDistanceTransform(cFeatures.edges, w, h);

  // Search horizontal sub-pixel kerning alignment shifts [-2..+2]
  let bestSsim = 0;
  let bestChamfer = 0;
  let bestZncc = 0;
  for (const dx of [-2, -1, 0, 1, 2]) {
    const s = computeSSIM(cropTarget, cropCand, w, h, dx);
    const ch = computeChamferSimilarity(
      tFeatures.edges,
      tDist,
      cFeatures.edges,
      cDist,
      w,
      h,
      dx
    );
    const z = computeZNCC(cropTarget, cropCand, w, h, dx);
    if (s + ch + z > bestSsim + bestChamfer + bestZncc) {
      bestSsim = s;
      bestChamfer = ch;
      bestZncc = z;
    }
  }

  const targetAspect = input.targetWidth / Math.max(1, input.targetHeight);
  const candAspect = input.candidateWidth / Math.max(1, input.candidateHeight);
  const aspectSim =
    1 - Math.min(1, Math.abs(targetAspect - candAspect) / Math.max(targetAspect, candAspect, 0.01));

  const hogSim = cosineSimilarity(tFeatures.hog, cFeatures.hog);
  const densitySim = 1 - Math.min(1, Math.abs(tFeatures.inkDensity - cFeatures.inkDensity) * 4);

  const rawScore =
    0.28 * bestSsim +
    0.28 * bestChamfer +
    0.16 * bestZncc +
    0.14 * aspectSim +
    0.07 * hogSim +
    0.07 * densitySim;

  return {
    family,
    weight,
    style,
    score: Math.round(rawScore * 1000) / 10,
    ssim: Math.round(bestSsim * 100),
    chamfer: Math.round(bestChamfer * 100),
    aspectSim: Math.round(aspectSim * 100),
    hogSim: Math.round(hogSim * 100),
    densitySim: Math.round(densitySim * 100),
  };
}

function cropAlpha(
  src: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Uint8ClampedArray {
  if (srcW === dstW && srcH === dstH) return src;
  const out = new Uint8ClampedArray(dstW * dstH);
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      out[y * dstW + x] = src[y * srcW + x];
    }
  }
  return out;
}

export class HeuristicFontMatcherProvider implements FontMatcherProvider {
  readonly name = "SSIM-Chamfer-ZNCC-Typo-v2";

  async matchPatch(
    _patchAlpha: Uint8ClampedArray,
    _patchWidth: number,
    _patchHeight: number,
    _sampleText: string
  ): Promise<FontMatchResult> {
    throw new Error("Use analyzeRegionAndMatchFont in browser.");
  }
}
