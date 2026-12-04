import { expect, test } from "@playwright/test";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

async function makeTestPdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([420, 320]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({ x: 0, y: 0, width: 420, height: 320, color: rgb(1, 1, 1) });
  page.drawText("KERNO STUDIO", { x: 40, y: 240, size: 22, font, color: rgb(0.1, 0.1, 0.12) });
  page.drawText("IP 192.168.10.42", { x: 40, y: 190, size: 14, font, color: rgb(0.2, 0.2, 0.25) });
  page.drawText("sec@acme.io", { x: 40, y: 150, size: 14, font, color: rgb(0.2, 0.2, 0.25) });
  const bytes = await doc.save();
  return Buffer.from(bytes);
}

test("Desktop: Welcome animation -> Welcome page -> Start Editing -> Empty Dropzone -> PDF upload, Size/Track popup, Original compare, Export PNG/PDF", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const outboundUploads: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));
  page.on("request", (req) => {
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      outboundUploads.push(`${req.method()} ${req.url()}`);
    }
  });

  await page.goto("/");

  // Wait for Welcome Page after startup intro animation
  const startBtn = page.getByRole("button", { name: /Start Editing/i }).first();
  await expect(startBtn).toBeVisible({ timeout: 10000 });
  await startBtn.click();

  // Studio starts empty with clean Add/Drop prompt (no demo PDFs)
  await expect(page.getByText("Add or drop your image or PDF")).toBeVisible();

  // Upload a client-side PDF buffer
  const pdfBuf = await makeTestPdfBuffer();
  await page.getByLabel("Dropzone file input").setInputFiles({
    name: "test-doc.pdf",
    mimeType: "application/pdf",
    buffer: pdfBuf,
  });

  const textTab = page.getByRole("button", { name: /^Text \(\d+\)$/ });
  await expect(textTab).not.toHaveText("Text (0)", { timeout: 15000 });

  // Switch between Lines and Words
  const wordsBtn = page.getByRole("button", { name: "Words", exact: true });
  await wordsBtn.click();
  await expect(wordsBtn).toHaveAttribute("aria-pressed", "true");

  // Select a word and edit text + adjust size via Margin Stepper Popup
  await textTab.click();
  await page.locator("aside button:visible").filter({ hasText: /KERNO|STUDIO/i }).first().click();

  const textarea = page.locator("#kerno-text-input");
  await expect(textarea).toBeVisible();
  await textarea.fill("SWISS");

  await page.getByRole("button", { name: "Adjust font size" }).click();
  const sizeDialog = page.getByRole("dialog", { name: "Adjust Font Size" });
  await expect(sizeDialog).toBeVisible();
  await sizeDialog.getByRole("button", { name: "+5" }).click();
  await sizeDialog.getByRole("button", { name: "Done" }).click();
  await expect(sizeDialog).toBeHidden();

  // Desktop Hand pan tool next to zoom controls
  const handBtn = page.getByRole("button", { name: "Hand pan tool" });
  await expect(handBtn).toBeVisible();
  await handBtn.click();
  await expect(handBtn).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Select/ }).click();

  // Original compare
  const originalBtn = page.getByRole("button", { name: "Original", exact: true });
  await originalBtn.dispatchEvent("pointerdown");
  await expect(page.getByText("Original Preview")).toBeVisible();
  await originalBtn.dispatchEvent("pointerup");
  await expect(page.getByText("Original Preview")).toBeHidden();

  // Mask Tab: auto-detect IP & Email, mask all, switch mask styles
  await page.getByRole("button", { name: /^Mask \(\d+\)$/ }).click();
  await expect(page.getByText(/Critical Data \(2\)/)).toBeVisible();
  await page.getByRole("button", { name: /Mask All \(2\)/ }).click();
  await expect(page.getByRole("button", { name: /^Mask \(2\)$/ })).toBeVisible();
  await page.getByRole("button", { name: "Blur", exact: true }).click();
  await page.getByRole("button", { name: "Pixelate", exact: true }).click();
  await page.getByRole("button", { name: "Pseudonym", exact: true }).click();

  // PNG & safe redacted PDF Export
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByText(/Irreversible Redaction/)).toBeVisible();
  const pngPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /PNG \(Lossless\)/ }).click();
  expect((await pngPromise).suggestedFilename()).toContain("-kerno.png");

  await page.getByRole("button", { name: "Export" }).click();
  const pdfPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /PDF \(Vector\)/ }).click();
  expect((await pdfPromise).suggestedFilename()).toContain("-kerno.pdf");

  expect(consoleErrors).toEqual([]);
  expect(outboundUploads).toEqual([]);
});

test("Mobile (390x844): Welcome page, Dropzone, PDF upload, Size stepper popup, and zero horizontal overflow", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const startBtn = page.getByRole("button", { name: /Start Editing/i }).first();
  await expect(startBtn).toBeVisible({ timeout: 10000 });
  const welcomeOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(welcomeOverflow).toBe(false);
  await startBtn.click();

  await expect(page.getByText("Add or drop your image or PDF")).toBeVisible();

  const pdfBuf = await makeTestPdfBuffer();
  await page.getByLabel("Dropzone file input").setInputFiles({
    name: "mobile-doc.pdf",
    mimeType: "application/pdf",
    buffer: pdfBuf,
  });

  const textTab = page.getByRole("button", { name: /^Text \(\d+\)$/ });
  await expect(textTab).not.toHaveText("Text (0)", { timeout: 15000 });

  // Verify no horizontal overflow & zoom +- hidden on mobile
  const studioOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(studioOverflow).toBe(false);
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeHidden();

  // Expand mobile sheet, select item, open Size margin stepper popup
  await textTab.click();
  await page.locator("aside button:visible").filter({ hasText: /KERNO/i }).first().click();
  await page.getByRole("button", { name: "Adjust font size" }).click();
  const sizeDialog = page.getByRole("dialog", { name: "Adjust Font Size" });
  await expect(sizeDialog).toBeVisible();
  await sizeDialog.getByRole("button", { name: "+1" }).click();
  await sizeDialog.getByRole("button", { name: "Done" }).click();

  const afterOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(afterOverflow).toBe(false);
  expect(consoleErrors).toEqual([]);
});
