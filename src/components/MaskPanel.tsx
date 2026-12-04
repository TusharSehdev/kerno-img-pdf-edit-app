"use client";

import React, { useMemo, useState } from "react";
import { ShieldAlert, Sparkles, Trash2 } from "lucide-react";
import { useEditorStore } from "@/store/useEditorStore";
import {
  detectSensitiveDataInBoxes,
  formatMaskedValue,
  type MaskStyle,
  type SensitiveCategory,
  type SensitiveMatch,
} from "@/lib/masking/sensitiveDetector";

const MASK_STYLES: Array<{ id: MaskStyle; label: string; desc: string }> = [
  { id: "solid", label: "Solid Bar", desc: "Opaque redaction bar" },
  { id: "blur", label: "Blur", desc: "Gaussian privacy blur" },
  { id: "pixelate", label: "Pixelate", desc: "Mosaic block grid" },
  { id: "crosshatch", label: "Hatch", desc: "Diagonal stripe redaction" },
  { id: "pseudonym", label: "Pseudonym", desc: "Mask ••• or fake data" },
  { id: "whiteout", label: "Whiteout", desc: "Seamless paper erase" },
];

const CATEGORY_FILTERS: Array<{ id: SensitiveCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "ip", label: "IP" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "card", label: "Card" },
  { id: "ssn", label: "SSN" },
  { id: "key", label: "Keys" },
  { id: "iban", label: "IBAN" },
];

const COLOR_PRESETS = ["#18181B", "#27272A", "#2563EB", "#DC2626", "#FFFFFF"];

