import { expect, test } from "@playwright/test";

test("Kerno studio loads Invoice PDF, switches Lines/Words, edits text, switches to Editorial Poster, compares Original, and exports PNG/PDF with zero console errors or uploads", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const outboundUploads: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      console.error("[BROWSER CONSOLE ERROR]", msg.text());
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    console.error("[BROWSER PAGE ERROR]", err.message);
    consoleErrors.push(err.message);
  });
  page.on("request", (req) => {
    if (req.method() !== "GET" && req.method() !== "HEAD") {
      outboundUploads.push(`${req.method()} ${req.url()}`);
    }
  });

  await page.goto("/");

  // Wait for Invoice PDF to finish parsing & show Text tab count > 0
  await expect(page.getByText("Kerno_Studio_Invoice_2026.pdf")).toBeVisible({ timeout: 20000 });
  const textTab = page.getByRole("button", { name: /^Text \(\d+\)$/ });
  await expect(textTab).toBeVisible();
  await expect(textTab).not.toHaveText("Text (0)", { timeout: 20000 });

  // Switch between Lines and Words
  const wordsBtn = page.getByRole("button", { name: "Words", exact: true });
  await wordsBtn.click();
  await expect(wordsBtn).toHaveAttribute("aria-pressed", "true");

  // Select a word from the Text tab and edit it
  await textTab.click();
  const firstTextItem = page.locator("aside button:visible").filter({ hasText: /KERNO|ATELIER/i }).first();
  await firstTextItem.click();

  const textarea = page.locator("#kerno-text-input");
  await expect(textarea).toBeVisible();
  await textarea.fill("SWISS");

  // Switch to Editorial Poster sample and verify OCR + automatic font match
  await page.getByRole("button", { name: "Editorial Poster" }).click();
  await expect(page.getByText("Swiss_Form_Poster_2026.png")).toBeVisible({ timeout: 15000 });
  await expect(textTab).not.toHaveText("Text (0)", { timeout: 25000 });

  await textTab.click();
  const posterBox = page.locator("aside button:visible").filter({ hasText: /SWISS|FORM|Typography/i }).first();
  await posterBox.click();
  await expect(page.getByLabel("Glyph overlap diff preview")).toBeVisible({ timeout: 15000 });
  const matchSizeBtn = page.getByRole("button", { name: "Match Size" });
  await expect(matchSizeBtn).toBeVisible();
  await matchSizeBtn.click();

  // Toggle Original compare (press-and-hold)
  const originalBtn = page.getByRole("button", { name: "Original", exact: true });
  await originalBtn.dispatchEvent("pointerdown");
  await expect(page.getByText("Original Preview")).toBeVisible();
  await originalBtn.dispatchEvent("pointerup");
  await expect(page.getByText("Original Preview")).toBeHidden();

  // Trigger PNG export
  await page.getByRole("button", { name: "Export" }).click();
  await expect(page.getByRole("dialog", { name: "Export Document" })).toBeVisible();

  const pngDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /PNG \(Lossless\)/ }).click();
  const pngDownload = await pngDownloadPromise;
  expect(pngDownload.suggestedFilename()).toContain("-kerno.png");

  // Trigger PDF export
  await page.getByRole("button", { name: "Export" }).click();
  const pdfDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /PDF \(Vector\)/ }).click();
  const pdfDownload = await pdfDownloadPromise;
  expect(pdfDownload.suggestedFilename()).toContain("-kerno.pdf");

  expect(consoleErrors).toEqual([]);
  expect(outboundUploads).toEqual([]);
});

test("Kerno mobile viewport (390x844) renders with zero horizontal overflow and collapsible Inspector sheet", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(err.message));

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");

  const textTab = page.getByRole("button", { name: /^Text \(\d+\)$/ });
  await expect(textTab).not.toHaveText("Text (0)", { timeout: 20000 });

  // Zero horizontal overflow & dock fits within 390px mobile viewport without +- zoom controls
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(overflow).toBe(false);
  await expect(page.getByRole("button", { name: "Zoom in" })).toBeHidden();
  await expect(page.getByRole("button", { name: "Zoom out" })).toBeHidden();
  const dockBox = await page.getByRole("group", { name: "Text granularity" }).boundingBox();
  expect(dockBox).not.toBeNull();
  expect(dockBox!.x).toBeGreaterThanOrEqual(0);
  expect(dockBox!.x + dockBox!.width).toBeLessThanOrEqual(390);

  // Mobile sheet starts collapsed, expands when tab clicked, and collapses again
  const expandBtn = page.getByRole("button", { name: "Expand panel" });
  await expect(expandBtn).toBeVisible();
  await textTab.click();
  await expect(page.getByRole("button", { name: "Collapse panel" })).toBeVisible();
  await page.getByRole("button", { name: "Collapse panel" }).click();
  await expect(expandBtn).toBeVisible();

  expect(consoleErrors).toEqual([]);
});
