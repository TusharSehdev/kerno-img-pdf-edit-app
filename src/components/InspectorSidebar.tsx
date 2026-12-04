"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Italic,
  Pipette,
  RotateCcw,
  Search,
  Trash2,
  Type,
  Upload,
  X,
} from "lucide-react";
import { useEditorStore } from "@/store/useEditorStore";
import { FONT_CATALOG } from "@/lib/font-match/fontCatalog";
import {
  ensureGoogleFontLoaded,
  loadArbitraryGoogleFont,
  loadCustomFontFile,
} from "@/lib/font-match/customFonts";
import { GlyphDiffPreview } from "@/components/GlyphDiffPreview";
import { MaskPanel } from "@/components/MaskPanel";
import {
  analyzeRegionAndMatchFont,
  buildFontDiffPreviewPatches,
  measureExactFontSize,
} from "@/lib/font-match/regionAnalyzer";
import type { EraseMode, FontMatchResult, InspectorTab } from "@/types/editor";

interface InspectorSidebarProps {
  getCanvas: () => HTMLCanvasElement | null;
}

const ERASE_MODES: Array<{ id: EraseMode; label: string }> = [
  { id: "harmonic", label: "Harmonic" },
  { id: "gradient", label: "4-Edge" },
  { id: "patch", label: "Patch" },
  { id: "solid", label: "Solid" },
];