export function MaskPanel() {
  const [catFilter, setCatFilter] = useState<SensitiveCategory | "all">("all");

  const currentPageIndex = useEditorStore((s) => s.currentPageIndex);
  const boxesByPage = useEditorStore((s) => s.boxesByPage);
  const masksByPage = useEditorStore((s) => s.masksByPage);
  const selectedMaskId = useEditorStore((s) => s.selectedMaskId);
  const setSelectedMaskId = useEditorStore((s) => s.setSelectedMaskId);
  const setTool = useEditorStore((s) => s.setTool);

  const defaultMaskStyle = useEditorStore((s) => s.defaultMaskStyle);
  const defaultMaskColor = useEditorStore((s) => s.defaultMaskColor);
  const defaultMaskIntensity = useEditorStore((s) => s.defaultMaskIntensity);
  const defaultMaskUseSynthetic = useEditorStore((s) => s.defaultMaskUseSynthetic);

  const setDefaultMaskStyle = useEditorStore((s) => s.setDefaultMaskStyle);
  const setDefaultMaskColor = useEditorStore((s) => s.setDefaultMaskColor);
  const setDefaultMaskIntensity = useEditorStore((s) => s.setDefaultMaskIntensity);
  const setDefaultMaskUseSynthetic = useEditorStore((s) => s.setDefaultMaskUseSynthetic);

  const addMaskRegion = useEditorStore((s) => s.addMaskRegion);
  const addMaskRegionsBatch = useEditorStore((s) => s.addMaskRegionsBatch);
  const updateMaskRegion = useEditorStore((s) => s.updateMaskRegion);
  const deleteMaskRegion = useEditorStore((s) => s.deleteMaskRegion);
  const clearMasksOnPage = useEditorStore((s) => s.clearMasksOnPage);

  const boxes = boxesByPage[currentPageIndex] ?? [];
  const masks = masksByPage[currentPageIndex] ?? [];
  const selectedMask = masks.find((m) => m.id === selectedMaskId) ?? null;

  const sensitiveMatches = useMemo(
    () => detectSensitiveDataInBoxes(boxes, catFilter),
    [boxes, catFilter]
  );

  const activeStyle = selectedMask ? selectedMask.style : defaultMaskStyle;
  const activeColor = selectedMask ? selectedMask.color : defaultMaskColor;
  const activeIntensity = selectedMask ? selectedMask.intensity : defaultMaskIntensity;

  const buildMaskFromMatch = (m: SensitiveMatch) => ({
    box: { ...m.box },
    style: defaultMaskStyle,
    intensity: defaultMaskIntensity,
    color: defaultMaskColor,
    radius: 2,
    label: "",
    replacementText: defaultMaskUseSynthetic ? m.syntheticPreview : m.maskedPreview,
    fontFamily: m.fontFamily,
    fontSizePx: m.fontSizePx,
    fontWeight: m.fontWeight,
    textColor: m.textColor,
    category: m.category,
    matchedValue: m.value,
    sourceBoxId: m.sourceBoxId,
  });

  const handleStyleSelect = (style: MaskStyle) => {
    setDefaultMaskStyle(style);
    if (selectedMask) {
      let replacement = selectedMask.replacementText;
      if (
        style === "pseudonym" &&
        selectedMask.matchedValue &&
        selectedMask.category &&
        selectedMask.category !== "manual"
      ) {
        replacement = formatMaskedValue(
          selectedMask.matchedValue,
          selectedMask.category,
          defaultMaskUseSynthetic
        );
      }
      updateMaskRegion(selectedMask.id, { style, replacementText: replacement });
    }
  };

  return (
    <div className="space-y-4">
      {/* Quick Draw Mask Tool CTA */}
      <div className="rounded-lg border border-[#E4E4E7] bg-[#F8F8F7] p-2.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[12px] font-medium text-[#18181B]">Manual Mask Tool</div>
          <div className="text-[11px] text-[#71717A] truncate">
            Drag anywhere on canvas or tap a text box
          </div>
        </div>
        <button
          type="button"
          onClick={() => setTool("mask")}
          className="shrink-0 inline-flex items-center gap-1 rounded-md bg-[#18181B] px-2.5 py-1.5 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#27272A]"
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          <span>Draw (M)</span>
        </button>
      </div>

      {/* Mask Style Selector (6 modes) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
            {selectedMask ? "Selected Mask Style" : "Masking Style"}
          </span>
          {selectedMask && (
            <button
              type="button"
              onClick={() => deleteMaskRegion(selectedMask.id)}
              title="Delete selected mask"
              className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline"
            >
              <Trash2 className="w-3 h-3" />
              Remove
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {MASK_STYLES.map((opt) => {
            const active = activeStyle === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleStyleSelect(opt.id)}
                title={opt.desc}
                aria-pressed={active}
                className={`rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? "border-[#2563EB] bg-[#2563EB]/10 text-[#2563EB]"
                    : "border-[#E4E4E7] bg-[#FFFFFF] text-[#18181B] hover:bg-[#F8F8F7]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Style-specific controls */}
        {(activeStyle === "solid" || activeStyle === "crosshatch") && (
          <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#71717A]">Color</span>
              <div className="flex items-center gap-1.5">
                {COLOR_PRESETS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setDefaultMaskColor(c);
                      if (selectedMask) updateMaskRegion(selectedMask.id, { color: c });
                    }}
                    aria-label={`Mask color ${c}`}
                    style={{ backgroundColor: c }}
                    className={`h-5 w-5 rounded-full border ${
                      activeColor.toUpperCase() === c
                        ? "ring-2 ring-[#2563EB] ring-offset-1 border-[#18181B]"
                        : "border-[#D4D4D8]"
                    }`}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom mask color"
                  value={activeColor}
                  onChange={(e) => {
                    setDefaultMaskColor(e.target.value);
                    if (selectedMask)
                      updateMaskRegion(selectedMask.id, { color: e.target.value });
                  }}
                  className="h-5 w-5 cursor-pointer rounded border border-[#E4E4E7] bg-transparent p-0"
                />
              </div>
            </div>

            {selectedMask && activeStyle === "solid" && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#71717A]">Stamp</span>
                  <input
                    type="text"
                    value={selectedMask.label}
                    onChange={(e) =>
                      updateMaskRegion(selectedMask.id, { label: e.target.value }, false)
                    }
                    placeholder="Optional (e.g. REDACTED)"
                    className="w-40 rounded border border-[#E4E4E7] bg-[#F8F8F7] px-2 py-1 text-[11px] text-[#18181B] focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#71717A]">Radius</span>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={1}
                    value={selectedMask.radius}
                    onChange={(e) =>
                      updateMaskRegion(
                        selectedMask.id,
                        { radius: Number(e.target.value) },
                        false
                      )
                    }
                    className="w-32 h-1 bg-[#E4E4E7] rounded-lg appearance-none cursor-pointer accent-[#18181B]"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {(activeStyle === "blur" || activeStyle === "pixelate") && (
          <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-[#71717A]">
                {activeStyle === "blur" ? "Blur Radius" : "Pixel Block Size"}
              </span>
              <span className="font-mono-tabular text-[#18181B]">{activeIntensity}px</span>
            </div>
            <input
              type="range"
              min={4}
              max={28}
              step={1}
              value={activeIntensity}
              onChange={(e) => {
                const v = Number(e.target.value);
                setDefaultMaskIntensity(v);
                if (selectedMask) updateMaskRegion(selectedMask.id, { intensity: v }, false);
              }}
              className="w-full h-1 bg-[#E4E4E7] rounded-lg appearance-none cursor-pointer accent-[#2563EB]"
            />
          </div>
        )}

        {activeStyle === "pseudonym" && (
          <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] p-2.5 space-y-2">
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#E4E4E7] bg-[#F8F8F7] p-0.5">
              <button
                type="button"
                onClick={() => {
                  setDefaultMaskUseSynthetic(false);
                  if (
                    selectedMask &&
                    selectedMask.matchedValue &&
                    selectedMask.category &&
                    selectedMask.category !== "manual"
                  ) {
                    updateMaskRegion(selectedMask.id, {
                      replacementText: formatMaskedValue(
                        selectedMask.matchedValue,
                        selectedMask.category,
                        false
                      ),
                    });
                  }
                }}
                className={`rounded py-1 text-[11px] font-medium ${
                  !defaultMaskUseSynthetic
                    ? "bg-[#FFFFFF] text-[#18181B] shadow-2xs"
                    : "text-[#71717A]"
                }`}
              >
                Mask (•••)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDefaultMaskUseSynthetic(true);
                  if (
                    selectedMask &&
                    selectedMask.matchedValue &&
                    selectedMask.category &&
                    selectedMask.category !== "manual"
                  ) {
                    updateMaskRegion(selectedMask.id, {
                      replacementText: formatMaskedValue(
                        selectedMask.matchedValue,
                        selectedMask.category,
                        true
                      ),
                    });
                  }
                }}
                className={`rounded py-1 text-[11px] font-medium ${
                  defaultMaskUseSynthetic
                    ? "bg-[#FFFFFF] text-[#18181B] shadow-2xs"
                    : "text-[#71717A]"
                }`}
              >
                Synthetic Data
              </button>
            </div>
            {selectedMask && (
              <input
                type="text"
                aria-label="Replacement mask text"
                value={selectedMask.replacementText}
                onChange={(e) =>
                  updateMaskRegion(
                    selectedMask.id,
                    { replacementText: e.target.value },
                    false
                  )
                }
                className="w-full rounded border border-[#E4E4E7] bg-[#F8F8F7] px-2 py-1 text-[12px] text-[#18181B] focus:outline-none focus:ring-1 focus:ring-[#2563EB]"
              />
            )}
          </div>
        )}
      </section>

      {/* Auto-Detected Sensitive Data (IPs, Emails, Phones, Cards, SSNs, Keys) */}
      <section className="space-y-2 pt-2 border-t border-[#E4E4E7]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
            <Sparkles className="w-3 h-3 text-[#2563EB]" />
            Critical Data ({sensitiveMatches.length})
          </span>
          {sensitiveMatches.length > 0 && (
            <button
              type="button"
              onClick={() => addMaskRegionsBatch(sensitiveMatches.map(buildMaskFromMatch))}
              className="rounded bg-[#2563EB] px-2 py-1 text-[11px] font-medium text-[#FFFFFF] hover:bg-[#1D4ED8] transition-colors"
            >
              Mask All ({sensitiveMatches.length})
            </button>
          )}
        </div>

        {/* Category Filter Pills */}
        <div className="flex flex-wrap gap-1">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCatFilter(cat.id)}
              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                catFilter === cat.id
                  ? "border-[#18181B] bg-[#18181B] text-[#FFFFFF]"
                  : "border-[#E4E4E7] bg-[#FFFFFF] text-[#71717A] hover:text-[#18181B]"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {sensitiveMatches.length === 0 ? (
          <p className="rounded-md border border-[#E4E4E7] bg-[#F8F8F7] px-3 py-3 text-[11px] text-[#71717A] text-center">
            No {catFilter === "all" ? "IPs, PII, or secrets" : catFilter.toUpperCase()} detected on this page. Use <strong>Draw (M)</strong> to mask any region manually.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
            {sensitiveMatches.map((m) => {
              const alreadyMasked = masks.some(
                (ex) => ex.sourceBoxId === m.sourceBoxId && ex.matchedValue === m.value
              );
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono-tabular text-[9px] uppercase px-1 py-0.2 rounded bg-[#2563EB]/10 text-[#2563EB]">
                        {m.category}
                      </span>
                      <span className="font-mono-tabular text-[11px] font-medium text-[#18181B] truncate">
                        {m.value}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={alreadyMasked}
                    onClick={() => addMaskRegion(buildMaskFromMatch(m))}
                    className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-medium ${
                      alreadyMasked
                        ? "border-[#E4E4E7] bg-[#F4F4F5] text-[#A1A1AA]"
                        : "border-[#E4E4E7] bg-[#FFFFFF] text-[#18181B] hover:border-[#2563EB] hover:text-[#2563EB]"
                    }`}
                  >
                    {alreadyMasked ? "Masked" : "Mask"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Active Masks on Current Page */}
      {masks.length > 0 && (
        <section className="space-y-2 pt-2 border-t border-[#E4E4E7]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[#71717A]">
              Active Masks ({masks.length})
            </span>
            <button
              type="button"
              onClick={clearMasksOnPage}
              className="text-[11px] text-[#71717A] hover:text-red-600"
            >
              Clear All
            </button>
          </div>
          <div className="space-y-1">
            {masks.map((m, idx) => (
              <div
                key={m.id}
                className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 ${
                  m.id === selectedMaskId
                    ? "border-[#2563EB] bg-[#2563EB]/5"
                    : "border-[#E4E4E7] bg-[#FFFFFF]"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedMaskId(m.id)}
                  className="min-w-0 flex-1 text-left flex items-center gap-1.5"
                >
                  <span className="font-mono-tabular text-[10px] uppercase px-1.5 py-0.5 rounded bg-[#F4F4F5] text-[#18181B] shrink-0">
                    {m.style}
                  </span>
                  <span className="text-[11px] text-[#71717A] truncate">
                    {m.matchedValue || `Region ${idx + 1}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteMaskRegion(m.id)}
                  aria-label={`Delete mask ${idx + 1}`}
                  className="p-1 text-[#71717A] hover:text-red-600"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
