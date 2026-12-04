"use client";

import React, { useState } from "react";
import { Check, Clipboard, Download, FileText, Image as ImageIcon, X } from "lucide-react";
import { useEditorStore } from "@/store/useEditorStore";
import { exportVectorPdf } from "@/lib/pdf/pdfExporter";
import { sanitizeFilename } from "@/lib/security/sanitize";

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  getCanvas: () => HTMLCanvasElement | null;
}

export function ExportModal({ open, onClose, getCanvas }: ExportModalProps) {
  const filename = useEditorStore((s) => s.filename);
  const pages = useEditorStore((s) => s.pages);
  const pdfBytes = useEditorStore((s) => s.pdfBytes);
  const boxesByPage = useEditorStore((s) => s.boxesByPage);
  const masksByPage = useEditorStore((s) => s.masksByPage);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);

  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const hasAnyMasks = Object.values(masksByPage).some((arr) => arr.length > 0);

  const baseName = sanitizeFilename(filename).replace(/\.(pdf|png|jpe?g|webp)$/i, "");

  const triggerBlobDownload = (blob: Blob, outName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = outName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleExportPdf = async () => {
    setExporting(true);
    try {
      const canvas = getCanvas();
      const canvasMap = canvas ? { [currentPageIndex]: canvas } : undefined;
      const outBytes = await exportVectorPdf(
        pdfBytes,
        pages,
        boxesByPage,
        canvasMap,
        masksByPage
      );
      const copy = new Uint8Array(outBytes);
      const blob = new Blob([copy], { type: "application/pdf" });
      triggerBlobDownload(blob, `${baseName}-kerno.pdf`);
      onClose();
    } finally {
      setExporting(false);
    }
  };

  const handleExportRaster = async (format: "png" | "jpeg") => {
    const canvas = getCanvas();
    if (!canvas) return;
    setExporting(true);
    try {
      const mime = format === "png" ? "image/png" : "image/jpeg";
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, mime, format === "jpeg" ? 0.95 : undefined)
      );
      if (blob) {
        triggerBlobDownload(blob, `${baseName}-kerno.${format === "png" ? "png" : "jpg"}`);
        onClose();
      }
    } finally {
      setExporting(false);
    }
  };

  const handleCopyClipboard = async () => {
    const canvas = getCanvas();
    if (!canvas || !navigator.clipboard?.write) return;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png")
    );
    if (!blob) return;
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Export Document"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18181B]/30 backdrop-blur-[1px] p-4"
    >
      <div className="w-full max-w-[380px] rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-[0_20px_50px_rgba(24,24,27,0.16)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E4E4E7] px-4 py-3">
          <h2 className="text-[14px] font-semibold text-[#18181B]">Export Document</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1 rounded text-[#71717A] hover:text-[#18181B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2.5">
          <button
            type="button"
            disabled={exporting}
            onClick={handleExportPdf}
            className="w-full flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2.5 text-left hover:border-[#2563EB] hover:bg-[#2563EB]/5 transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-[#2563EB]" />
              <div>
                <div className="text-[13px] font-medium text-[#18181B]">PDF (Vector)</div>
                <div className="text-[11px] text-[#71717A]">
                  Embeds matched fonts via Fontkit
                </div>
              </div>
            </div>
            <Download className="w-3.5 h-3.5 text-[#71717A]" />
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExportRaster("png")}
            className="w-full flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2.5 text-left hover:border-[#18181B] hover:bg-[#F8F8F7] transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2.5">
              <ImageIcon className="w-4 h-4 text-[#18181B]" />
              <div>
                <div className="text-[13px] font-medium text-[#18181B]">PNG (Lossless)</div>
                <div className="text-[11px] text-[#71717A]">
                  Full-resolution composited page
                </div>
              </div>
            </div>
            <Download className="w-3.5 h-3.5 text-[#71717A]" />
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => handleExportRaster("jpeg")}
            className="w-full flex items-center justify-between rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-3.5 py-2.5 text-left hover:border-[#18181B] hover:bg-[#F8F8F7] transition-colors disabled:opacity-50"
          >
            <div className="flex items-center gap-2.5">
              <ImageIcon className="w-4 h-4 text-[#71717A]" />
              <div>
                <div className="text-[13px] font-medium text-[#18181B]">JPG (High Quality)</div>
                <div className="text-[11px] text-[#71717A]">Compact 95% quality raster</div>
              </div>
            </div>
            <Download className="w-3.5 h-3.5 text-[#71717A]" />
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={handleCopyClipboard}
            className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E4E7] bg-[#F8F8F7] px-3.5 py-2 text-[12px] font-medium text-[#18181B] hover:bg-[#F4F4F5] transition-colors"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Copied to Clipboard</span>
              </>
            ) : (
              <>
                <Clipboard className="w-3.5 h-3.5 text-[#71717A]" />
                <span>Copy Page to Clipboard</span>
              </>
            )}
          </button>
        </div>

        <div className="border-t border-[#E4E4E7] bg-[#F8F8F7] px-4 py-2.5 text-[11px] text-[#71717A] space-y-1">
          {hasAnyMasks && (
            <div className="font-medium text-[#18181B]">
              Irreversible Redaction: Masked PDF pages are flattened so hidden IP/PII cannot be extracted.
            </div>
          )}
          <div>100% client-side processing · Zero server uploads or disk persistence.</div>
        </div>
      </div>
    </div>
  );
}
