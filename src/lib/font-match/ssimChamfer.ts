import type { FontMatchCandidate, FontMatchResult, FontMatcherProvider } from "@/types/editor";

/**
 * 2-pass Chamfer Distance Transform (Manhattan/3-4 approximation) on a binary edge map.
 * Returns Float32Array of distances from each pixel to the nearest edge pixel (value > 0).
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

  // Forward pass (top-left to bottom-right)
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

  // Backward pass (bottom-right to top-left)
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
  edgeThreshold = 45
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
        // Unsigned orientation 0..PI mapped to 8 bins
        let angle = Math.atan2(gy, gx);
        if (angle < 0) angle += Math.PI;
        const bin = Math.min(7, Math.floor((angle / Math.PI) * 8));
        hog[bin] += mag;
      }
    }
  }

  // L2 normalize HOG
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
 * Returns similarity in [0, 1].
 */
export function computeSSIM(
  patchA: Uint8ClampedArray | Uint8Array,
  patchB: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): number {
  const C1 = 6.5025; // (0.01 * 255)^2
  const C2 = 58.5225; // (0.03 * 255)^2
  const win = 4;

  let ssimSum = 0;
  let winCount = 0;

  for (let wy = 0; wy + win <= height; wy += win) {
    for (let wx = 0; wx + win <= width; wx += win) {
      let meanA = 0;
      let meanB = 0;
      const n = win * win;

      for (let dy = 0; dy < win; dy++) {
        const row = (wy + dy) * width + wx;
        for (let dx = 0; dx < win; dx++) {
          meanA += patchA[row + dx];
          meanB += patchB[row + dx];
        }
      }
      meanA /= n;
      meanB /= n;

      let varA = 0;
      let varB = 0;
      let cov = 0;
      for (let dy = 0; dy < win; dy++) {
        const row = (wy + dy) * width + wx;
        for (let dx = 0; dx < win; dx++) {
          const da = patchA[row + dx] - meanA;
          const db = patchB[row + dx] - meanB;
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

export function computeChamferSimilarity(
  edgesA: Uint8Array,
  distA: Float32Array,
  edgesB: Uint8Array,
  distB: Float32Array,
  width: number,
  height: number
): number {
  const len = width * height;
  let sumAtoB = 0;
  let countA = 0;
  let sumBtoA = 0;
  let countB = 0;

  for (let i = 0; i < len; i++) {
    if (edgesA[i] > 0) {
      sumAtoB += distB[i];
      countA++;
    }
    if (edgesB[i] > 0) {
      sumBtoA += distA[i];
      countB++;
    }
  }

  if (countA === 0 || countB === 0) return 0;
  const meanDist = 0.5 * (sumAtoB / countA + sumBtoA / countB);
  // Exponential decay: 0px -> 1.0, 2px -> ~0.55, 5px -> ~0.22
  return Math.exp(-meanDist * 0.3);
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
 * Computes weighted font match score:
 * 34% SSIM + 34% Bidirectional Chamfer + 16% Aspect Ratio + 8% HOG + 8% Ink Density
 */
export function scoreCandidatePatch(
  family: string,
  weight: number,
  style: "normal" | "italic",
  input: PatchMetricsInput
): FontMatchCandidate {
  const w = Math.min(input.targetWidth, input.candidateWidth);
  const h = Math.min(input.targetHeight, input.candidateHeight);

  // Center-crop / align to common (w, h) without stretching aspect ratio
  const cropTarget = cropAlpha(input.targetAlpha, input.targetWidth, input.targetHeight, w, h);
  const cropCand = cropAlpha(input.candidateAlpha, input.candidateWidth, input.candidateHeight, w, h);

  const ssim = computeSSIM(cropTarget, cropCand, w, h);

  const tFeatures = extractEdgesAndHOG(cropTarget, w, h);
  const cFeatures = extractEdgesAndHOG(cropCand, w, h);
  const tDist = computeDistanceTransform(tFeatures.edges, w, h);
  const cDist = computeDistanceTransform(cFeatures.edges, w, h);

  const chamfer = computeChamferSimilarity(
    tFeatures.edges,
    tDist,
    cFeatures.edges,
    cDist,
    w,
    h
  );

  const targetAspect = input.targetWidth / Math.max(1, input.targetHeight);
  const candAspect = input.candidateWidth / Math.max(1, input.candidateHeight);
  const aspectSim =
    1 - Math.min(1, Math.abs(targetAspect - candAspect) / Math.max(targetAspect, candAspect, 0.01));

  const hogSim = cosineSimilarity(tFeatures.hog, cFeatures.hog);
  const densitySim = 1 - Math.min(1, Math.abs(tFeatures.inkDensity - cFeatures.inkDensity) * 4);

  const rawScore =
    0.34 * ssim +
    0.34 * chamfer +
    0.16 * aspectSim +
    0.08 * hogSim +
    0.08 * densitySim;

  return {
    family,
    weight,
    style,
    score: Math.round(rawScore * 1000) / 10,
    ssim: Math.round(ssim * 100),
    chamfer: Math.round(chamfer * 100),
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

/**
 * Pluggable FontMatcherProvider interface implementation.
 * Can be swapped for an ONNX Runtime Web neural classifier (e.g. mixfont/lens)
 * without refactoring the UI.
 */
export class HeuristicFontMatcherProvider implements FontMatcherProvider {
  readonly name = "SSIM-Chamfer-HOG-v1";

  async matchPatch(
    _patchAlpha: Uint8ClampedArray,
    _patchWidth: number,
    _patchHeight: number,
    _sampleText: string
  ): Promise<FontMatchResult> {
    throw new Error("Use worker-backed matchFontInWorker or canvas renderer in browser.");
  }
}
