import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { MatterConversations } from '../../application/matter-conversations.js';
import { MatterConversationError } from '../../application/matter-conversationports.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import {
  exerciseMatterConversation,
  verifyMatterConversation,
} from '../../test-support/matter-conversation-recovery.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { IdentityRepository } from './identity-repository.js';
import { MatterConversationRepository } from './matter-conversation-repository.js';
import { MatterAssistantRepository } from './matter-assistant-repository.js';
import { MatterRetrievalRepository } from './matter-retrieval-repository.js';
import { SourceSearchRepository } from './source-search-repository.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from '../models/matter-assistant.js';
import type { CreateMatterConversationTurnInput } from '@open-legal-workbench/contracts';
import type { PreparedMatterAssistant } from '../../application/matter-assistantports.js';
import type { ConfiguredProcessor } from '../../processing-configuration.js';

const receipt = (prepared: PreparedMatterAssistant, profile: ConfiguredProcessor) => {
  const wire = JSON.parse(prepared.body) as { input: { content: { text: string }[] }[] };
  const input = JSON.parse(wire.input[0]!.content[0]!.text) as {
    context: { segments: { id: string; text: string }[] };
  };
  const segment = input.context.segments[0]!;
  assert.ok(segment);
  return {
    httpStatus: 200,
    bytes: Buffer.from(
      JSON.stringify({
        id: 'resp_owned_conversation',
        object: 'response',
        status: 'completed',
        error: null,
        incomplete_details: null,
        model: profile.model,
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [
              {
                type: 'output_text',
                annotations: [],
                text: JSON.stringify({
                  answer: {
                    schemaVersion: 1,
                    outcome: 'answered',
                    answer: 'Owned provisional notice observation.',
                    explanation: 'Inspect the literal source.',
                    limitations: ['Synthetic behavior only.'],
                    citations: [{ segmentId: segment.id, quote: segment.text }],
                  },
                }),
              },
            ],
          },
        ],
        usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 },
      }),
    ),
  };
};

