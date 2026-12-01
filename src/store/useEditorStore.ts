import { create } from "zustand";
import { immer } from "zustand/middleware/immer";
import { splitLinesToWords } from "@/lib/pdf/pdfParser";
import { buildOcrTextBoxes, type OcrRawLine } from "@/lib/ocr/tesseractEngine";
import { zeroUint8Array, registerCleanupTask } from "@/lib/security/ephemeralCleanup";
import { sanitizeFilename, sanitizeFontName, sanitizeHexColor } from "@/lib/security/sanitize";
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
  SampleId,
  TextBoxItem,
  ToolMode,
} from "@/types/editor";

const MAX_HISTORY = 50;

interface HistorySnapshot {
  boxesByPage: Record<number, TextBoxItem[]>;
  selectedId: string | null;
}

interface EditorState {
  // Document state
  mode: DocumentMode;
  filename: string;
  activeSample: SampleId | null;
  pages: PdfPageRender[];
  currentPageIndex: number;
  pdfBytes: Uint8Array | null;

  // Detection & Granularity
  granularity: GranularityMode;
  pdfLineBoxesByPage: Record<number, TextBoxItem[]>;
  ocrRawLinesByPage: Record<number, OcrRawLine[]>;
  boxesByPage: Record<number, TextBoxItem[]>;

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
  activeTab: InspectorTab;
  customFonts: CustomFontEntry[];

  // Bounded 50-step Undo/Redo
  historyPast: HistorySnapshot[];
  historyFuture: HistorySnapshot[];

  // Actions
  setDocument: (payload: {
    mode: DocumentMode;
    filename: string;
    activeSample: SampleId | null;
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
  setActiveTab: (tab: InspectorTab) => void;
  addCustomFont: (font: CustomFontEntry) => void;
  setPageBoxes: (pageIndex: number, boxes: TextBoxItem[], rawLines?: OcrRawLine[] | null) => void;

  // Box Mutations (recorded in Undo/Redo)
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

function pushPast(state: EditorState) {
  state.historyPast.push({
    boxesByPage: cloneBoxesMap(state.boxesByPage),
    selectedId: state.selectedId,
  });
  if (state.historyPast.length > MAX_HISTORY) {
    state.historyPast.shift();
  }
  state.historyFuture = [];
}

export const useEditorStore = create<EditorState>()(
  immer((set, get) => ({
    mode: "pdf",
    filename: "Kerno_Studio_Invoice_2026.pdf",
    activeSample: "invoice-pdf",
    pages: [],
    currentPageIndex: 0,
    pdfBytes: null,

    granularity: "lines",
    pdfLineBoxesByPage: {},
    ocrRawLinesByPage: {},
    boxesByPage: {},

    tool: "select",
    zoom: 0.72,
    panX: 0,
    panY: 0,
    showBoxes: true,
    isComparingOriginal: false,
    isScanning: false,
    scanStatus: "",

    selectedId: null,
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
        state.activeSample = payload.activeSample;
        state.pages = payload.pages;
        state.currentPageIndex = 0;
        state.pdfBytes = payload.pdfBytes;
        state.pdfLineBoxesByPage = payload.pdfLineBoxesByPage ?? {};
        state.ocrRawLinesByPage = payload.ocrRawLinesByPage ?? {};
        state.boxesByPage = payload.boxesByPage;
        state.selectedId = null;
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
        }
      }),

    setGranularity: (granularity) =>
      set((state) => {
        if (state.granularity === granularity) return;
        state.granularity = granularity;
        state.selectedId = null;

        // Re-segment current pages cleanly across PDF Native and OCR modes
        for (const page of state.pages) {
          const pIdx = page.pageIndex;
          const ocrRaw = state.ocrRawLinesByPage[pIdx];
          const pdfLines = state.pdfLineBoxesByPage[pIdx];

          if (page.hasNativeText && pdfLines) {
            state.boxesByPage[pIdx] =
              granularity === "words" ? splitLinesToWords(pdfLines) : cloneBoxesMap({ [pIdx]: pdfLines })[pIdx];
          } else if (ocrRaw && ocrRaw.length > 0) {
            state.boxesByPage[pIdx] = buildOcrTextBoxes(ocrRaw, pIdx, granularity);
          }
        }
      }),

    setTool: (tool) =>
      set((state) => {
        state.tool = tool;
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
          selectedId: state.selectedId,
        });
        state.boxesByPage = prev.boxesByPage;
        state.selectedId = prev.selectedId;
      }),

    redo: () =>
      set((state) => {
        const next = state.historyFuture.pop();
        if (!next) return;
        state.historyPast.push({
          boxesByPage: cloneBoxesMap(state.boxesByPage),
          selectedId: state.selectedId,
        });
        state.boxesByPage = next.boxesByPage;
        state.selectedId = next.selectedId;
      }),

    wipeAllMemory: () =>
      set((state) => {
        zeroUint8Array(state.pdfBytes);
        state.pdfBytes = null;
        state.pages = [];
        state.boxesByPage = {};
        state.pdfLineBoxesByPage = {};
        state.ocrRawLinesByPage = {};
        state.historyPast = [];
        state.historyFuture = [];
        state.selectedId = null;
      }),
  }))
);

if (typeof window !== "undefined") {
  registerCleanupTask(() => {
    useEditorStore.getState().wipeAllMemory();
  });
}
