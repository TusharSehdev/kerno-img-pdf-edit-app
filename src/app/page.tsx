"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { HeaderBar } from "@/components/HeaderBar";
import { CanvasStage } from "@/components/CanvasStage";
import { FloatingDock } from "@/components/FloatingDock";
import { InspectorSidebar } from "@/components/InspectorSidebar";
import { ExportModal } from "@/components/ExportModal";
import { useEditorStore } from "@/store/useEditorStore";
import { parsePdfInBrowser, splitLinesToWords } from "@/lib/pdf/pdfParser";
import {
  generateBistroMenuDataUrl,
  generateEditorialPosterDataUrl,
  generateSampleInvoicePdf,
} from "@/lib/pdf/samplePdf";
import { initEphemeralLifecycle } from "@/lib/security/ephemeralCleanup";
import { runDualPassOcrInWorker } from "@/workers/workerClient";
import type { PdfPageRender, SampleId } from "@/types/editor";

export default function KernoStudioPage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const setDocument = useEditorStore((s) => s.setDocument);
  const setScanning = useEditorStore((s) => s.setScanning);
  const setPageBoxes = useEditorStore((s) => s.setPageBoxes);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setPan = useEditorStore((s) => s.setPan);
  const setTool = useEditorStore((s) => s.setTool);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const deleteBox = useEditorStore((s) => s.deleteBox);

  const loadPdfBytes = useCallback(
    async (bytes: Uint8Array, filename: string, sampleId: SampleId | null) => {
      setScanning(true, "Parsing PDF vector layers…");
      try {
        const parsed = await parsePdfInBrowser(bytes);
        const granularity = useEditorStore.getState().granularity;
        const boxesByPage: Record<number, ReturnType<typeof splitLinesToWords>> = {};

        for (const page of parsed.pages) {
          const lines = parsed.lineBoxesByPage[page.pageIndex] ?? [];
          boxesByPage[page.pageIndex] =
            granularity === "words" ? splitLinesToWords(lines) : lines;
        }

        setDocument({
          mode: "pdf",
          filename,
          activeSample: sampleId,
          pages: parsed.pages,
          pdfBytes: bytes,
          pdfLineBoxesByPage: parsed.lineBoxesByPage,
          boxesByPage,
        });

        // Auto-fit zoom
        const first = parsed.pages[0];
        if (first && typeof window !== "undefined") {
          const availH = Math.max(400, window.innerHeight - 130);
          const availW = Math.max(320, window.innerWidth - (window.innerWidth >= 1024 ? 380 : 40));
          const fit = Math.min(availW / first.width, availH / first.height, 1.0);
          setZoom(Math.max(0.35, Math.round(fit * 100) / 100));
        }

        // If scanned PDF (0 native text on page 0), trigger dual-pass OCR automatically
        if (parsed.pages[0] && !parsed.pages[0].hasNativeText) {
          setScanning(true, "Scanned PDF detected — running dual-pass OCR…");
          const off = await dataUrlToCanvas(parsed.pages[0].imageDataUrl);
          const ocrRes = await runDualPassOcrInWorker(off, 0, granularity, 2);
          setPageBoxes(0, ocrRes.boxes, ocrRes.rawLines);
        }
      } finally {
        setScanning(false, "");
      }
    },
    [setDocument, setPageBoxes, setScanning, setZoom]
  );

  const loadRasterImage = useCallback(
    async (dataUrl: string, filename: string, sampleId: SampleId | null) => {
      setScanning(true, "Running dual-pass OCR…");
      try {
        const canvas = await dataUrlToCanvas(dataUrl);
        const page: PdfPageRender = {
          pageIndex: 0,
          width: canvas.width,
          height: canvas.height,
          pdfWidthPt: canvas.width,
          pdfHeightPt: canvas.height,
          renderScale: 1,
          imageDataUrl: dataUrl,
          hasNativeText: false,
        };

        setDocument({
          mode: "image",
          filename,
          activeSample: sampleId,
          pages: [page],
          pdfBytes: null,
          boxesByPage: { 0: [] },
        });

        if (typeof window !== "undefined") {
          const availH = Math.max(400, window.innerHeight - 130);
          const availW = Math.max(320, window.innerWidth - (window.innerWidth >= 1024 ? 380 : 40));
          const fit = Math.min(availW / canvas.width, availH / canvas.height, 1.0);
          setZoom(Math.max(0.35, Math.round(fit * 100) / 100));
        }

        const granularity = useEditorStore.getState().granularity;
        const ocrRes = await runDualPassOcrInWorker(canvas, 0, granularity, 3);
        setPageBoxes(0, ocrRes.boxes, ocrRes.rawLines);
      } finally {
        setScanning(false, "");
      }
    },
    [setDocument, setPageBoxes, setScanning, setZoom]
  );

  const handleSelectSample = useCallback(
    async (sample: SampleId) => {
      if (sample === "invoice-pdf") {
        const bytes = await generateSampleInvoicePdf();
        await loadPdfBytes(bytes, "Kerno_Studio_Invoice_2026.pdf", "invoice-pdf");
      } else if (sample === "editorial-poster") {
        const url = generateEditorialPosterDataUrl();
        await loadRasterImage(url, "Swiss_Form_Poster_2026.png", "editorial-poster");
      } else {
        const url = generateBistroMenuDataUrl();
        await loadRasterImage(url, "Bistro_Kerno_Menu.png", "bistro-menu");
      }
    },
    [loadPdfBytes, loadRasterImage]
  );

  const handleOpenFile = useCallback(
    async (file: File) => {
      if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
        const buf = await file.arrayBuffer();
        await loadPdfBytes(new Uint8Array(buf), file.name, null);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        await loadRasterImage(dataUrl, file.name, null);
      }
    },
    [loadPdfBytes, loadRasterImage]
  );

  const handleScanCurrentPage = useCallback(async () => {
    const state = useEditorStore.getState();
    const page = state.pages[state.currentPageIndex];
    if (!page) return;
    setScanning(true, "Scanning page with dual-pass OCR…");
    try {
      const canvas = await dataUrlToCanvas(page.imageDataUrl);
      const ocrRes = await runDualPassOcrInWorker(
        canvas,
        page.pageIndex,
        state.granularity,
        state.mode === "pdf" ? 0 : 3
      );
      setPageBoxes(page.pageIndex, ocrRes.boxes, ocrRes.rawLines);
    } finally {
      setScanning(false, "");
    }
  }, [setPageBoxes, setScanning]);

  const handleFitZoom = useCallback(() => {
    const state = useEditorStore.getState();
    const page = state.pages[state.currentPageIndex];
    if (!page || typeof window === "undefined") return;
    const availH = Math.max(400, window.innerHeight - 130);
    const availW = Math.max(320, window.innerWidth - (window.innerWidth >= 1024 ? 380 : 40));
    const fit = Math.min(availW / page.width, availH / page.height, 1.0);
    setZoom(Math.max(0.35, Math.round(fit * 100) / 100));
    setPan(0, 0);
  }, [setPan, setZoom]);

  // Initial mount: register ephemeral cleanup & load default Invoice PDF sample
  useEffect(() => {
    const teardown = initEphemeralLifecycle();
    void handleSelectSample("invoice-pdf");
    return teardown;
  }, [handleSelectSample]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "z") {
        if (inInput) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }

      if (mod && e.key.toLowerCase() === "y") {
        if (inInput) return;
        e.preventDefault();
        redo();
        return;
      }

      if (mod && (e.key === "=" || e.key === "+")) {
        e.preventDefault();
        setZoom(useEditorStore.getState().zoom + 0.12);
        return;
      }
      if (mod && e.key === "-") {
        e.preventDefault();
        setZoom(useEditorStore.getState().zoom - 0.12);
        return;
      }
      if (mod && e.key === "0") {
        e.preventDefault();
        handleFitZoom();
        return;
      }

      if (inInput) return;

      const lower = e.key.toLowerCase();
      if (lower === "s") setTool("select");
      else if (lower === "v") setTool("move");
      else if (lower === "i") setTool("eyedropper");
      else if (e.key === "Delete" || e.key === "Backspace") {
        const sel = useEditorStore.getState().selectedId;
        if (sel) {
          e.preventDefault();
          deleteBox(sel);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteBox, handleFitZoom, redo, setTool, setZoom, undo]);

  return (
    <div className="h-[100dvh] w-screen flex flex-col overflow-hidden bg-[#ECECE9]">
      <HeaderBar
        onSelectSample={handleSelectSample}
        onOpenFile={handleOpenFile}
        onOpenExport={() => setExportOpen(true)}
      />

      <main className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden relative">
        <CanvasStage
          onCanvasReady={(c) => {
            canvasRef.current = c;
          }}
          onSourceCanvasReady={(c) => {
            sourceCanvasRef.current = c;
          }}
          onDropFile={handleOpenFile}
        >
          <FloatingDock onScan={handleScanCurrentPage} onFitZoom={handleFitZoom} />
        </CanvasStage>
        <InspectorSidebar
          getCanvas={() => sourceCanvasRef.current ?? canvasRef.current}
          onSelectSample={handleSelectSample}
        />
      </main>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        getCanvas={() => canvasRef.current}
      />
    </div>
  );
}

async function dataUrlToCanvas(dataUrl: string): Promise<HTMLCanvasElement> {
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = reject;
    img.src = dataUrl;
  });
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  return canvas;
}
