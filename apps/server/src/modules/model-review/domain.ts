import {
  assertContract,
  type CreateModelReviewRunInput,
  type Matter,
  type ModelReviewCriterion,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { reviewInputSetSha256 } from '../reviews/index.js';
import type { ProcessingProfileIdentity } from '../processing/index.js';

export type ModelReviewSha256 = (bytes: Uint8Array) => string;
export type ModelReviewRole = 'contract' | 'amendment';
export interface ModelReviewBudget {
  readonly currency: 'EUR' | 'GBP' | 'USD';
  readonly reservationMicros: number;
  readonly maxOutstandingMicros: number;
  readonly maxConcurrentInvocations: number;
}
export interface ModelReviewInput extends ReviewInputDocument {
  readonly role: ModelReviewRole;
}
export interface CreateModelReviewManifest {
  readonly id: string;
  readonly firmId: string;
  readonly matterId: string;
  readonly reviewId: string;
  readonly principalId: string;
  readonly reviewRevision: number;
  readonly policyRevision: number;
  readonly inputSetSha256: string;
  readonly jurisdictionProfile: Matter['jurisdiction'];
  readonly playbookText?: string;
  readonly criteria: readonly ModelReviewCriterion[];
  readonly inputs: readonly ModelReviewInput[];
  readonly processor: ProcessingProfileIdentity;
  readonly promptVersion: string;
  readonly responseSchemaVersion: string;
  readonly budget: ModelReviewBudget;
}
export interface ModelReviewManifest extends CreateModelReviewManifest {
  readonly schemaVersion: 1;
  readonly manifestSha256: string;
}
export interface ModelReviewSourceText {
  readonly documentVersionId: string;
  readonly extractionVersionId: string;
  readonly normalizedText: string;
}
export interface PreparedModelReviewRequest {
  readonly body: string;
  readonly requestSha256: string;
  /** Aggregate source UTF-8 bytes, not provider tokens or the full envelope size. */
  readonly inputBytes: number;
}
export interface ModelResponseMetadata {
  readonly httpStatus?: number;
  readonly providerRequestId?: string;
  /** Absence means unknown; zero is only a supplied, known measurement. */
  readonly usage?: { readonly inputTokens: number; readonly outputTokens: number };
}
export interface ModelResponseReceipt extends ModelResponseMetadata {
  readonly id: string;
  readonly responseSha256: string;
  readonly byteLength: number;
  readonly recordedAt: string;
}
export interface ModelInvocation extends ModelResponseMetadata {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly runId: string;
  readonly manifestSha256: string;
  readonly requestSha256: string;
  readonly state: 'not-dispatched' | 'dispatching' | 'response-recorded' | 'unknown';
  readonly receipt?: ModelResponseReceipt;
}
export type ModelReviewDomainErrorCode =
  | 'INVALID_MANIFEST'
  | 'INVALID_REQUEST'
  | 'INVALID_INVOCATION'
  | 'INVALID_RECEIPT'
  | 'INVALID_METADATA'
  | 'INVOCATION_CONFLICT'
  | 'INVALID_HASH_ADAPTER';
export class ModelReviewDomainError extends Error {
  constructor(readonly code: ModelReviewDomainErrorCode) {
    super(code);
    this.name = 'ModelReviewDomainError';
  }
}
const fail = (code: ModelReviewDomainErrorCode): never => {
  throw new ModelReviewDomainError(code);
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[a-f0-9]{64}$/;
const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const encoder = new TextEncoder();
// Boolean guard preserves readonly element types instead of narrowing them to Array<any>.
const isArray = (value: unknown): boolean => Array.isArray(value);
const revision = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const validText = (value: unknown, maximum: number): value is string =>
  typeof value === 'string' &&
  value.isWellFormed() &&
  /\S/u.test(value) &&
  Array.from(value).length <= maximum;
const validId = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
const validDigest = (value: unknown): value is string =>
  typeof value === 'string' && digest.test(value);
const validSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 64 && slug.test(value);

function hash(value: unknown, sha256: ModelReviewSha256): string {
  const result = sha256(encoder.encode(JSON.stringify(value)));
  if (!validDigest(result)) return fail('INVALID_HASH_ADAPTER');
  return result;
}
function criteria(
  values: readonly ModelReviewCriterion[],
  playbookText?: string,
): readonly ModelReviewCriterion[] {
  if (
    !isArray(values) ||
    values.length < 1 ||
    values.length > 10 ||
    (playbookText !== undefined && !validText(playbookText, 12_000))
  )
    return fail('INVALID_MANIFEST');
  const seen = new Set<string>();
  let length = playbookText === undefined ? 0 : Array.from(playbookText).length;
  const result = values.map((value) => {
    assertContract('model-review-criterion', value);
    if (!validSlug(value.id) || !validText(value.text, 12_000) || seen.has(value.id))
      return fail('INVALID_MANIFEST');
    seen.add(value.id);
    length += Array.from(value.text).length;
    return Object.freeze({ id: value.id, text: value.text });
  });
  if (length > 12_000) return fail('INVALID_MANIFEST');
  return Object.freeze(result);
}
function inputs(values: readonly ModelReviewInput[]): readonly ModelReviewInput[] {
  if (!isArray(values) || values.length < 1 || values.length > 2) return fail('INVALID_MANIFEST');
  const roles = new Set<ModelReviewRole>();
  const documents = new Set<string>();
  const extractions = new Set<string>();
  const result = values.map((value) => {
    if (!value || !['contract', 'amendment'].includes(value.role)) return fail('INVALID_MANIFEST');
    const binding = {
      documentVersionId: value.documentVersionId,
      documentContentSha256: value.documentContentSha256,
      extractionVersionId: value.extractionVersionId,
      extractionTextSha256: value.extractionTextSha256,
    };
    assertContract('review-input-document', binding);
    if (
      !validId(binding.documentVersionId) ||
      !validId(binding.extractionVersionId) ||
      roles.has(value.role) ||
      documents.has(value.documentVersionId) ||
      extractions.has(value.extractionVersionId)
    )
      return fail('INVALID_MANIFEST');
    roles.add(value.role);
    documents.add(value.documentVersionId);
    extractions.add(value.extractionVersionId);
    return Object.freeze({ ...binding, role: value.role });
  });
  if (!roles.has('contract')) return fail('INVALID_MANIFEST');
  return Object.freeze(
    result.sort((a, b) => (a.role === b.role ? 0 : a.role === 'contract' ? -1 : 1)),
  );
}

/** Canonical owned fields only; request UUIDs and receipt timestamps are not inferred here. */
export function createModelReviewManifest(
  input: CreateModelReviewManifest,
  sha256: ModelReviewSha256,
): ModelReviewManifest {
  if (
    !input ||
    ![input.id, input.firmId, input.matterId, input.reviewId, input.principalId].every(validId) ||
    !revision(input.reviewRevision) ||
    !revision(input.policyRevision) ||
    !validDigest(input.inputSetSha256) ||
    !['england-wales', 'scotland', 'northern-ireland', 'ireland'].includes(
      input.jurisdictionProfile,
    ) ||
    !input.processor ||
    !validSlug(input.processor.profileId) ||
    !validDigest(input.processor.configurationSha256) ||
    !validText(input.promptVersion, 128) ||
    !validText(input.responseSchemaVersion, 128)
  )
    return fail('INVALID_MANIFEST');
  const budget = input.budget;
  if (
    !budget ||
    !['EUR', 'GBP', 'USD'].includes(budget.currency) ||
    !revision(budget.reservationMicros) ||
    budget.reservationMicros < 1 ||
    !revision(budget.maxOutstandingMicros) ||
    budget.maxOutstandingMicros < budget.reservationMicros ||
    !revision(budget.maxConcurrentInvocations) ||
    budget.maxConcurrentInvocations < 1 ||
    budget.maxConcurrentInvocations > 16
  )
    return fail('INVALID_MANIFEST');
  const normalizedInputs = inputs(input.inputs);
  if (
    reviewInputSetSha256(
      normalizedInputs.map(({ role: discarded, ...binding }) => {
        void discarded;
        return binding;
      }),
      input.playbookText,
      sha256,
    ) !== input.inputSetSha256
  )
    return fail('INVALID_MANIFEST');
  const manifest = {
    schemaVersion: 1 as const,
    id: input.id,
    firmId: input.firmId,
    matterId: input.matterId,
    reviewId: input.reviewId,
    principalId: input.principalId,
    reviewRevision: input.reviewRevision,
    policyRevision: input.policyRevision,
    inputSetSha256: input.inputSetSha256,
    jurisdictionProfile: input.jurisdictionProfile,
    ...(input.playbookText === undefined ? {} : { playbookText: input.playbookText }),
    criteria: criteria(input.criteria, input.playbookText),
    inputs: normalizedInputs,
    processor: Object.freeze({
      profileId: input.processor.profileId,
      configurationSha256: input.processor.configurationSha256,
    }),
    promptVersion: input.promptVersion,
    responseSchemaVersion: input.responseSchemaVersion,
    budget: Object.freeze({
      currency: budget.currency,
      reservationMicros: budget.reservationMicros,
      maxOutstandingMicros: budget.maxOutstandingMicros,
      maxConcurrentInvocations: budget.maxConcurrentInvocations,
    }),
  };
  return Object.freeze({ ...manifest, manifestSha256: hash(manifest, sha256) });
}

/** Same start arguments hash identically despite object/input insertion order or a new operation key. */
export function modelReviewArgumentsSha256(
  input: CreateModelReviewRunInput,
  sha256: ModelReviewSha256,
): string {
  assertContract('create-model-review-run-input', input);
  const seen = new Set<string>();
  const selected = input.inputs
    .map((source) => {
      if (!validId(source.documentVersionId) || seen.has(source.documentVersionId))
        return fail('INVALID_REQUEST');
      seen.add(source.documentVersionId);
      return { documentVersionId: source.documentVersionId, role: source.role };
    })
    .sort((a, b) => (a.role === b.role ? 0 : a.role === 'contract' ? -1 : 1));
  return hash(
    {
      schemaVersion: 1,
      profileId: input.profileId,
      inputs: selected,
      criteria: criteria(input.criteria),
      expectedReviewRevision: input.expectedReviewRevision,
    },
    sha256,
  );
}

export function createModelReviewRequest(
  manifest: ModelReviewManifest,
  sources: readonly ModelReviewSourceText[],
  sha256: ModelReviewSha256,
): PreparedModelReviewRequest {
  const canonical = createModelReviewManifest(manifest, sha256);
  if (
    manifest.schemaVersion !== 1 ||
    canonical.manifestSha256 !== manifest.manifestSha256 ||
    !isArray(sources) ||
    sources.length !== canonical.inputs.length
  )
    return fail('INVALID_REQUEST');
  const texts = new Map<string, ModelReviewSourceText>();
  let inputBytes = 0;
  for (const source of sources) {
    if (
      !source ||
      !validId(source.documentVersionId) ||
      !validId(source.extractionVersionId) ||
      texts.has(source.documentVersionId) ||
      typeof source.normalizedText !== 'string' ||
      !source.normalizedText.isWellFormed()
    )
      return fail('INVALID_REQUEST');
    texts.set(source.documentVersionId, source);
  }
  const context = canonical.inputs.map((input) => {
    const source = texts.get(input.documentVersionId);
    if (!source || source.extractionVersionId !== input.extractionVersionId)
      return fail('INVALID_REQUEST');
    const bytes = encoder.encode(source.normalizedText);
    const actual = sha256(bytes);
    if (!validDigest(actual)) return fail('INVALID_HASH_ADAPTER');
    if (actual !== input.extractionTextSha256) return fail('INVALID_REQUEST');
    inputBytes += bytes.byteLength;
    if (inputBytes > 131_072) return fail('INVALID_REQUEST');
    return { ...input, normalizedText: source.normalizedText };
  });
  const envelope = {
    schemaVersion: 1,
    manifestSha256: canonical.manifestSha256,
    jurisdictionProfile: canonical.jurisdictionProfile,
    promptVersion: canonical.promptVersion,
    responseSchemaVersion: canonical.responseSchemaVersion,
    playbookText: canonical.playbookText ?? null,
    criteria: canonical.criteria,
    sources: context,
  };
  const body = JSON.stringify(envelope);
  return Object.freeze({ body, requestSha256: hash(envelope, sha256), inputBytes });
}

export function createModelInvocation(input: {
  readonly id: string;
  readonly runId: string;
  readonly manifestSha256: string;
  readonly requestSha256: string;
}): ModelInvocation {
  if (
    !input ||
    !validId(input.id) ||
    !validId(input.runId) ||
    !validDigest(input.manifestSha256) ||
    !validDigest(input.requestSha256)
  )
    return fail('INVALID_INVOCATION');
  return Object.freeze({
    schemaVersion: 1,
    id: input.id,
    runId: input.runId,
    manifestSha256: input.manifestSha256,
    requestSha256: input.requestSha256,
    state: 'not-dispatched',
  });
}
function invocation(value: ModelInvocation): void {
  createModelInvocation(value);
  if (
    value.schemaVersion !== 1 ||
    !['not-dispatched', 'dispatching', 'response-recorded', 'unknown'].includes(value.state) ||
    (value.state === 'response-recorded') !== (value.receipt !== undefined) ||
    (value.state !== 'unknown' &&
      (value.httpStatus !== undefined ||
        value.providerRequestId !== undefined ||
        value.usage !== undefined))
  )
    return fail('INVALID_INVOCATION');
  if (value.receipt !== undefined) receipt(value.receipt);
  if (value.state === 'unknown')
    normalizeModelResponseMetadata({
      ...(value.httpStatus === undefined ? {} : { httpStatus: value.httpStatus }),
      ...(value.providerRequestId === undefined
        ? {}
        : { providerRequestId: value.providerRequestId }),
      ...(value.usage === undefined ? {} : { usage: value.usage }),
    });
}

/** Metadata is retained separately from body bytes and never grants authority to publish a result. */
export function normalizeModelResponseMetadata(
  value: ModelResponseMetadata,
): ModelResponseMetadata {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    !Reflect.ownKeys(value).every(
      (key) => key === 'httpStatus' || key === 'providerRequestId' || key === 'usage',
    ) ||
    (value.httpStatus !== undefined &&
      (!Number.isSafeInteger(value.httpStatus) ||
        value.httpStatus < 100 ||
        value.httpStatus > 599)) ||
    (value.providerRequestId !== undefined &&
      (!validText(value.providerRequestId, 180) ||
        /[\u0000-\u001f\u007f-\u009f]/u.test(value.providerRequestId))) ||
    (value.usage !== undefined &&
      (typeof value.usage !== 'object' ||
        value.usage === null ||
        Array.isArray(value.usage) ||
        Reflect.ownKeys(value.usage).length !== 2 ||
        !Reflect.ownKeys(value.usage).every(
          (key) => key === 'inputTokens' || key === 'outputTokens',
        ) ||
        !revision(value.usage.inputTokens) ||
        !revision(value.usage.outputTokens)))
  )
    return fail('INVALID_METADATA');
  return Object.freeze({
    ...(value.httpStatus === undefined ? {} : { httpStatus: value.httpStatus }),
    ...(value.providerRequestId === undefined
      ? {}
      : { providerRequestId: value.providerRequestId }),
    ...(value.usage === undefined
      ? {}
      : {
          usage: Object.freeze({
            inputTokens: value.usage.inputTokens,
            outputTokens: value.usage.outputTokens,
          }),
        }),
  });
}
function receipt(value: ModelResponseReceipt): ModelResponseReceipt {
  if (
    !value ||
    !validId(value.id) ||
    !validDigest(value.responseSha256) ||
    !revision(value.byteLength) ||
    value.byteLength > 262_144 ||
    typeof value.recordedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.recordedAt)) ||
    new Date(value.recordedAt).toISOString() !== value.recordedAt
  )
    return fail('INVALID_RECEIPT');
  return Object.freeze({
    id: value.id,
    responseSha256: value.responseSha256,
    byteLength: value.byteLength,
    recordedAt: value.recordedAt,
    ...normalizeModelResponseMetadata({
      ...(value.httpStatus === undefined ? {} : { httpStatus: value.httpStatus }),
      ...(value.providerRequestId === undefined
        ? {}
        : { providerRequestId: value.providerRequestId }),
      ...(value.usage === undefined ? {} : { usage: value.usage }),
    }),
  });
}
export function markModelInvocationDispatching(value: ModelInvocation): ModelInvocation {
  invocation(value);
  if (value.state !== 'not-dispatched') return fail('INVOCATION_CONFLICT');
  return Object.freeze({ ...value, state: 'dispatching' });
}
export function recordModelResponse(
  value: ModelInvocation,
  response: ModelResponseReceipt,
): ModelInvocation {
  invocation(value);
  const normalized = receipt(response);
  if (
    value.state === 'response-recorded' &&
    value.receipt !== undefined &&
    JSON.stringify(receipt(value.receipt)) === JSON.stringify(normalized)
  )
    return value;
  if (value.state !== 'dispatching') return fail('INVOCATION_CONFLICT');
  return Object.freeze({ ...value, state: 'response-recorded', receipt: normalized });
}
export function markModelInvocationUnknown(
  value: ModelInvocation,
  metadata?: ModelResponseMetadata,
): ModelInvocation {
  invocation(value);
  const normalized = metadata === undefined ? undefined : normalizeModelResponseMetadata(metadata);
  if (value.state === 'unknown') {
    const current = normalizeModelResponseMetadata({
      ...(value.httpStatus === undefined ? {} : { httpStatus: value.httpStatus }),
      ...(value.providerRequestId === undefined
        ? {}
        : { providerRequestId: value.providerRequestId }),
      ...(value.usage === undefined ? {} : { usage: value.usage }),
    });
    if (normalized !== undefined && JSON.stringify(current) !== JSON.stringify(normalized))
      return fail('INVOCATION_CONFLICT');
    return value;
  }
  if (value.state !== 'dispatching') return fail('INVOCATION_CONFLICT');
  return Object.freeze({ ...value, ...normalized, state: 'unknown' });
}
export function modelInvocationRecoveryAction(
  value: ModelInvocation,
): 'dispatch' | 'park-receipt' | 'stop-unknown' {
  invocation(value);
  return value.state === 'not-dispatched'
    ? 'dispatch'
    : value.state === 'response-recorded'
      ? 'park-receipt'
      : 'stop-unknown';
}
