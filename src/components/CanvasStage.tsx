"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, Image as ImageIcon, FileText } from "lucide-react";
import { useEditorStore } from "@/store/useEditorStore";
import { inpaintRegion } from "@/lib/inpaint/inpaintEngine";
import { ensureGoogleFontLoaded } from "@/lib/font-match/customFonts";
import { renderMaskOnCanvas } from "@/lib/masking/maskEngine";
import { sanitizeFontName, sanitizeHexColor } from "@/lib/security/sanitize";
import type { BoundingBox, TextBoxItem } from "@/types/editor";

interface CanvasStageProps {
  onCanvasReady: (canvas: HTMLCanvasElement | null) => void;
  onSourceCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  onDropFile?: (file: File) => void;
  children?: React.ReactNode;
}

type DragAction =
  | { kind: "pan"; startX: number; startY: number; origPanX: number; origPanY: number }
  | {
      kind: "move";
      targetType: "box" | "mask";
      targetId: string;
      startX: number;
      startY: number;
      origBox: BoundingBox;
    }
  | {
      kind: "resize";
      targetType: "box" | "mask";
      targetId: string;
      corner: "nw" | "ne" | "sw" | "se";
      startX: number;
      startY: number;
      origBox: BoundingBox;
    }
  | { kind: "marquee"; startX: number; startY: number; curX: number; curY: number }
  | { kind: "mask-marquee"; startX: number; startY: number; curX: number; curY: number };