export function InspectorSidebar({ getCanvas }: InspectorSidebarProps) {
  const fontUploadRef = useRef<HTMLInputElement | null>(null);
  const latestMatchReqRef = useRef(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [googleFontInput, setGoogleFontInput] = useState("");
  const [effectsOpen, setEffectsOpen] = useState(false);
  const [matchingFont, setMatchingFont] = useState(false);
  const [matchingSize, setMatchingSize] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [metricPopup, setMetricPopup] = useState<"size" | "track" | null>(null);
  const [detectedCategory, setDetectedCategory] = useState<"serif" | "sans" | "mono" | null>(null);
  const [matchDiff, setMatchDiff] = useState<FontMatchResult | null>(null);

  const activeTab = useEditorStore((s) => s.activeTab);
  const setActiveTab = useEditorStore((s) => s.setActiveTab);
  const setTool = useEditorStore((s) => s.setTool);
  const boxesByPage = useEditorStore((s) => s.boxesByPage);
  const masksByPage = useEditorStore((s) => s.masksByPage);
  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const selectedId = useEditorStore((s) => s.selectedId);
  const selectedMaskId = useEditorStore((s) => s.selectedMaskId);
  const setSelectedId = useEditorStore((s) => s.setSelectedId);
  const customFonts = useEditorStore((s) => s.customFonts);
  const addCustomFont = useEditorStore((s) => s.addCustomFont);

  const updateBoxText = useEditorStore((s) => s.updateBoxText);
  const updateBoxFont = useEditorStore((s) => s.updateBoxFont);
  const updateBoxEraseMode = useEditorStore((s) => s.updateBoxEraseMode);
  const updateBoxEffects = useEditorStore((s) => s.updateBoxEffects);
  const setBoxMatchMeta = useEditorStore((s) => s.setBoxMatchMeta);
  const applyAnalyzedStyle = useEditorStore((s) => s.applyAnalyzedStyle);
  const deleteBox = useEditorStore((s) => s.deleteBox);
  const restoreBox = useEditorStore((s) => s.restoreBox);

  const boxes = boxesByPage[currentPageIndex] ?? [];
  const masks = masksByPage[currentPageIndex] ?? [];
  const selected = boxes.find((b) => b.id === selectedId) ?? null;
  const editedBoxes = boxes.filter((b) => b.isEdited || b.isDeleted);

  const runAnalysisForBox = useCallback(
    async (boxItem: NonNullable<typeof selected>, isManual: boolean) => {
      const canvas = getCanvas();
      if (!canvas) return;
      const reqId = ++latestMatchReqRef.current;
      setMatchingFont(true);
      try {
        const sampleBox = boxItem.matchSampleBox ?? boxItem.originalBox;
        const sampleText =
          boxItem.matchSampleText ?? (boxItem.originalText || boxItem.text || "Sample");
        const analyzed = await analyzeRegionAndMatchFont(
          canvas,
          boxItem.originalBox,
          sampleBox,
          sampleText,
          customFonts
        );
        if (reqId !== latestMatchReqRef.current) return;

        setDetectedCategory(analyzed.detectedCategory);
        setMatchDiff(analyzed.matchResult);
        const best = analyzed.matchResult?.best;
        if (best) ensureGoogleFontLoaded(best.family);

        if (isManual && best) {
          setBoxMatchMeta(boxItem.id, best.score, analyzed.matchResult?.candidates);
          updateBoxFont(boxItem.id, {
            family: best.family,
            weight: best.weight,
            style: best.style,
            sizePx: analyzed.fontSize,
          });
        } else {
          applyAnalyzedStyle(
            boxItem.id,
            {
              color: analyzed.textColor,
              sizePx: analyzed.fontSize,
              weight: analyzed.fontWeight,
              style: analyzed.italic ? "italic" : "normal",
              ...(best ? { family: best.family } : {}),
            },
            analyzed.grain,
            best?.score,
            analyzed.matchResult?.candidates
          );
        }
      } finally {
        if (reqId === latestMatchReqRef.current) {
          setMatchingFont(false);
        }
      }
    },
    [applyAnalyzedStyle, customFonts, getCanvas, setBoxMatchMeta, updateBoxFont]
  );

  // Expand mobile sheet when a mask is selected
  useEffect(() => {
    if (selectedMaskId) {
      setMobileExpanded(true);
    }
  }, [selectedMaskId]);

  // Auto-analyze raster OCR / CV boxes immediately on selection
  useEffect(() => {
    if (!selected) {
      setMatchDiff(null);
      setDetectedCategory(null);
      return;
    }
    setMobileExpanded(true);
    if (selected.source !== "pdf-native" && selected.matchScore === undefined) {
      void runAnalysisForBox(selected, false);
    } else {
      const canvas = getCanvas();
      if (canvas) {
        const sampleBox = selected.matchSampleBox ?? selected.originalBox;
        const sampleText = selected.matchSampleText ?? (selected.originalText || selected.text || "Sample");
        const patches = buildFontDiffPreviewPatches(
          canvas,
          sampleBox,
          sampleText,
          selected.font.family,
          selected.font.weight,
          selected.font.style
        );
        if (patches) {
          setMatchDiff((prev) => ({
            best: prev?.best ?? {
              family: selected.font.family,
              weight: selected.font.weight,
              style: selected.font.style,
              score: selected.matchScore ?? 95,
              ssim: 90,
              chamfer: 90,
              aspectSim: 90,
              hogSim: 90,
              densitySim: 90,
            },
            candidates: selected.matchedCandidates ?? prev?.candidates ?? [],
            targetPatch: patches.targetPatch,
            matchedPatch: patches.matchedPatch,
          }));
        }
      }
    }
  }, [selected?.id, selected?.font.family, selected?.font.weight, selected?.font.style]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleRunFontMatch = () => {
    if (!selected) return;
    void runAnalysisForBox(selected, true);
  };

  const handleRunMatchSize = async () => {
    if (!selected) return;
    const canvas = getCanvas();
    if (!canvas) return;
    setMatchingSize(true);
    try {
      const sampleBox = selected.matchSampleBox ?? selected.originalBox;
      const sampleText =
        selected.matchSampleText ?? (selected.originalText || selected.text || "Hg");
      const exactSize = await measureExactFontSize(
        canvas,
        sampleBox,
        sampleText,
        selected.font.family,
        selected.font.weight,
        selected.font.style
      );
      if (exactSize !== null) {
        updateBoxFont(selected.id, { sizePx: exactSize });
      }
    } finally {
      setMatchingSize(false);
    }
  };

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const entry = await loadCustomFontFile(file);
      addCustomFont(entry);
      if (selected) {
        updateBoxFont(selected.id, {
          family: entry.family,
          weight: entry.weight,
          style: entry.style,
        });
      }
    } catch {
      // Ignore malformed font files safely
    }
  };

  const handleLoadGoogleFont = async () => {
    const raw = googleFontInput.trim();
    if (!raw) return;
    const entry = await loadArbitraryGoogleFont(raw);
    if (entry) {
      addCustomFont(entry);
      if (selected) {
        updateBoxFont(selected.id, { family: entry.family });
      }
      setGoogleFontInput("");
    }
  };

  const allFontFamilies = [
    ...customFonts.map((f) => f.family),
    ...FONT_CATALOG.map((f) => f.family),
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  return (
    <aside
      className={`w-full lg:w-[340px] shrink-0 bg-[#FFFFFF] border-t lg:border-t-0 lg:border-l border-[#E4E4E7] flex flex-col overflow-hidden z-10 transition-[height] duration-200 ${
        mobileExpanded ? "h-[50dvh] max-h-[420px] lg:max-h-none lg:h-full" : "h-auto lg:h-full"
      }`}
    >
      {/* 3 Clean Underline Tabs + Mobile Sheet Toggle */}
      <div className="flex items-center justify-between border-b border-[#E4E4E7] px-3 shrink-0">
        <div className="flex items-center">
          {(
            [
              { id: "text", label: `Text (${boxes.length})` },
              { id: "inspector", label: "Inspector" },
              { id: "mask", label: `Mask (${masks.length})` },
              { id: "edits", label: `Edits (${editedBoxes.length})` },
            ] as Array<{ id: InspectorTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setMobileExpanded(true);
                }}
                className={`relative px-2 sm:px-3 py-2.5 text-[11px] sm:text-[12px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "text-[#18181B]"
                    : "text-[#71717A] hover:text-[#18181B]"
                }`}
              >
                {tab.label}
                {active && (
                  <span className="absolute bottom-0 left-1.5 right-1.5 h-[2px] bg-[#18181B] rounded-full" />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setMobileExpanded((v) => !v)}
          aria-label={mobileExpanded ? "Collapse panel" : "Expand panel"}
          aria-expanded={mobileExpanded}
          className="lg:hidden p-1.5 rounded-md text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
        >
          {mobileExpanded ? (
            <ChevronDown className="w-4 h-4" />
          ) : (
            <ChevronUp className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Tab Body */}
      <div
        className={`flex-1 overflow-y-auto p-3.5 space-y-4 ${
          mobileExpanded ? "block" : "hidden lg:block"
        }`}
      >
        {activeTab === "text" && (
          <div className="space-y-2.5">
            {boxes.length > 0 && (
              <div className="flex items-center justify-between text-[10px] text-[#71717A]">
                <span>Source</span>
                <span className="font-mono-tabular uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#F8F8F7] border border-[#E4E4E7]">
                  {boxes[0].source === "pdf-native"
                    ? "PDF Native"
                    : boxes[0].source === "ocr-cv"
                    ? "Local CV"
                    : "Tesseract OCR"}
                </span>
              </div>
            )}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#A1A1AA] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter detected text…"
                className="w-full rounded-md border border-[#E4E4E7] bg-[#F8F8F7] pl-8 pr-2.5 py-1.5 text-[12px] text-[#18181B] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-1 focus:ring-[#2563EB] focus:bg-[#FFFFFF]"
              />
            </div>

            {boxes.length === 0 ? (
              <p className="text-[12px] text-[#71717A] py-6 text-center">
                No text regions detected on this page. Click <strong>Scan</strong> in the bottom dock.
              </p>
            ) : (
              <div className="space-y-1">
                {boxes
                  .filter((b) =>
                    (b.text || b.originalText)
                      .toLowerCase()
                      .includes(searchQuery.toLowerCase())
                  )
                  .map((b) => {
                    const isSel = b.id === selectedId;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setSelectedId(b.id);
                          setActiveTab("inspector");
                        }}
                        className={`w-full text-left rounded-md border px-2.5 py-2 transition-colors ${
                          isSel
                            ? "border-[#2563EB] bg-[#2563EB]/5"
                            : "border-[#E4E4E7] bg-[#FFFFFF] hover:bg-[#F8F8F7]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-[#18181B] truncate">
                            {b.isDeleted ? "(Deleted)" : b.text || b.originalText}
                          </span>
                          <span className="font-mono-tabular text-[10px] text-[#A1A1AA] shrink-0">
                            {Math.round(b.font.sizePx)}px
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-[#71717A]">
                          <span className="truncate">{b.font.family}</span>
                          {b.isEdited && (
                            <span className="text-[#2563EB] font-medium">Edited</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {activeTab === "mask" && <MaskPanel />}

        {activeTab === "edits" && (
          <div className="space-y-2">
            {editedBoxes.length === 0 ? (
              <p className="text-[12px] text-[#71717A] py-6 text-center">
                No edits yet. Select any text box on the canvas to modify or erase it.
              </p>
            ) : (
              editedBoxes.map((b) => (
                <div
                  key={b.id}
                  className="rounded-md border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(b.id);
                        setActiveTab("inspector");
                      }}
                      className="text-[12px] font-medium text-[#18181B] truncate hover:underline text-left"
                    >
                      {b.isDeleted ? "(Erased)" : b.text}
                    </button>
                    <button
                      type="button"
                      onClick={() => restoreBox(b.id)}
                      title="Restore original"
                      className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] px-1.5 py-0.5 text-[10px] font-medium text-[#71717A] hover:text-[#18181B]"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Restore
                    </button>
                  </div>
                  <div className="text-[11px] text-[#71717A] truncate">
                    Was: <span className="line-through">{b.originalText || "—"}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "inspector" && (
          <>
            {!selected ? (
              <div className="py-10 text-center space-y-2">
                <Type className="w-5 h-5 text-[#A1A1AA] mx-auto" />
                <p className="text-[12px] font-medium text-[#18181B]">
                  No text box selected
                </p>
                <p className="text-[11px] text-[#71717A] max-w-[230px] mx-auto">
                  Click any detected text region on the canvas, or Shift+Drag to draw a new text box.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* 1. Replacement Text */}
                <section className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="kerno-text-input"
                      className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]"
                    >
                      Replacement Text
                    </label>
                    <div className="flex items-center gap-1">
                      {selected.isEdited && (
                        <button
                          type="button"
                          onClick={() => restoreBox(selected.id)}
                          title="Restore original text"
                          className="p-1 rounded text-[#71717A] hover:text-[#18181B] hover:bg-[#F4F4F5]"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => deleteBox(selected.id)}
                        title="Erase text (Delete)"
                        className="p-1 rounded text-[#71717A] hover:text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    id="kerno-text-input"
                    rows={2}
                    value={selected.text}
                    onChange={(e) => updateBoxText(selected.id, e.target.value)}
                    className="w-full rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-2 text-[16px] sm:text-[13px] text-[#18181B] focus:outline-none focus:ring-1 focus:ring-[#2563EB] resize-y"
                  />
                  {selected.pdfFontRaw && (
                    <p className="font-mono-tabular text-[10px] text-[#71717A] truncate">
                      PDF: {selected.pdfFontRaw} → {selected.pdfFontMapped}
                    </p>
                  )}
                </section>

                {/* 2. Font Match + Glyph Overlap Diff */}
                <section className="space-y-2 pt-2 border-t border-[#E4E4E7]">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                        Font Match
                      </span>
                      {detectedCategory && (
                        <span className="font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#F8F8F7] border border-[#E4E4E7] text-[#71717A]">
                          {detectedCategory}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={fontUploadRef}
                        type="file"
                        accept=".ttf,.otf,.woff"
                        onChange={handleFontUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fontUploadRef.current?.click()}
                        title="Upload custom .ttf / .otf / .woff font"
                        className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] px-2 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F8F8F7]"
                      >
                        <Upload className="w-3 h-3 text-[#71717A]" />
                        <span>Font</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleRunMatchSize()}
                        disabled={matchingSize || matchingFont}
                        title="Measure exact pixel size for the active font"
                        className="inline-flex items-center gap-1 rounded border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F8F8F7] disabled:opacity-50"
                      >
                        <span>{matchingSize ? "Sizing…" : "Match Size"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRunFontMatch}
                        disabled={matchingFont || matchingSize}
                        className="inline-flex items-center gap-1 rounded bg-[#18181B] px-2.5 py-1 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#27272A] disabled:opacity-50"
                      >
                        <span>{matchingFont ? "Matching…" : "Match Font"}</span>
                      </button>
                    </div>
                  </div>

                  <GlyphDiffPreview
                    targetPatch={matchDiff?.targetPatch}
                    matchedPatch={matchDiff?.matchedPatch}
                    bestFamily={matchDiff?.best.family}
                    bestScore={matchDiff?.best.score ?? selected.matchScore}
                  />

                  {selected.matchedCandidates && selected.matchedCandidates.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {selected.matchedCandidates.slice(0, 5).map((c) => (
                        <button
                          key={`${c.family}-${c.weight}-${c.style}`}
                          type="button"
                          onClick={() => {
                            ensureGoogleFontLoaded(c.family);
                            updateBoxFont(selected.id, {
                              family: c.family,
                              weight: c.weight,
                              style: c.style,
                            });
                          }}
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                            selected.font.family === c.family &&
                            selected.font.weight === c.weight
                              ? "border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]"
                              : "border-[#E4E4E7] text-[#71717A] hover:text-[#18181B]"
                          }`}
                        >
                          {c.family} {c.weight}
                          {c.style === "italic" ? "i" : ""}{" "}
                          <span className="font-mono-tabular">{c.score}%</span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* 3. Typography */}
                <section className="space-y-2.5 pt-2 border-t border-[#E4E4E7]">
                  <span className="block text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                    Typography
                  </span>

                  <div className="grid grid-cols-3 gap-2">
                    <select
                      aria-label="Font family"
                      value={selected.font.family}
                      onChange={(e) => {
                        ensureGoogleFontLoaded(e.target.value);
                        updateBoxFont(selected.id, { family: e.target.value });
                      }}
                      className="col-span-2 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-1.5 text-[12px] text-[#18181B] focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
                    >
                      {allFontFamilies.map((fam) => (
                        <option key={fam} value={fam}>
                          {fam}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Font weight"
                      value={selected.font.weight}
                      onChange={(e) =>
                        updateBoxFont(selected.id, { weight: Number(e.target.value) })
                      }
                      className="rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2 py-1.5 text-[12px] font-mono-tabular text-[#18181B] focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
                    >
                      {[300, 400, 500, 600, 700, 800, 900].map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Dynamic Google Font loader */}
                  <div className="flex items-center gap-1.5 min-w-0">
                    <input
                      type="text"
                      value={googleFontInput}
                      onChange={(e) => setGoogleFontInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") void handleLoadGoogleFont();
                      }}
                      placeholder="Load any Google Font (e.g. Syne)…"
                      className="min-w-0 flex-1 rounded-md border border-[#E4E4E7] bg-[#F8F8F7] px-2 py-1 text-[16px] sm:text-[11px] text-[#18181B] placeholder:text-[#A1A1AA] focus:outline-none focus:ring-1 focus:ring-[#2563EB] focus:bg-[#FFFFFF]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleLoadGoogleFont()}
                      className="shrink-0 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#18181B] hover:bg-[#F8F8F7]"
                    >
                      Load
                    </button>
                  </div>

                  {/* Italic, Uppercase, Align */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center rounded-md border border-[#E4E4E7] p-0.5 gap-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateBoxFont(selected.id, {
                            style: selected.font.style === "italic" ? "normal" : "italic",
                          })
                        }
                        title="Italic"
                        aria-label="Toggle italic"
                        aria-pressed={selected.font.style === "italic"}
                        className={`p-1 rounded ${
                          selected.font.style === "italic"
                            ? "bg-[#F4F4F5] text-[#18181B]"
                            : "text-[#71717A] hover:text-[#18181B]"
                        }`}
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateBoxFont(selected.id, {
                            uppercase: !selected.font.uppercase,
                          })
                        }
                        title="Uppercase"
                        aria-label="Toggle uppercase"
                        aria-pressed={Boolean(selected.font.uppercase)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          selected.font.uppercase
                            ? "bg-[#F4F4F5] text-[#18181B]"
                            : "text-[#71717A] hover:text-[#18181B]"
                        }`}
                      >
                        AA
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setMetricPopup("size")}
                      aria-label="Adjust font size"
                      className="min-w-0 flex items-center justify-between rounded-md border border-[#E4E4E7] bg-[#FFFFFF] hover:bg-[#F8F8F7] px-2 py-1.5 text-[11px] text-[#71717A] transition-colors"
                    >
                      <span>Size</span>
                      <span className="font-mono-tabular text-[12px] font-medium text-[#18181B]">
                        {selected.font.sizePx}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMetricPopup("track")}
                      aria-label="Adjust letter tracking"
                      className="min-w-0 flex items-center justify-between rounded-md border border-[#E4E4E7] bg-[#FFFFFF] hover:bg-[#F8F8F7] px-2 py-1.5 text-[11px] text-[#71717A] transition-colors"
                    >
                      <span>Track</span>
                      <span className="font-mono-tabular text-[12px] font-medium text-[#18181B]">
                        {selected.font.letterSpacingPx}
                      </span>
                    </button>

                    <div className="min-w-0 flex items-center rounded-md border border-[#E4E4E7] p-0.5">
                      {(["left", "center", "right"] as const).map((al) => (
                        <button
                          key={al}
                          type="button"
                          onClick={() => updateBoxFont(selected.id, { align: al })}
                          aria-label={`Align ${al}`}
                          className={`flex-1 flex items-center justify-center py-1 rounded ${
                            selected.font.align === al
                              ? "bg-[#F4F4F5] text-[#18181B]"
                              : "text-[#71717A] hover:text-[#18181B]"
                          }`}
                        >
                          {al === "left" ? (
                            <AlignLeft className="w-3.5 h-3.5" />
                          ) : al === "center" ? (
                            <AlignCenter className="w-3.5 h-3.5" />
                          ) : (
                            <AlignRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                </section>

                {/* 4. Color & Surface Erase */}
                <section className="space-y-2.5 pt-2 border-t border-[#E4E4E7]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
                      Color & Surface Erase
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setTool("eyedropper")}
                        title="Sample color from canvas (I)"
                        aria-label="Sample color from canvas"
                        className="p-1 rounded border border-[#E4E4E7] text-[#71717A] hover:text-[#18181B]"
                      >
                        <Pipette className="w-3 h-3" />
                      </button>
                      <input
                        type="color"
                        aria-label="Text color picker"
                        value={selected.font.color}
                        onChange={(e) => updateBoxFont(selected.id, { color: e.target.value })}
                        className="h-6 w-6 cursor-pointer rounded border border-[#E4E4E7] bg-transparent p-0"
                      />
                      <span className="font-mono-tabular text-[11px] text-[#18181B]">
                        {selected.font.color}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1 rounded-md border border-[#E4E4E7] bg-[#F8F8F7] p-0.5">
                    {ERASE_MODES.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => updateBoxEraseMode(selected.id, m.id)}
                        className={`rounded py-1 text-[11px] font-medium transition-colors ${
                          selected.eraseMode === m.id
                            ? "bg-[#FFFFFF] text-[#18181B] shadow-2xs"
                            : "text-[#71717A] hover:text-[#18181B]"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </section>

                {/* 5. Collapsible Finish & Effects */}
                <section className="pt-2 border-t border-[#E4E4E7]">
                  <button
                    type="button"
                    onClick={() => setEffectsOpen(!effectsOpen)}
                    className="w-full flex items-center justify-between py-1 text-[11px] font-medium uppercase tracking-wider text-[#71717A] hover:text-[#18181B]"
                  >
                    <span>Finish & Effects</span>
                    {effectsOpen ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {effectsOpen && (
                    <div className="mt-2.5 space-y-2.5">
                      <SliderRow
                        label="Opacity"
                        value={Math.round(selected.effects.opacity * 100)}
                        unit="%"
                        min={10}
                        max={100}
                        step={5}
                        onChange={(v) => updateBoxEffects(selected.id, { opacity: v / 100 })}
                      />
                      <SliderRow
                        label="Softness"
                        value={selected.effects.softness}
                        unit="px"
                        min={0}
                        max={2}
                        step={0.1}
                        onChange={(v) => updateBoxEffects(selected.id, { softness: v })}
                      />
                      <SliderRow
                        label="Film Grain"
                        value={selected.effects.grain}
                        unit=""
                        min={0}
                        max={20}
                        step={1}
                        onChange={(v) => updateBoxEffects(selected.id, { grain: v })}
                      />
                      <div className="flex items-center gap-3 pt-1">
                        <label className="inline-flex items-center gap-1.5 text-[12px] text-[#18181B]">
                          <input
                            type="checkbox"
                            checked={selected.effects.shadow}
                            onChange={(e) =>
                              updateBoxEffects(selected.id, { shadow: e.target.checked })
                            }
                            className="rounded border-[#E4E4E7] accent-[#2563EB]"
                          />
                          Shadow
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-[12px] text-[#18181B]">
                          <input
                            type="checkbox"
                            checked={selected.effects.outline}
                            onChange={(e) =>
                              updateBoxEffects(selected.id, { outline: e.target.checked })
                            }
                            className="rounded border-[#E4E4E7] accent-[#2563EB]"
                          />
                          Outline
                        </label>
                      </div>
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </div>

      {/* Margin Stepper Popup for Size / Track (prevents mobile input distortion) */}
      {selected && metricPopup && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={metricPopup === "size" ? "Adjust Font Size" : "Adjust Letter Tracking"}
          onClick={() => setMetricPopup(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#18181B]/25 backdrop-blur-[1px] p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[320px] rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] p-4 shadow-[0_20px_50px_rgba(24,24,27,0.18)] space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-semibold text-[#18181B]">
                {metricPopup === "size" ? "Font Size" : "Letter Tracking"}
              </span>
              <button
                type="button"
                onClick={() => setMetricPopup(null)}
                aria-label="Close adjuster"
                className="p-1 rounded text-[#71717A] hover:text-[#18181B]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[#E4E4E7] bg-[#F8F8F7] py-2.5 text-center font-mono-tabular text-[22px] font-semibold text-[#18181B]">
              {metricPopup === "size"
                ? `${selected.font.sizePx} px`
                : `${selected.font.letterSpacingPx} px`}
            </div>

            <div className="grid grid-cols-6 gap-1">
              {(metricPopup === "size"
                ? [-5, -1, -0.5, 0.5, 1, 5]
                : [-2, -0.5, -0.1, 0.1, 0.5, 2]
              ).map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => {
                    if (metricPopup === "size") {
                      const next = Math.max(
                        6,
                        Math.min(240, Math.round((selected.font.sizePx + delta) * 2) / 2)
                      );
                      updateBoxFont(selected.id, { sizePx: next });
                    } else {
                      const next = Math.max(
                        -5,
                        Math.min(20, Math.round((selected.font.letterSpacingPx + delta) * 10) / 10)
                      );
                      updateBoxFont(selected.id, { letterSpacingPx: next });
                    }
                  }}
                  className="rounded-md border border-[#E4E4E7] bg-[#FFFFFF] py-2 font-mono-tabular text-[11px] font-medium text-[#18181B] hover:bg-[#F4F4F5] active:scale-95 transition-transform"
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>

            <input
              type="range"
              min={metricPopup === "size" ? 6 : -5}
              max={metricPopup === "size" ? 240 : 20}
              step={metricPopup === "size" ? 0.5 : 0.1}
              value={
                metricPopup === "size"
                  ? selected.font.sizePx
                  : selected.font.letterSpacingPx
              }
              onChange={(e) => {
                const v = Number(e.target.value);
                if (metricPopup === "size") updateBoxFont(selected.id, { sizePx: v });
                else updateBoxFont(selected.id, { letterSpacingPx: v });
              }}
              className="w-full h-1.5 bg-[#E4E4E7] rounded-lg appearance-none cursor-pointer accent-[#2563EB]"
            />

            <div className="flex items-center justify-between gap-2 pt-1">
              {metricPopup === "track" ? (
                <button
                  type="button"
                  onClick={() => updateBoxFont(selected.id, { letterSpacingPx: 0 })}
                  className="rounded-md border border-[#E4E4E7] px-3 py-1.5 text-[12px] font-medium text-[#71717A] hover:text-[#18181B]"
                >
                  Reset 0
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setMetricPopup(null)}
                className="rounded-md bg-[#18181B] px-4 py-1.5 text-[12px] font-medium text-[#FFFFFF] hover:bg-[#27272A]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

function SliderRow({
  label,
  value,
  unit,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-[#71717A]">{label}</span>
        <span className="font-mono-tabular text-[#18181B]">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full h-1 bg-[#E4E4E7] rounded-lg appearance-none cursor-pointer accent-[#18181B]"
      />
    </div>
  );
}
