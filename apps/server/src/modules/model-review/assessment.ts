import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  type AssessmentProcessor,
  type AssessmentResult,
  type AssessmentRow,
  type AssessmentSourceWarnings,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../evidence/index.js';
import {
  createModelReviewManifest,
  createModelReviewRequest,
  normalizeModelResponseMetadata,
  type ModelReviewManifest,
  type ModelReviewSha256,
  type ModelResponseMetadata,
} from './domain.js';

export interface AssessmentSource {
  readonly document: DocumentVersion;
  readonly extraction: ExtractionVersion;
  readonly warnings: readonly string[];
}
export interface AssessmentSegment {
  readonly id: string;
  readonly documentVersionId: string;
  readonly documentContentSha256: string;
  readonly extractionVersionId: string;
  readonly extractionTextSha256: string;
  readonly startByte: number;
  readonly endByte: number;
  readonly text: string;
  readonly textSha256: string;
}
export interface AssessmentContext {
  readonly schemaVersion: 1;
  readonly segmentPolicyVersion: 'source-segments-v1';
  readonly baseManifestSha256: string;
  readonly contextSha256: string;
  readonly segments: readonly AssessmentSegment[];
  readonly warnings: readonly AssessmentSourceWarnings[];
}
export interface AssessmentResultAuthor {
  readonly id: string;
  readonly invocationId: string;
  readonly responseSha256: string;
  readonly createdAt: string;
  readonly processor: AssessmentProcessor;
  readonly providerResponseId: string;
  readonly providerRequestId?: string;
  readonly usage?: ModelResponseMetadata['usage'];
  readonly newSpanId: () => string;
}
export type AssessmentValidationErrorCode =
  'INVALID_ASSESSMENT' | 'INVALID_EVIDENCE' | 'INVALID_CONTEXT' | 'INVALID_HASH_ADAPTER';
export class AssessmentValidationError extends Error {
  constructor(readonly code: AssessmentValidationErrorCode) {
    super(code);
    this.name = 'AssessmentValidationError';
  }
}
const fail = (code: AssessmentValidationErrorCode): never => {
  throw new AssessmentValidationError(code);
};
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const isArray = (value: unknown): boolean => Array.isArray(value);
function digest(bytes: Uint8Array, sha256: ModelReviewSha256): string {
  const value = sha256(bytes);
  if (!/^[a-f0-9]{64}$/.test(value)) return fail('INVALID_HASH_ADAPTER');
  return value;
}
const hash = (value: unknown, sha256: ModelReviewSha256) =>
  digest(encoder.encode(JSON.stringify(value)), sha256);
function exactText(value: string): Uint8Array {
  if (typeof value !== 'string' || !value.isWellFormed()) return fail('INVALID_CONTEXT');
  return encoder.encode(value);
}
function exactManifest(
  manifest: ModelReviewManifest,
  sha256: ModelReviewSha256,
): ModelReviewManifest {
  try {
    const value = createModelReviewManifest(manifest, sha256);
    if (
      manifest.schemaVersion !== 1 ||
      value.manifestSha256 !== manifest.manifestSha256 ||
      value.promptVersion !== 'contract-review-segments-v1' ||
      value.responseSchemaVersion !== 'criterion-assessments-v1'
    )
      return fail('INVALID_CONTEXT');
    return value;
  } catch (error) {
    if (error instanceof AssessmentValidationError) throw error;
    return fail('INVALID_CONTEXT');
  }
}
function orderedSources(
  manifest: ModelReviewManifest,
  sources: readonly AssessmentSource[],
  sha256: ModelReviewSha256,
): readonly AssessmentSource[] {
  if (!isArray(sources) || sources.length !== manifest.inputs.length)
    return fail('INVALID_CONTEXT');
  const seen = new Map<string, AssessmentSource>();
  try {
    for (const source of sources) {
      if (!source) return fail('INVALID_CONTEXT');
      assertDocumentVersion(source.document);
      assertExtractionVersion(source.extraction);
      if (
        seen.has(source.document.id) ||
        source.document.matterId !== manifest.matterId ||
        !isArray(source.warnings) ||
        source.warnings.length > 32 ||
        !source.warnings.every(
          (warning) =>
            typeof warning === 'string' &&
            warning.isWellFormed() &&
            Array.from(warning).length <= 512,
        )
      )
        return fail('INVALID_CONTEXT');
      seen.set(source.document.id, source);
    }
    createModelReviewRequest(
      manifest,
      sources.map((source) => ({
        documentVersionId: source.document.id,
        extractionVersionId: source.extraction.id,
        normalizedText: source.extraction.normalizedText,
      })),
      sha256,
    );
    return manifest.inputs.map((input) => {
      const source = seen.get(input.documentVersionId);
      if (
        !source ||
        source.document.contentSha256 !== input.documentContentSha256 ||
        source.extraction.documentVersionId !== input.documentVersionId ||
        source.extraction.documentContentSha256 !== input.documentContentSha256 ||
        source.extraction.id !== input.extractionVersionId ||
        source.extraction.textSha256 !== input.extractionTextSha256
      )
        return fail('INVALID_CONTEXT');
      return source;
    });
  } catch (error) {
    if (error instanceof AssessmentValidationError) throw error;
    return fail('INVALID_CONTEXT');
  }
}

