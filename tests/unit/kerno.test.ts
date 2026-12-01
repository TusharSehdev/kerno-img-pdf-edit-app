import { describe, expect, it } from "vitest";
import { mapPdfFontToWebFont } from "@/lib/pdf/pdfFontMapper";
import {
  computeDistanceTransform,
  computeSSIM,
  computeZNCC,
  extractEdgesAndHOG,
  extractTypographicProfile,
  scoreCandidatePatch,
  segmentGlyphColumns,
} from "@/lib/font-match/ssimChamfer";
import { boxIoU } from "@/lib/ocr/tesseractEngine";
import { sanitizeFontName, sanitizeHexColor } from "@/lib/security/sanitize";
import { calibrateFontSizeFromDimensions } from "@/lib/font-match/regionAnalyzer";

describe("mapPdfFontToWebFont", () => {
  it("strips 6-char subset prefixes and maps metric-compatible office fonts", () => {
    const arial = mapPdfFontToWebFont("ABCDEF+Arial-BoldItalic");
    expect(arial.strippedName).toBe("Arial-BoldItalic");
    expect(arial.family).toBe("Arimo");
    expect(arial.weight).toBe(700);
    expect(arial.style).toBe("italic");

    expect(mapPdfFontToWebFont("XYZABC+Calibri").family).toBe("Carlito");
    expect(mapPdfFontToWebFont("Cambria-Bold").family).toBe("Caladea");
    expect(mapPdfFontToWebFont("TimesNewRomanPSMT").family).toBe("Tinos");
    expect(mapPdfFontToWebFont("CourierNewPS-BoldMT").family).toBe("Cousine");
    expect(mapPdfFontToWebFont("TrebuchetMS").family).toBe("Fira Sans");
    expect(mapPdfFontToWebFont("Georgia-Italic").family).toBe("Merriweather");
    expect(mapPdfFontToWebFont("SegoeUI").family).toBe("Open Sans");
  });
});

describe("computeDistanceTransform", () => {
  it("computes exact 2-pass Chamfer distances to nearest edge pixel", () => {
    const w = 5;
    const h = 5;
    const edges = new Uint8Array(w * h);
    edges[2 * w + 2] = 1; // center pixel

    const dist = computeDistanceTransform(edges, w, h);
    expect(dist[2 * w + 2]).toBe(0);
    expect(dist[2 * w + 1]).toBeCloseTo(1, 3);
    expect(dist[1 * w + 1]).toBeCloseTo(1.414, 2);
    expect(dist[0]).toBeCloseTo(2.828, 2);
  });
});

describe("extractEdgesAndHOG", () => {
  it("extracts Sobel edges and L2-normalized 8-bin HOG", () => {
    const w = 12;
    const h = 12;
    const patch = new Uint8ClampedArray(w * h);
    // Vertical step edge at x >= 6
    for (let y = 0; y < h; y++) {
      for (let x = 6; x < w; x++) {
        patch[y * w + x] = 255;
      }
    }

    const { edges, hog, inkDensity } = extractEdgesAndHOG(patch, w, h);
    expect(inkDensity).toBeCloseTo(0.5, 2);
    expect(edges[5 * w + 5]).toBe(1);
    const norm = Math.sqrt(hog.reduce((acc, v) => acc + v * v, 0));
    expect(norm).toBeCloseTo(1, 3);
  });
});

describe("computeSSIM", () => {
  it("returns 1.0 for identical patches and lower score for inverted patches", () => {
    const w = 8;
    const h = 8;
    const a = new Uint8ClampedArray(w * h);
    const b = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) {
      a[i] = i % 2 === 0 ? 220 : 30;
      b[i] = 255 - a[i];
    }

    expect(computeSSIM(a, a, w, h)).toBeCloseTo(1, 4);
    expect(computeSSIM(a, b, w, h)).toBeLessThan(0.2);
  });
});

