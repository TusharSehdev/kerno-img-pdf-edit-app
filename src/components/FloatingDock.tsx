"use client";

import React from "react";
import {
  BoxSelect,
  Eye,
  EyeOff,
  Hand,
  Minus,
  MousePointer2,
  Move,
  Pipette,
  Plus,
  ScanText,
  ShieldAlert,
} from "lucide-react";
import { useEditorStore } from "@/store/useEditorStore";

interface FloatingDockProps {
  onScan: () => void;
  onFitZoom: () => void;
}

export function FloatingDock({ onScan, onFitZoom }: FloatingDockProps) {
  const tool = useEditorStore((s) => s.tool);
  const setTool = useEditorStore((s) => s.setTool);
  const granularity = useEditorStore((s) => s.granularity);
  const setGranularity = useEditorStore((s) => s.setGranularity);
  const showBoxes = useEditorStore((s) => s.showBoxes);
  const setShowBoxes = useEditorStore((s) => s.setShowBoxes);
  const zoom = useEditorStore((s) => s.zoom);
  const setZoom = useEditorStore((s) => s.setZoom);
  const isScanning = useEditorStore((s) => s.isScanning);

  return (
    <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-16px)] overflow-x-auto no-scrollbar">
      <div className="pointer-events-auto inline-flex items-center gap-0.5 sm:gap-1 whitespace-nowrap rounded-full border border-[#E4E4E7] bg-[#FFFFFF]/95 backdrop-blur-sm px-1.5 sm:px-2 py-1 sm:py-1.5 shadow-[0_8px_24px_rgba(24,24,27,0.08)]">
        {/* Tools */}
        <DockToolButton
          active={tool === "select"}
          onClick={() => setTool("select")}
          title="Select (S)"
          icon={<MousePointer2 className="w-3.5 h-3.5" />}
          label="Select"
          shortcut="S"
        />
        <DockToolButton
          active={tool === "move"}
          onClick={() => setTool("move")}
          title="Move (V)"
          icon={<Move className="w-3.5 h-3.5" />}
          label="Move"
          shortcut="V"
        />
        <DockToolButton
          active={tool === "eyedropper"}
          onClick={() => setTool("eyedropper")}
          title="Eyedropper (I)"
          icon={<Pipette className="w-3.5 h-3.5" />}
          label="Color"
          shortcut="I"
        />
        <DockToolButton
          active={tool === "mask"}
          onClick={() => setTool("mask")}
          title="Mask & Redact (M)"
          icon={<ShieldAlert className="w-3.5 h-3.5" />}
          label="Mask"
          shortcut="M"
        />

        <span className="mx-0.5 sm:mx-1 h-4 w-px bg-[#E4E4E7]" />

        {/* Scan */}
        <button
          type="button"
          onClick={onScan}
          disabled={isScanning}
          className="inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-2.5 py-1 text-[11px] sm:text-[12px] font-medium text-[#18181B] hover:bg-[#F4F4F5] disabled:opacity-50 transition-colors"
        >
          <ScanText className={`w-3.5 h-3.5 ${isScanning ? "animate-pulse text-[#2563EB]" : "text-[#71717A]"}`} />
          <span>{isScanning ? "Scanning…" : "Scan"}</span>
        </button>

        {/* Prominent Lines | Words Segmented Toggle */}
        <div
          role="group"
          aria-label="Text granularity"
          className="inline-flex items-center rounded-full border border-[#E4E4E7] bg-[#F4F4F5] p-0.5"
        >
          <button
            type="button"
            onClick={() => setGranularity("lines")}
            aria-pressed={granularity === "lines"}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              granularity === "lines"
                ? "bg-[#FFFFFF] text-[#18181B] shadow-2xs"
                : "text-[#71717A] hover:text-[#18181B]"
            }`}
          >
            Lines
          </button>
          <button
            type="button"
            onClick={() => setGranularity("words")}
            aria-pressed={granularity === "words"}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              granularity === "words"
                ? "bg-[#FFFFFF] text-[#18181B] shadow-2xs"
                : "text-[#71717A] hover:text-[#18181B]"
            }`}
          >
            Words
          </button>
        </div>

        {/* Show Boxes */}
        <button
          type="button"
          onClick={() => setShowBoxes(!showBoxes)}
          aria-pressed={showBoxes}
          title="Toggle detected text bounding boxes"
          className={`inline-flex items-center gap-1.5 rounded-full px-2 sm:px-2.5 py-1 text-[12px] font-medium transition-colors ${
            showBoxes
              ? "bg-[#2563EB]/10 text-[#2563EB]"
              : "text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
          }`}
        >
          {showBoxes ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">Boxes</span>
        </button>

        <span className="hidden md:inline-block mx-1 h-4 w-px bg-[#E4E4E7]" />

        {/* Hand Pan + Zoom Controls (desktop/tablet only; mobile uses two-finger pinch zoom) */}
        <div className="hidden md:inline-flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setTool(tool === "hand" ? "select" : "hand")}
            title="Hand Pan Tool (H)"
            aria-label="Hand pan tool"
            aria-pressed={tool === "hand"}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[12px] font-medium transition-colors mr-0.5 ${
              tool === "hand"
                ? "bg-[#18181B] text-[#FFFFFF]"
                : "text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
            }`}
          >
            <Hand className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Hand</span>
          </button>
          <button
            type="button"
            onClick={() => setZoom(zoom - 0.12)}
            aria-label="Zoom out"
            className="p-1 rounded-full text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onFitZoom}
            title="Fit to stage (Cmd/Ctrl+0)"
            className="font-mono-tabular px-1.5 py-0.5 rounded text-[11px] font-medium text-[#18181B] hover:bg-[#F4F4F5]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(zoom + 0.12)}
            aria-label="Zoom in"
            className="p-1 rounded-full text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

function DockToolButton({
  active,
  onClick,
  title,
  icon,
  label,
  shortcut,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  icon: React.ReactNode;
  label: string;
  shortcut: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-pressed={active}
      className={`inline-flex items-center gap-1 rounded-full px-2 sm:px-2.5 py-1 text-[12px] font-medium transition-colors ${
        active
          ? "bg-[#18181B] text-[#FFFFFF]"
          : "text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
      }`}
    >
      {icon}
      <span className="hidden md:inline">{label}</span>
      <span
        className={`hidden xl:inline font-mono-tabular text-[10px] ${
          active ? "text-zinc-400" : "text-[#A1A1AA]"
        }`}
      >
        {shortcut}
      </span>
    </button>
  );
}
