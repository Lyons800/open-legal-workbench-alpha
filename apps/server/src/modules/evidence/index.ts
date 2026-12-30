export { historicalReader as PDF_HISTORICAL_READER } from './domain/pdf-reader-history.js';
export { createSourceSpan, resolveEvidence, EvidenceError } from './kernel.js';
export type {
  Sha256,
  EvidenceErrorCode,
  ExtractionBinding,
  EvidenceBinding,
  ResolvedEvidence,
  CreateSourceSpanInput,
} from './kernel.js';

export {
  validatePdfPageMap,
  projectPdfSourceSpan,
  pdfPageMapDigest,
  pdfPageMapBodyBytes,
  PdfPageMapError,
} from './domain/pdf-page-map.js';
export type {
  PdfPageMapBinding,
  PdfPageMapLimits,
  ImmutablePdfPageMap,
  PdfPageMapErrorCode,
  PdfPageProjection,
} from './domain/pdf-page-map.js';

export {
  canonicalPdfParserConfiguration,
  parsePdfParserConfigurationBytes,
  PdfParserConfigurationError,
  PDF_PARSER_PROFILE_ID,
  PDF_PARSER_EXTRACTOR_ID,
  PDF_PARSER_VERSION,
  PDF_REPRESENTATION_PROFILE,
  PDF_PARSER_WHEEL_SHA256,
  PDF_PARSER_READER_SHA256,
  PDF_PARSER_POLICY,
  PDF_PARSER_PACKAGE_FILES,
  PDF_CONFIGURATION_MAX_BYTES,
  PDF_CONFIGURATION_MAX_FILES,
} from './domain/pdf-parser-configuration.js';
export type {
  PdfParserConfigurationV1,
  PdfParserConfigurationRecord,
  PdfParserConfigurationErrorCode,
  PdfRuntimeClosureFile,
  PdfRuntimeClosureRole,
} from './domain/pdf-parser-configuration.js';