/** Partition full source bytes without overlap, trimming or normalization. Empty sources remain
 * in the warning/input manifest even though their zero bytes require no segment. */
export function createAssessmentContext(
  manifest: ModelReviewManifest,
  sources: readonly AssessmentSource[],
  sha256: ModelReviewSha256,
): AssessmentContext {
  const canonical = exactManifest(manifest, sha256);
  const ordered = orderedSources(canonical, sources, sha256);
  const segments: AssessmentSegment[] = [];
  const warnings: AssessmentSourceWarnings[] = [];
  for (const source of ordered) {
    const bytes = exactText(source.extraction.normalizedText);
    const warning = {
      documentVersionId: source.document.id,
      extractionVersionId: source.extraction.id,
      warnings: [...source.warnings],
    };
    Object.freeze(warning.warnings);
    warnings.push(Object.freeze(warning));
    for (let startByte = 0; startByte < bytes.length;) {
      let endByte = Math.min(startByte + 4096, bytes.length);
      while (endByte < bytes.length && ((bytes[endByte] ?? 0) & 0xc0) === 0x80) endByte--;
      const text = decoder.decode(bytes.subarray(startByte, endByte));
      const textSha256 = digest(bytes.subarray(startByte, endByte), sha256);
      const binding = {
        documentVersionId: source.document.id,
        documentContentSha256: source.document.contentSha256,
        extractionVersionId: source.extraction.id,
        extractionTextSha256: source.extraction.textSha256,
        startByte,
        endByte,
        text,
        textSha256,
      };
      const id = `seg-${hash({ schemaVersion: 1, segmentPolicyVersion: 'source-segments-v1', baseManifestSha256: canonical.manifestSha256, ...binding }, sha256)}`;
      segments.push(Object.freeze({ id, ...binding }));
      startByte = endByte;
    }
  }
  Object.freeze(segments);
  Object.freeze(warnings);
  const context = {
    schemaVersion: 1 as const,
    segmentPolicyVersion: 'source-segments-v1' as const,
    baseManifestSha256: canonical.manifestSha256,
    segments,
    warnings,
  };
  return Object.freeze({ ...context, contextSha256: hash(context, sha256) });
}

const sameKeys = (actual: unknown, expected: object): boolean =>
  typeof actual === 'object' &&
  actual !== null &&
  !Array.isArray(actual) &&
  Object.keys(actual).length === Object.keys(expected).length &&
  Object.keys(expected).every((key) => Object.hasOwn(actual, key));
