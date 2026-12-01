import type { BoundingBox, GranularityMode, TextBoxItem } from "@/types/editor";

/**
 * Local CV fallback detector using Sobel edge-density + adaptive horizontal dilation.
 * Works 100% offline with zero WASM dependencies.
 */
export function detectTextRegionsLocalCv(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  pageIndex: number,
  granularity: GranularityMode
): TextBoxItem[] {
  // Downsample if very large for fast CV pass
  const scale = width > 1000 ? 1000 / width : 1;
  const sw = Math.max(1, Math.round(width * scale));
  const sh = Math.max(1, Math.round(height * scale));

  const gray = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const sy = Math.min(height - 1, Math.floor(y / scale));
    for (let x = 0; x < sw; x++) {
      const sx = Math.min(width - 1, Math.floor(x / scale));
      const idx = (sy * width + sx) * 4;
      gray[y * sw + x] = Math.round(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
    }
  }

  // Sobel edge map
  const edges = new Uint8Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    for (let x = 1; x < sw - 1; x++) {
      const i = y * sw + x;
      const gx =
        -gray[i - sw - 1] +
        gray[i - sw + 1] -
        2 * gray[i - 1] +
        2 * gray[i + 1] -
        gray[i + sw - 1] +
        gray[i + sw + 1];
      const gy =
        -gray[i - sw - 1] -
        2 * gray[i - sw] -
        gray[i - sw + 1] +
        gray[i + sw - 1] +
        2 * gray[i + sw] +
        gray[i + sw + 1];
      if (Math.abs(gx) + Math.abs(gy) > 110) {
        edges[i] = 1;
      }
    }
  }

  // Adaptive horizontal dilation: wider for Lines, tighter for Words
  const dilateX = granularity === "lines" ? 11 : 4;
  const dilateY = 2;
  const dilated = new Uint8Array(sw * sh);

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      if (edges[y * sw + x] === 0) continue;
      const y0 = Math.max(0, y - dilateY);
      const y1 = Math.min(sh - 1, y + dilateY);
      const x0 = Math.max(0, x - dilateX);
      const x1 = Math.min(sw - 1, x + dilateX);
      for (let yy = y0; yy <= y1; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          dilated[yy * sw + xx] = 1;
        }
      }
    }
  }

  // Connected components via BFS
  const visited = new Uint8Array(sw * sh);
  const boxes: BoundingBox[] = [];
  const queue = new Int32Array(sw * sh);

  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < sw; x++) {
      const start = y * sw + x;
      if (dilated[start] === 0 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x,
        maxX = x,
        minY = y,
        maxY = y;
      let edgeCount = 0;

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % sw;
        const cy = (cur - cx) / sw;
        if (edges[cur]) edgeCount++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const neighbors = [cur - 1, cur + 1, cur - sw, cur + sw];
        for (const nb of neighbors) {
          if (nb >= 0 && nb < sw * sh && dilated[nb] === 1 && visited[nb] === 0) {
            const nx = nb % sw;
            if (Math.abs(nx - cx) <= 1) {
              visited[nb] = 1;
              queue[tail++] = nb;
            }
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const density = edgeCount / Math.max(1, bw * bh);
      // Filter out tiny noise or huge full-page borders
      if (bw >= 14 && bh >= 8 && bh <= sh * 0.25 && bw <= sw * 0.92 && density > 0.04) {
        boxes.push({
          x: Math.round(minX / scale),
          y: Math.round(minY / scale),
          w: Math.round(bw / scale),
          h: Math.round(bh / scale),
        });
      }
    }
  }

  boxes.sort((a, b) => a.y - b.y || a.x - b.x);

  return boxes.map((box, idx) => ({
    id: `cv-p${pageIndex}-${granularity}-${idx}`,
    pageIndex,
    source: "ocr-cv",
    originalText: `Text ${idx + 1}`,
    text: `Text ${idx + 1}`,
    originalBox: { ...box },
    box: { ...box },
    confidence: 65,
    font: {
      family: "Inter",
      weight: 600,
      style: "normal",
      sizePx: Math.max(11, Math.round(box.h * 0.82)),
      letterSpacingPx: 0,
      lineHeight: 1.15,
      color: "#18181B",
      align: "left",
    },
    eraseMode: "harmonic",
    effects: {
      opacity: 1,
      softness: 0.2,
      grain: 3,
      shadow: false,
      outline: false,
      outlineColor: "#FFFFFF",
    },
    isEdited: false,
    isDeleted: false,
  }));
}
