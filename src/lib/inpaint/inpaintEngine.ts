import type { BoundingBox, EraseMode } from "@/types/editor";

/**
 * Estimates background film grain standard deviation from the 2px perimeter ring around a box.
 */
export function estimateBackgroundGrain(
  imgData: ImageData,
  box: BoundingBox
): number {
  const { width, height, data } = imgData;
  const x0 = Math.max(0, Math.floor(box.x) - 3);
  const y0 = Math.max(0, Math.floor(box.y) - 3);
  const x1 = Math.min(width - 1, Math.ceil(box.x + box.w) + 3);
  const y1 = Math.min(height - 1, Math.ceil(box.y + box.h) + 3);

  const lums: number[] = [];
  for (let x = x0; x <= x1; x++) {
    for (const y of [y0, y1]) {
      const i = (y * width + x) * 4;
      lums.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }
  }
  if (lums.length < 4) return 0;
  const mean = lums.reduce((a, b) => a + b, 0) / lums.length;
  const variance = lums.reduce((a, b) => a + (b - mean) ** 2, 0) / lums.length;
  return Math.min(18, Math.round(Math.sqrt(variance) * 0.6));
}

/**
 * Mask-aware background inpainting over `box` directly on `ctx`.
 * Modes:
 * - "harmonic": Multi-pass Laplace harmonic diffusion with 2px dilated stroke mask
 * - "gradient": Smart 4-Edge bilinear gradient interpolation
 * - "patch": Mirrored texture patch from surrounding background ring
 * - "solid": Clean solid paper fill sampled from perimeter median
 */
