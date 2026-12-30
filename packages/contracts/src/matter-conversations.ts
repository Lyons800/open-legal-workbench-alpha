import { Type, type Static } from '@sinclair/typebox';
import { ReviewInputDocumentSchema } from './reviews.js';
import { SourceSearchHitSchema } from './source-search.js';
import { MatterRetrievalPlanSchema } from './matter-retrieval.js';
import {
  MatterAssistantRunStatusSchema,
  MatterAssistantResultSchema,
  MatterAssistantSourceResponseSchema,
  MatterAssistantPreflightSchema,
} from './matter-assistant.js';

const Closed = { additionalProperties: false };
const options = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:1`, ...Closed });
const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$' });
const Sources = (maximum: number, minimum = 0) =>
  Type.Array(Type.Ref(ReviewInputDocumentSchema), {
    minItems: minimum,
    maxItems: maximum,
    uniqueItems: true,
  });
const ProfileId = () =>
  Type.String({ minLength: 1, maxLength: 64, pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$' });

/** These new names retain a complete conversation context; legacy four-source contracts are unchanged. */
export const MatterConversationRunStatusSchema = Type.Object(
  { ...MatterAssistantRunStatusSchema.properties, sources: Sources(32, 1) },
  options('matter-conversation-run-status'),
);
export const MatterConversationResultSchema = Type.Union(
  [
    Type.Object(
      { ...MatterAssistantResultSchema.anyOf[0].properties, sources: Sources(32, 1) },
      Closed,
    ),
    Type.Object(
      { ...MatterAssistantResultSchema.anyOf[1].properties, sources: Sources(32, 1) },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:matter-conversation-result:1' },
);
export const MatterConversationSourceResponseSchema = Type.Object(
  { ...MatterAssistantSourceResponseSchema.properties, sources: Sources(32, 1) },
  options('matter-conversation-source-response'),
);
export const MatterConversationPreflightSchema = Type.Object(
  { ...MatterAssistantPreflightSchema.properties, sources: Sources(32, 1) },
  options('matter-conversation-preflight-value'),
);

export const MatterConversationSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    title: Text(200),
    createdBy: Uuid(),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
    revision: Type.Integer({ minimum: 0, maximum: 8 }),
    headTurnId: Type.Union([Uuid(), Type.Null()]),
    dependencies: Sources(500),
    continuation: Type.Object(
      {
        allowed: Type.Boolean(),
        reason: Type.Union(
          (['ready', 'pending', 'unknown', 'attempt-limit'] as const).map((value) =>
            Type.Literal(value),
          ),
        ),
      },
      Closed,
    ),
  },
  options('matter-conversation'),
);
export const MatterConversationTurnSchema = Type.Object(
  {
    id: Uuid(),
    conversationId: Uuid(),
    number: Type.Integer({ minimum: 1, maximum: 8 }),
    runId: Uuid(),
    planId: Uuid(),
    planSha256: Digest(),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('matter-conversation-turn'),
);
export const MatterConversationSummarySchema = Type.Object(
  {
    ...Type.Omit(MatterConversationSchema, ['dependencies']).properties,
    sourceCount: Type.Integer({ minimum: 0, maximum: 500 }),
    firstQuestion: Type.Union([Text(2000), Type.Null()]),
  },
  options('matter-conversation-summary'),
);
export const MatterConversationContextTurnSchema = Type.Object(
  {
    turn: Type.Ref(MatterConversationTurnSchema),
    run: Type.Ref(MatterConversationRunStatusSchema),
    retrieval: Type.Ref(MatterRetrievalPlanSchema),
    result: Type.Union([Type.Ref(MatterConversationResultSchema), Type.Null()]),
    contextDisposition: Type.Union([
      Type.Literal('included'),
      Type.Literal('excluded-failed'),
      Type.Literal('excluded-cancelled'),
    ]),
  },
  options('matter-conversation-context-turn'),
);
export const MatterConversationPlanSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    conversationId: Uuid(),
    requestedBy: Uuid(),
    expectedRevision: Type.Integer({ minimum: 0, maximum: 7 }),
    expectedHeadTurnId: Type.Union([Uuid(), Type.Null()]),
    question: Text(2000),
    retrieval: Type.Ref(MatterRetrievalPlanSchema),
    history: Type.Array(Type.Ref(MatterConversationContextTurnSchema), { maxItems: 7 }),
    dependencies: Sources(500),
    contextSources: Sources(32),
    passages: Type.Array(Type.Ref(SourceSearchHitSchema), { maxItems: 32 }),
    transcriptBytes: Type.Integer({ minimum: 0, maximum: 1_048_576 }),
    passageBytes: Type.Integer({ minimum: 0, maximum: 65_536 }),
    outcome: Type.Union(
      (
        [
          'ready',
          'no-matches',
          'no-searchable-terms',
          'too-many-terms',
          'unsupported-query',
          'incomplete-index',
          'scope-capped',
          'context-limit',
        ] as const
      ).map((value) => Type.Literal(value)),
    ),
    budgets: Type.Object(
      {
        attempts: Type.Literal(8),
        dependencySources: Type.Literal(500),
        contextSources: Type.Literal(32),
        passageBytes: Type.Literal(32768),
        transcriptBytes: Type.Literal(65536),
        wireBytes: Type.Literal(131072),
      },
      Closed,
    ),
    createdAt: Timestamp(),
    planSha256: Digest(),
  },
  options('matter-conversation-plan'),
);
export const CreateMatterConversationInputSchema = Type.Object(
  { conversationId: Uuid(), operationId: Uuid(), title: Text(200) },
  options('create-matter-conversation-input'),
);
export const CreateMatterConversationPlanInputSchema = Type.Object(
  {
    planId: Uuid(),
    operationId: Uuid(),
    expectedRevision: Type.Integer({ minimum: 0, maximum: 7 }),
    expectedHeadTurnId: Type.Union([Uuid(), Type.Null()]),
    question: Text(2000),
  },
  options('create-matter-conversation-plan-input'),
);
export const CreateMatterConversationTurnInputSchema = Type.Object(
  {
    turnId: Uuid(),
    runId: Uuid(),
    operationId: Uuid(),
    expectedRevision: Type.Integer({ minimum: 0, maximum: 7 }),
    expectedHeadTurnId: Type.Union([Uuid(), Type.Null()]),
    planId: Uuid(),
    planSha256: Digest(),
    profileId: ProfileId(),
    configurationSha256: Digest(),
  },
  options('create-matter-conversation-turn-input'),
);
const envelope = {
  conversation: Type.Ref(MatterConversationSchema),
  turn: Type.Ref(MatterConversationTurnSchema),
  run: Type.Ref(MatterConversationRunStatusSchema),
  plan: Type.Ref(MatterConversationPlanSchema),
};
const TurnSnapshot = Type.Object(
  {
    turn: Type.Ref(MatterConversationTurnSchema),
    run: Type.Ref(MatterConversationRunStatusSchema),
    retrieval: Type.Ref(MatterRetrievalPlanSchema),
    result: Type.Union([Type.Ref(MatterConversationResultSchema), Type.Null()]),
  },
  Closed,
);
export const matterConversationWireSchemas = Object.freeze({
  'matter-conversation': MatterConversationSchema,
  'matter-conversation-summary': MatterConversationSummarySchema,
  'matter-conversation-turn': MatterConversationTurnSchema,
  'matter-conversation-run-status': MatterConversationRunStatusSchema,
  'matter-conversation-result': MatterConversationResultSchema,
  'matter-conversation-source-response': MatterConversationSourceResponseSchema,
  'matter-conversation-preflight-value': MatterConversationPreflightSchema,
  'matter-conversation-context-turn': MatterConversationContextTurnSchema,
  'matter-conversation-plan': MatterConversationPlanSchema,
  'create-matter-conversation-input': CreateMatterConversationInputSchema,
  'create-matter-conversation-plan-input': CreateMatterConversationPlanInputSchema,
  'create-matter-conversation-turn-input': CreateMatterConversationTurnInputSchema,
  'matter-conversation-response': Type.Object(
    { conversation: Type.Ref(MatterConversationSchema), replay: Type.Boolean() },
    options('matter-conversation-response'),
  ),
  'matter-conversation-list': Type.Object(
    {
      matterId: Uuid(),
      conversations: Type.Array(Type.Ref(MatterConversationSummarySchema), { maxItems: 100 }),
    },
    options('matter-conversation-list'),
  ),
  'matter-conversation-detail': Type.Object(
    {
      conversation: Type.Ref(MatterConversationSchema),
      turns: Type.Array(TurnSnapshot, { maxItems: 8 }),
    },
    options('matter-conversation-detail'),
  ),
  'matter-conversation-plan-response': Type.Object(
    {
      conversation: Type.Ref(MatterConversationSchema),
      plan: Type.Ref(MatterConversationPlanSchema),
      replay: Type.Boolean(),
    },
    options('matter-conversation-plan-response'),
  ),
  'matter-conversation-preflight': Type.Object(
    {
      conversation: Type.Ref(MatterConversationSchema),
      plan: Type.Ref(MatterConversationPlanSchema),
      preflight: Type.Ref(MatterConversationPreflightSchema),
    },
    options('matter-conversation-preflight'),
  ),
  'matter-conversation-turn-response': Type.Object(
    { ...envelope, replay: Type.Boolean() },
    options('matter-conversation-turn-response'),
  ),
  'matter-conversation-result-response': Type.Object(
    { ...envelope, result: Type.Ref(MatterConversationResultSchema) },
    options('matter-conversation-result-response'),
  ),
  'matter-conversation-source-envelope': Type.Object(
    {
      source: Type.Ref(MatterConversationSourceResponseSchema),
      conversationId: Uuid(),
      turnId: Uuid(),
      planSha256: Digest(),
    },
    options('matter-conversation-source-envelope'),
  ),
});
export type MatterConversation = Static<typeof MatterConversationSchema>;
export type MatterConversationSummary = Static<typeof MatterConversationSummarySchema>;
export type MatterConversationTurn = Static<typeof MatterConversationTurnSchema>;
export type MatterConversationRunStatus = Static<typeof MatterConversationRunStatusSchema>;
export type MatterConversationResult = Static<typeof MatterConversationResultSchema>;
export type MatterConversationSourceResponse = Static<
  typeof MatterConversationSourceResponseSchema
>;
export type MatterConversationPreflight = Static<typeof MatterConversationPreflightSchema>;
export type MatterConversationContextTurn = Static<typeof MatterConversationContextTurnSchema>;
export type MatterConversationPlan = Static<typeof MatterConversationPlanSchema>;
export type CreateMatterConversationInput = Static<typeof CreateMatterConversationInputSchema>;
export type CreateMatterConversationPlanInput = Static<
  typeof CreateMatterConversationPlanInputSchema
>;
export type CreateMatterConversationTurnInput = Static<
  typeof CreateMatterConversationTurnInputSchema
>;