export function CanvasStage({
  onCanvasReady,
  onSourceCanvasReady,
  onDropFile,
  children,
}: CanvasStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dropFileInputRef = useRef<HTMLInputElement | null>(null);
  const baseImageRef = useRef<HTMLImageElement | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const pages = useEditorStore((s) => s.pages);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const boxesByPage = useEditorStore((s) => s.boxesByPage);
  const masksByPage = useEditorStore((s) => s.masksByPage);
  const tool = useEditorStore((s) => s.tool);
  const zoom = useEditorStore((s) => s.zoom);
  const panX = useEditorStore((s) => s.panX);
  const panY = useEditorStore((s) => s.panY);
  const showBoxes = useEditorStore((s) => s.showBoxes);
  const isComparingOriginal = useEditorStore((s) => s.isComparingOriginal);
  const selectedId = useEditorStore((s) => s.selectedId);
  const selectedMaskId = useEditorStore((s) => s.selectedMaskId);
  const isScanning = useEditorStore((s) => s.isScanning);
  const scanStatus = useEditorStore((s) => s.scanStatus);

  const defaultMaskStyle = useEditorStore((s) => s.defaultMaskStyle);
  const defaultMaskColor = useEditorStore((s) => s.defaultMaskColor);
  const defaultMaskIntensity = useEditorStore((s) => s.defaultMaskIntensity);

  const setPan = useEditorStore((s) => s.setPan);
  const setZoom = useEditorStore((s) => s.setZoom);
  const setSelectedId = useEditorStore((s) => s.setSelectedId);
  const setSelectedMaskId = useEditorStore((s) => s.setSelectedMaskId);
  const updateBoxGeometry = useEditorStore((s) => s.updateBoxGeometry);
  const updateMaskGeometry = useEditorStore((s) => s.updateMaskGeometry);
  const updateBoxFont = useEditorStore((s) => s.updateBoxFont);
  const pushHistoryCheckpoint = useEditorStore((s) => s.pushHistoryCheckpoint);
  const addManualBox = useEditorStore((s) => s.addManualBox);
  const addMaskRegion = useEditorStore((s) => s.addMaskRegion);
  const setTool = useEditorStore((s) => s.setTool);

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [spacePressed, setSpacePressed] = useState(false);
  const [drag, setDrag] = useState<DragAction | null>(null);
  const [imageTick, setImageTick] = useState(0);

  const currentPage = pages[currentPageIndex];
  const boxes = boxesByPage[currentPageIndex] ?? [];
  const masks = masksByPage[currentPageIndex] ?? [];

  // Load base image whenever page changes
  useEffect(() => {
    if (!currentPage?.imageDataUrl) {
      baseImageRef.current = null;
      return;
    }
    const img = new Image();
    img.onload = () => {
      baseImageRef.current = img;
      if (!sourceCanvasRef.current) {
        sourceCanvasRef.current = document.createElement("canvas");
      }
      const sc = sourceCanvasRef.current;
      sc.width = img.naturalWidth || img.width;
      sc.height = img.naturalHeight || img.height;
      const sctx = sc.getContext("2d", { willReadFrequently: true });
      sctx?.drawImage(img, 0, 0);
      onSourceCanvasReady?.(sc);
      setImageTick((t) => t + 1);
    };
    img.src = currentPage.imageDataUrl;
  }, [currentPage?.imageDataUrl, onSourceCanvasReady]);

  // Composite base image + inpainted erasures + replacement typography
  const drawComposite = useCallback(() => {
    const canvas = canvasRef.current;
    const img = baseImageRef.current;
    if (!canvas || !img || !currentPage) return;

    canvas.width = currentPage.width;
    canvas.height = currentPage.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    if (!isComparingOriginal) {
      // 1. Inpaint original regions for edited or deleted boxes
      for (const box of boxes) {
        if (!box.isEdited && !box.isDeleted) continue;
        if (box.source === "manual") continue;
        inpaintRegion(ctx, box.originalBox, box.eraseMode, box.effects.grain);
      }

      // 2. Render replacement text
      for (const box of boxes) {
        if ((!box.isEdited && box.source !== "manual") || box.isDeleted || !box.text) continue;
        ensureGoogleFontLoaded(box.font.family);
        renderTextBoxOnCanvas(ctx, box);
      }

      // 3. Render active privacy/redaction masks
      for (const mask of masks) {
        renderMaskOnCanvas(ctx, mask);
      }
    }

    onCanvasReady(canvas);
  }, [boxes, masks, currentPage, isComparingOriginal, onCanvasReady]);

  useEffect(() => {
    drawComposite();
  }, [drawComposite, imageTick]);

  // Spacebar pan listener
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isInputTarget(e.target)) {
        e.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        setSpacePressed(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const toDocCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch-to-zoom initialization
    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = { dist: Math.max(10, dist), zoom };
      setDrag(null);
      return;
    }

    if (spacePressed || tool === "hand" || e.button === 1) {
      setDrag({
        kind: "pan",
        startX: e.clientX,
        startY: e.clientY,
        origPanX: panX,
        origPanY: panY,
      });
      return;
    }

    if (tool === "eyedropper") {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const pt = toDocCoords(e.clientX, e.clientY);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(pt.x)));
      const py = Math.max(0, Math.min(canvas.height - 1, Math.floor(pt.y)));
      const d = ctx.getImageData(px, py, 1, 1).data;
      const hex = `#${toHex(d[0])}${toHex(d[1])}${toHex(d[2])}`;
      if (selectedId) {
        updateBoxFont(selectedId, { color: hex });
      }
      setTool("select");
      return;
    }

    if (tool === "mask" && canvasRef.current) {
      const pt = toDocCoords(e.clientX, e.clientY);
      setDrag({
        kind: "mask-marquee",
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
      });
      return;
    }

    if (e.shiftKey && canvasRef.current) {
      const pt = toDocCoords(e.clientX, e.clientY);
      setDrag({
        kind: "marquee",
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
      });
      return;
    }

    // Clicked empty background: deselect, and on touch allow single-finger pan
    if (e.target === stageRef.current || e.target === canvasRef.current) {
      setSelectedId(null);
      setSelectedMaskId(null);
      if (e.pointerType === "touch") {
        setDrag({
          kind: "pan",
          startX: e.clientX,
          startY: e.clientY,
          origPanX: panX,
          origPanY: panY,
        });
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scaleFactor = dist / pinchStartRef.current.dist;
      setZoom(pinchStartRef.current.zoom * scaleFactor);
      return;
    }

    if (!drag) return;
    if (drag.kind === "pan") {
      setPan(drag.origPanX + (e.clientX - drag.startX), drag.origPanY + (e.clientY - drag.startY));
      return;
    }

    const pt = toDocCoords(e.clientX, e.clientY);
    if (drag.kind === "move") {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const moved = {
        ...drag.origBox,
        x: drag.origBox.x + dx,
        y: drag.origBox.y + dy,
      };
      if (drag.targetType === "mask") updateMaskGeometry(drag.targetId, moved, false);
      else updateBoxGeometry(drag.targetId, moved, false);
      return;
    }

    if (drag.kind === "resize") {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      const b = { ...drag.origBox };
      if (drag.corner.includes("e")) b.w = Math.max(12, drag.origBox.w + dx);
      if (drag.corner.includes("s")) b.h = Math.max(10, drag.origBox.h + dy);
      if (drag.corner.includes("w")) {
        const nw = Math.max(12, drag.origBox.w - dx);
        b.x = drag.origBox.x + (drag.origBox.w - nw);
        b.w = nw;
      }
      if (drag.corner.includes("n")) {
        const nh = Math.max(10, drag.origBox.h - dy);
        b.y = drag.origBox.y + (drag.origBox.h - nh);
        b.h = nh;
      }
      if (drag.targetType === "mask") updateMaskGeometry(drag.targetId, b, false);
      else updateBoxGeometry(drag.targetId, b, false);
      return;
    }

    if (drag.kind === "marquee" || drag.kind === "mask-marquee") {
      setDrag({ ...drag, curX: pt.x, curY: pt.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (drag?.kind === "marquee") {
      const x = Math.min(drag.startX, drag.curX);
      const y = Math.min(drag.startY, drag.curY);
      const w = Math.abs(drag.curX - drag.startX);
      const h = Math.abs(drag.curY - drag.startY);
      if (w >= 20 && h >= 12) {
        addManualBox({ x, y, w, h });
      }
    } else if (drag?.kind === "mask-marquee") {
      const x = Math.min(drag.startX, drag.curX);
      const y = Math.min(drag.startY, drag.curY);
      const w = Math.abs(drag.curX - drag.startX);
      const h = Math.abs(drag.curY - drag.startY);
      if (w >= 14 && h >= 10) {
        addMaskRegion({
          box: { x, y, w, h },
          style: defaultMaskStyle,
          intensity: defaultMaskIntensity,
          color: defaultMaskColor,
          radius: 2,
          label: "",
          replacementText: "••••••••",
          fontFamily: "Inter",
          fontSizePx: Math.max(10, Math.round(h * 0.75)),
          fontWeight: 600,
          textColor: "#18181B",
          category: "manual",
        });
      }
    }
    setDrag(null);
  };

  const hoveredBox = boxes.find((b) => b.id === hoveredId);

  return (
    <div
      ref={stageRef}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => {
        setIsDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file && onDropFile) onDropFile(file);
      }}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`kerno-canvas-mat touch-none relative flex-1 min-h-0 h-full overflow-hidden flex items-center justify-center select-none ${
        spacePressed || tool === "hand"
          ? "cursor-grab active:cursor-grabbing"
          : tool === "eyedropper" || tool === "mask"
          ? "cursor-crosshair"
          : "cursor-default"
      }`}
    >
      {isScanning && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 rounded-full border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-1 text-[11px] font-medium text-[#18181B] shadow-sm flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-[#2563EB] animate-ping" />
          <span>{scanStatus || "Scanning document…"}</span>
        </div>
      )}

      {isComparingOriginal && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 rounded-full bg-[#18181B] px-3 py-1 text-[11px] font-medium text-[#FFFFFF] shadow-sm">
          Original Preview
        </div>
      )}

      {currentPage ? (
        <div
          style={{
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
            transformOrigin: "center center",
            width: currentPage.width,
            height: currentPage.height,
          }}
          className="relative shrink-0 bg-[#FFFFFF] shadow-[0_12px_40px_rgba(24,24,27,0.10)] ring-1 ring-[#E4E4E7]"
        >
          <canvas
            ref={canvasRef}
            className="block w-full h-full"
            aria-label="Kerno document canvas"
          />

          {/* Interactive bounding box overlays */}
          {!isComparingOriginal &&
            boxes.map((item) => {
              const isSelected = item.id === selectedId;
              const isHovered = item.id === hoveredId;
              if (!showBoxes && !isSelected && !isHovered) return null;

              return (
                <div
                  key={item.id}
                  onPointerEnter={() => setHoveredId(item.id)}
                  onPointerLeave={() => setHoveredId((prev) => (prev === item.id ? null : prev))}
                  onPointerDown={(e) => {
                    if (tool === "eyedropper" || tool === "hand" || spacePressed) return;
                    e.stopPropagation();
                    if (tool === "mask") {
                      addMaskRegion({
                        box: { ...item.box },
                        style: defaultMaskStyle,
                        intensity: defaultMaskIntensity,
                        color: defaultMaskColor,
                        radius: 2,
                        label: "",
                        replacementText: "••••••••",
                        fontFamily: item.font.family,
                        fontSizePx: item.font.sizePx,
                        fontWeight: item.font.weight,
                        textColor: item.font.color,
                        category: "manual",
                        sourceBoxId: item.id,
                      });
                      return;
                    }
                    setSelectedId(item.id);
                    if (tool === "move" || isSelected) {
                      const pt = toDocCoords(e.clientX, e.clientY);
                      pushHistoryCheckpoint();
                      setDrag({
                        kind: "move",
                        targetType: "box",
                        targetId: item.id,
                        startX: pt.x,
                        startY: pt.y,
                        origBox: { ...item.box },
                      });
                    }
                  }}
                  style={{
                    left: item.box.x,
                    top: item.box.y,
                    width: item.box.w,
                    height: item.box.h,
                  }}
                  className={`absolute transition-colors ${
                    tool === "move" ? "cursor-move" : "cursor-pointer"
                  } ${
                    isSelected
                      ? "ring-2 ring-[#2563EB] bg-[#2563EB]/5"
                      : isHovered
                      ? "ring-1 ring-[#2563EB]/80 bg-[#2563EB]/5"
                      : item.isEdited
                      ? "ring-1 ring-[#2563EB]/45"
                      : "ring-1 ring-[#18181B]/15 hover:ring-[#2563EB]/70"
                  }`}
                >
                  {/* Hover-only serene tooltip */}
                  {isHovered && !isSelected && (
                    <div className="pointer-events-none absolute -top-7 left-0 z-30 max-w-[260px] truncate rounded bg-[#18181B] px-2 py-0.5 text-[11px] font-medium text-[#FFFFFF] shadow-sm">
                      {item.isDeleted ? "(Deleted)" : item.text || item.originalText}
                    </div>
                  )}

                  {/* Corner resize handles for selected box */}
                  {isSelected &&
                    (["nw", "ne", "sw", "se"] as const).map((corner) => (
                      <div
                        key={corner}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const pt = toDocCoords(e.clientX, e.clientY);
                          pushHistoryCheckpoint();
                          setDrag({
                            kind: "resize",
                            targetType: "box",
                            targetId: item.id,
                            corner,
                            startX: pt.x,
                            startY: pt.y,
                            origBox: { ...item.box },
                          });
                        }}
                        className={`absolute w-4 h-4 lg:w-2.5 lg:h-2.5 rounded-[2px] bg-[#FFFFFF] border-[1.5px] border-[#2563EB] ${
                          corner === "nw"
                            ? "-top-2 -left-2 lg:-top-1.5 lg:-left-1.5 cursor-nwse-resize"
                            : corner === "ne"
                            ? "-top-2 -right-2 lg:-top-1.5 lg:-right-1.5 cursor-nesw-resize"
                            : corner === "sw"
                            ? "-bottom-2 -left-2 lg:-bottom-1.5 lg:-left-1.5 cursor-nesw-resize"
                            : "-bottom-2 -right-2 lg:-bottom-1.5 lg:-right-1.5 cursor-nwse-resize"
                        }`}
                      />
                    ))}
                </div>
              );
            })}

          {/* Interactive mask overlays */}
          {!isComparingOriginal &&
            masks.map((mask) => {
              const isSel = mask.id === selectedMaskId;
              return (
                <div
                  key={mask.id}
                  onPointerDown={(e) => {
                    if (tool === "eyedropper" || tool === "hand" || spacePressed) return;
                    e.stopPropagation();
                    setSelectedMaskId(mask.id);
                    const pt = toDocCoords(e.clientX, e.clientY);
                    pushHistoryCheckpoint();
                    setDrag({
                      kind: "move",
                      targetType: "mask",
                      targetId: mask.id,
                      startX: pt.x,
                      startY: pt.y,
                      origBox: { ...mask.box },
                    });
                  }}
                  style={{
                    left: mask.box.x,
                    top: mask.box.y,
                    width: mask.box.w,
                    height: mask.box.h,
                  }}
                  className={`absolute cursor-move transition-colors ${
                    isSel
                      ? "ring-2 ring-[#2563EB]"
                      : "ring-1 ring-[#18181B]/30 hover:ring-[#2563EB]/80"
                  }`}
                >
                  {isSel &&
                    (["nw", "ne", "sw", "se"] as const).map((corner) => (
                      <div
                        key={corner}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          const pt = toDocCoords(e.clientX, e.clientY);
                          pushHistoryCheckpoint();
                          setDrag({
                            kind: "resize",
                            targetType: "mask",
                            targetId: mask.id,
                            corner,
                            startX: pt.x,
                            startY: pt.y,
                            origBox: { ...mask.box },
                          });
                        }}
                        className={`absolute w-4 h-4 lg:w-2.5 lg:h-2.5 rounded-[2px] bg-[#FFFFFF] border-[1.5px] border-[#2563EB] ${
                          corner === "nw"
                            ? "-top-2 -left-2 lg:-top-1.5 lg:-left-1.5 cursor-nwse-resize"
                            : corner === "ne"
                            ? "-top-2 -right-2 lg:-top-1.5 lg:-right-1.5 cursor-nesw-resize"
                            : corner === "sw"
                            ? "-bottom-2 -left-2 lg:-bottom-1.5 lg:-left-1.5 cursor-nesw-resize"
                            : "-bottom-2 -right-2 lg:-bottom-1.5 lg:-right-1.5 cursor-nwse-resize"
                        }`}
                      />
                    ))}
                </div>
              );
            })}

          {/* Shift+Drag manual marquee box or Mask marquee */}
          {(drag?.kind === "marquee" || drag?.kind === "mask-marquee") && (
            <div
              style={{
                left: Math.min(drag.startX, drag.curX),
                top: Math.min(drag.startY, drag.curY),
                width: Math.abs(drag.curX - drag.startX),
                height: Math.abs(drag.curY - drag.startY),
              }}
              className={`pointer-events-none absolute border border-dashed ${
                drag.kind === "mask-marquee"
                  ? "border-[#18181B] bg-[#18181B]/20"
                  : "border-[#2563EB] bg-[#2563EB]/10"
              }`}
            />
          )}
        </div>
      ) : (
        <div className="w-full max-w-[440px] px-4">
          <input
            ref={dropFileInputRef}
            type="file"
            accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file && onDropFile) onDropFile(file);
            }}
            className="hidden"
            aria-label="Dropzone file input"
          />
          <button
            type="button"
            onClick={() => dropFileInputRef.current?.click()}
            className={`w-full rounded-xl border-2 border-dashed bg-[#FFFFFF] p-7 sm:p-9 text-center shadow-[0_10px_30px_rgba(24,24,27,0.06)] transition-all cursor-pointer ${
              isDragOver
                ? "border-[#2563EB] bg-[#2563EB]/5 scale-[1.01]"
                : "border-[#D4D4D8] hover:border-[#2563EB] hover:bg-[#FFFFFF]"
            }`}
          >
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[#E4E4E7] bg-[#F8F8F7] text-[#18181B]">
              <FileUp className="w-5 h-5" />
            </div>
            <h2 className="text-[15px] font-semibold tracking-tight text-[#18181B]">
              Add or drop your image or PDF
            </h2>
            <p className="mt-1.5 text-[12px] text-[#71717A] leading-relaxed">
              Click to browse or drag &amp; drop a file here to edit text directly.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2 text-[11px] font-mono-tabular text-[#71717A]">
              <span className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-[#F8F8F7] px-2 py-0.5">
                <FileText className="w-3 h-3 text-[#2563EB]" /> PDF
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-[#F8F8F7] px-2 py-0.5">
                <ImageIcon className="w-3 h-3 text-[#18181B]" /> PNG · JPG · WebP
              </span>
            </div>
            <p className="mt-4 text-[11px] text-[#A1A1AA]">
              100% client-side in browser RAM · Zero server uploads
            </p>
          </button>
        </div>
      )}

      {/* Subtle status pill when hovering */}
      {hoveredBox && (
        <div className="pointer-events-none absolute top-3 right-3 hidden xl:flex items-center gap-2 rounded-md border border-[#E4E4E7] bg-[#FFFFFF]/90 px-2.5 py-1 text-[11px] text-[#71717A]">
          <span className="font-mono-tabular">
            {Math.round(hoveredBox.box.w)}×{Math.round(hoveredBox.box.h)}
          </span>
          <span>·</span>
          <span>{hoveredBox.font.family}</span>
        </div>
      )}

      {currentPage && children}
    </div>
  );
}

