import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { splitLinesToWords } from "@/lib/pdf/pdfParser";
import { buildOcrTextBoxes, type OcrRawLine } from "@/lib/ocr/tesseractEngine";
import { zeroUint8Array, registerCleanupTask } from "@/lib/security/ephemeralCleanup";
import { sanitizeFilename, sanitizeFontName, sanitizeHexColor } from "@/lib/security/sanitize";
import type { MaskRegion, MaskStyle } from "@/lib/masking/sensitiveDetector";
import type {
  BoundingBox,
  CustomFontEntry,
  DocumentMode,
  EraseMode,
  FinishEffects,
  FontStyleSpec,
  GranularityMode,
  InspectorTab,
  PdfPageRender,
  TextBoxItem,
  ToolMode,
} from "@/types/editor";

const MAX_HISTORY = 50;

interface HistorySnapshot {
  boxesByPage: Record<number, TextBoxItem[]>;
  masksByPage: Record<number, MaskRegion[]>;
  selectedId: string | null;
  selectedMaskId: string | null;
}

interface EditorState {
  // Document state
  mode: DocumentMode;
  filename: string;
  pages: PdfPageRender[];
  currentPageIndex: number;
  pdfBytes: Uint8Array | null;

  // Detection & Granularity
  granularity: GranularityMode;
  pdfLineBoxesByPage: Record<number, TextBoxItem[]>;
  ocrRawLinesByPage: Record<number, OcrRawLine[]>;
  boxesByPage: Record<number, TextBoxItem[]>;
  masksByPage: Record<number, MaskRegion[]>;

  // Masking defaults
  defaultMaskStyle: MaskStyle;
  defaultMaskColor: string;
  defaultMaskIntensity: number;
  defaultMaskUseSynthetic: boolean;

  // Viewport & Tools
  tool: ToolMode;
  zoom: number; // 0.25 .. 3.0
  panX: number;
  panY: number;
  showBoxes: boolean;
  isComparingOriginal: boolean;
  isScanning: boolean;
  scanStatus: string;

  // Selection & Inspector
  selectedId: string | null;
  selectedMaskId: string | null;
  activeTab: InspectorTab;
  customFonts: CustomFontEntry[];

  // Bounded 50-step Undo/Redo
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  // Actions
  setDocument: (payload: {
    mode: DocumentMode;
    filename: string;
    pages: PdfPageRender[];
    pdfBytes: Uint8Array | null;
    boxesByPage: Record<number, TextBoxItem[]>;
    pdfLineBoxesByPage?: Record<number, TextBoxItem[]>;
    ocrRawLinesByPage?: Record<number, OcrRawLine[]>;
  }) => void;
  setPageIndex: (index: number) => void;
  setGranularity: (granularity: GranularityMode) => void;
  setTool: (tool: ToolMode) => void;
  setZoom: (zoom: number) => void;
  setPan: (panX: number, panY: number) => void;
  setShowBoxes: (show: boolean) => void;
  setComparingOriginal: (comparing: boolean) => void;
  setScanning: (scanning: boolean, status?: string) => void;
  setSelectedId: (id: string | null) => void;
  setSelectedMaskId: (id: string | null) => void;
  setActiveTab: (tab: InspectorTab) => void;
  addCustomFont: (font: CustomFontEntry) => void;
  setPageBoxes: (pageIndex: number, boxes: TextBoxItem[], rawLines?: OcrRawLine[] | null) => void;

  // Box Mutations
  updateBoxText: (id: string, text: string) => void;
  updateBoxFont: (id: string, patch: Partial<FontStyleSpec>) => void;
  updateBoxEraseMode: (id: string, eraseMode: EraseMode) => void;
  updateBoxEffects: (id: string, patch: Partial<FinishEffects>) => void;
  updateBoxGeometry: (id: string, box: BoundingBox, recordHistory?: boolean) => void;
  setBoxMatchMeta: (
    id: string,
    score: number,
    candidates: TextBoxItem["matchedCandidates"]
  ) => void;
  applyAnalyzedStyle: (
    id: string,
    fontPatch: Partial<FontStyleSpec>,
    grain: number,
    score?: number,
    candidates?: TextBoxItem["matchedCandidates"]
  ) => void;
  deleteBox: (id: string) => void;
  restoreBox: (id: string) => void;
  addManualBox: (box: BoundingBox) => void;

