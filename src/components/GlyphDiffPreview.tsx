"use client";

import React, { useEffect, useRef } from "react";

interface GlyphDiffPreviewProps {
  targetPatch?: { width: number; height: number; alpha: Uint8ClampedArray };
  matchedPatch?: { width: number; height: number; alpha: Uint8ClampedArray };
  bestFamily?: string;
  bestScore?: number;
}

/**
 * Renders Cyan (Original) + Magenta (Matched) = White (Exact Overlap) on a dark ink surface.
 */
export function GlyphDiffPreview({
  targetPatch,
  matchedPatch,
  bestFamily,
  bestScore,
}: GlyphDiffPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !targetPatch || !matchedPatch) return;

    const w = Math.max(targetPatch.width, matchedPatch.width);
    const h = Math.max(targetPatch.height, matchedPatch.height);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const img = ctx.createImageData(w, h);
    const d = img.data;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const tA =
          x < targetPatch.width && y < targetPatch.height
            ? targetPatch.alpha[y * targetPatch.width + x]
            : 0;
        const mA =
          x < matchedPatch.width && y < matchedPatch.height
            ? matchedPatch.alpha[y * matchedPatch.width + x]
            : 0;

        // Dark charcoal base (#18181B), Cyan (0, 255, 255) for original, Magenta (255, 0, 255) for match
        // Overlap -> Cyan + Magenta = White (255, 255, 255)
        const r = Math.min(255, 24 + mA);
        const g = Math.min(255, 24 + tA);
        const b = Math.min(255, 27 + Math.max(tA, mA));

        d[idx] = r;
        d[idx + 1] = g;
        d[idx + 2] = b;
        d[idx + 3] = 255;
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [targetPatch, matchedPatch]);

  if (!targetPatch || !matchedPatch) {
    return (
      <div className="rounded-md border border-[#E4E4E7] bg-[#F8F8F7] px-3 py-2.5 text-[11px] text-[#71717A]">
        Run <span className="font-medium text-[#18181B]">Match Font</span> to inspect Cyan/Magenta glyph alignment.
      </div>
    );
  }

  return (
    <div className="rounded-md border border-[#E4E4E7] bg-[#18181B] p-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[11px]">
        <span className="font-medium text-zinc-200 truncate">
          {bestFamily ?? "Matched"}
        </span>
        <span className="font-mono-tabular text-zinc-300">
          {bestScore !== undefined ? `${bestScore.toFixed(1)}%` : "—"}
        </span>
      </div>
      <div className="flex items-center justify-center overflow-hidden rounded bg-[#18181B] py-1">
        <canvas
          ref={canvasRef}
          className="max-h-10 max-w-full object-contain"
          aria-label="Glyph overlap diff preview"
        />
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[10px] text-zinc-400">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-cyan-400" /> Original
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" /> Matched
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-white" /> Overlap
        </span>
      </div>
    </div>
  );
}