function renderTextBoxOnCanvas(ctx: CanvasRenderingContext2D, item: TextBoxItem) {
  ctx.save();
  const safeFamily = sanitizeFontName(item.font.family, "Inter");
  const safeColor = sanitizeHexColor(item.font.color, "#18181B");

  ctx.globalAlpha = Math.max(0, Math.min(1, item.effects.opacity));
  if (item.effects.softness > 0) {
    ctx.filter = `blur(${item.effects.softness}px)`;
  }
  if (item.effects.shadow) {
    ctx.shadowColor = "rgba(24,24,27,0.28)";
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
  }

  ctx.font = `${item.font.style} ${item.font.weight} ${item.font.sizePx}px "${safeFamily}", sans-serif`;
  ctx.fillStyle = safeColor;
  ctx.textBaseline = "top";

  const rawText = item.font.uppercase ? item.text.toUpperCase() : item.text;
  const lines = rawText.split("\n");
  const lineH = item.font.sizePx * item.font.lineHeight;

  lines.forEach((line, idx) => {
    const y = item.box.y + idx * lineH;
    let x = item.box.x;
    if (item.font.align === "center") {
      const m = ctx.measureText(line);
      x = item.box.x + (item.box.w - m.width) / 2;
    } else if (item.font.align === "right") {
      const m = ctx.measureText(line);
      x = item.box.x + item.box.w - m.width;
    }

    if (item.effects.outline) {
      ctx.strokeStyle = sanitizeHexColor(item.effects.outlineColor, "#FFFFFF");
      ctx.lineWidth = Math.max(1.5, item.font.sizePx * 0.08);
      ctx.strokeText(line, x, y);
    }

    if (item.font.letterSpacingPx === 0) {
      ctx.fillText(line, x, y);
    } else {
      let cx = x;
      for (const ch of line) {
        ctx.fillText(ch, cx, y);
        cx += ctx.measureText(ch).width + item.font.letterSpacingPx;
      }
    }
  });

  ctx.restore();
}

function toHex(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
}

function isInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