function matchesContext(supplied: AssessmentContext, expected: AssessmentContext): boolean {
  if (
    !supplied ||
    !sameKeys(supplied, expected) ||
    supplied.schemaVersion !== 1 ||
    supplied.segmentPolicyVersion !== 'source-segments-v1' ||
    supplied.baseManifestSha256 !== expected.baseManifestSha256 ||
    supplied.contextSha256 !== expected.contextSha256 ||
    !isArray(supplied.segments) ||
    supplied.segments.length !== expected.segments.length ||
    !isArray(supplied.warnings) ||
    supplied.warnings.length !== expected.warnings.length
  )
    return false;
  for (let i = 0; i < expected.segments.length; i++) {
    const actual = supplied.segments[i];
    const segment = expected.segments[i];
    if (
      !actual ||
      !segment ||
      !sameKeys(actual, segment) ||
      !Object.keys(segment).every(
        (key) => actual[key as keyof AssessmentSegment] === segment[key as keyof AssessmentSegment],
      )
    )
      return false;
  }
  return expected.warnings.every((warning, index) => {
    const actual = supplied.warnings[index];
    return (
      actual !== undefined &&
      sameKeys(actual, warning) &&
      actual.documentVersionId === warning.documentVersionId &&
      actual.extractionVersionId === warning.extractionVersionId &&
      isArray(actual.warnings) &&
      actual.warnings.length === warning.warnings.length &&
      warning.warnings.every((text, position) => text === actual.warnings[position])
    );
  });
}
const wellFormed = (value: unknown): boolean => {
  if (typeof value === 'string') return value.isWellFormed();
  if (Array.isArray(value)) return (value as unknown[]).every(wellFormed);
  if (typeof value === 'object' && value !== null) return Object.values(value).every(wellFormed);
  return true;
};
/** Matching bytes establish an exact location, not proposition support or legal correctness. */
export function createAssessmentResult(
  manifest: ModelReviewManifest,
  context: AssessmentContext,
  sources: readonly AssessmentSource[],
  output: unknown,
  author: AssessmentResultAuthor,
  sha256: ModelReviewSha256,
): { readonly result: AssessmentResult; readonly spans: readonly SourceSpan[] } {
  const canonical = exactManifest(manifest, sha256);
  const expected = createAssessmentContext(canonical, sources, sha256);
  if (!matchesContext(context, expected)) return fail('INVALID_CONTEXT');
  try {
    assertContract('criterion-assessments-output', output);
  } catch {
    return fail('INVALID_ASSESSMENT');
  }
  if (!wellFormed(output) || encoder.encode(JSON.stringify(output)).byteLength > 262_144)
    return fail('INVALID_ASSESSMENT');
  const rows = new Map<string, (typeof output.assessments)[number]>();
  for (const row of output.assessments) {
    if (
      rows.has(row.criterionId) ||
      !canonical.criteria.some((criterion) => criterion.id === row.criterionId)
    )
      return fail('INVALID_ASSESSMENT');
    rows.set(row.criterionId, row);
  }
  if (rows.size !== canonical.criteria.length) return fail('INVALID_ASSESSMENT');
  if (
    author.processor.profileId !== canonical.processor.profileId ||
    author.processor.configurationSha256 !== canonical.processor.configurationSha256
  )
    return fail('INVALID_CONTEXT');
  const segmentById = new Map(expected.segments.map((segment) => [segment.id, segment]));
  const sourceById = new Map(sources.map((source) => [source.document.id, source]));
  const spans: SourceSpan[] = [];
  const spanByRange = new Map<string, SourceSpan>();
  const usedIds = new Set<string>();
  const assessments: AssessmentRow[] = canonical.criteria.map((criterion) => {
    const row = rows.get(criterion.id);
    if (!row) return fail('INVALID_ASSESSMENT');
    if (row.outcome !== 'unassessed' && row.citations.length === 0) return fail('INVALID_EVIDENCE');
    if (row.outcome === 'unassessed' && row.suggestion !== null) return fail('INVALID_ASSESSMENT');
    const spanIds: string[] = [];
    for (const citation of row.citations) {
      const segment = segmentById.get(citation.segmentId);
      if (!segment) return fail('INVALID_EVIDENCE');
      const position = segment.text.indexOf(citation.quote);
      if (position < 0 || segment.text.indexOf(citation.quote, position + 1) !== -1)
        return fail('INVALID_EVIDENCE');
      const startByte =
        segment.startByte + encoder.encode(segment.text.slice(0, position)).byteLength;
      const endByte = startByte + encoder.encode(citation.quote).byteLength;
      const key = `${segment.documentVersionId}:${segment.extractionVersionId}:${startByte}:${endByte}`;
      let span = spanByRange.get(key);
      if (!span) {
        const source = sourceById.get(segment.documentVersionId);
        if (!source) return fail('INVALID_EVIDENCE');
        try {
          span = createSourceSpan(
            {
              documentVersion: source.document,
              extractionVersion: source.extraction,
              id: author.newSpanId(),
              createdAt: author.createdAt,
              startByte,
              endByte,
            },
            sha256,
          );
        } catch {
          return fail('INVALID_EVIDENCE');
        }
        if (span.quote !== citation.quote || usedIds.has(span.id)) return fail('INVALID_EVIDENCE');
        usedIds.add(span.id);
        spanByRange.set(key, span);
        spans.push(span);
      }
      if (!spanIds.includes(span.id)) spanIds.push(span.id);
    }
    const limitations = [...row.limitations];
    Object.freeze(limitations);
    Object.freeze(spanIds);
    return Object.freeze({
      criterionId: criterion.id,
      criterionText: criterion.text,
      outcome: row.outcome,
      explanation: row.explanation,
      limitations,
      spanIds,
      suggestion:
        row.suggestion === null
          ? null
          : Object.freeze({ title: row.suggestion.title, details: row.suggestion.details }),
    });
  });
  let metadata: ModelResponseMetadata;
  try {
    metadata = normalizeModelResponseMetadata({
      ...(author.providerRequestId === undefined
        ? {}
        : { providerRequestId: author.providerRequestId }),
      ...(author.usage === undefined ? {} : { usage: author.usage }),
    });
  } catch {
    return fail('INVALID_ASSESSMENT');
  }
  Object.freeze(assessments);
  Object.freeze(spans);
  const result = {
    schemaVersion: 1 as const,
    id: author.id,
    runId: canonical.id,
    reviewId: canonical.reviewId,
    matterId: canonical.matterId,
    manifestSha256: canonical.manifestSha256,
    contextSha256: expected.contextSha256,
    invocationId: author.invocationId,
    responseSha256: author.responseSha256,
    providerResponseId: author.providerResponseId,
    providerRequestId: metadata.providerRequestId ?? null,
    usage: metadata.usage ?? null,
    processor: Object.freeze({
      profileId: author.processor.profileId,
      configurationSha256: author.processor.configurationSha256,
      adapterVersion: author.processor.adapterVersion,
      requestedModel: author.processor.requestedModel,
      returnedModel: author.processor.returnedModel,
    }),
    assessments,
    warnings: expected.warnings.map((warning) => ({
      documentVersionId: warning.documentVersionId,
      extractionVersionId: warning.extractionVersionId,
      warnings: [...warning.warnings],
    })),
    createdAt: author.createdAt,
  };
  if (!wellFormed(result)) return fail('INVALID_ASSESSMENT');
  const published: AssessmentResult = { ...result, contentSha256: hash(result, sha256) };
  try {
    assertContract('assessment-result', published);
  } catch {
    return fail('INVALID_ASSESSMENT');
  }
  for (const warning of published.warnings) {
    Object.freeze(warning.warnings);
    Object.freeze(warning);
  }
  Object.freeze(published.warnings);
  return Object.freeze({ result: Object.freeze(published), spans });
}

export function canPromoteAssessmentRow(row: AssessmentRow): boolean {
  return row.outcome !== 'unassessed' && row.suggestion !== null && row.spanIds.length > 0;
}