  // Mask Mutations
  setDefaultMaskStyle: (style: MaskStyle) => void;
  setDefaultMaskColor: (color: string) => void;
  setDefaultMaskIntensity: (intensity: number) => void;
  setDefaultMaskUseSynthetic: (useSynthetic: boolean) => void;
  addMaskRegion: (mask: Omit<MaskRegion, "id" | "pageIndex">) => string;
  addMaskRegionsBatch: (masks: Array<Omit<MaskRegion, "id" | "pageIndex">>) => void;
  updateMaskRegion: (id: string, patch: Partial<MaskRegion>, recordHistory?: boolean) => void;
  updateMaskGeometry: (id: string, box: BoundingBox, recordHistory?: boolean) => void;
  deleteMaskRegion: (id: string) => void;
  clearMasksOnPage: () => void;

  pushHistoryCheckpoint: () => void;
  undo: () => void;
  redo: () => void;
  wipeAllMemory: () => void;
}

function cloneBoxesMap(map: Record<number, TextBoxItem[]>): Record<number, TextBoxItem[]> {
  const out: Record<number, TextBoxItem[]> = {};
  for (const [k, list] of Object.entries(map)) {
    out[Number(k)] = list.map((b) => ({
      ...b,
      originalBox: { ...b.originalBox },
      box: { ...b.box },
      font: { ...b.font },
      effects: { ...b.effects },
    }));
  }
  return out;
}

function cloneMasksMap(map: Record<number, MaskRegion[]>): Record<number, MaskRegion[]> {
  const out: Record<number, MaskRegion[]> = {};
  for (const [k, list] of Object.entries(map)) {
    out[Number(k)] = list.map((m) => ({
      ...m,
      box: { ...m.box },
    }));
  }
  return out;
}

function pushPast(state: EditorState) {
  state.historyPast.push({
    boxesByPage: cloneBoxesMap(state.boxesByPage),
    masksByPage: cloneMasksMap(state.masksByPage),
    selectedId: state.selectedId,
    selectedMaskId: state.selectedMaskId,
  });
  if (state.historyPast.length > MAX_HISTORY) {
    state.historyPast.shift();
  }
  state.historyFuture = [];
}

