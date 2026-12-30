import { Type, type Static } from '@sinclair/typebox';
import { projectStructuredOutputSchema } from './structured-output-schema.js';
import { SourceSpanSchema } from './evidence.js';
import { ReviewTableValueSchema, ReviewTableDetailSchema } from './review-tables.js';
import { AssessmentProcessorSchema } from './assessments.js';
import { AssessmentProfileOptionSchema } from './assessment-workspace.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$' });
const Closed = { additionalProperties: false };
const options = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:1`, ...Closed });
const Revision = () => Type.Integer({ minimum: 0, maximum: 100 });
const Slug = () =>
  Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$' });
const Explanation = {
  explanation: Text(4_000),
  limitations: Type.Array(Text(2_048), { maxItems: 8 }),
};
const Citation = Type.Object(
  { segmentId: Type.String({ pattern: '^seg-[a-f0-9]{64}$' }), quote: Text(12_000) },
  Closed,
);
export const TableAssistanceOutputSchema = Type.Union(
  [
    Type.Object(
      {
        schemaVersion: Type.Literal(1),
        outcome: Type.Literal('suggested'),
        value: ReviewTableValueSchema,
        ...Explanation,
        citations: Type.Array(Citation, { minItems: 1, maxItems: 8, uniqueItems: true }),
      },
      Closed,
    ),
    Type.Object(
      {
        schemaVersion: Type.Literal(1),
        outcome: Type.Literal('unassessed'),
        reason: Type.Union([Type.Literal('insufficient-evidence'), Type.Literal('not-found')]),
        value: Type.Null(),
        ...Explanation,
        citations: Type.Array(Citation, { maxItems: 0 }),
      },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:table-assistance-output:1' },
);
/** Object-root protocol envelope; the owned union and admission checks remain authoritative. */
export const TableAssistanceOutputJsonSchema = projectStructuredOutputSchema({
  type: 'object',
  additionalProperties: false,
  required: ['answer'],
  properties: { answer: TableAssistanceOutputSchema },
}) as Readonly<Record<string, unknown>>;
export const CreateTableAssistanceInputSchema = Type.Object(
  {
    runId: Uuid(),
    operationId: Uuid(),
    profileId: Slug(),
    configurationSha256: Digest(),
    expectedCellRevision: Revision(),
  },
  options('create-table-assistance-input'),
);
export const CancelTableAssistanceInputSchema = Type.Object(
  { operationId: Uuid() },
  options('cancel-table-assistance-input'),
);
export const TableAssistanceRunStatusSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    tableId: Uuid(),
    rowDocumentVersionId: Uuid(),
    criterionId: Uuid(),
    status: Type.Union(
      (['queued', 'running', 'completed', 'failed', 'cancelled'] as const).map((value) =>
        Type.Literal(value),
      ),
    ),
    phase: Type.Union(
      (['not-dispatched', 'dispatching', 'response-recorded', 'validated', 'unknown'] as const).map(
        (value) => Type.Literal(value),
      ),
    ),
    attempt: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
    errorCode: Type.Optional(
      Type.Union(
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
            'PROVIDER_REFUSAL',
            'RESPONSE_INCOMPLETE',
            'PROVIDER_ERROR',
            'INVALID_RESULT',
            'INVALID_EVIDENCE',
            'VALIDATION_FAILED',
            'CELL_CHANGED',
          ] as const
        ).map((value) => Type.Literal(value)),
      ),
    ),
  },
  options('table-assistance-run-status'),
);
const resultCommon = {
  schemaVersion: Type.Literal(1),
  id: Uuid(),
  runId: Uuid(),
  matterId: Uuid(),
  tableId: Uuid(),
  rowDocumentVersionId: Uuid(),
  criterionId: Uuid(),
  expectedCellRevision: Revision(),
  manifestSha256: Digest(),
  contextSha256: Digest(),
  invocationId: Uuid(),
  responseSha256: Digest(),
  providerResponseId: Text(256),
  providerRequestId: Type.Union([Text(180), Type.Null()]),
  usage: Type.Union([
    Type.Object(
      {
        inputTokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
        outputTokens: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
      },
      Closed,
    ),
    Type.Null(),
  ]),
  processor: Type.Ref(AssessmentProcessorSchema),
  ...Explanation,
  warnings: Type.Array(Type.String({ maxLength: 512, pattern: '^[^\\u0000\\uD800-\\uDFFF]*$' }), {
    maxItems: 32,
  }),
  createdAt: Timestamp(),
  contentSha256: Digest(),
};
export const TableAssistanceResultSchema = Type.Union(
  [
    Type.Object(
      {
        ...resultCommon,
        outcome: Type.Literal('suggested'),
        value: ReviewTableValueSchema,
        spans: Type.Array(Type.Ref(SourceSpanSchema), {
          minItems: 1,
          maxItems: 8,
          uniqueItems: true,
        }),
      },
      Closed,
    ),
    Type.Object(
      {
        ...resultCommon,
        outcome: Type.Literal('unassessed'),
        reason: Type.Union([Type.Literal('insufficient-evidence'), Type.Literal('not-found')]),
        value: Type.Null(),
        spans: Type.Array(Type.Ref(SourceSpanSchema), { maxItems: 0 }),
      },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:table-assistance-result:1' },
);
/** A current declaration for an authorized cell; it grants no dispatch capability. */
export const TableAssistancePreflightSchema = Type.Object(
  {
    tableId: Uuid(),
    rowDocumentVersionId: Uuid(),
    criterionId: Uuid(),
    expectedCellRevision: Revision(),
    executionEnabled: Type.Boolean(),
    profiles: Type.Array(Type.Ref(AssessmentProfileOptionSchema), { maxItems: 16 }),
  },
  options('table-assistance-preflight'),
);
/** A deliberate human answer; citations are taken exclusively from the bound saved result. */
export const SaveTableAssistanceInputSchema = Type.Object(
  {
    operationId: Uuid(),
    resultId: Uuid(),
    resultContentSha256: Digest(),
    expectedCellRevision: Revision(),
    value: ReviewTableValueSchema,
    rationale: Text(4_000),
  },
  options('save-table-assistance-input'),
);
/** Immutable machine-origin attribution for an ordinary human-authored answer version. */
export const TableAssistanceSaveSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    runId: Uuid(),
    resultId: Uuid(),
    resultContentSha256: Digest(),
    matterId: Uuid(),
    tableId: Uuid(),
    rowDocumentVersionId: Uuid(),
    criterionId: Uuid(),
    sourceCellRevision: Revision(),
    appliedCellRevision: Type.Integer({ minimum: 1, maximum: 100 }),
    answerVersion: Type.Integer({ minimum: 1, maximum: 100 }),
    operationId: Uuid(),
    savedBy: Uuid(),
    savedAt: Timestamp(),
    value: ReviewTableValueSchema,
    rationale: Text(4_000),
    spans: Type.Array(Type.Ref(SourceSpanSchema), { minItems: 1, maxItems: 8, uniqueItems: true }),
  },
  options('table-assistance-save'),
);
const SaveReceipt = Type.Object(
  {
    kind: Type.Literal('cell'),
    operationId: Uuid(),
    resourceId: Uuid(),
    rowDocumentVersionId: Uuid(),
    criterionId: Uuid(),
    appliedRevision: Type.Integer({ minimum: 1, maximum: 100 }),
  },
  Closed,
);
export const TableAssistanceSaveMutationSchema = Type.Object(
  {
    table: Type.Ref(ReviewTableDetailSchema),
    receipt: SaveReceipt,
    provenance: Type.Ref(TableAssistanceSaveSchema),
    replay: Type.Boolean(),
  },
  options('table-assistance-save-mutation'),
);
export const TableAssistanceSaveHistorySchema = Type.Object(
  {
    tableId: Uuid(),
    rowDocumentVersionId: Uuid(),
    criterionId: Uuid(),
    saves: Type.Array(Type.Ref(TableAssistanceSaveSchema), { maxItems: 100 }),
  },
  options('table-assistance-save-history'),
);
export const tableAssistanceWireSchemas = Object.freeze({
  'save-table-assistance-input': SaveTableAssistanceInputSchema,
  'table-assistance-save': TableAssistanceSaveSchema,
  'table-assistance-save-mutation': TableAssistanceSaveMutationSchema,
  'table-assistance-save-history': TableAssistanceSaveHistorySchema,
  'table-assistance-preflight': TableAssistancePreflightSchema,
  'create-table-assistance-input': CreateTableAssistanceInputSchema,
  'cancel-table-assistance-input': CancelTableAssistanceInputSchema,
  'table-assistance-output': TableAssistanceOutputSchema,
  'table-assistance-run-status': TableAssistanceRunStatusSchema,
  'table-assistance-result': TableAssistanceResultSchema,
  'table-assistance-run-response': Type.Object(
    { run: Type.Ref(TableAssistanceRunStatusSchema), replay: Type.Boolean() },
    options('table-assistance-run-response'),
  ),
  'table-assistance-run-list': Type.Object(
    { runs: Type.Array(Type.Ref(TableAssistanceRunStatusSchema), { maxItems: 100 }) },
    options('table-assistance-run-list'),
  ),
  'table-assistance-result-response': Type.Object(
    {
      run: Type.Ref(TableAssistanceRunStatusSchema),
      result: Type.Ref(TableAssistanceResultSchema),
    },
    options('table-assistance-result-response'),
  ),
});
export type CreateTableAssistanceInput = Static<typeof CreateTableAssistanceInputSchema>;
export type CancelTableAssistanceInput = Static<typeof CancelTableAssistanceInputSchema>;
export type TableAssistanceRunStatus = Static<typeof TableAssistanceRunStatusSchema>;
export type TableAssistanceOutput = Static<typeof TableAssistanceOutputSchema>;
export type TableAssistanceResult = Static<typeof TableAssistanceResultSchema>;

export type TableAssistancePreflight = Static<typeof TableAssistancePreflightSchema>;

export type SaveTableAssistanceInput = Static<typeof SaveTableAssistanceInputSchema>;
export type TableAssistanceSave = Static<typeof TableAssistanceSaveSchema>;
export type TableAssistanceSaveMutation = Static<typeof TableAssistanceSaveMutationSchema>;
export type TableAssistanceSaveHistory = Static<typeof TableAssistanceSaveHistorySchema>;
