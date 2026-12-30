export type VisualSelection =
  | { state: 'ready' | 'unavailable' | 'invalid' }
  | { state: 'handoff'; direction: 'forward' | 'backward' }
  | { state: 'selected'; start: number; end: number; quoteSha256: string };

export class CandidatePageRenderer {
  constructor(
    host: HTMLElement,
    realmOrigin: string,
    onVisualSelection?: (selection: VisualSelection) => void,
    onFault?: () => void,
  );
  clear(): void;
  show(input: {
    original: Uint8Array<ArrayBuffer>;
    sha256: string;
    ownerKey: string;
    pageNumber: number;
    expectedPageCount: number;
    pageText: { byteLength: number; sha256: string };
  }): Promise<{ pageNumber: number; pageCount: number }>;
}
