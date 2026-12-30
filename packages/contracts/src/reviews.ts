import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Revision = () => Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const Text = (maximum: number) => Type.String({ minLength: 1, maxLength: maximum, pattern: '\\S' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});

export const ReviewInputDocumentSchema = Type.Object(
  {
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
  },
  options('review-input-document'),
);

/** Immutable inputs are separate from the monotonically advancing review revision. */
export const ReviewCaseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    title: Text(180),
    inputDocuments: Type.Array(Type.Ref(ReviewInputDocumentSchema), {
      minItems: 1,
      maxItems: 8,
      uniqueItems: true,
    }),
    playbookText: Type.Optional(Text(12_000)),
    inputSetSha256: Sha256(),
    createdBy: Uuid(),
    createdAt: Timestamp(),
    revision: Revision(),
  },
  options('review-case'),
);

/** Content never changes; current disposition is derived from append-only decisions. */
export const ReviewFindingSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    reviewId: Uuid(),
    contentVersion: Type.Literal(1),
    inputSetSha256: Sha256(),
    title: Text(180),
    details: Text(12_000),
    spanIds: Type.Array(Uuid(), { minItems: 1, maxItems: 8, uniqueItems: true }),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('review-finding'),
);

export const ReviewDispositionSchema = Type.Union([
  Type.Literal('unreviewed'),
  Type.Literal('retained'),
  Type.Literal('dismissed'),
]);

export const ReviewDecisionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    reviewId: Uuid(),
    findingId: Uuid(),
    findingContentVersion: Type.Literal(1),
    inputSetSha256: Sha256(),
    disposition: ReviewDispositionSchema,
    note: Type.Optional(Text(2_000)),
    createdBy: Uuid(),
    createdAt: Timestamp(),
    reviewRevision: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  },
  options('review-decision'),
);

export const ReviewDetailSchema = Type.Object(
  {
    review: Type.Ref(ReviewCaseSchema),
    findings: Type.Array(Type.Ref(ReviewFindingSchema), { maxItems: 200 }),
    decisions: Type.Array(Type.Ref(ReviewDecisionSchema), { maxItems: 1_000 }),
  },
  options('review-detail'),
);

export const CreateReviewInputSchema = Type.Object(
  {
    title: Text(180),
    documentIds: Type.Array(Uuid(), { minItems: 1, maxItems: 8, uniqueItems: true }),
    playbookText: Type.Optional(Text(12_000)),
  },
  options('create-review-input'),
);

export const CreateReviewFindingInputSchema = Type.Object(
  {
    title: Text(180),
    details: Text(12_000),
    spanIds: Type.Array(Uuid(), { minItems: 1, maxItems: 8, uniqueItems: true }),
    expectedRevision: Revision(),
  },
  options('create-review-finding-input'),
);

export const RecordReviewDecisionInputSchema = Type.Object(
  {
    expectedRevision: Revision(),
    disposition: ReviewDispositionSchema,
    note: Type.Optional(Text(2_000)),
  },
  options('record-review-decision-input'),
);

export const reviewWireSchemas = Object.freeze({
  'review-input-document': ReviewInputDocumentSchema,
  'review-case': ReviewCaseSchema,
  'review-finding': ReviewFindingSchema,
  'review-decision': ReviewDecisionSchema,
  'review-detail': ReviewDetailSchema,
  'create-review-input': CreateReviewInputSchema,
  'create-review-finding-input': CreateReviewFindingInputSchema,
  'record-review-decision-input': RecordReviewDecisionInputSchema,
  'review-list': Type.Object(
    { reviews: Type.Array(Type.Ref(ReviewCaseSchema), { maxItems: 200 }) },
    options('review-list'),
  ),
  'review-response': Type.Object(
    { review: Type.Ref(ReviewDetailSchema) },
    options('review-response'),
  ),
});

export type ReviewInputDocument = Static<typeof ReviewInputDocumentSchema>;
export type ReviewCase = Static<typeof ReviewCaseSchema>;
export type ReviewFinding = Static<typeof ReviewFindingSchema>;
export type ReviewDisposition = Static<typeof ReviewDispositionSchema>;
export type ReviewDecision = Static<typeof ReviewDecisionSchema>;
export type ReviewDetail = Static<typeof ReviewDetailSchema>;
export type CreateReviewInput = Static<typeof CreateReviewInputSchema>;
export type CreateReviewFindingInput = Static<typeof CreateReviewFindingInputSchema>;
export type RecordReviewDecisionInput = Static<typeof RecordReviewDecisionInputSchema>;
