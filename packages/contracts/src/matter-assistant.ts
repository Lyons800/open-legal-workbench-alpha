import { Type, type Static } from '@sinclair/typebox';
import { ReviewInputDocumentSchema } from './reviews.js';
import { SourceSpanSchema, DocumentVersionSchema, ExtractionVersionSchema } from './evidence.js';
import { AssessmentProcessorSchema } from './assessments.js';
import { AssessmentProfileOptionSchema } from './assessment-workspace.js';
import { projectStructuredOutputSchema } from './structured-output-schema.js';
const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$' });
const Closed = { additionalProperties: false };
const options = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:1`, ...Closed });
const Sources = (minItems = 1) =>
  Type.Array(Type.Ref(ReviewInputDocumentSchema), { minItems, maxItems: 4, uniqueItems: true });
const Explanation = {
  explanation: Text(4000),
  limitations: Type.Array(Text(2048), { maxItems: 8 }),
};
const Citation = Type.Object(
  { segmentId: Type.String({ pattern: '^seg-[a-f0-9]{64}$' }), quote: Text(12000) },
  Closed,
);
export const MatterAssistantOutputSchema = Type.Union(
  [
    Type.Object(
      {
        schemaVersion: Type.Literal(1),
        outcome: Type.Literal('answered'),
        answer: Text(12000),
        ...Explanation,
        citations: Type.Array(Citation, { minItems: 1, maxItems: 16, uniqueItems: true }),
      },
      Closed,
    ),
    Type.Object(
      {
        schemaVersion: Type.Literal(1),
        outcome: Type.Literal('unassessed'),
        reason: Type.Union([Type.Literal('insufficient-evidence'), Type.Literal('not-found')]),
        answer: Type.Null(),
        ...Explanation,
        citations: Type.Array(Citation, { maxItems: 0 }),
      },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:matter-assistant-output:1' },
);
export const MatterAssistantOutputJsonSchema = projectStructuredOutputSchema({
  type: 'object',
  additionalProperties: false,
  required: ['answer'],
  properties: { answer: MatterAssistantOutputSchema },
}) as Readonly<Record<string, unknown>>;
export const MatterAssistantPreflightInputSchema = Type.Object(
  { sources: Sources() },
  options('matter-assistant-preflight-input'),
);
export const MatterAssistantPreflightSchema = Type.Object(
  {
    matterId: Uuid(),
    sources: Sources(),
    executionEnabled: Type.Boolean(),
    profiles: Type.Array(Type.Ref(AssessmentProfileOptionSchema), { maxItems: 16 }),
  },
  options('matter-assistant-preflight'),
);
export const CreateMatterAssistantInputSchema = Type.Object(
  {
    runId: Uuid(),
    operationId: Uuid(),
    profileId: Type.String({
      minLength: 1,
      maxLength: 64,
      pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
    }),
    configurationSha256: Digest(),
    question: Text(2000),
    sources: Sources(),
  },
  options('create-matter-assistant-input'),
);
export const CancelMatterAssistantInputSchema = Type.Object(
  { operationId: Uuid() },
  options('cancel-matter-assistant-input'),
);
export const MatterAssistantRunStatusSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    requestedBy: Uuid(),
    profileId: Type.String({
      minLength: 1,
      maxLength: 64,
      pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
    }),
    configurationSha256: Digest(),
    question: Text(2000),
    sources: Sources(),
    manifestSha256: Digest(),
    status: Type.Union(
      (['queued', 'running', 'completed', 'failed', 'cancelled'] as const).map((v) =>
        Type.Literal(v),
      ),
    ),
    phase: Type.Union(
      (['not-dispatched', 'dispatching', 'response-recorded', 'validated', 'unknown'] as const).map(
        (v) => Type.Literal(v),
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
          ] as const
        ).map((v) => Type.Literal(v)),
      ),
    ),
  },
  options('matter-assistant-run-status'),
);
const resultCommon = {
  schemaVersion: Type.Literal(1),
  id: Uuid(),
  runId: Uuid(),
  matterId: Uuid(),
  question: Text(2000),
  sources: Sources(),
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
    maxItems: 128,
  }),
  createdAt: Timestamp(),
  contentSha256: Digest(),
};
export const MatterAssistantResultSchema = Type.Union(
  [
    Type.Object(
      {
        ...resultCommon,
        outcome: Type.Literal('answered'),
        answer: Text(12000),
        spans: Type.Array(Type.Ref(SourceSpanSchema), {
          minItems: 1,
          maxItems: 16,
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
        answer: Type.Null(),
        spans: Type.Array(Type.Ref(SourceSpanSchema), { maxItems: 0 }),
      },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:matter-assistant-result:1' },
);
export const MatterAssistantSourceResponseSchema = Type.Object(
  {
    matterId: Uuid(),
    ownerId: Uuid(),
    sources: Sources(),
    document: Type.Ref(DocumentVersionSchema),
    extraction: Type.Ref(ExtractionVersionSchema),
    warnings: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 32 }),
  },
  options('matter-assistant-source-response'),
);
export const MatterNoteOriginSchema = Type.Union(
  [
    Type.Null(),
    Type.Object(
      {
        runId: Uuid(),
        resultId: Uuid(),
        resultContentSha256: Digest(),
        question: Text(2000),
        answer: Text(12000),
        spans: Type.Array(Type.Ref(SourceSpanSchema), {
          minItems: 1,
          maxItems: 16,
          uniqueItems: true,
        }),
      },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:matter-note-origin:1' },
);
export const MatterNoteVersionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    noteId: Uuid(),
    matterId: Uuid(),
    version: Type.Integer({ minimum: 1, maximum: 100 }),
    title: Text(200),
    body: Text(12000),
    sources: Sources(0),
    origin: Type.Ref(MatterNoteOriginSchema),
    createdBy: Uuid(),
    createdAt: Timestamp(),
    contentSha256: Digest(),
  },
  options('matter-note-version'),
);
export const MatterNoteDetailSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    latestVersion: Type.Integer({ minimum: 1, maximum: 100 }),
    versions: Type.Array(Type.Ref(MatterNoteVersionSchema), { minItems: 1, maxItems: 100 }),
  },
  options('matter-note-detail'),
);
export const CreateMatterNoteInputSchema = Type.Object(
  {
    noteId: Uuid(),
    operationId: Uuid(),
    title: Text(200),
    body: Text(12000),
    sources: Sources(0),
    origin: Type.Union([
      Type.Null(),
      Type.Object({ runId: Uuid(), resultId: Uuid(), resultContentSha256: Digest() }, Closed),
    ]),
  },
  options('create-matter-note-input'),
);
export const ReviseMatterNoteInputSchema = Type.Object(
  {
    operationId: Uuid(),
    expectedVersion: Type.Integer({ minimum: 1, maximum: 100 }),
    title: Text(200),
    body: Text(12000),
  },
  options('revise-matter-note-input'),
);
export const MatterNoteMutationSchema = Type.Object(
  {
    note: Type.Ref(MatterNoteDetailSchema),
    receipt: Type.Object(
      {
        operationId: Uuid(),
        noteId: Uuid(),
        appliedVersion: Type.Integer({ minimum: 1, maximum: 100 }),
        contentSha256: Digest(),
      },
      Closed,
    ),
    replay: Type.Boolean(),
  },
  options('matter-note-mutation'),
);
export const matterAssistantWireSchemas = Object.freeze({
  'matter-assistant-output': MatterAssistantOutputSchema,
  'matter-assistant-preflight-input': MatterAssistantPreflightInputSchema,
  'matter-assistant-preflight': MatterAssistantPreflightSchema,
  'create-matter-assistant-input': CreateMatterAssistantInputSchema,
  'cancel-matter-assistant-input': CancelMatterAssistantInputSchema,
  'matter-assistant-run-status': MatterAssistantRunStatusSchema,
  'matter-assistant-result': MatterAssistantResultSchema,
  'matter-assistant-source-response': MatterAssistantSourceResponseSchema,
  'matter-assistant-run-response': Type.Object(
    { run: Type.Ref(MatterAssistantRunStatusSchema), replay: Type.Boolean() },
    options('matter-assistant-run-response'),
  ),
  'matter-assistant-run-list': Type.Object(
    {
      matterId: Uuid(),
      runs: Type.Array(Type.Ref(MatterAssistantRunStatusSchema), { maxItems: 100 }),
    },
    options('matter-assistant-run-list'),
  ),
  'matter-assistant-result-response': Type.Object(
    {
      run: Type.Ref(MatterAssistantRunStatusSchema),
      result: Type.Ref(MatterAssistantResultSchema),
    },
    options('matter-assistant-result-response'),
  ),
  'matter-note-origin': MatterNoteOriginSchema,
  'matter-note-version': MatterNoteVersionSchema,
  'matter-note-detail': MatterNoteDetailSchema,
  'create-matter-note-input': CreateMatterNoteInputSchema,
  'revise-matter-note-input': ReviseMatterNoteInputSchema,
  'matter-note-mutation': MatterNoteMutationSchema,
  'matter-note-list': Type.Object(
    { matterId: Uuid(), notes: Type.Array(Type.Ref(MatterNoteVersionSchema), { maxItems: 100 }) },
    options('matter-note-list'),
  ),
});
export type MatterAssistantPreflightInput = Static<typeof MatterAssistantPreflightInputSchema>;
export type MatterAssistantPreflight = Static<typeof MatterAssistantPreflightSchema>;
export type CreateMatterAssistantInput = Static<typeof CreateMatterAssistantInputSchema>;
export type MatterAssistantOutput = Static<typeof MatterAssistantOutputSchema>;
export type MatterAssistantRunStatus = Static<typeof MatterAssistantRunStatusSchema>;
export type MatterAssistantResult = Static<typeof MatterAssistantResultSchema>;
export type MatterAssistantSourceResponse = Static<typeof MatterAssistantSourceResponseSchema>;
export type MatterNoteOrigin = Static<typeof MatterNoteOriginSchema>;
export type MatterNoteVersion = Static<typeof MatterNoteVersionSchema>;
export type MatterNoteDetail = Static<typeof MatterNoteDetailSchema>;
export type CreateMatterNoteInput = Static<typeof CreateMatterNoteInputSchema>;
export type ReviseMatterNoteInput = Static<typeof ReviseMatterNoteInputSchema>;
export type MatterNoteMutation = Static<typeof MatterNoteMutationSchema>;
