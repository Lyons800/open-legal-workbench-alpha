import type { SourceSearchHit } from '@open-legal-workbench/contracts';

export type InspectionTarget = Omit<SourceSearchHit, 'filename' | 'quote'>;
export interface ReadingPosition {
  scrollTop: number;
  scrollLeft: number;
  width: number;
  origin: number;
  font: string;
  lineHeight: string;
  anchor: number;
  delta: number;
}
export interface InspectionView {
  position: ReadingPosition | null;
  passage: { startByte: number; endByte: number } | null;
  activeEvidenceId: string | null;
  evidenceOpen: boolean;
  railView: 'text' | 'evidence';
  focused: boolean;
  inputEpoch: number;
}
export interface ReaderContinuation {
  readId: number;
  view: InspectionView | null;
  claimFocus: () => boolean;
  register: (capture: () => InspectionView) => () => void;
}
export function inspectionTarget(hit: SourceSearchHit): InspectionTarget {
  return {
    documentVersionId: hit.documentVersionId,
    documentContentSha256: hit.documentContentSha256,
    extractionVersionId: hit.extractionVersionId,
    extractionTextSha256: hit.extractionTextSha256,
    startByte: hit.startByte,
    endByte: hit.endByte,
    quoteSha256: hit.quoteSha256,
  };
}
