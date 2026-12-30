import type {
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
  PdfParserConfigurationRecord,
} from '../modules/evidence/index.js';

/** Application-owned result shape; adapters provide extraction, never artifact IDs or clocks. */
export interface PdfExtractedPage {
  readonly page: number;
  readonly startByte: number;
  readonly endByte: number;
  readonly textSha256: string;
  readonly state: 'text-present' | 'no-extractable-text';
  readonly warnings: readonly string[];
}
export interface PdfExtractionResult {
  readonly kind: 'pdf';
  readonly profileId: typeof PDF_PARSER_PROFILE_ID;
  readonly representationProfile: typeof PDF_REPRESENTATION_PROFILE;
  readonly normalizedText: string;
  readonly textSha256: string;
  readonly inputSha256: string;
  readonly warnings: readonly string[];
  readonly pages: readonly Readonly<PdfExtractedPage>[];
  readonly extractorId: typeof PDF_PARSER_EXTRACTOR_ID;
  readonly extractorVersion: typeof PDF_PARSER_VERSION;
  readonly configurationSha256: string;
  readonly configuration: PdfParserConfigurationRecord;
}
/** The caller must snapshot a returned result before yielding or passing it to an async owner. */
export type PdfExtractionPort = (bytes: Uint8Array) => Promise<PdfExtractionResult>;
