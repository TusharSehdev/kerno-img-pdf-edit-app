import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

/**
 * Generates a built-in Invoice PDF in browser RAM via pdf-lib.
 */
export async function generateSampleInvoicePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4 in points
  const { height } = page.getSize();

  const sans = await doc.embedFont(StandardFonts.Helvetica);
  const sansBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const serif = await doc.embedFont(StandardFonts.TimesRoman);
  const mono = await doc.embedFont(StandardFonts.Courier);

  const ink = rgb(0.094, 0.094, 0.106); // #18181B
  const muted = rgb(0.443, 0.443, 0.478); // #71717A
  const accent = rgb(0.145, 0.388, 0.922); // #2563EB
  const lineCol = rgb(0.894, 0.894, 0.906); // #E4E4E7

  // White paper background
  page.drawRectangle({
    x: 0,
    y: 0,
    width: 595.28,
    height: 841.89,
    color: rgb(1, 1, 1),
  });

  // Top header
  page.drawText("KERNO ATELIER", {
    x: 52,
    y: height - 68,
    size: 18,
    font: sansBold,
    color: ink,
  });

  page.drawText("INVOICE", {
    x: 445,
    y: height - 68,
    size: 20,
    font: sansBold,
    color: accent,
  });

  page.drawText("Zürich · Basel · Precision Type Systems", {
    x: 52,
    y: height - 88,
    size: 10,
    font: sans,
    color: muted,
  });

  page.drawText("INV-2026-0418", {
    x: 445,
    y: height - 90,
    size: 10.5,
    font: mono,
    color: ink,
  });

  page.drawLine({
    start: { x: 52, y: height - 114 },
    end: { x: 543, y: height - 114 },
    thickness: 1,
    color: lineCol,
  });

  // Bill To & Metadata
  page.drawText("BILLED TO", {
    x: 52,
    y: height - 146,
    size: 8.5,
    font: sansBold,
    color: muted,
  });
  page.drawText("Helvetia Design Partners AG", {
    x: 52,
    y: height - 164,
    size: 12,
    font: sansBold,
    color: ink,
  });
  page.drawText("Bahnhofstrasse 42, 8001 Zürich", {
    x: 52,
    y: height - 181,
    size: 10,
    font: sans,
    color: muted,
  });

  page.drawText("ISSUED", {
    x: 360,
    y: height - 146,
    size: 8.5,
    font: sansBold,
    color: muted,
  });
  page.drawText("December 01, 2026", {
    x: 360,
    y: height - 164,
    size: 10.5,
    font: sans,
    color: ink,
  });
  page.drawText("Due within 14 days", {
    x: 360,
    y: height - 181,
    size: 10,
    font: sans,
    color: muted,
  });

  // Table header
  const tableTop = height - 235;
  page.drawRectangle({
    x: 52,
    y: tableTop - 8,
    width: 491,
    height: 26,
    color: rgb(0.965, 0.965, 0.96),
  });

  page.drawText("DESCRIPTION", { x: 64, y: tableTop, size: 8.5, font: sansBold, color: muted });
  page.drawText("QTY", { x: 350, y: tableTop, size: 8.5, font: sansBold, color: muted });
  page.drawText("RATE", { x: 410, y: tableTop, size: 8.5, font: sansBold, color: muted });
  page.drawText("AMOUNT", { x: 482, y: tableTop, size: 8.5, font: sansBold, color: muted });

  const items = [
    { desc: "Editorial Typeface Specimen & Kerning Audit", qty: "1", rate: "$1,800", amt: "$1,800.00" },
    { desc: "Custom OpenType Hinting & Subset Optimization", qty: "2", rate: "$650", amt: "$1,300.00" },
    { desc: "Swiss Grid Layout System Documentation", qty: "1", rate: "$950", amt: "$950.00" },
  ];

  let rowY = tableTop - 36;
  for (const item of items) {
    page.drawText(item.desc, { x: 64, y: rowY, size: 10.5, font: sans, color: ink });
    page.drawText(item.qty, { x: 355, y: rowY, size: 10.5, font: mono, color: ink });
    page.drawText(item.rate, { x: 410, y: rowY, size: 10.5, font: mono, color: ink });
    page.drawText(item.amt, { x: 478, y: rowY, size: 10.5, font: mono, color: ink });

    page.drawLine({
      start: { x: 52, y: rowY - 14 },
      end: { x: 543, y: rowY - 14 },
      thickness: 0.75,
      color: lineCol,
    });
    rowY -= 38;
  }

  // Totals
  const totalY = rowY - 22;
  page.drawText("Subtotal", { x: 390, y: totalY, size: 10, font: sans, color: muted });
  page.drawText("$4,050.00", { x: 478, y: totalY, size: 10.5, font: mono, color: ink });

  page.drawText("VAT (8.1%)", { x: 390, y: totalY - 22, size: 10, font: sans, color: muted });
  page.drawText("$328.05", { x: 484, y: totalY - 22, size: 10.5, font: mono, color: ink });

  page.drawLine({
    start: { x: 385, y: totalY - 36 },
    end: { x: 543, y: totalY - 36 },
    thickness: 1,
    color: ink,
  });

  page.drawText("Total Due", { x: 390, y: totalY - 56, size: 12, font: sansBold, color: ink });
  page.drawText("$4,378.05", { x: 472, y: totalY - 56, size: 13, font: sansBold, color: accent });

  // Editorial footer note
  page.drawText("Thank you for commissioning Kerno Atelier.", {
    x: 52,
    y: 110,
    size: 11,
    font: serif,
    color: ink,
  });
  page.drawText("All documents processed 100% client-side with zero persistence.", {
    x: 52,
    y: 92,
    size: 9,
    font: sans,
    color: muted,
  });

  return doc.save();
}

