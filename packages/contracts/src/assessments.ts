import { Type, type Static } from '@sinclair/typebox';
import { projectStructuredOutputSchema } from './structured-output-schema.js';
import { CreateModelReviewRunInputSchema, ModelReviewErrorCodeSchema } from './model-review.js';
import { ReviewDetailSchema } from './reviews.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maxLength: number) => Type.String({ minLength: 1, maxLength, pattern: '\\S' });
const Slug = () =>
  Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
export const AssessmentOutcomeSchema = Type.Union(
  (['evidenced-issue', 'evidenced-nonissue', 'unassessed'] as const).map((value) =>
    Type.Literal(value),
  ),
);
const Suggestion = Type.Object(
  { title: Text(180), details: Text(12_000) },
  { additionalProperties: false },
);
const Citation = Type.Object(
  { segmentId: Type.String({ pattern: '^seg-[a-f0-9]{64}$' }), quote: Text(12_000) },
  { additionalProperties: false },
);
const OutputRow = Type.Object(
  {
    criterionId: Slug(),
    outcome: AssessmentOutcomeSchema,
    explanation: Text(12_000),
    limitations: Type.Array(Text(2048), { maxItems: 8 }),
    citations: Type.Array(Citation, { maxItems: 8 }),
    suggestion: Type.Union([Suggestion, Type.Null()]),
  },
  { additionalProperties: false },
);
export const CriterionAssessmentsOutputSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    assessments: Type.Array(OutputRow, { minItems: 1, maxItems: 10 }),
  },
  options('criterion-assessments-output'),
);

export const CriterionAssessmentsOutputJsonSchema = projectStructuredOutputSchema(
  CriterionAssessmentsOutputSchema,
) as Readonly<Record<string, unknown>>;