export function inpaintRegion(
  ctx: CanvasRenderingContext2D,
  box: BoundingBox,
  mode: EraseMode,
  grainAmount = 0
): void {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const pad = 4;
  const rx = Math.max(0, Math.floor(box.x) - pad);
  const ry = Math.max(0, Math.floor(box.y) - pad);
  const rw = Math.min(cw - rx, Math.ceil(box.w) + pad * 2);
  const rh = Math.min(ch - ry, Math.ceil(box.h) + pad * 2);
  if (rw <= 2 || rh <= 2) return;

  const region = ctx.getImageData(rx, ry, rw, rh);
  const data = region.data;

  // Sample perimeter median color for solid fallback & mask reference
  const borderR: number[] = [];
  const borderG: number[] = [];
  const borderB: number[] = [];
  for (let x = 0; x < rw; x++) {
    for (const y of [0, rh - 1]) {
      const idx = (y * rw + x) * 4;
      borderR.push(data[idx]);
      borderG.push(data[idx + 1]);
      borderB.push(data[idx + 2]);
    }
  }
  for (let y = 1; y < rh - 1; y++) {
    for (const x of [0, rw - 1]) {
      const idx = (y * rw + x) * 4;
      borderR.push(data[idx]);
      borderG.push(data[idx + 1]);
      borderB.push(data[idx + 2]);
    }
  }

  const medR = median(borderR);
  const medG = median(borderG);
  const medB = median(borderB);

  if (mode === "solid") {
    for (let y = 2; y < rh - 2; y++) {
      for (let x = 2; x < rw - 2; x++) {
        const idx = (y * rw + x) * 4;
        data[idx] = medR;
        data[idx + 1] = medG;
        data[idx + 2] = medB;
      }
    }
    applyGrain(data, rw, rh, grainAmount);
    ctx.putImageData(region, rx, ry);
    return;
  }

  if (mode === "gradient") {
    for (let y = 1; y < rh - 1; y++) {
      const ty = y / (rh - 1);
      const leftIdx = (y * rw) * 4;
      const rightIdx = (y * rw + (rw - 1)) * 4;
      for (let x = 1; x < rw - 1; x++) {
        const tx = x / (rw - 1);
        const topIdx = x * 4;
        const botIdx = ((rh - 1) * rw + x) * 4;

        const r =
          0.5 * (data[leftIdx] * (1 - tx) + data[rightIdx] * tx) +
          0.5 * (data[topIdx] * (1 - ty) + data[botIdx] * ty);
        const g =
          0.5 * (data[leftIdx + 1] * (1 - tx) + data[rightIdx + 1] * tx) +
          0.5 * (data[topIdx + 1] * (1 - ty) + data[botIdx + 1] * ty);
        const b =
          0.5 * (data[leftIdx + 2] * (1 - tx) + data[rightIdx + 2] * tx) +
          0.5 * (data[topIdx + 2] * (1 - ty) + data[botIdx + 2] * ty);

        const idx = (y * rw + x) * 4;
        data[idx] = Math.round(r);
        data[idx + 1] = Math.round(g);
        data[idx + 2] = Math.round(b);
      }
    }
    applyGrain(data, rw, rh, grainAmount);
    ctx.putImageData(region, rx, ry);
    return;
  }

  if (mode === "patch") {
    // Mirror top/bottom strip texture into interior
    for (let y = 2; y < rh - 2; y++) {
      const srcY = y < rh / 2 ? 1 : rh - 2;
      for (let x = 2; x < rw - 2; x++) {
        const dstIdx = (y * rw + x) * 4;
        const srcIdx = (srcY * rw + x) * 4;
        data[dstIdx] = data[srcIdx];
        data[dstIdx + 1] = data[srcIdx + 1];
        data[dstIdx + 2] = data[srcIdx + 2];
      }
    }
    applyGrain(data, rw, rh, grainAmount);
    ctx.putImageData(region, rx, ry);
    return;
  }

  // "harmonic": Mask-aware multi-pass Laplace diffusion with 2px dilated stroke mask
  const mask = new Uint8Array(rw * rh);
  for (let y = 2; y < rh - 2; y++) {
    for (let x = 2; x < rw - 2; x++) {
      const idx = (y * rw + x) * 4;
      const diff =
        Math.abs(data[idx] - medR) +
        Math.abs(data[idx + 1] - medG) +
        Math.abs(data[idx + 2] - medB);
      if (diff > 32) {
        // Dilate 2px around detected text strokes to remove anti-aliased halos
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const ny = Math.max(1, Math.min(rh - 2, y + dy));
            const nx = Math.max(1, Math.min(rw - 2, x + dx));
            mask[ny * rw + nx] = 1;
          }
        }
      }
    }
  }

  // Initialize masked pixels with perimeter median so convergence is fast
  const bufR = new Float32Array(rw * rh);
  const bufG = new Float32Array(rw * rh);
  const bufB = new Float32Array(rw * rh);
  for (let i = 0; i < rw * rh; i++) {
    if (mask[i]) {
      bufR[i] = medR;
      bufG[i] = medG;
      bufB[i] = medB;
    } else {
      bufR[i] = data[i * 4];
      bufG[i] = data[i * 4 + 1];
      bufB[i] = data[i * 4 + 2];
    }
  }

  // 18 Gauss-Seidel harmonic diffusion passes
  for (let iter = 0; iter < 18; iter++) {
    for (let y = 1; y < rh - 1; y++) {
      for (let x = 1; x < rw - 1; x++) {
        const i = y * rw + x;
        if (!mask[i]) continue;
        bufR[i] = 0.25 * (bufR[i - 1] + bufR[i + 1] + bufR[i - rw] + bufR[i + rw]);
        bufG[i] = 0.25 * (bufG[i - 1] + bufG[i + 1] + bufG[i - rw] + bufG[i + rw]);
        bufB[i] = 0.25 * (bufB[i - 1] + bufB[i + 1] + bufB[i - rw] + bufB[i + rw]);
      }
    }
  }

  for (let i = 0; i < rw * rh; i++) {
    if (mask[i]) {
      data[i * 4] = Math.round(bufR[i]);
      data[i * 4 + 1] = Math.round(bufG[i]);
      data[i * 4 + 2] = Math.round(bufB[i]);
    }
  }

  applyGrain(data, rw, rh, grainAmount);
  ctx.putImageData(region, rx, ry);
}

function applyGrain(data: Uint8ClampedArray, rw: number, rh: number, grain: number): void {
  if (grain <= 0) return;
  for (let y = 2; y < rh - 2; y++) {
    for (let x = 2; x < rw - 2; x++) {
      const idx = (y * rw + x) * 4;
      const noise = (Math.random() - 0.5) * 2 * grain;
      data[idx] = Math.max(0, Math.min(255, Math.round(data[idx] + noise)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(data[idx + 1] + noise)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(data[idx + 2] + noise)));
    }
  }
}

function median(arr: number[]): number {
  if (arr.length === 0) return 255;
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
