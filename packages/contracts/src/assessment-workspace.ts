import { Type, type Static } from '@sinclair/typebox';
import { AssessmentPromotionSchema } from './assessments.js';
import { ModelReviewCriterionSchema } from './model-review.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Text = (maxLength: number) => Type.String({ minLength: 1, maxLength, pattern: '\\S' });
const Slug = () =>
  Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});

/** Operator declarations and a point-in-time check, never a dispatch authorization capability. */
export const AssessmentProfileOptionSchema = Type.Object(
  {
    id: Slug(),
    configurationSha256: Sha256(),
    model: Text(256),
    processingMode: Type.Literal('customer-controlled-cloud'),
    declaredProcessingLocation: Text(128),
    dataPolicyReference: Text(180),
    storeResponses: Type.Literal(false),
    available: Type.Boolean(),
    processingAllowed: Type.Boolean(),
    processingReason: Type.Union([
      Type.Literal('allowed'),
      Type.Literal('approval-required'),
      Type.Literal('unavailable'),
    ]),
  },
  options('assessment-profile-option'),
);

export const AssessmentPublishedResultSummarySchema = Type.Object(
  {
    id: Uuid(),
    runId: Uuid(),
    createdAt: Type.String({ format: 'date-time' }),
    profileId: Slug(),
    requestedModel: Text(256),
    returnedModel: Text(256),
    criterionCount: Type.Integer({ minimum: 1, maximum: 10 }),
  },
  options('assessment-published-result-summary'),
);

export const AssessmentWorkspaceSchema = Type.Object(
  {
    reviewId: Uuid(),
    inputSetSha256: Sha256(),
    executionEnabled: Type.Boolean(),
    supportedInputSet: Type.Boolean(),
    profiles: Type.Array(Type.Ref(AssessmentProfileOptionSchema), { maxItems: 16 }),
    results: Type.Array(Type.Ref(AssessmentPublishedResultSummarySchema), { maxItems: 200 }),
    resultsTruncated: Type.Boolean(),
    promotions: Type.Array(Type.Ref(AssessmentPromotionSchema), { maxItems: 200 }),
  },
  options('assessment-workspace'),
);

export const AssessmentRunRequestSummarySchema = Type.Object(
  {
    runId: Uuid(),
    idempotencyKey: Uuid(),
    reviewId: Uuid(),
    matterId: Uuid(),
    reviewRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    inputSetSha256: Sha256(),
    jurisdictionProfile: Type.Union(
      (['england-wales', 'scotland', 'northern-ireland', 'ireland'] as const).map((value) =>
        Type.Literal(value),
      ),
    ),
    profileId: Slug(),
    configurationSha256: Sha256(),
    requestedModel: Text(256),
    inputs: Type.Array(
      Type.Object(
        {
          documentVersionId: Uuid(),
          extractionVersionId: Uuid(),
          role: Type.Union([Type.Literal('contract'), Type.Literal('amendment')]),
        },
        { additionalProperties: false },
      ),
      { minItems: 1, maxItems: 2 },
    ),
    criteria: Type.Array(Type.Ref(ModelReviewCriterionSchema), { minItems: 1, maxItems: 10 }),
  },
  options('assessment-run-request-summary'),
);

export const assessmentWorkspaceWireSchemas = Object.freeze({
  'assessment-profile-option': AssessmentProfileOptionSchema,
  'assessment-published-result-summary': AssessmentPublishedResultSummarySchema,
  'assessment-workspace': AssessmentWorkspaceSchema,
  'assessment-workspace-response': Type.Object(
    { workspace: Type.Ref(AssessmentWorkspaceSchema) },
    options('assessment-workspace-response'),
  ),
  'assessment-run-request-summary': AssessmentRunRequestSummarySchema,
  'assessment-run-request-response': Type.Object(
    { request: Type.Ref(AssessmentRunRequestSummarySchema) },
    options('assessment-run-request-response'),
  ),
});
export type AssessmentProfileOption = Static<typeof AssessmentProfileOptionSchema>;
export type AssessmentPublishedResultSummary = Static<
  typeof AssessmentPublishedResultSummarySchema
>;
export type AssessmentWorkspace = Static<typeof AssessmentWorkspaceSchema>;
export type AssessmentRunRequestSummary = Static<typeof AssessmentRunRequestSummarySchema>;
