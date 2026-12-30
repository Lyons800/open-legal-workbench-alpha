import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Text = (maxLength: number, empty = false) =>
  Type.String({ maxLength, ...(empty ? {} : { minLength: 1, pattern: '\\S' }) });
const object = { additionalProperties: false };
const options = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:1`, ...object });
const labels = <T extends string>(values: readonly T[]) =>
  Type.Union(values.map((value) => Type.Literal(value)));

export const FIDELITY_DIMENSIONS = Object.freeze([
  'body-and-unicode',
  'reading-order-and-tables',
  'numbering-and-crossrefs',
  'fields',
  'revisions-and-moves',
  'headers-and-footers',
  'notes',
  'comments',
  'drawings-and-textboxes',
  'hidden-and-alternate-content',
  'source-role',
] as const);
export const FIDELITY_CHECK_STATUSES = Object.freeze([
  'matches-for-scope',
  'discrepancy',
  'not-applicable',
  'not-assessed',
  'outside-scope',
] as const);
export const FIDELITY_STATUSES = Object.freeze([
  'not-reviewed',
  'partial',
  'scope-reviewed-no-discrepancy',
  'sample-reviewed-no-discrepancy',
  'scope-reviewed-with-exclusions',
  'discrepancies-recorded',
] as const);
export const FIDELITY_PREVIEW_POLICY_VERSION = 'browser-docx-preview-v1' as const;
/** Complete exports fail at this bound; history is never silently truncated. */
export const FIDELITY_EXPORT_MAX_BYTES = 1_048_576;
export const FidelityBindingSchema = Type.Object(
  {
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    originalByteLength: Type.Integer({ minimum: 1, maximum: 5_242_880 }),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
    extractorId: Text(256),
    extractorVersion: Text(256),
    configurationSha256: Sha256(),
    warningsSha256: Sha256(),
  },
  options('fidelity-binding'),
);
export const FidelityScopeSchema = Type.Object(
  {
    revisionState: labels(['insertions-included-deletions-omitted', 'other', 'unknown'] as const),
    revisionNotes: Text(4096, true),
    contentScope: Text(4096),
  },
  options('fidelity-scope'),
);
export const FidelityObservationSchema = Type.Object(
  {
    completion: labels(['not-started', 'partial', 'complete'] as const),
    coverage: labels(['whole-source', 'sample', 'unknown'] as const),
    application: Type.Object({ name: Text(256, true), version: Text(256, true) }, object),
    revisionView: labels(['no-markup', 'all-markup', 'original', 'other', 'unknown'] as const),
    revisionNotes: Text(4096, true),
    originalOpened: Type.Boolean(),
    extractedTextRead: Type.Boolean(),
    warningsReviewed: Type.Boolean(),
    comparedExactOriginal: Type.Boolean(),
    checks: Type.Array(
      Type.Object(
        {
          dimension: labels(FIDELITY_DIMENSIONS),
          status: labels(FIDELITY_CHECK_STATUSES),
          reason: Text(4096, true),
        },
        object,
      ),
      { minItems: 11, maxItems: 11 },
    ),
    findings: Type.Array(
      Type.Object(
        {
          id: Uuid(),
          dimension: labels(FIDELITY_DIMENSIONS),
          severity: labels(['material', 'minor', 'unknown'] as const),
          originalLocator: Text(4096),
          description: Text(12_000),
          extractionEvidence: Type.Union([
            Type.Null(),
            Type.Object(
              {
                startByte: Type.Integer({ minimum: 0, maximum: 2_097_152 }),
                endByte: Type.Integer({ minimum: 1, maximum: 2_097_152 }),
                quote: Text(12_000),
              },
              object,
            ),
          ]),
        },
        object,
      ),
      { maxItems: 100 },
    ),
    notes: Text(12_000, true),
  },
  options('fidelity-observation'),
);
const DisplayInputSchema = Type.Object({ limitationsAcknowledged: Type.Boolean() }, object);
const DisplaySchema = Type.Object(
  {
    ...DisplayInputSchema.properties,
    previewPolicyVersion: Type.Literal(FIDELITY_PREVIEW_POLICY_VERSION),
  },
  object,
);
export const CreateFidelityReviewInputSchema = Type.Object(
  {
    requestId: Uuid(),
    binding: Type.Ref(FidelityBindingSchema),
    scope: Type.Ref(FidelityScopeSchema),
    review: Type.Ref(FidelityObservationSchema),
    display: DisplayInputSchema,
  },
  options('create-fidelity-review-input'),
);
export const FidelityReviewSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    createdBy: Uuid(),
    createdAt: Type.String({ format: 'date-time' }),
    requestId: Uuid(),
    submissionSha256: Sha256(),
    binding: Type.Ref(FidelityBindingSchema),
    scope: Type.Ref(FidelityScopeSchema),
    review: Type.Ref(FidelityObservationSchema),
    display: DisplaySchema,
    status: labels(FIDELITY_STATUSES),
    humanReview: Type.Literal('scope-specific-self-attestation'),
    legalAcceptance: Type.Literal('not-assessed'),
  },
  options('fidelity-review'),
);
export const extractionFidelityWireSchemas = Object.freeze({
  'fidelity-binding': FidelityBindingSchema,
  'fidelity-scope': FidelityScopeSchema,
  'fidelity-observation': FidelityObservationSchema,
  'create-fidelity-review-input': CreateFidelityReviewInputSchema,
  'fidelity-review': FidelityReviewSchema,
  'fidelity-review-response': Type.Object(
    { record: Type.Ref(FidelityReviewSchema) },
    options('fidelity-review-response'),
  ),
});
export type FidelityBinding = Static<typeof FidelityBindingSchema>;
export type FidelityScope = Static<typeof FidelityScopeSchema>;
export type FidelityObservation = Static<typeof FidelityObservationSchema>;
export type FidelityReview = Static<typeof FidelityReviewSchema>;
export type CreateFidelityReviewInput = Static<typeof CreateFidelityReviewInputSchema>;
