"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  FileText,
  FolderOpen,
  Layers,
  ScanText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

interface WelcomeScreenProps {
  onStartEditing: () => void;
  onOpenFile: (file: File) => void;
}

export function WelcomeScreen({ onStartEditing, onOpenFile }: WelcomeScreenProps) {
  const [introDone, setIntroDone] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setIntroDone(true), 1150);
    return () => clearTimeout(timer);
  }, []);

  if (!introDone) {
    return (
      <div
        onClick={() => setIntroDone(true)}
        className="kerno-canvas-mat min-h-[100dvh] w-full flex flex-col items-center justify-center px-4 select-none cursor-pointer"
        aria-label="Kerno startup animation"
      >
        <div className="flex flex-col items-center gap-4">
          <div className="rounded-2xl border border-[#E4E4E7] bg-[#FFFFFF] p-5 shadow-[0_16px_44px_rgba(24,24,27,0.08)]">
            <svg
              width="64"
              height="64"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <path
                d="M8.5 7.5H11V24.5H8.5"
                stroke="#18181B"
                strokeWidth="1.75"
                strokeLinecap="square"
                className="kerno-draw-path"
              />
              <path
                d="M11.1 7.5V24.5"
                stroke="#18181B"
                strokeWidth="2.25"
                className="kerno-draw-path"
                style={{ animationDelay: "120ms" }}
              />
              <path
                d="M22.5 7.5L13.8 16L22.5 24.5"
                stroke="#18181B"
                strokeWidth="2.25"
                strokeLinecap="square"
                strokeLinejoin="miter"
                className="kerno-draw-path"
                style={{ animationDelay: "220ms" }}
              />
              <rect
                x="22.75"
                y="14.75"
                width="2.5"
                height="2.5"
                rx="0.5"
                fill="#2563EB"
                className="animate-kerno-blur-fade"
                style={{ animationDelay: "420ms" }}
              />
            </svg>
          </div>

          <div
            className="animate-kerno-blur-fade text-center"
            style={{ animationDelay: "260ms" }}
          >
            <span className="text-[22px] font-semibold tracking-tight text-[#18181B]">
              Kerno
            </span>
            <p className="mt-1 font-mono-tabular text-[11px] uppercase tracking-[0.18em] text-[#71717A]">
              Type &amp; Document Studio
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="kerno-canvas-mat min-h-[100dvh] w-full overflow-x-hidden flex flex-col">
      {/* Minimal Top Bar */}
      <header className="h-12 w-full bg-[#FFFFFF]/90 backdrop-blur-sm border-b border-[#E4E4E7] px-4 flex items-center justify-between shrink-0">
        <BrandLogo size={22} showWordmark />
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 font-mono-tabular text-[11px] text-[#71717A]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
            Zero-Persistence Privacy
          </span>
          <button
            type="button"
            onClick={onStartEditing}
            className="rounded-md bg-[#18181B] px-3 py-1.5 text-[12px] font-medium text-[#FFFFFF] hover:bg-[#27272A] transition-colors"
          >
            Start Editing
          </button>
        </div>
      </header>

      {/* Welcome Hero + Studio Showcase */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* Left: Kinetic Typography Hero */}
          <div className="lg:col-span-6 space-y-5 text-center lg:text-left">
            <div
              className="animate-kerno-blur-fade inline-flex items-center gap-2 rounded-full border border-[#E4E4E7] bg-[#FFFFFF] px-3 py-1 text-[11px] font-medium text-[#71717A] shadow-2xs"
              style={{ animationDelay: "40ms" }}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-[#2563EB]" />
              <span>100% Client-Side · Browser RAM Only</span>
            </div>

            <h1
              className="animate-kerno-blur-fade text-[34px] sm:text-[46px] font-semibold tracking-tight text-[#18181B] leading-[1.08]"
              style={{ animationDelay: "140ms" }}
            >
              Edit text inside{" "}
              <span className="text-[#2563EB]">PDFs &amp; images</span>{" "}
              like native layers.
            </h1>

            <p
              className="animate-kerno-blur-fade text-[14px] sm:text-[15px] text-[#71717A] leading-relaxed max-w-lg mx-auto lg:mx-0"
              style={{ animationDelay: "240ms" }}
            >
              Drop any PDF or raster image to detect lines and words, match the exact typeface and pixel size, erase backgrounds cleanly, and export without uploading a single byte.
            </p>

            {/* Primary CTA Row */}
            <div
              className="animate-kerno-blur-fade flex flex-wrap items-center justify-center lg:justify-start gap-2.5 pt-1"
              style={{ animationDelay: "340ms" }}
            >
              <button
                type="button"
                onClick={onStartEditing}
                className="inline-flex items-center gap-2 rounded-lg bg-[#18181B] px-5 py-2.5 text-[13px] font-medium text-[#FFFFFF] shadow-sm hover:bg-[#27272A] active:scale-[0.98] transition-all"
              >
                <span>Start Editing</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) onOpenFile(file);
                }}
                className="hidden"
                aria-label="Open file from welcome page"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E4E4E7] bg-[#FFFFFF] px-4 py-2.5 text-[13px] font-medium text-[#18181B] hover:bg-[#F8F8F7] active:scale-[0.98] transition-all"
              >
                <FolderOpen className="w-4 h-4 text-[#71717A]" />
                <span>Open PDF / Image</span>
              </button>
            </div>

            {/* Feature Strip */}
            <div
              className="animate-kerno-blur-fade grid grid-cols-3 gap-2 pt-3 max-w-md mx-auto lg:mx-0 text-left"
              style={{ animationDelay: "440ms" }}
            >
              <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5">
                <FileText className="w-3.5 h-3.5 text-[#2563EB] mb-1" />
                <div className="text-[11px] font-medium text-[#18181B]">Vector PDF</div>
                <div className="text-[10px] text-[#71717A]">Fontkit embed</div>
              </div>
              <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5">
                <ScanText className="w-3.5 h-3.5 text-[#18181B] mb-1" />
                <div className="text-[11px] font-medium text-[#18181B]">Dual OCR</div>
                <div className="text-[10px] text-[#71717A]">Lines &amp; Words</div>
              </div>
              <div className="rounded-lg border border-[#E4E4E7] bg-[#FFFFFF]/80 p-2.5">
                <Layers className="w-3.5 h-3.5 text-[#18181B] mb-1" />
                <div className="text-[11px] font-medium text-[#18181B]">Font &amp; Size</div>
                <div className="text-[10px] text-[#71717A]">SSIM + Chamfer</div>
              </div>
            </div>
          </div>

          {/* Right: Application Studio Preview Card */}
          <div
            className="lg:col-span-6 animate-kerno-blur-fade"
            style={{ animationDelay: "300ms" }}
          >
            <div className="rounded-xl border border-[#E4E4E7] bg-[#FFFFFF] shadow-[0_20px_50px_rgba(24,24,27,0.10)] overflow-hidden">
              {/* Mock Studio Header */}
              <div className="h-9 border-b border-[#E4E4E7] px-3 flex items-center justify-between bg-[#FFFFFF]">
                <div className="flex items-center gap-2">
                  <BrandLogo size={16} showWordmark />
                  <span className="font-mono-tabular text-[9px] uppercase px-1.5 py-0.5 rounded bg-[#F8F8F7] border border-[#E4E4E7] text-[#71717A]">
                    PDF
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-10 rounded bg-[#F4F4F5]" />
                  <span className="rounded bg-[#18181B] px-2 py-0.5 text-[10px] font-medium text-[#FFFFFF]">
                    Export
                  </span>
                </div>
              </div>

              {/* Mock Studio Workspace */}
              <div className="grid grid-cols-12 min-h-[260px] sm:min-h-[300px]">
                {/* Canvas Preview */}
                <div className="col-span-7 kerno-canvas-mat p-4 sm:p-5 flex items-center justify-center relative">
                  <div className="w-full max-w-[220px] rounded-md border border-[#E4E4E7] bg-[#FFFFFF] p-4 shadow-sm space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-semibold tracking-wider text-[#71717A]">
                        SPECIMEN
                      </span>
                      <span className="font-mono-tabular text-[9px] text-[#A1A1AA]">
                        01 / 01
                      </span>
                    </div>

                    {/* Selected Swiss Blue Box */}
                    <div className="relative rounded border-2 border-[#2563EB] bg-[#2563EB]/5 px-2 py-1">
                      <span className="text-[15px] font-semibold tracking-tight text-[#18181B]">
                        Swiss Form
                      </span>
                      <span className="absolute -top-1 -left-1 h-2 w-2 rounded-[1px] bg-[#FFFFFF] border border-[#2563EB]" />
                      <span className="absolute -top-1 -right-1 h-2 w-2 rounded-[1px] bg-[#FFFFFF] border border-[#2563EB]" />
                      <span className="absolute -bottom-1 -left-1 h-2 w-2 rounded-[1px] bg-[#FFFFFF] border border-[#2563EB]" />
                      <span className="absolute -bottom-1 -right-1 h-2 w-2 rounded-[1px] bg-[#FFFFFF] border border-[#2563EB]" />
                    </div>

                    <div className="space-y-1.5">
                      <div className="h-2 w-4/5 rounded bg-[#F4F4F5]" />
                      <div className="h-2 w-3/5 rounded bg-[#F4F4F5]" />
                    </div>
                  </div>
                </div>

                {/* Inspector Preview */}
                <div className="col-span-5 border-l border-[#E4E4E7] bg-[#FFFFFF] p-3 space-y-3">
                  <div className="flex items-center gap-2 border-b border-[#E4E4E7] pb-2 text-[10px] font-medium text-[#18181B]">
                    <span className="border-b-2 border-[#18181B] pb-1 -mb-2.5">Inspector</span>
                    <span className="text-[#A1A1AA]">Text</span>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[9px] uppercase tracking-wider text-[#71717A]">
                      Text
                    </div>
                    <div className="rounded border border-[#E4E4E7] px-2 py-1 text-[11px] font-medium text-[#18181B]">
                      Swiss Form
                    </div>
                  </div>

                  {/* Glyph Overlap Preview */}
                  <div className="rounded border border-[#E4E4E7] bg-[#18181B] p-2 space-y-1">
                    <div className="flex items-center justify-between text-[9px] text-zinc-300">
                      <span>Inter 600</span>
                      <span className="font-mono-tabular text-emerald-400">96.4%</span>
                    </div>
                    <div className="flex items-center justify-center py-1 text-[13px] font-semibold tracking-tight">
                      <span className="text-white">Swiss</span>
                      <span className="ml-1 text-cyan-400/80">Form</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                    <div className="rounded border border-[#E4E4E7] px-1.5 py-1 flex justify-between">
                      <span className="text-[#71717A]">Size</span>
                      <span className="font-mono-tabular text-[#18181B]">24</span>
                    </div>
                    <div className="rounded border border-[#E4E4E7] px-1.5 py-1 flex justify-between">
                      <span className="text-[#71717A]">Track</span>
                      <span className="font-mono-tabular text-[#18181B]">0</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