/**
 * Generates an Editorial Poster raster image (PNG data URL) on an offscreen canvas.
 */
export function generateEditorialPosterDataUrl(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 1280;
  const ctx = canvas.getContext("2d")!;

  // Warm archival poster paper
  ctx.fillStyle = "#F5F2EB";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle architectural rule lines
  ctx.strokeStyle = "#DCD7CC";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);

  // Dark feature block for dual-pass OCR demonstration (light-on-dark)
  ctx.fillStyle = "#18181B";
  ctx.fillRect(72, 84, canvas.width - 144, 240);

  ctx.fillStyle = "#A1A1AA";
  ctx.font = "600 18px Inter, Arial, sans-serif";
  ctx.fillText("EXHIBITION NO. 14", 104, 136);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 68px Georgia, Times New Roman, serif";
  ctx.fillText("SWISS FORM", 104, 224);

  ctx.fillStyle = "#2563EB";
  ctx.fillRect(104, 256, 180, 36);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 16px Inter, Arial, sans-serif";
  ctx.fillText("ZÜRICH 2026", 132, 280);

  // Body typography (dark-on-light)
  ctx.fillStyle = "#18181B";
  ctx.font = "700 44px Inter, Arial, sans-serif";
  ctx.fillText("Typography & Grid Systems", 72, 420);

  ctx.fillStyle = "#52525B";
  ctx.font = "400 24px Georgia, serif";
  ctx.fillText("An archival retrospective of proportional spacing,", 72, 476);
  ctx.fillText("optical kerning, and modernist editorial craft.", 72, 514);

  // Accent divider
  ctx.fillStyle = "#18181B";
  ctx.fillRect(72, 570, 816, 2);

  // Columns
  ctx.fillStyle = "#71717A";
  ctx.font = "600 15px Inter, Arial, sans-serif";
  ctx.fillText("OPENING HOURS", 72, 624);
  ctx.fillText("CURATED BY", 480, 624);

  ctx.fillStyle = "#18181B";
  ctx.font = "600 24px Inter, Arial, sans-serif";
  ctx.fillText("Tue – Sun, 10:00 – 19:00", 72, 662);
  ctx.fillText("Kunsthalle Atelier", 480, 662);

  // Geometric Swiss poster graphic at bottom
  ctx.fillStyle = "#2563EB";
  ctx.beginPath();
  ctx.arc(280, 960, 140, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#18181B";
  ctx.fillRect(360, 840, 420, 240);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 32px Inter, Arial, sans-serif";
  ctx.fillText("ADMISSION FREE", 420, 970);

  return canvas.toDataURL("image/png");
}

/**
 * Generates a Bistro Menu raster image (PNG data URL) on an offscreen canvas.
 */
export function generateBistroMenuDataUrl(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 920;
  canvas.height = 1200;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#FAF8F3";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#18181B";
  ctx.lineWidth = 2;
  ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);

  ctx.fillStyle = "#18181B";
  ctx.font = "700 52px Georgia, Times New Roman, serif";
  ctx.fillText("BISTRO KERNO", 255, 138);

  ctx.fillStyle = "#71717A";
  ctx.font = "500 18px Inter, Arial, sans-serif";
  ctx.fillText("AUTUMN TASTING MENU · GENEVA", 285, 178);

  ctx.fillStyle = "#18181B";
  ctx.fillRect(100, 212, 720, 1.5);

  const dishes = [
    { name: "Roasted Celeriac Velouté", price: "18 CHF", desc: "Hazelnut oil, sourdough crisp" },
    { name: "Lake Geneva Perch", price: "36 CHF", desc: "Brown butter, capers, lemon" },
    { name: "Herb-Crusted Lamb Rack", price: "44 CHF", desc: "Charred leek, rosemary jus" },
    { name: "Dark Chocolate Tart", price: "16 CHF", desc: "Sea salt, crème fraîche" },
  ];

  let y = 290;
  for (const dish of dishes) {
    ctx.fillStyle = "#18181B";
    ctx.font = "700 28px Georgia, serif";
    ctx.fillText(dish.name, 100, y);

    ctx.font = "600 24px monospace";
    ctx.fillText(dish.price, 710, y);

    ctx.fillStyle = "#71717A";
    ctx.font = "400 20px Inter, Arial, sans-serif";
    ctx.fillText(dish.desc, 100, y + 36);
    y += 140;
  }

  // Dark pill badge at bottom
  ctx.fillStyle = "#18181B";
  ctx.fillRect(290, 960, 340, 56);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 18px Inter, Arial, sans-serif";
  ctx.fillText("SERVICE INCLUDED", 365, 995);

  return canvas.toDataURL("image/png");
}
