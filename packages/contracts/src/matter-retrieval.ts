import { Type, type Static } from '@sinclair/typebox';
import { ReviewInputDocumentSchema } from './reviews.js';
import { SourceSearchHitSchema } from './source-search.js';
import {
  MatterAssistantPreflightSchema,
  MatterAssistantRunStatusSchema,
  MatterAssistantResultSchema,
  MatterAssistantSourceResponseSchema,
} from './matter-assistant.js';
const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Question = () =>
  Type.String({
    minLength: 1,
    maxLength: 2000,
    pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$',
  });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
const Closed = { additionalProperties: false };
const Profile = () => Type.Literal('pg-ranked-terms-v1');
export const CreateMatterRetrievalPlanInputSchema = Type.Object(
  {
    planId: Uuid(),
    operationId: Uuid(),
    question: Question(),
  },
  options('create-matter-retrieval-plan-input'),
);
export const MatterRetrievalPlanSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    requestedBy: Uuid(),
    question: Question(),
    profile: Profile(),
    terms: Type.Array(Type.String({ minLength: 1, maxLength: 1024 }), {
      maxItems: 16,
      uniqueItems: true,
    }),
    scope: Type.Array(Type.Ref(ReviewInputDocumentSchema), { maxItems: 500, uniqueItems: true }),
    cappedSentinel: Type.Union([Type.Ref(ReviewInputDocumentSchema), Type.Null()]),
    coverage: Type.Object(
      {
        total: Type.Integer({ minimum: 0, maximum: 500 }),
        ready: Type.Integer({ minimum: 0, maximum: 500 }),
        pending: Type.Integer({ minimum: 0, maximum: 500 }),
        failed: Type.Integer({ minimum: 0, maximum: 500 }),
        capped: Type.Boolean(),
      },
      Closed,
    ),
    candidates: Type.Array(Type.Ref(SourceSearchHitSchema), { maxItems: 20 }),
    passages: Type.Array(Type.Ref(SourceSearchHitSchema), { maxItems: 4 }),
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
        ] as const
      ).map((v) => Type.Literal(v)),
    ),
    budgets: Type.Object(
      {
        candidates: Type.Literal(20),
        passages: Type.Literal(4),
        passageBytes: Type.Literal(8192),
        scopeSources: Type.Literal(500),
      },
      Closed,
    ),
    selectedBytes: Type.Integer({ minimum: 0, maximum: 8192 }),
    selectionPolicy: Type.Literal('ranked-whole-passage-prefix-v1'),
    createdAt: Type.String({ format: 'date-time' }),
    planSha256: Digest(),
  },
  options('matter-retrieval-plan'),
);
export const CreateMatterRetrievalRunInputSchema = Type.Object(
  {
    runId: Uuid(),
    operationId: Uuid(),
    planId: Uuid(),
    planSha256: Digest(),
    profileId: Type.String({
      minLength: 1,
      maxLength: 64,
      pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
    }),
    configurationSha256: Digest(),
  },
  options('create-matter-retrieval-run-input'),
);
const envelope = {
  run: Type.Ref(MatterAssistantRunStatusSchema),
  plan: Type.Ref(MatterRetrievalPlanSchema),
};
export const matterRetrievalWireSchemas = Object.freeze({
  'create-matter-retrieval-plan-input': CreateMatterRetrievalPlanInputSchema,
  'matter-retrieval-plan': MatterRetrievalPlanSchema,
  'create-matter-retrieval-run-input': CreateMatterRetrievalRunInputSchema,
  'matter-retrieval-plan-response': Type.Object(
    { plan: Type.Ref(MatterRetrievalPlanSchema), replay: Type.Boolean() },
    options('matter-retrieval-plan-response'),
  ),
  'matter-retrieval-preflight': Type.Object(
    {
      plan: Type.Ref(MatterRetrievalPlanSchema),
      preflight: Type.Ref(MatterAssistantPreflightSchema),
    },
    options('matter-retrieval-preflight'),
  ),
  'matter-retrieval-run-response': Type.Object(
    { ...envelope, replay: Type.Boolean() },
    options('matter-retrieval-run-response'),
  ),
  'matter-retrieval-run-list': Type.Object(
    {
      matterId: Uuid(),
      items: Type.Array(
        Type.Object(
          {
            run: Type.Ref(MatterAssistantRunStatusSchema),
            plan: Type.Object(
              {
                id: Uuid(),
                planSha256: Digest(),
                scopeCount: Type.Integer({ minimum: 0, maximum: 500 }),
                passageCount: Type.Integer({ minimum: 0, maximum: 4 }),
              },
              Closed,
            ),
          },
          Closed,
        ),
        { maxItems: 100 },
      ),
    },
    options('matter-retrieval-run-list'),
  ),
  'matter-retrieval-result-response': Type.Object(
    { ...envelope, result: Type.Ref(MatterAssistantResultSchema) },
    options('matter-retrieval-result-response'),
  ),
  'matter-retrieval-source-response': Type.Object(
    { source: Type.Ref(MatterAssistantSourceResponseSchema), planSha256: Digest() },
    options('matter-retrieval-source-response'),
  ),
});
export type CreateMatterRetrievalPlanInput = Static<typeof CreateMatterRetrievalPlanInputSchema>;
export type MatterRetrievalPlan = Static<typeof MatterRetrievalPlanSchema>;
export type CreateMatterRetrievalRunInput = Static<typeof CreateMatterRetrievalRunInputSchema>;
