import { scoreCandidatePatch } from "@/lib/font-match/ssimChamfer";
import type { FontMatchCandidate } from "@/types/editor";

export interface FontMatchCandidateInput {
  family: string;
  weight: number;
  style: "normal" | "italic";
  alpha: ArrayBuffer;
  width: number;
  height: number;
}

export interface FontMatchWorkerRequest {
  id: string;
  targetAlpha: ArrayBuffer;
  targetWidth: number;
  targetHeight: number;
  candidates: FontMatchCandidateInput[];
}

export interface FontMatchWorkerResponse {
  id: string;
  results: FontMatchCandidate[];
}

self.onmessage = (e: MessageEvent<FontMatchWorkerRequest>) => {
  const { id, targetAlpha, targetWidth, targetHeight, candidates } = e.data;
  const targetArr = new Uint8ClampedArray(targetAlpha);

  const results: FontMatchCandidate[] = candidates.map((c) =>
    scoreCandidatePatch(c.family, c.weight, c.style, {
      targetAlpha: targetArr,
      targetWidth,
      targetHeight,
      candidateAlpha: new Uint8ClampedArray(c.alpha),
      candidateWidth: c.width,
      candidateHeight: c.height,
    })
  );

  results.sort((a, b) => b.score - a.score);

  const response: FontMatchWorkerResponse = {
    id,
    results,
  };
  self.postMessage(response);
};