test(
  'creator-private conversations retain exact ordered ancestors and reuse fenced shared execution',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      databaseName = `legal_conversation_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const url = new URL(connectionString);
      url.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: url.href });
      await migrate(owner);
      await prepareApplicationRole(owner);
      url.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: url.href, max: 6 });
      const f = await createModelReviewFixture(owner, app),
        actor = f.principal.id,
        matter = f.matter.id;
      const store = new MatterConversationRepository(app, {
        planDispatch: planMatterAssistantDispatch,
      });
      const runs = new MatterAssistantRepository(app, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      });
      const service = new MatterConversations({
        store,
        profiles: [f.profile],
        availableDispatchers: new Set([f.profile.id]),
      });
      const search = new SourceSearchRepository(app);
      while (await search.rebuildNext()) {
        /* owned pending projections */
      }
      const proof = await exerciseMatterConversation({
        actorId: actor,
        matterId: matter,
        service,
        store: runs,
        profile: f.profile,
        decodeReceipt: decodeMatterAssistantResponse,
        receipt,
      });
      let emptyPrivateId: string | undefined;
      await t.test(
        'two exact turns, excluded cancellation and unknown outcome survive repository recreation',
        async () => {
          await verifyMatterConversation(
            new MatterConversations({
              store: new MatterConversationRepository(app!, {
                planDispatch: planMatterAssistantDispatch,
              }),
              profiles: [f.profile],
              availableDispatchers: new Set([f.profile.id]),
            }),
            runs,
            proof,
          );
          assert.equal(await runs.claimConversation('no-second-send', 60000, [f.profile]), null);
          assert.equal(
            (
              await owner!.query<{ n: number }>(
                'SELECT count(*)::integer AS n FROM workbench.matter_assistant_dispatches WHERE run_id=$1',
                [proof.unknownRunId],
              )
            ).rows[0]?.n,
            1,
          );
        },
      );
      await t.test(
        'an equally authorized colleague cannot inspect even a source-free private draft',
        async () => {
          const colleague = await new IdentityRepository(owner!).provisionPrincipal(
            { id: randomUUID(), firmId: f.principal.firmId, displayName: 'Owned colleague' },
            'Owned conversation privacy fixture',
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(principal_id,matter_id,firm_id,active) VALUES($1,$2,$3,true)',
            [colleague.id, matter, f.principal.firmId],
          );
          await owner!.query(
            'INSERT INTO workbench.document_access(principal_id,document_version_id,matter_id,firm_id,active) SELECT $1,document_version_id,matter_id,firm_id,true FROM workbench.document_access WHERE principal_id=$2 AND matter_id=$3',
            [colleague.id, actor, matter],
          );
          assert.equal(await store.detail(colleague.id, matter, proof.conversationId), null);
          assert.deepEqual((await store.list(colleague.id, matter))?.conversations, []);
          const empty = await service.create(actor, matter, {
            conversationId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned source-free private draft',
          });
          emptyPrivateId = empty.conversation.id;
          assert.equal(await store.detail(colleague.id, matter, empty.conversation.id), null);
        },
      );
      await t.test(
        'underlying retrieval preview reads and exact operation replays cannot bypass ancestor restrictions',
        async () => {
          const legacy = new MatterRetrievalRepository(app!);
          for (const command of proof.planCommands) {
            assert.equal(await legacy.get(actor, matter, command.planId), null);
            assert.equal(
              await legacy.create(actor, matter, {
                planId: command.planId,
                operationId: command.operationId,
                question: command.question,
              }),
              null,
            );
          }
        },
      );
      await t.test(
        'legacy note adoption and direct SQL cannot discard a conversation source union',
        async () => {
          const first = proof.turnCommands[0]!;
          const result = (await service.result(actor, matter, proof.conversationId, first.turnId))
            .result;
          assert.equal(
            await runs.createNote(actor, matter, {
              noteId: randomUUID(),
              operationId: randomUUID(),
              title: 'Forbidden narrowed origin',
              body: 'Owned text',
              sources: result.sources,
              origin: {
                runId: first.runId,
                resultId: result.id,
                resultContentSha256: result.contentSha256,
              },
            }),
            null,
          );
          const noteId = randomUUID();
          assert.ok(
            await runs.createNote(actor, matter, {
              noteId,
              operationId: randomUUID(),
              title: 'Owned manual note',
              body: 'Owned source-free prose.',
              sources: [],
              origin: null,
            }),
          );
          const existing = await owner!.query<{ metadata: object }>(
            'SELECT metadata FROM workbench.matter_note_versions WHERE note_id=$1 AND version=1',
            [noteId],
          );
          await assert.rejects(
            owner!.query(
              'INSERT INTO workbench.matter_note_versions(note_id,version,metadata) VALUES($1,2,$2::jsonb)',
              [
                noteId,
                JSON.stringify({
                  ...existing.rows[0]!.metadata,
                  version: 2,
                  origin: { runId: first.runId },
                }),
              ],
            ),
            (error: unknown) =>
              Boolean(
                error &&
                typeof error === 'object' &&
                'code' in error &&
                error.code === '23514' &&
                'message' in error &&
                String(error.message).includes('Extended assistant note adoption'),
              ),
          );
        },
      );
      await t.test(
        'concurrent tabs admit only one exact revision and concurrent exact replay has one effect',
        async () => {
          const c = await service.create(actor, matter, {
            conversationId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned competing tabs',
          });
          const p = await service.createPlan(actor, matter, c.conversation.id, {
            planId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 0,
            expectedHeadTurnId: null,
            question: 'What notice is stated?',
          });
          const input = (): CreateMatterConversationTurnInput => ({
            turnId: randomUUID(),
            runId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 0,
            expectedHeadTurnId: null,
            planId: p.plan.id,
            planSha256: p.plan.planSha256,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
          });
          const exact = input();
          const replays = await Promise.all([
            service.submit(actor, matter, c.conversation.id, exact),
            service.submit(actor, matter, c.conversation.id, exact),
          ]);
          assert.equal(replays.filter((r) => r.replay).length, 1);
          assert.equal(replays[0]?.turn.id, replays[1]?.turn.id);
          await assert.rejects(
            service.submit(actor, matter, c.conversation.id, input()),
            (e: unknown) =>
              e instanceof MatterConversationError && e.code === 'CONVERSATION_CONFLICT',
          );
          assert.equal((await service.detail(actor, matter, c.conversation.id)).turns.length, 1);
        },
      );
      await t.test(
        'uncited and excluded-attempt dependencies revoke the entire thread and exact receipt replay',
        async () => {
          const source = f.sources[1].documentVersionId;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [actor, source],
          );
          try {
            assert.equal(await store.detail(actor, matter, proof.conversationId), null);
            assert.equal(
              await store.getPlan(
                actor,
                matter,
                proof.conversationId,
                proof.planCommands[0]!.planId,
              ),
              null,
            );
            const summaries = await store.list(actor, matter);
            assert.ok(summaries);
            assert.equal(
              summaries.conversations.some((item) => item.id === proof.conversationId),
              false,
            );
            assert.equal(
              summaries.conversations.some((item) => item.id === emptyPrivateId),
              true,
            );
            assert.equal(
              summaries.conversations.find((item) => item.id === emptyPrivateId)?.firstQuestion,
              null,
            );
            assert.equal(
              await store.replaySubmit(actor, matter, proof.conversationId, proof.turnCommands[0]!),
              null,
            );
            assert.equal(
              await store.source(
                actor,
                matter,
                proof.conversationId,
                proof.turnCommands[0]!.turnId,
                f.sources[0].documentVersionId,
              ),
              null,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
              [actor, source],
            );
          }
        },
      );
      await t.test(
        'cross-thread changed receipts conflict without taking reverse thread locks',
        async () => {
          const create = () => ({
            conversationId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned receipt lock fixture',
          });
          const a = create(),
            b = create();
          await service.create(actor, matter, a);
          await service.create(actor, matter, b);
          const expectBothConflicts = async (operations: readonly Promise<unknown>[]) => {
            const results = await Promise.allSettled(operations);
            assert.equal(results.length, 2);
            for (const result of results) {
              assert.equal(result.status, 'rejected');
              if (result.status === 'rejected')
                assert.ok(
                  result.reason instanceof MatterConversationError &&
                    result.reason.code === 'CONVERSATION_CONFLICT',
                );
            }
          };
          await expectBothConflicts([
            service.create(actor, matter, { ...a, operationId: b.operationId }),
            service.create(actor, matter, { ...b, operationId: a.operationId }),
          ]);
          const command = () => ({
            planId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 0,
            expectedHeadTurnId: null,
            question: 'What notice is stated?',
          });
          const pa = command(),
            pb = command();
          const first = await service.createPlan(actor, matter, a.conversationId, pa),
            second = await service.createPlan(actor, matter, b.conversationId, pb);
          await expectBothConflicts([
            service.createPlan(actor, matter, a.conversationId, {
              ...pa,
              operationId: pb.operationId,
            }),
            service.createPlan(actor, matter, b.conversationId, {
              ...pb,
              operationId: pa.operationId,
            }),
          ]);
          const turn = (plan: typeof first.plan): CreateMatterConversationTurnInput => ({
            turnId: randomUUID(),
            runId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: 0,
            expectedHeadTurnId: null,
            planId: plan.id,
            planSha256: plan.planSha256,
            profileId: f.profile.id,
            configurationSha256: f.profile.configurationSha256,
          });
          const ta = turn(first.plan),
            tb = turn(second.plan);
          await service.submit(actor, matter, a.conversationId, ta);
          await service.submit(actor, matter, b.conversationId, tb);
          await expectBothConflicts([
            service.submit(actor, matter, a.conversationId, { ...ta, operationId: tb.operationId }),
            service.submit(actor, matter, b.conversationId, { ...tb, operationId: ta.operationId }),
          ]);
        },
      );
      await t.test(
        'application role cannot mutate immutable turns, wrappers or conversation identity',
        async () => {
          for (const query of [
            'UPDATE workbench.matter_conversation_turns SET metadata=metadata',
            'DELETE FROM workbench.matter_conversation_plans',
            "UPDATE workbench.matter_conversations SET title='Changed'",
          ])
            await assert.rejects(app!.query(query));
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
