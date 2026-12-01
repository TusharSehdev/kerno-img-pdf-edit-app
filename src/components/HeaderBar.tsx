"use client";

import React, { useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FolderOpen,
  Redo2,
  ShieldCheck,
  Undo2,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useEditorStore } from "@/store/useEditorStore";

interface HeaderBarProps {
  onOpenFile: (file: File) => void;
  onOpenExport: () => void;
  onLogoClick?: () => void;
}

export function HeaderBar({
  onOpenFile,
  onOpenExport,
  onLogoClick,
}: HeaderBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mode = useEditorStore((s) => s.mode);
  const filename = useEditorStore((s) => s.filename);
  const pages = useEditorStore((s) => s.pages);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const setPageIndex = useEditorStore((s) => s.setPageIndex);
  const historyPast = useEditorStore((s) => s.historyPast);
  const historyFuture = useEditorStore((s) => s.historyFuture);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const isComparingOriginal = useEditorStore((s) => s.isComparingOriginal);
  const setComparingOriginal = useEditorStore((s) => s.setComparingOriginal);

  const hasDoc = pages.length > 0;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) {
      onOpenFile(file);
    }
  };

  return (
    <header className="h-12 w-full bg-[#FFFFFF] border-b border-[#E4E4E7] px-2.5 sm:px-3 flex items-center justify-between gap-1.5 sm:gap-2 select-none shrink-0 z-20">
      {/* Left: Brand + Mode Pill + Filename + Page Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onLogoClick}
          className="inline-flex items-center rounded focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
          title="Back to Kerno Welcome"
        >
          <BrandLogo size={22} showWordmark />
        </button>

        {hasDoc && (
          <>
            <span className="h-4 w-px bg-[#E4E4E7] hidden sm:inline-block" />
            <span className="font-mono-tabular text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded border border-[#E4E4E7] bg-[#F8F8F7] text-[#71717A] shrink-0">
              {mode === "pdf" ? "PDF" : "IMG"}
            </span>
            <span
              className="hidden sm:inline text-[12px] font-medium text-[#18181B] truncate max-w-[140px] md:max-w-[220px]"
              title={filename}
            >
              {filename}
            </span>
          </>
        )}

        {hasDoc && mode === "pdf" && (
          <div className="flex items-center gap-0.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-0.5 sm:px-1 py-0.5 shrink-0">
            <button
              type="button"
              onClick={() => setPageIndex(currentPageIndex - 1)}
              disabled={currentPageIndex <= 0}
              aria-label="Previous page"
              className="p-0.5 rounded text-[#71717A] hover:text-[#18181B] disabled:opacity-30"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-tabular text-[10px] sm:text-[11px] text-[#71717A] px-0.5 sm:px-1">
              {currentPageIndex + 1}/{pages.length}
            </span>
            <button
              type="button"
              onClick={() => setPageIndex(currentPageIndex + 1)}
              disabled={currentPageIndex >= pages.length - 1}
              aria-label="Next page"
              className="p-0.5 rounded text-[#71717A] hover:text-[#18181B] disabled:opacity-30"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Center: Zero-Persistence Studio Indicator */}
      <div className="hidden lg:flex items-center gap-1.5 text-[11px] text-[#71717A]">
        <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
        <span>Local Browser RAM · Zero Uploads</span>
      </div>

      {/* Right: Undo/Redo, Original Compare, Open, Export */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {hasDoc && (
          <>
            <div className="flex items-center rounded-md border border-[#E4E4E7] bg-[#FFFFFF]">
              <button
                type="button"
                onClick={undo}
                disabled={historyPast.length === 0}
                title="Undo (Ctrl/Cmd+Z)"
                aria-label="Undo"
                className="p-1.5 text-[#71717A] hover:text-[#18181B] disabled:opacity-30 transition-colors"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <span className="h-3.5 w-px bg-[#E4E4E7]" />
              <button
                type="button"
                onClick={redo}
                disabled={historyFuture.length === 0}
                title="Redo (Ctrl/Cmd+Shift+Z)"
                aria-label="Redo"
                className="p-1.5 text-[#71717A] hover:text-[#18181B] disabled:opacity-30 transition-colors"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onPointerDown={() => setComparingOriginal(true)}
              onPointerUp={() => setComparingOriginal(false)}
              onPointerLeave={() => setComparingOriginal(false)}
              onPointerCancel={() => setComparingOriginal(false)}
              aria-pressed={isComparingOriginal}
              aria-label="Original"
              title="Press and hold to compare original"
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-md border text-[12px] font-medium transition-colors ${
                isComparingOriginal
                  ? "border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]"
                  : "border-[#E4E4E7] bg-[#FFFFFF] text-[#18181B] hover:bg-[#F8F8F7]"
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Original</span>
            </button>
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Open PDF or Image file"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          aria-label="Open"
          className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] text-[12px] font-medium text-[#18181B] hover:bg-[#F8F8F7] transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#71717A]" />
          <span className="hidden sm:inline">Open</span>
        </button>

        {hasDoc && (
          <button
            type="button"
            onClick={onOpenExport}
            aria-label="Export"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-[#18181B] text-[#FFFFFF] text-[12px] font-medium hover:bg-[#27272A] transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden xs:inline sm:inline">Export</span>
          </button>
        )}
      </div>
    </header>
  );
}