export const useEditorStore = create<EditorState>()(
  immer((set, get) => ({
    mode: "pdf",
    filename: "No document loaded",
    pages: [],
    currentPageIndex: 0,
    pdfBytes: null,

    granularity: "lines",
    pdfLineBoxesByPage: {},
    ocrRawLinesByPage: {},
    boxesByPage: {},
    masksByPage: {},

    defaultMaskStyle: "solid",
    defaultMaskColor: "#18181B",
    defaultMaskIntensity: 10,
    defaultMaskUseSynthetic: false,

    tool: "select",
    zoom: 0.72,
    panX: 0,
    panY: 0,
    showBoxes: true,
    isComparingOriginal: false,
    isScanning: false,
    scanStatus: "",

    selectedId: null,
    selectedMaskId: null,
    activeTab: "inspector",
    customFonts: [],

    historyPast: [],
    historyFuture: [],

    setDocument: (payload) =>
      set((state) => {
        if (state.pdfBytes && state.pdfBytes !== payload.pdfBytes) {
          zeroUint8Array(state.pdfBytes);
        }
        state.mode = payload.mode;
        state.filename = sanitizeFilename(payload.filename);
        state.pages = payload.pages;
        state.currentPageIndex = 0;
        state.pdfBytes = payload.pdfBytes;
        state.pdfLineBoxesByPage = payload.pdfLineBoxesByPage ?? {};
        state.ocrRawLinesByPage = payload.ocrRawLinesByPage ?? {};
        state.boxesByPage = payload.boxesByPage;
        state.masksByPage = {};
        state.selectedId = null;
        state.selectedMaskId = null;
        state.historyPast = [];
        state.historyFuture = [];
        state.panX = 0;
        state.panY = 0;
      }),

    setPageIndex: (index) =>
      set((state) => {
        if (index >= 0 && index < state.pages.length) {
          state.currentPageIndex = index;
          state.selectedId = null;
          state.selectedMaskId = null;
        }
      }),

    setGranularity: (granularity) =>
      set((state) => {
        if (state.granularity === granularity) return;
        state.granularity = granularity;
        state.selectedId = null;

        for (const page of state.pages) {
          const pIdx = page.pageIndex;
          const ocrRaw = state.ocrRawLinesByPage[pIdx];
          const pdfLines = state.pdfLineBoxesByPage[pIdx];

          if (page.hasNativeText && pdfLines) {
            state.boxesByPage[pIdx] =
              granularity === "words"
                ? splitLinesToWords(pdfLines)
                : cloneBoxesMap({ [pIdx]: pdfLines })[pIdx];
          } else if (ocrRaw && ocrRaw.length > 0) {
            state.boxesByPage[pIdx] = buildOcrTextBoxes(ocrRaw, pIdx, granularity);
          }
        }
      }),

    setTool: (tool) =>
      set((state) => {
        state.tool = tool;
        if (tool === "mask") {
          state.activeTab = "mask";
        }
      }),

    setZoom: (zoom) =>
      set((state) => {
        state.zoom = Math.max(0.25, Math.min(3.0, Math.round(zoom * 100) / 100));
      }),

    setPan: (panX, panY) =>
      set((state) => {
        state.panX = panX;
        state.panY = panY;
      }),

    setShowBoxes: (show) =>
      set((state) => {
        state.showBoxes = show;
      }),

    setComparingOriginal: (comparing) =>
      set((state) => {
        state.isComparingOriginal = comparing;
      }),

    setScanning: (scanning, status = "") =>
      set((state) => {
        state.isScanning = scanning;
        state.scanStatus = status;
      }),

    setSelectedId: (id) =>
      set((state) => {
        state.selectedId = id;
        if (id) state.selectedMaskId = null;
      }),

    setSelectedMaskId: (id) =>
      set((state) => {
        state.selectedMaskId = id;
        if (id) {
          state.selectedId = null;
          state.activeTab = "mask";
        }
      }),

    setActiveTab: (tab) =>
      set((state) => {
        state.activeTab = tab;
      }),

    addCustomFont: (font) =>
      set((state) => {
        if (!state.customFonts.some((f) => f.id === font.id)) {
          state.customFonts.push(font);
        }
      }),

    setPageBoxes: (pageIndex, boxes, rawLines) =>
      set((state) => {
        state.boxesByPage[pageIndex] = boxes;
        if (rawLines) {
          state.ocrRawLinesByPage[pageIndex] = rawLines;
        }
      }),

    updateBoxText: (id, text) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        pushPast(state);
        target.text = text;
        target.isEdited = text !== target.originalText || target.isDeleted;
      }),

    updateBoxFont: (id, patch) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        pushPast(state);
        if (patch.family !== undefined) patch.family = sanitizeFontName(patch.family, target.font.family);
        if (patch.color !== undefined) patch.color = sanitizeHexColor(patch.color, target.font.color);
        Object.assign(target.font, patch);
        target.isEdited = true;
      }),

    updateBoxEraseMode: (id, eraseMode) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        pushPast(state);
        target.eraseMode = eraseMode;
        target.isEdited = true;
      }),

    updateBoxEffects: (id, patch) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        pushPast(state);
        if (patch.outlineColor !== undefined) {
          patch.outlineColor = sanitizeHexColor(patch.outlineColor, target.effects.outlineColor);
        }
        Object.assign(target.effects, patch);
        target.isEdited = true;
      }),

    updateBoxGeometry: (id, box, recordHistory = false) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        if (recordHistory) pushPast(state);
        target.box = {
          x: Math.round(box.x),
          y: Math.round(box.y),
          w: Math.max(8, Math.round(box.w)),
          h: Math.max(8, Math.round(box.h)),
        };
        target.isEdited = true;
      }),

    setBoxMatchMeta: (id, score, candidates) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        target.matchScore = score;
        target.matchedCandidates = candidates;
      }),

    applyAnalyzedStyle: (id, fontPatch, grain, score, candidates) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        if (fontPatch.family !== undefined) {
          fontPatch.family = sanitizeFontName(fontPatch.family, target.font.family);
        }
        if (fontPatch.color !== undefined) {
          fontPatch.color = sanitizeHexColor(fontPatch.color, target.font.color);
        }
        Object.assign(target.font, fontPatch);
        target.effects.grain = grain;
        if (score !== undefined) target.matchScore = score;
        if (candidates !== undefined) target.matchedCandidates = candidates;
      }),

    deleteBox: (id) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        pushPast(state);
        target.isDeleted = true;
        target.isEdited = true;
      }),

    restoreBox: (id) =>
      set((state) => {
        const list = state.boxesByPage[state.currentPageIndex];
        const target = list?.find((b) => b.id === id);
        if (!target) return;
        pushPast(state);
        target.text = target.originalText;
        target.box = { ...target.originalBox };
        target.isDeleted = false;
        target.isEdited = false;
      }),

    addManualBox: (box) =>
      set((state) => {
        pushPast(state);
        const pIdx = state.currentPageIndex;
        if (!state.boxesByPage[pIdx]) state.boxesByPage[pIdx] = [];
        const id = `manual-p${pIdx}-${Date.now()}`;
        state.boxesByPage[pIdx].push({
          id,
          pageIndex: pIdx,
          source: "manual",
          originalText: "",
          text: "New Text",
          originalBox: { ...box },
          box: { ...box },
          font: {
            family: "Inter",
            weight: 600,
            style: "normal",
            sizePx: Math.max(12, Math.round(box.h * 0.78)),
            letterSpacingPx: 0,
            lineHeight: 1.18,
            color: "#18181B",
            align: "left",
          },
          eraseMode: "solid",
          effects: {
            opacity: 1,
            softness: 0,
            grain: 0,
            shadow: false,
            outline: false,
            outlineColor: "#FFFFFF",
          },
          isEdited: true,
          isDeleted: false,
        });
        state.selectedId = id;
        state.selectedMaskId = null;
      }),

    setDefaultMaskStyle: (style) =>
      set((state) => {
        state.defaultMaskStyle = style;
      }),

    setDefaultMaskColor: (color) =>
      set((state) => {
        state.defaultMaskColor = sanitizeHexColor(color, "#18181B");
      }),

    setDefaultMaskIntensity: (intensity) =>
      set((state) => {
        state.defaultMaskIntensity = Math.max(4, Math.min(28, intensity));
      }),

    setDefaultMaskUseSynthetic: (useSynthetic) =>
      set((state) => {
        state.defaultMaskUseSynthetic = useSynthetic;
      }),

    addMaskRegion: (mask) => {
      const pIdx = get().currentPageIndex;
      const id = `mask-p${pIdx}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      set((state) => {
        pushPast(state);
        const curIdx = state.currentPageIndex;
        if (!state.masksByPage[curIdx]) state.masksByPage[curIdx] = [];
        state.masksByPage[curIdx].push({
          ...mask,
          id,
          pageIndex: curIdx,
          color: sanitizeHexColor(mask.color, "#18181B"),
          fontFamily: sanitizeFontName(mask.fontFamily, "Inter"),
          textColor: sanitizeHexColor(mask.textColor, "#18181B"),
        });
        state.selectedMaskId = id;
        state.selectedId = null;
      });
      return id;
    },

    addMaskRegionsBatch: (masks) =>
      set((state) => {
        if (masks.length === 0) return;
        pushPast(state);
        const curIdx = state.currentPageIndex;
        if (!state.masksByPage[curIdx]) state.masksByPage[curIdx] = [];
        const existing = state.masksByPage[curIdx];
        let lastId: string | null = null;

        masks.forEach((m, idx) => {
          // Skip if identical sourceBoxId + value already masked
          if (
            m.sourceBoxId &&
            m.matchedValue &&
            existing.some(
              (ex) => ex.sourceBoxId === m.sourceBoxId && ex.matchedValue === m.matchedValue
            )
          ) {
            return;
          }
          const id = `mask-p${curIdx}-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
          existing.push({
            ...m,
            id,
            pageIndex: curIdx,
            color: sanitizeHexColor(m.color, "#18181B"),
            fontFamily: sanitizeFontName(m.fontFamily, "Inter"),
            textColor: sanitizeHexColor(m.textColor, "#18181B"),
          });
          lastId = id;
        });

        if (lastId) {
          state.selectedMaskId = lastId;
          state.selectedId = null;
        }
      }),

    updateMaskRegion: (id, patch, recordHistory = true) =>
      set((state) => {
        const list = state.masksByPage[state.currentPageIndex];
        const target = list?.find((m) => m.id === id);
        if (!target) return;
        if (recordHistory) pushPast(state);
        if (patch.color !== undefined) {
          patch.color = sanitizeHexColor(patch.color, target.color);
        }
        if (patch.textColor !== undefined) {
          patch.textColor = sanitizeHexColor(patch.textColor, target.textColor);
        }
        if (patch.fontFamily !== undefined) {
          patch.fontFamily = sanitizeFontName(patch.fontFamily, target.fontFamily);
        }
        Object.assign(target, patch);
      }),

    updateMaskGeometry: (id, box, recordHistory = false) =>
      set((state) => {
        const list = state.masksByPage[state.currentPageIndex];
        const target = list?.find((m) => m.id === id);
        if (!target) return;
        if (recordHistory) pushPast(state);
        target.box = {
          x: Math.round(box.x),
          y: Math.round(box.y),
          w: Math.max(8, Math.round(box.w)),
          h: Math.max(8, Math.round(box.h)),
        };
      }),

    deleteMaskRegion: (id) =>
      set((state) => {
        const list = state.masksByPage[state.currentPageIndex];
        if (!list) return;
        const idx = list.findIndex((m) => m.id === id);
        if (idx === -1) return;
        pushPast(state);
        list.splice(idx, 1);
        if (state.selectedMaskId === id) {
          state.selectedMaskId = null;
        }
      }),

    clearMasksOnPage: () =>
      set((state) => {
        const list = state.masksByPage[state.currentPageIndex];
        if (!list || list.length === 0) return;
        pushPast(state);
        state.masksByPage[state.currentPageIndex] = [];
        state.selectedMaskId = null;
      }),

    pushHistoryCheckpoint: () =>
      set((state) => {
        pushPast(state);
      }),

    undo: () =>
      set((state) => {
        const prev = state.historyPast.pop();
        if (!prev) return;
        state.historyFuture.push({
          boxesByPage: cloneBoxesMap(state.boxesByPage),
          masksByPage: cloneMasksMap(state.masksByPage),
          selectedId: state.selectedId,
          selectedMaskId: state.selectedMaskId,
        });
        state.boxesByPage = prev.boxesByPage;
        state.masksByPage = prev.masksByPage;
        state.selectedId = prev.selectedId;
        state.selectedMaskId = prev.selectedMaskId;
      }),

    redo: () =>
      set((state) => {
        const next = state.historyFuture.pop();
        if (!next) return;
        state.historyPast.push({
          boxesByPage: cloneBoxesMap(state.boxesByPage),
          masksByPage: cloneMasksMap(state.masksByPage),
          selectedId: state.selectedId,
          selectedMaskId: state.selectedMaskId,
        });
        state.boxesByPage = next.boxesByPage;
        state.masksByPage = next.masksByPage;
        state.selectedId = next.selectedId;
        state.selectedMaskId = next.selectedMaskId;
      }),

    wipeAllMemory: () =>
      set((state) => {
        zeroUint8Array(state.pdfBytes);
        state.pdfBytes = null;
        state.pages = [];
        state.boxesByPage = {};
        state.masksByPage = {};
        state.pdfLineBoxesByPage = {};
        state.ocrRawLinesByPage = {};
        state.historyPast = [];
        state.historyFuture = [];
        state.selectedId = null;
        state.selectedMaskId = null;
      }),
  }))
);

if (typeof window !== "undefined") {
  registerCleanupTask(() => {
    useEditorStore.getState().wipeAllMemory();
  });
}
