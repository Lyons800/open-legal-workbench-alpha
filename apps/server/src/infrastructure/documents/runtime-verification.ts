import { createHash } from 'node:crypto';
import { createDocumentExtractor, DOCX_MEDIA_TYPE, DocumentExtractionError } from './extractor.js';
import {
  createProposalDocumentInspector,
  ProposalDocumentInspectionError,
} from './proposal-binding.js';
import type { ParserDiagnostic, ParserProfile } from './parser-sandbox.js';

// Owned synthetic one-paragraph OOXML package. No client data, experiment or test-code import.
// Fixed content types, main-document relationship and body contain only the startup sentence.
const startupDocxBase64 =
  'UEsDBBQAAAAAAGe0X110JJxTPgEAAD4BAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbDxUeXBlcyB4bWxucz0iaHR0cDovL3NjaGVtYXMub3BlbnhtbGZvcm1hdHMub3JnL3BhY2thZ2UvMjAwNi9jb250ZW50LXR5cGVzIj48RGVmYXVsdCBFeHRlbnNpb249InJlbHMiIENvbnRlbnRUeXBlPSJhcHBsaWNhdGlvbi92bmQub3BlbnhtbGZvcm1hdHMtcGFja2FnZS5yZWxhdGlvbnNoaXBzK3htbCIvPjxPdmVycmlkZSBQYXJ0TmFtZT0iL3dvcmQvZG9jdW1lbnQueG1sIiBDb250ZW50VHlwZT0iYXBwbGljYXRpb24vdm5kLm9wZW54bWxmb3JtYXRzLW9mZmljZWRvY3VtZW50LndvcmRwcm9jZXNzaW5nbWwuZG9jdW1lbnQubWFpbit4bWwiLz48L1R5cGVzPlBLAwQUAAAAAABntF9dSx6+9/AAAADwAAAACwAAAF9yZWxzLy5yZWxzPFJlbGF0aW9uc2hpcHMgeG1sbnM9Imh0dHA6Ly9zY2hlbWFzLm9wZW54bWxmb3JtYXRzLm9yZy9wYWNrYWdlLzIwMDYvcmVsYXRpb25zaGlwcyI+PFJlbGF0aW9uc2hpcCBJZD0icjEiIFR5cGU9Imh0dHA6Ly9zY2hlbWFzLm9wZW54bWxmb3JtYXRzLm9yZy9vZmZpY2VEb2N1bWVudC8yMDA2L3JlbGF0aW9uc2hpcHMvb2ZmaWNlRG9jdW1lbnQiIFRhcmdldD0id29yZC9kb2N1bWVudC54bWwiLz48L1JlbGF0aW9uc2hpcHM+UEsDBBQAAAAAAGe0X10gDyiSpwAAAKcAAAARAAAAd29yZC9kb2N1bWVudC54bWw8dzpkb2N1bWVudCB4bWxuczp3PSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvd29yZHByb2Nlc3NpbmdtbC8yMDA2L21haW4iPjx3OmJvZHk+PHc6cD48dzpyPjx3OnQ+UGFyc2VyIHN0YXJ0dXAgY2hlY2suPC93OnQ+PC93OnI+PC93OnA+PC93OmJvZHk+PC93OmRvY3VtZW50PlBLAQIUAxQAAAAAAGe0X110JJxTPgEAAD4BAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAAAZ7RfXUsevvfwAAAA8AAAAAsAAAAAAAAAAAAAAIABbwEAAF9yZWxzLy5yZWxzUEsBAhQDFAAAAAAAZ7RfXSAPKJKnAAAApwAAABEAAAAAAAAAAAAAAIABiAIAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAADAAMAuQAAAF4DAAAAAA==';

export class DocumentRuntimeUnavailableError extends Error {
  readonly diagnostic: Readonly<
    ParserDiagnostic & { operation: 'extraction' | 'binding' | 'result' }
  >;
  constructor(
    operation: 'extraction' | 'binding' | 'result',
    diagnostic: Readonly<ParserDiagnostic>,
  ) {
    super('The document runtime profile is unavailable.');
    this.diagnostic = Object.freeze({
      operation,
      stage: diagnostic.stage,
      reason: diagnostic.reason,
    });
  }
}

/** Prove both fixed operations; optional bootstrap path is only an owned-fixture seam. */
export async function verifyDocumentRuntime(
  profile: ParserProfile,
  containerBootstrapPath?: string,
): Promise<void> {
  let operation: 'extraction' | 'binding' | 'result' = 'extraction';
  try {
    const bytes = Buffer.from(startupDocxBase64, 'base64');
    const extracted = await createDocumentExtractor(profile, containerBootstrapPath)(
      bytes,
      DOCX_MEDIA_TYPE,
    );
    operation = 'binding';
    const binding = await createProposalDocumentInspector(profile, containerBootstrapPath)(
      bytes,
      0,
      6,
    );
    operation = 'result';
    if (
      extracted.normalizedText !== 'Parser startup check.' ||
      binding.extraction.normalizedText !== extracted.normalizedText ||
      binding.inputSha256 !== createHash('sha256').update(bytes).digest('hex') ||
      binding.selection.status !== 'resolved' ||
      binding.selection.target.startByte !== 0 ||
      binding.selection.target.endByte !== 6
    )
      throw new Error();
  } catch (error) {
    const diagnostic =
      error instanceof DocumentExtractionError || error instanceof ProposalDocumentInspectionError
        ? (error.diagnostic ?? { stage: 'parser' as const, reason: 'refused' as const })
        : { stage: 'protocol' as const, reason: 'unknown' as const };
    throw new DocumentRuntimeUnavailableError(operation, diagnostic);
  }
}