describe("ZNCC, glyph segmentation, and typographic profiler", () => {
  it("computes ZNCC = 1.0 for identical patches and < 0.2 for inverted", () => {
    const w = 10;
    const h = 10;
    const a = new Uint8ClampedArray(w * h);
    const b = new Uint8ClampedArray(w * h);
    for (let i = 0; i < w * h; i++) {
      a[i] = i % 3 === 0 ? 240 : 20;
      b[i] = 255 - a[i];
    }
    expect(computeZNCC(a, a, w, h)).toBeCloseTo(1, 4);
    expect(computeZNCC(a, b, w, h)).toBeLessThan(0.2);
  });

  it("segments discrete glyph columns and detects monospace pitch uniformity", () => {
    const w = 40;
    const h = 20;
    const patch = new Uint8ClampedArray(w * h);
    // Draw 3 uniform 6px-wide glyphs spaced every 12px
    for (const startX of [2, 14, 26]) {
      for (let y = 3; y < 17; y++) {
        for (let x = startX; x < startX + 6; x++) {
          patch[y * w + x] = 255;
        }
      }
    }
    const glyphs = segmentGlyphColumns(patch, w, h);
    expect(glyphs.length).toBe(3);
    expect(glyphs.map((g) => g.width)).toEqual([6, 6, 6]);

    const profile = extractTypographicProfile(patch, w, h);
    expect(profile.monoScore).toBeGreaterThan(0.75);
  });

  it("distinguishes serif-like terminal flanges from uniform sans stems", () => {
    const w = 24;
    const h = 24;
    const serifPatch = new Uint8ClampedArray(w * h);
    const sansPatch = new Uint8ClampedArray(w * h);

    // Sans vertical stem (uniform 4px width from y=2..21)
    for (let y = 2; y <= 21; y++) {
      for (let x = 10; x <= 13; x++) {
        sansPatch[y * w + x] = 255;
        serifPatch[y * w + x] = 255;
      }
    }
    // Add wide horizontal serif feet at top (y=2..4) and bottom (y=19..21)
    for (const y of [2, 3, 20, 21]) {
      for (let x = 5; x <= 18; x++) {
        serifPatch[y * w + x] = 255;
      }
    }

    const sansProf = extractTypographicProfile(sansPatch, w, h);
    const serifProf = extractTypographicProfile(serifPatch, w, h);
    expect(serifProf.serifScore).toBeGreaterThan(sansProf.serifScore);

    // Score identical vs mismatched
    const identical = scoreCandidatePatch("SerifTest", 400, "normal", {
      targetAlpha: serifPatch,
      targetWidth: w,
      targetHeight: h,
      candidateAlpha: serifPatch,
      candidateWidth: w,
      candidateHeight: h,
    });
    const mismatched = scoreCandidatePatch("SansTest", 400, "normal", {
      targetAlpha: serifPatch,
      targetWidth: w,
      targetHeight: h,
      candidateAlpha: sansPatch,
      candidateWidth: w,
      candidateHeight: h,
    });
    expect(identical.score).toBeGreaterThan(mismatched.score + 15);
  });
});

describe("boxIoU", () => {
  it("computes intersection-over-union accurately", () => {
    const a = { x: 0, y: 0, w: 100, h: 50 };
    const b = { x: 50, y: 0, w: 100, h: 50 };
    // intersection = 50*50 = 2500, union = 5000+5000-2500 = 7500 -> 1/3
    expect(boxIoU(a, b)).toBeCloseTo(1 / 3, 4);
    expect(boxIoU(a, { x: 200, y: 200, w: 20, h: 20 })).toBe(0);
  });
});

describe("security sanitizers", () => {
  it("sanitizes font names against CSS injection", () => {
    expect(sanitizeFontName("Inter")).toBe("Inter");
    expect(sanitizeFontName('Arial"; background:url(evil)')).toBe("Arial backgroundurlevil");
    expect(sanitizeFontName("   ")).toBe("Inter");
  });

  it("sanitizes hex colors and expands 3-digit hex", () => {
    expect(sanitizeHexColor("#2563eb")).toBe("#2563EB");
    expect(sanitizeHexColor("#abc")).toBe("#AABBCC");
    expect(sanitizeHexColor("javascript:alert(1)")).toBe("#18181B");
  });
});

describe("calibrateFontSizeFromDimensions", () => {
  it("scales reference font size proportionally to exact foreground pixel height", () => {
    // Reference 64px renders at 48px cap height; target text is 36px tall -> exact size is 48px
    expect(calibrateFontSizeFromDimensions(36, 120, 64, 48, 160)).toBe(48);
    // Rounds cleanly to nearest 0.5px
    expect(calibrateFontSizeFromDimensions(25, 80, 64, 48, 150)).toBe(33.5);
  });
});
