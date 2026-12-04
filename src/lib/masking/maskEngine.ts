import { inpaintRegion } from "@/lib/inpaint/inpaintEngine";
import { sanitizeFontName, sanitizeHexColor } from "@/lib/security/sanitize";
import type { MaskRegion } from "@/lib/masking/sensitiveDetector";

/**
 * Renders a MaskRegion directly onto a 2D canvas context.
 * Supports: solid, blur, pixelate, crosshatch, pseudonym, and whiteout.
 */
export function renderMaskOnCanvas(
  ctx: CanvasRenderingContext2D,
  mask: MaskRegion
): void {
  const cw = ctx.canvas.width;
  const ch = ctx.canvas.height;
  const x = Math.max(0, Math.round(mask.box.x));
  const y = Math.max(0, Math.round(mask.box.y));
  const w = Math.max(4, Math.min(cw - x, Math.round(mask.box.w)));
  const h = Math.max(4, Math.min(ch - y, Math.round(mask.box.h)));
  if (w <= 0 || h <= 0) return;

  const r = Math.min(mask.radius || 0, w / 2, h / 2);
  const safeColor = sanitizeHexColor(mask.color, "#18181B");

  if (mask.style === "whiteout") {
    inpaintRegion(ctx, { x, y, w, h }, "harmonic", 0);
    return;
  }

  if (mask.style === "pseudonym") {
    inpaintRegion(ctx, { x, y, w, h }, "harmonic", 0);
    ctx.save();
    const safeFamily = sanitizeFontName(mask.fontFamily, "Inter");
    const safeTextCol = sanitizeHexColor(mask.textColor, "#18181B");
    const txt = mask.replacementText || "••••••••";

    // Auto-fit font size so masked text never overflows the masked span box
    let fontSize = Math.max(8, mask.fontSizePx || Math.round(h * 0.8));
    ctx.font = `${mask.fontWeight || 600} ${fontSize}px "${safeFamily}", sans-serif`;
    const measured = ctx.measureText(txt).width;
    if (measured > w && measured > 0) {
      fontSize = Math.max(7, Math.floor((fontSize * (w / measured)) * 0.96));
    }
    ctx.font = `${mask.fontWeight || 600} ${fontSize}px "${safeFamily}", sans-serif`;
    ctx.fillStyle = safeTextCol;
    ctx.textBaseline = "middle";
    ctx.fillText(txt, x + 1, y + h / 2);
    ctx.restore();
    return;
  }

  if (mask.style === "pixelate") {
    const blockSize = Math.max(4, Math.min(28, Math.round(mask.intensity || 10)));
    const img = ctx.getImageData(x, y, w, h);
    const data = img.data;

    for (let by = 0; by < h; by += blockSize) {
      for (let bx = 0; bx < w; bx += blockSize) {
        const bw = Math.min(blockSize, w - bx);
        const bh = Math.min(blockSize, h - by);
        let sumR = 0,
          sumG = 0,
          sumB = 0,
          cnt = 0;
        for (let py = by; py < by + bh; py++) {
          for (let px = bx; px < bx + bw; px++) {
            const i = (py * w + px) * 4;
            sumR += data[i];
            sumG += data[i + 1];
            sumB += data[i + 2];
            cnt++;
          }
        }
        const avgR = Math.round(sumR / Math.max(1, cnt));
        const avgG = Math.round(sumG / Math.max(1, cnt));
        const avgB = Math.round(sumB / Math.max(1, cnt));
        for (let py = by; py < by + bh; py++) {
          for (let px = bx; px < bx + bw; px++) {
            const i = (py * w + px) * 4;
            data[i] = avgR;
            data[i + 1] = avgG;
            data[i + 2] = avgB;
            data[i + 3] = 255;
          }
        }
      }
    }
    ctx.putImageData(img, x, y);
    return;
  }

  if (mask.style === "blur") {
    const blurRadius = Math.max(3, Math.min(28, mask.intensity || 10));
    const snap = document.createElement("canvas");
    snap.width = w;
    snap.height = h;
    const sctx = snap.getContext("2d");
    if (sctx) {
      sctx.drawImage(ctx.canvas, x, y, w, h, 0, 0, w, h);
      ctx.save();
      drawRoundedRectPath(ctx, x, y, w, h, r);
      ctx.clip();
      ctx.filter = `blur(${blurRadius}px)`;
      // Draw slightly expanded to avoid translucent edge bleed
      ctx.drawImage(snap, 0, 0, w, h, x - 4, y - 4, w + 8, h + 8);
      ctx.restore();
    }
    return;
  }

  if (mask.style === "crosshatch") {
    ctx.save();
    drawRoundedRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = "#F4F4F5";
    ctx.fill();
    ctx.clip();

    ctx.strokeStyle = safeColor;
    ctx.lineWidth = 2;
    const step = 7;
    for (let d = -h; d < w + h; d += step) {
      ctx.beginPath();
      ctx.moveTo(x + d, y);
      ctx.lineTo(x + d - h, y + h);
      ctx.stroke();
    }
    ctx.strokeStyle = safeColor;
    ctx.lineWidth = 1.5;
    drawRoundedRectPath(ctx, x, y, w, h, r);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Default: "solid" redaction bar
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = safeColor;
  ctx.fill();

  if (mask.label && w >= 48 && h >= 14) {
    ctx.fillStyle = "#FFFFFF";
    const lblSize = Math.max(7, Math.min(11, Math.round(h * 0.48)));
    ctx.font = `600 ${lblSize}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(mask.label.slice(0, 18), x + w / 2, y + h / 2);
  }
  ctx.restore();
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  if (r <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
