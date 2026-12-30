import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  MatterConversation,
  MatterConversationPlan,
  CreateMatterConversationTurnInput,
  WorkspaceContract,
} from '@open-legal-workbench/contracts';
import { MatterConversations } from './matter-conversations.js';
import {
  MatterConversationError,
  type MatterConversationStore,
} from './matter-conversationports.js';
import { ApplicationError } from './workbench.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const actor = id(1),
  matter = id(2),
  conversationId = id(3),
  planId = id(4),
  hash = 'a'.repeat(64),
  now = '2026-11-04T12:00:00.000Z';
const source = {
  documentVersionId: id(20),
  documentContentSha256: hash,
  extractionVersionId: id(21),
  extractionTextSha256: hash,
};
const profile: ConfiguredProcessor = {
  id: 'owned',
  configurationSha256: hash,
  protocol: 'openai-responses-v1',
  processingMode: 'customer-controlled-cloud',
  endpoint: 'https://owned.invalid/v1/responses',
  model: 'owned',
  credentialEnvironmentVariable: 'OWNED_SYNTHETIC_KEY',
  accountBinding: 'owned',
  processingLocation: 'Owned declared location',
  dataPolicyReference: 'Owned declared policy',
  storeResponses: false,
  limits: {
    maxInputBytes: 131072,
    maxOutputTokens: 1000,
    maxResponseBytes: 131072,
    requestTimeoutMs: 1000,
  },
  reviewBudget: {
    currency: 'EUR',
    reservationMicros: 1,
    maxOutstandingMicros: 10,
    maxConcurrentInvocations: 2,
  },
};
function fixture() {
  const conversation: MatterConversation = {
    schemaVersion: 1,
    id: conversationId,
    matterId: matter,
    title: 'New conversation',
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
    revision: 0,
    headTurnId: null,
    dependencies: [],
    continuation: { allowed: true, reason: 'ready' },
  };
  const passage = {
    ...source,
    filename: 'Owned source.txt',
    startByte: 0,
    endByte: 13,
    quote: 'Owned notice.',
    quoteSha256: hash,
  };
  const retrieval: MatterConversationPlan['retrieval'] = {
    schemaVersion: 1,
    id: planId,
    matterId: matter,
    requestedBy: actor,
    question: 'What notice?',
    profile: 'pg-ranked-terms-v1',
    terms: ['notice'],
    scope: [source],
    cappedSentinel: null,
    coverage: { total: 1, ready: 1, pending: 0, failed: 0, capped: false },
    candidates: [passage],
    passages: [passage],
    outcome: 'ready',
    budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
    selectedBytes: 13,
    selectionPolicy: 'ranked-whole-passage-prefix-v1',
    createdAt: now,
    planSha256: hash,
  };
  const plan: MatterConversationPlan = {
    schemaVersion: 1,
    id: planId,
    matterId: matter,
    conversationId,
    requestedBy: actor,
    expectedRevision: 0,
    expectedHeadTurnId: null,
    question: retrieval.question,
    retrieval,
    history: [],
    dependencies: [source],
    contextSources: [source],
    passages: [passage],
    transcriptBytes: 2,
    passageBytes: 13,
    outcome: 'ready',
    budgets: {
      attempts: 8,
      dependencySources: 500,
      contextSources: 32,
      passageBytes: 32768,
      transcriptBytes: 65536,
      wireBytes: 131072,
    },
    createdAt: now,
    planSha256: hash,
  };
  const input: CreateMatterConversationTurnInput = {
    turnId: id(5),
    runId: id(6),
    operationId: id(7),
    expectedRevision: 0,
    expectedHeadTurnId: null,
    planId,
    planSha256: hash,
    profileId: 'owned',
    configurationSha256: hash,
  };
  const turn = {
    id: input.turnId,
    conversationId,
    number: 1,
    runId: input.runId,
    planId,
    planSha256: hash,
    createdBy: actor,
    createdAt: now,
  };
  const run = {
    id: input.runId,
    matterId: matter,
    requestedBy: actor,
    profileId: 'owned',
    configurationSha256: hash,
    question: plan.question,
    sources: [source],
    manifestSha256: hash,
    status: 'queued' as const,
    phase: 'not-dispatched' as const,
    attempt: 0,
    createdAt: now,
    updatedAt: now,
  };
  const admitted: WorkspaceContract<'matter-conversation-turn-response'> = {
    conversation: {
      ...conversation,
      revision: 1,
      headTurnId: turn.id,
      dependencies: [source],
      continuation: { allowed: false, reason: 'pending' },
    },
    turn,
    run,
    plan,
    replay: false,
  };
  return { conversation, plan, input, admitted };
}
function store(methods: Partial<MatterConversationStore>): MatterConversationStore {
  return new Proxy(methods, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      return (
        value ??
        (() => {
          throw new Error(`Unexpected store operation ${String(key)}`);
        })
      );
    },
  }) as MatterConversationStore;
}
test('an admitted exact operation replays before current processor configuration and without new admission', async () => {
  const f = fixture();
  let submissions = 0;
  const service = new MatterConversations({
    store: store({
      getPlan: () =>
        Promise.resolve({ conversation: f.admitted.conversation, plan: f.plan, replay: false }),
      replaySubmit: () => Promise.resolve({ ...f.admitted, replay: true }),
      submit: () => {
        submissions++;
        return Promise.resolve(f.admitted);
      },
    }),
    profiles: [],
    availableDispatchers: new Set(),
  });
  const result = await service.submit(actor, matter, conversationId, f.input);
  assert.equal(result.replay, true);
  assert.equal(result.turn.id, f.input.turnId);
  assert.equal(submissions, 0);
});
test('creator privacy refuses a foreign thread before receipt or provider configuration inspection', async () => {
  const f = fixture();
  const service = new MatterConversations({
    store: store({
      getPlan: () =>
        Promise.resolve({
          conversation: { ...f.conversation, createdBy: id(99) },
          plan: f.plan,
          replay: false,
        }),
    }),
    profiles: [],
    availableDispatchers: new Set(),
  });
  await assert.rejects(
    service.submit(actor, matter, conversationId, f.input),
    (error) => error instanceof ApplicationError && error.status === 404,
  );
});
test('an exact preview digest mismatch conflicts before any receipt or new admission', async () => {
  const f = fixture();
  const service = new MatterConversations({
    store: store({
      getPlan: () => Promise.resolve({ conversation: f.conversation, plan: f.plan, replay: false }),
    }),
    profiles: [profile],
    availableDispatchers: new Set(['owned']),
  });
  await assert.rejects(
    service.submit(actor, matter, conversationId, { ...f.input, planSha256: 'b'.repeat(64) }),
    (error) => error instanceof MatterConversationError && error.code === 'CONVERSATION_CONFLICT',
  );
});
test('all-source processing refusal remains explicit and a stale preview cannot preflight', async () => {
  const f = fixture();
  let current = f.conversation;
  const service = new MatterConversations({
    store: store({
      preflight: () =>
        Promise.resolve({
          conversation: current,
          plan: f.plan,
          processing: [{ profileId: profile.id, configurationSha256: hash, allowed: false }],
        }),
    }),
    profiles: [profile],
    availableDispatchers: new Set(['owned']),
  });
  const response = await service.preflight(actor, matter, conversationId, planId);
  assert.equal(response.preflight.profiles[0]!.processingAllowed, false);
  assert.equal(response.preflight.profiles[0]!.processingReason, 'approval-required');
  current = f.admitted.conversation;
  await assert.rejects(
    service.preflight(actor, matter, conversationId, planId),
    (error) => error instanceof MatterConversationError && error.code === 'CONVERSATION_NOT_READY',
  );
});
test('source inspection verifies the private owning turn before requesting any source body', async () => {
  const f = fixture();
  let sourceReads = 0;
  const service = new MatterConversations({
    store: store({
      getTurn: () =>
        Promise.resolve({
          ...f.admitted,
          conversation: { ...f.admitted.conversation, createdBy: id(99) },
        }),
      source: () => {
        sourceReads++;
        return Promise.resolve(null);
      },
    }),
    profiles: [],
    availableDispatchers: new Set(),
  });
  await assert.rejects(
    service.source(actor, matter, conversationId, f.input.turnId, source.documentVersionId),
    (error) => error instanceof ApplicationError && error.status === 404,
  );
  assert.equal(sourceReads, 0);
});