export const AssessmentSourceWarningsSchema = Type.Object(
  {
    documentVersionId: Uuid(),
    extractionVersionId: Uuid(),
    warnings: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 32 }),
  },
  options('assessment-source-warnings'),
);
export const AssessmentProcessorSchema = Type.Object(
  {
    profileId: Slug(),
    configurationSha256: Sha256(),
    adapterVersion: Text(128),
    requestedModel: Text(256),
    returnedModel: Text(256),
  },
  options('assessment-processor'),
);
export const AssessmentRowSchema = Type.Object(
  {
    criterionId: Slug(),
    criterionText: Text(12_000),
    outcome: AssessmentOutcomeSchema,
    explanation: Text(12_000),
    limitations: Type.Array(Text(2048), { maxItems: 8 }),
    spanIds: Type.Array(Uuid(), { maxItems: 8, uniqueItems: true }),
    suggestion: Type.Union([Suggestion, Type.Null()]),
  },
  options('assessment-row'),
);
export const AssessmentResultSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    runId: Uuid(),
    reviewId: Uuid(),
    matterId: Uuid(),
    manifestSha256: Sha256(),
    contextSha256: Sha256(),
    invocationId: Uuid(),
    responseSha256: Sha256(),
    providerResponseId: Text(256),
    providerRequestId: Type.Union([Text(180), Type.Null()]),
    usage: Type.Union([
      Type.Object(
        {
          inputTokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
          outputTokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
        },
        { additionalProperties: false },
      ),
      Type.Null(),
    ]),
    processor: Type.Ref(AssessmentProcessorSchema),
    assessments: Type.Array(Type.Ref(AssessmentRowSchema), { minItems: 1, maxItems: 10 }),
    warnings: Type.Array(Type.Ref(AssessmentSourceWarningsSchema), { minItems: 1, maxItems: 2 }),
    createdAt: Timestamp(),
    contentSha256: Sha256(),
  },
  options('assessment-result'),
);
export const CreateAssessmentRunInputSchema = Type.Object(
  { ...CreateModelReviewRunInputSchema.properties },
  options('create-assessment-run-input'),
);
export const AssessmentRunErrorCodeSchema = Type.Union([
  ModelReviewErrorCodeSchema,
  ...(
    [
      'PROVIDER_REFUSAL',
      'RESPONSE_INCOMPLETE',
      'PROVIDER_ERROR',
      'INVALID_ASSESSMENT',
      'INVALID_EVIDENCE',
      'VALIDATION_FAILED',
    ] as const
  ).map((value) => Type.Literal(value)),
]);
export const AssessmentRunStatusSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    reviewId: Uuid(),
    status: Type.Union(
      (['queued', 'running', 'completed', 'failed', 'cancelled'] as const).map((value) =>
        Type.Literal(value),
      ),
    ),
    phase: Type.Union(
      (
        [
          'not-dispatched',
          'dispatching',
          'response-recorded',
          'unknown',
          'validating',
          'published',
        ] as const
      ).map((value) => Type.Literal(value)),
    ),
    attempt: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
    resultId: Type.Optional(Uuid()),
    errorCode: Type.Optional(AssessmentRunErrorCodeSchema),
  },
  options('assessment-run-status'),
);
export const PromoteAssessmentInputSchema = Type.Object(
  {
    criterionId: Slug(),
    title: Text(180),
    details: Text(12_000),
    expectedReviewRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    idempotencyKey: Uuid(),
  },
  options('promote-assessment-input'),
);
export const AssessmentPromotionSchema = Type.Object(
  {
    id: Uuid(),
    resultId: Uuid(),
    criterionId: Slug(),
    findingId: Uuid(),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('assessment-promotion'),
);
export const assessmentWireSchemas = Object.freeze({
  'criterion-assessments-output': CriterionAssessmentsOutputSchema,
  'assessment-source-warnings': AssessmentSourceWarningsSchema,
  'assessment-processor': AssessmentProcessorSchema,
  'assessment-row': AssessmentRowSchema,
  'assessment-result': AssessmentResultSchema,
  'create-assessment-run-input': CreateAssessmentRunInputSchema,
  'assessment-run-status': AssessmentRunStatusSchema,
  'assessment-run-response': Type.Object(
    { run: Type.Ref(AssessmentRunStatusSchema) },
    options('assessment-run-response'),
  ),
  'assessment-run-list': Type.Object(
    { runs: Type.Array(Type.Ref(AssessmentRunStatusSchema), { maxItems: 200 }) },
    options('assessment-run-list'),
  ),
  'assessment-result-response': Type.Object(
    { result: Type.Ref(AssessmentResultSchema) },
    options('assessment-result-response'),
  ),
  'promote-assessment-input': PromoteAssessmentInputSchema,
  'assessment-promotion': AssessmentPromotionSchema,
  'assessment-promotion-response': Type.Object(
    { review: Type.Ref(ReviewDetailSchema), provenance: Type.Ref(AssessmentPromotionSchema) },
    options('assessment-promotion-response'),
  ),
});
export type CriterionAssessmentsOutput = Static<typeof CriterionAssessmentsOutputSchema>;
export type AssessmentOutcome = Static<typeof AssessmentOutcomeSchema>;
export type AssessmentSourceWarnings = Static<typeof AssessmentSourceWarningsSchema>;
export type AssessmentProcessor = Static<typeof AssessmentProcessorSchema>;
export type AssessmentRow = Static<typeof AssessmentRowSchema>;
export type AssessmentResult = Static<typeof AssessmentResultSchema>;
export type CreateAssessmentRunInput = Static<typeof CreateAssessmentRunInputSchema>;
export type AssessmentRunStatus = Static<typeof AssessmentRunStatusSchema>;
export type AssessmentRunErrorCode = Static<typeof AssessmentRunErrorCodeSchema>;
export type PromoteAssessmentInput = Static<typeof PromoteAssessmentInputSchema>;
export type AssessmentPromotion = Static<typeof AssessmentPromotionSchema>;
export type AssessmentPromotionReceipt = Static<
  (typeof assessmentWireSchemas)['assessment-promotion-response']
>;
