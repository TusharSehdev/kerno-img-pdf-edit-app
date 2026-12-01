"use client";

import React, { useRef } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FolderOpen,
  Redo2,
  Undo2,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { useEditorStore } from "@/store/useEditorStore";
import type { SampleId } from "@/types/editor";

interface HeaderBarProps {
  onSelectSample: (sample: SampleId) => void;
  onOpenFile: (file: File) => void;
  onOpenExport: () => void;
}

const SAMPLES: Array<{ id: SampleId; label: string }> = [
  { id: "invoice-pdf", label: "Invoice PDF" },
  { id: "editorial-poster", label: "Editorial Poster" },
  { id: "bistro-menu", label: "Bistro Menu" },
];

export function HeaderBar({
  onSelectSample,
  onOpenFile,
  onOpenExport,
}: HeaderBarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mode = useEditorStore((s) => s.mode);
  const filename = useEditorStore((s) => s.filename);
  const activeSample = useEditorStore((s) => s.activeSample);
  const pages = useEditorStore((s) => s.pages);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const setPageIndex = useEditorStore((s) => s.setPageIndex);
  const historyPast = useEditorStore((s) => s.historyPast);
  const historyFuture = useEditorStore((s) => s.historyFuture);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const isComparingOriginal = useEditorStore((s) => s.isComparingOriginal);
  const setComparingOriginal = useEditorStore((s) => s.setComparingOriginal);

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
        <BrandLogo size={22} showWordmark />
        <span className="h-4 w-px bg-[#E4E4E7] hidden sm:inline-block" />
        <span className="font-mono-tabular text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded border border-[#E4E4E7] bg-[#F8F8F7] text-[#71717A] shrink-0">
          {mode === "pdf" ? "PDF" : "IMG"}
        </span>
        <span
          className="hidden sm:inline text-[12px] font-medium text-[#18181B] truncate max-w-[130px] md:max-w-[200px]"
          title={filename}
        >
          {filename}
        </span>

        {mode === "pdf" && pages.length > 0 && (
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

      {/* Center: Segmented Sample Switcher (desktop) */}
      <nav
        aria-label="Built-in samples"
        className="hidden lg:flex items-center rounded-md border border-[#E4E4E7] bg-[#F8F8F7] p-0.5"
      >
        {SAMPLES.map((s) => {
          const active = activeSample === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectSample(s.id)}
              className={`px-2.5 py-1 text-[12px] font-medium rounded-[5px] transition-colors whitespace-nowrap ${
                active
                  ? "bg-[#FFFFFF] text-[#18181B] shadow-xs border border-[#E4E4E7]/70"
                  : "text-[#71717A] hover:text-[#18181B]"
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </nav>

      {/* Right: Undo/Redo, Original Compare, Open, Export */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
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
          <span className="hidden md:inline">Open</span>
        </button>

        <button
          type="button"
          onClick={onOpenExport}
          aria-label="Export"
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-[#18181B] text-[#FFFFFF] text-[12px] font-medium hover:bg-[#27272A] transition-colors"
        >
          <Download className="w-3.5 h-3.5" />
          <span className="hidden xs:inline sm:inline">Export</span>
        </button>
      </div>
    </header>
  );
}
