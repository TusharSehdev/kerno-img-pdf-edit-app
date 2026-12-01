export type DocumentMode = "pdf" | "image";
export type GranularityMode = "lines" | "words";
export type ToolMode = "select" | "move" | "eyedropper";
export type EraseMode = "harmonic" | "gradient" | "patch" | "solid";
export type SampleId = "invoice-pdf" | "editorial-poster" | "bistro-menu";
export type InspectorTab = "text" | "inspector" | "edits";

export interface BoundingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface FontStyleSpec {
  family: string;
  weight: number;
  style: "normal" | "italic";
  sizePx: number;
  letterSpacingPx: number;
  lineHeight: number;
  color: string;
  align: "left" | "center" | "right";
  uppercase?: boolean;
}

export interface FinishEffects {
  opacity: number; // 0..1
  softness: number; // 0..3 px blur
  grain: number; // 0..25 noise intensity
  shadow: boolean;
  outline: boolean;
  outlineColor: string;
}

export interface TextBoxItem {
  id: string;
  pageIndex: number;
  source: "pdf-native" | "ocr-tesseract" | "ocr-cv" | "manual";
  /** Original detected text */
  originalText: string;
  /** Current edited text */
  text: string;
  /** Original bounding box in document pixel coordinates */
  originalBox: BoundingBox;
  /** Current (possibly moved/resized) bounding box in document pixel coordinates */
  box: BoundingBox;
  /** Highest-confidence word sub-box inside a line for zero-kerning-drift font matching */
  matchSampleBox?: BoundingBox;
  matchSampleText?: string;
  /** PDF native metadata */
  pdfFontRaw?: string;
  pdfFontMapped?: string;
  pdfPointSize?: number;
  /** OCR confidence 0..100 */
  confidence?: number;
  /** Typography & finish */
  font: FontStyleSpec;
  eraseMode: EraseMode;
  effects: FinishEffects;
  /** Whether the box has been modified from original */
  isEdited: boolean;
  /** Whether the user deleted/erased this text without replacement */
  isDeleted: boolean;
  /** Cached match result */
  matchScore?: number;
  matchedCandidates?: FontMatchCandidate[];
}

export interface FontMatchCandidate {
  family: string;
  weight: number;
  style: "normal" | "italic";
  score: number; // 0..100
  ssim: number;
  chamfer: number;
  aspectSim: number;
  hogSim: number;
  densitySim: number;
}

export interface FontMatchResult {
  best: FontMatchCandidate;
  candidates: FontMatchCandidate[];
  /** Base64 or ImageData dimensions for Glyph Diff Preview */
  targetPatch?: { width: number; height: number; alpha: Uint8ClampedArray };
  matchedPatch?: { width: number; height: number; alpha: Uint8ClampedArray };
}

export interface FontMatcherProvider {
  readonly name: string;
  matchPatch(
    patchAlpha: Uint8ClampedArray,
    patchWidth: number,
    patchHeight: number,
    sampleText: string
  ): Promise<FontMatchResult>;
}

export interface PdfPageRender {
  pageIndex: number;
  width: number;
  height: number;
  /** PDF point dimensions (72 dpi) */
  pdfWidthPt: number;
  pdfHeightPt: number;
  /** Scale factor from PDF points to canvas pixels */
  renderScale: number;
  /** Clean background data URL or canvas snapshot */
  imageDataUrl: string;
  hasNativeText: boolean;
}

export interface CustomFontEntry {
  id: string;
  family: string;
  weight: number;
  style: "normal" | "italic";
  source: "uploaded" | "google";
  bytes?: ArrayBuffer;
}
