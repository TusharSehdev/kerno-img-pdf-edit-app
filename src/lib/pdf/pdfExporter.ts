import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { fetchFontBytesForPdf } from "@/lib/font-match/customFonts";
import { sanitizeHexColor } from "@/lib/security/sanitize";
import type { MaskRegion } from "@/lib/masking/sensitiveDetector";
import type { PdfPageRender, TextBoxItem } from "@/types/editor";

function hexToRgb(hex: string) {
  const clean = sanitizeHexColor(hex, "#18181B").slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

/**
 * Exports a vector PDF using pdf-lib + @pdf-lib/fontkit.
 * Embeds matched open-source TTF/WOFF fonts so Unicode characters and metrics are preserved.
 */
export async function exportVectorPdf(
  originalPdfBytes: Uint8Array | null,
  pages: PdfPageRender[],
  boxesByPage: Record<number, TextBoxItem[]>,
  renderedPageCanvases?: Record<number, HTMLCanvasElement>,
  masksByPage?: Record<number, MaskRegion[]>
): Promise<Uint8Array> {
  const doc = originalPdfBytes
    ? await PDFDocument.load(originalPdfBytes)
    : await PDFDocument.create();

  doc.registerFontkit(fontkit);
  const fontCache = new Map<string, PDFFont>();

  const getEmbeddedFont = async (
    family: string,
    weight: number,
    style: "normal" | "italic"
  ): Promise<PDFFont> => {
    const key = `${family}::${weight}::${style}`;
    const existing = fontCache.get(key);
    if (existing) return existing;

    // Attempt true custom/metric-compatible font embedding via @pdf-lib/fontkit
    const bytes = await fetchFontBytesForPdf(family, weight >= 600 ? 700 : 400, style);
    if (bytes) {
      try {
        const embedded = await doc.embedFont(bytes, { subset: true });
        fontCache.set(key, embedded);
        return embedded;
      } catch {
        // Fall through to StandardFonts if font format is unsupported by fontkit
      }
    }

    // StandardFonts fallback
    const lower = family.toLowerCase();
    let std = StandardFonts.Helvetica;
    if (lower.includes("tinos") || lower.includes("times") || lower.includes("merriweather") || lower.includes("serif") || lower.includes("caladea")) {
      std = weight >= 600 ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
    } else if (lower.includes("cousine") || lower.includes("courier") || lower.includes("mono")) {
      std = weight >= 600 ? StandardFonts.CourierBold : StandardFonts.Courier;
    } else if (weight >= 600) {
      std = style === "italic" ? StandardFonts.HelveticaBoldOblique : StandardFonts.HelveticaBold;
    } else if (style === "italic") {
      std = StandardFonts.HelveticaOblique;
    }

    const fallbackFont = await doc.embedFont(std);
    fontCache.set(key, fallbackFont);
    return fallbackFont;
  };

  // If source was an image (no originalPdfBytes), embed the rendered canvas as a PDF page
  if (!originalPdfBytes) {
    for (const pageMeta of pages) {
      const pdfPage = doc.addPage([pageMeta.width, pageMeta.height]);
      const canvas = renderedPageCanvases?.[pageMeta.pageIndex];
      const dataUrl = canvas ? canvas.toDataURL("image/png") : pageMeta.imageDataUrl;
      const base64 = dataUrl.split(",")[1];
      const pngBytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const pngImage = await doc.embedPng(pngBytes);
      pdfPage.drawImage(pngImage, {
        x: 0,
        y: 0,
        width: pageMeta.width,
        height: pageMeta.height,
      });
    }
    return doc.save();
  }

  // Native PDF vector modification (or irreversible flattened rasterization for redacted pages)
  const pdfPages = doc.getPages();
  for (const pageMeta of pages) {
    const pdfPage = pdfPages[pageMeta.pageIndex];
    if (!pdfPage) continue;

    const masks = masksByPage?.[pageMeta.pageIndex] ?? [];
    const canvas = renderedPageCanvases?.[pageMeta.pageIndex];

    // Security: if this page has active masks, replace its page content with the flattened
    // masked canvas so underlying IP/PII text streams cannot be extracted from the exported PDF.
    if (masks.length > 0 && canvas) {
      const { width: ptW, height: ptH } = pdfPage.getSize();
      const dataUrl = canvas.toDataURL("image/png");
      const base64 = dataUrl.split(",")[1];
      const pngBytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const pngImage = await doc.embedPng(pngBytes);

      const newPage = doc.insertPage(pageMeta.pageIndex, [ptW, ptH]);
      newPage.drawImage(pngImage, { x: 0, y: 0, width: ptW, height: ptH });
      doc.removePage(pageMeta.pageIndex + 1);
      continue;
    }

    const { height: ptHeight } = pdfPage.getSize();
    const scale = pageMeta.renderScale || 1;
    const boxes = boxesByPage[pageMeta.pageIndex] ?? [];

    for (const box of boxes) {
      if (!box.isEdited && !box.isDeleted) continue;

      // Cover original box in PDF point coordinates
      const origX = box.originalBox.x / scale;
      const origW = box.originalBox.w / scale;
      const origH = box.originalBox.h / scale;
      const origY = ptHeight - box.originalBox.y / scale - origH;

      pdfPage.drawRectangle({
        x: Math.max(0, origX - 1.5),
        y: Math.max(0, origY - 1.5),
        width: origW + 3,
        height: origH + 3,
        color: rgb(1, 1, 1),
      });

      if (box.isDeleted || !box.text.trim()) continue;

      const font = await getEmbeddedFont(box.font.family, box.font.weight, box.font.style);
      const ptSize = box.font.sizePx / scale;
      const newX = box.box.x / scale;
      const newH = box.box.h / scale;
      const baselineY = ptHeight - box.box.y / scale - newH * 0.82;

      const outText = box.font.uppercase ? box.text.toUpperCase() : box.text;
      pdfPage.drawText(outText, {
        x: newX,
        y: baselineY,
        size: ptSize,
        font,
        color: hexToRgb(box.font.color),
        opacity: box.effects.opacity,
      });
    }
  }

  return doc.save();
}
