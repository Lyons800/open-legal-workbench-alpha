import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Slug = () =>
  Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});

export const ModelReviewCriterionSchema = Type.Object(
  { id: Slug(), text: Type.String({ minLength: 1, maxLength: 12_000, pattern: '\\S' }) },
  options('model-review-criterion'),
);
const source = (role: 'contract' | 'amendment') =>
  Type.Object(
    { documentVersionId: Uuid(), role: Type.Literal(role) },
    { additionalProperties: false },
  );
// Role cardinality is structural. Distinct document and criterion IDs are also checked by the kernel.
export const CreateModelReviewRunInputSchema = Type.Object(
  {
    profileId: Slug(),
    inputs: Type.Union([
      Type.Tuple([source('contract')]),
      Type.Tuple([source('contract'), source('amendment')]),
      Type.Tuple([source('amendment'), source('contract')]),
    ]),
    criteria: Type.Array(Type.Ref(ModelReviewCriterionSchema), {
      minItems: 1,
      maxItems: 10,
      uniqueItems: true,
    }),
    idempotencyKey: Uuid(),
    expectedReviewRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  },
  options('create-model-review-run-input'),
);

export const ModelReviewErrorCodeSchema = Type.Union(
  (
    [
      'PROCESSING_DENIED',
      'PROCESSOR_UNAVAILABLE',
      'BUDGET_UNAVAILABLE',
      'DISPATCH_OUTCOME_UNKNOWN',
      'RESPONSE_INVALID',
      'RESPONSE_LIMIT',
      'ATTEMPTS_EXHAUSTED',
      'ACCESS_REVOKED',
      'INTERNAL_ERROR',
    ] as const
  ).map((code) => Type.Literal(code)),
);
/** B records unvalidated receipts; queued/response-recorded is parked, never a completed assessment. */
export const ModelReviewRunStatusSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    reviewId: Uuid(),
    status: Type.Union(
      (['queued', 'running', 'failed', 'cancelled'] as const).map((status) => Type.Literal(status)),
    ),
    phase: Type.Union(
      (['not-dispatched', 'dispatching', 'response-recorded', 'unknown'] as const).map((phase) =>
        Type.Literal(phase),
      ),
    ),
    attempt: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
    errorCode: Type.Optional(ModelReviewErrorCodeSchema),
  },
  options('model-review-run-status'),
);

export const modelReviewWireSchemas = Object.freeze({
  'model-review-criterion': ModelReviewCriterionSchema,
  'create-model-review-run-input': CreateModelReviewRunInputSchema,
  'model-review-run-status': ModelReviewRunStatusSchema,
  'model-review-run-response': Type.Object(
    { run: Type.Ref(ModelReviewRunStatusSchema) },
    options('model-review-run-response'),
  ),
  'model-review-run-list': Type.Object(
    { runs: Type.Array(Type.Ref(ModelReviewRunStatusSchema), { maxItems: 200 }) },
    options('model-review-run-list'),
  ),
});
export type ModelReviewCriterion = Static<typeof ModelReviewCriterionSchema>;
export type CreateModelReviewRunInput = Static<typeof CreateModelReviewRunInputSchema>;
export type ModelReviewRunStatus = Static<typeof ModelReviewRunStatusSchema>;
export type ModelReviewErrorCode = Static<typeof ModelReviewErrorCodeSchema>;
