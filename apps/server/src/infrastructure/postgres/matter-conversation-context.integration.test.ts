import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import {
  parseContract,
  ContractValidationError,
  type DocumentVersion,
  type ExtractionVersion,
  type MatterConversationPlan,
} from '@open-legal-workbench/contracts';
import { MatterConversations } from '../../application/matter-conversations.js';
import type { PreparedMatterAssistant } from '../../application/matter-assistantports.js';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from '../models/matter-assistant.js';
import { MatterConversationRepository } from './matter-conversation-repository.js';
import { stagePdfIngestionInTransaction } from './pdf-ingestion-repository.js';
import { SourceProfileUnsupported } from '../../application/source-profile.js';
import { authoredPdfIngestion } from '../../test-support/pdf-ingestion.js';
import { MatterAssistantRepository } from './matter-assistant-repository.js';
import { transaction, WorkbenchRepository } from './repository.js';
import { SourceSearchRepository } from './source-search-repository.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { sha256 } from './review-table-records.js';

/** Synthetic receipt exercises the real journal/decoder/publication without provider credentials or quality claims. */
function receipt(
  request: PreparedMatterAssistant,
  profile: ConfiguredProcessor,
  documentId: string,
) {
  const wire = JSON.parse(request.body) as { input: { content: { text: string }[] }[] };
  const input = JSON.parse(wire.input[0]!.content[0]!.text) as {
    context: { segments: { id: string; documentVersionId: string; text: string }[] };
  };
  const passage = input.context.segments.find(
    (segment) => segment.documentVersionId === documentId,
  );
  assert.ok(passage, 'The synthetic quotation must come from an actually supplied source segment.');
  return {
    httpStatus: 200,
    bytes: Buffer.from(
      JSON.stringify({
        id: `owned_${request.manifest.id}`,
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
                    answer: 'Owned synthetic source observation.',
                    explanation: 'Inspect the exact supplied quotation.',
                    limitations: ['Engineering behavior only; no model-quality claim.'],
                    citations: [{ segmentId: passage.id, quote: passage.text }],
                  },
                }),
              },
            ],
          },
        ],
        usage: { input_tokens: 40, output_tokens: 20, total_tokens: 60 },
      }),
    ),
  };
}

test(
  'two durable conversation publications retain five genuine context sources beyond legacy four-source boundaries',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      databaseName = `legal_conversation_context_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.href });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.href, max: 4 });
      const f = await createModelReviewFixture(owner, app),
        actor = f.principal.id,
        profile = f.profile;
      assert.equal(profile.reviewBudget?.maxConcurrentInvocations, 2);
      const wb = new WorkbenchRepository(app),
        matter = await wb.createMatter(actor, {
          id: randomUUID(),
          reference: `OWNED-CONTEXT-${randomUUID()}`,
          title: 'Owned five-source conversation context',
          jurisdiction: 'ireland',
        });
      await f.operator.setMatter(
        {
          firmId: f.principal.firmId,
          matterId: matter.id,
          principalId: actor,
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          active: true,
          expectedRevision: await f.operator.getRevision(f.principal.firmId),
        },
        'Owned five-source context fixture',
      );
      const markers = [
        'needlealfa',
        'needlebravo',
        'needlecharlie',
        'needledelta',
        'needleepsilon',
      ];
      const sources: {
        document: DocumentVersion;
        extraction: ExtractionVersion;
        marker: string;
      }[] = [];
      for (const marker of markers) {
        const text = `\uFEFFOwned quincunx ${marker}: Éire 😀 e\u0301.\r\n`,
          bytes = Buffer.from(text),
          createdAt = new Date().toISOString();
        const document: DocumentVersion = {
          schemaVersion: 1,
          id: randomUUID(),
          matterId: matter.id,
          contentSha256: sha256(bytes),
          byteLength: bytes.length,
          mediaType: 'text/plain',
          createdAt,
        };
        const extraction: ExtractionVersion = {
          schemaVersion: 1,
          id: randomUUID(),
          documentVersionId: document.id,
          documentContentSha256: document.contentSha256,
          normalizedText: text,
          textSha256: sha256(bytes),
          textEncoding: 'utf-8',
          extractorId: 'owned-context-fixture',
          extractorVersion: '1',
          configurationSha256: 'a'.repeat(64),
          createdAt,
        };
        await wb.storeDocument(actor, matter.id, {
          documentVersion: document,
          extractionVersion: extraction,
          filename: `owned-${marker}.txt`,
          warnings: [],
          originalBytes: bytes,
        });
        await f.operator.setSource(
          {
            firmId: f.principal.firmId,
            matterId: matter.id,
            documentVersionId: document.id,
            profileId: profile.id,
            configurationSha256: profile.configurationSha256,
            active: true,
            expectedRevision: await f.operator.getRevision(f.principal.firmId),
          },
          'Owned five-source context fixture',
        );
        sources.push({ document, extraction, marker });
      }
      const search = new SourceSearchRepository(app);
      let indexed = 0;
      while (await search.rebuildNext()) {
        assert.ok(++indexed <= 10, 'The owned projection fixture must remain bounded.');
      }
      const store = new MatterConversationRepository(app, {
          planDispatch: planMatterAssistantDispatch,
        }),
        runs = new MatterAssistantRepository(app, {
          planDispatch: planMatterAssistantDispatch,
          decodeReceipt: decodeMatterAssistantResponse,
        }),
        service = new MatterConversations({
          store,
          profiles: [profile],
          availableDispatchers: new Set([profile.id]),
        });
      const conversation = (
        await service.create(actor, matter.id, {
          conversationId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned five-source conversation',
        })
      ).conversation;
      const preview = (question: string, revision: number, head: string | null) =>
        service.createPlan(actor, matter.id, conversation.id, {
          planId: randomUUID(),
          operationId: randomUUID(),
          expectedRevision: revision,
          expectedHeadTurnId: head,
          question,
        });
      const admit = (plan: MatterConversationPlan) =>
        service.submit(actor, matter.id, conversation.id, {
          turnId: randomUUID(),
          runId: randomUUID(),
          operationId: randomUUID(),
          expectedRevision: plan.expectedRevision,
          expectedHeadTurnId: plan.expectedHeadTurnId,
          planId: plan.id,
          planSha256: plan.planSha256,
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
        });
      const publish = async (runId: string, citationDocument: string) => {
        const lease = await runs.claimConversation('owned-five-source-dispatch', 60000, [profile]);
        assert.ok(lease);
        assert.equal(lease.runId, runId);
        const prepared = await runs.prepareDispatch(lease, profile);
        assert.ok(prepared);
        assert.equal(prepared.sources.length, 0);
        assert.equal(prepared.manifest.schemaVersion, 3);
        assert.equal(prepared.conversationMaterials?.length, prepared.manifest.sources.length);
        assert.equal(
          await runs.storeReceipt(lease, receipt(prepared, profile, citationDocument)),
          true,
        );
        assert.equal(await runs.parkResponse(lease), true);
        const validation = await runs.claimConversationValidation(
          'owned-five-source-validation',
          60000,
          [profile],
        );
        assert.ok(validation);
        assert.equal(validation.runId, runId);
        const input = await runs.loadValidation(validation, profile);
        assert.ok(input);
        const result = await runs.publish(
          validation,
          profile,
          decodeMatterAssistantResponse(input),
        );
        assert.ok(result);
        return result;
      };
      const first = await preview('quincunx', 0, null);
      assert.equal(first.plan.outcome, 'ready');
      assert.equal(first.plan.retrieval.scope.length, 5);
      assert.equal(first.plan.retrieval.candidates.length, 5);
      assert.equal(first.plan.contextSources.length, 4);
      const missing = sources.find(
        (source) =>
          !first.plan.contextSources.some((ref) => ref.documentVersionId === source.document.id),
      );
      assert.ok(missing);
      const one = await admit(first.plan),
        firstResult = await publish(one.run.id, first.plan.contextSources[0]!.documentVersionId);
      assert.equal(firstResult.sources.length, 4);
      const second = await preview(missing.marker, 1, one.turn.id);
      assert.equal(second.plan.history[0]?.result?.id, firstResult.id);
      assert.equal(second.plan.retrieval.passages.length, 1);
      assert.equal(second.plan.retrieval.passages[0]?.documentVersionId, missing.document.id);
      assert.equal(second.plan.contextSources.length, 5);
      assert.equal(second.plan.passages.length, 5);
      const two = await admit(second.plan),
        secondResult = await publish(two.run.id, missing.document.id);
      assert.equal(secondResult.sources.length, 5);
      parseContract('matter-conversation-result', secondResult);
      assert.throws(
        () => parseContract('matter-assistant-result', secondResult),
        ContractValidationError,
      );
      const inspected = await service.source(
        actor,
        matter.id,
        conversation.id,
        two.turn.id,
        missing.document.id,
      );
      assert.equal(inspected.source.sources.length, 5);
      parseContract('matter-conversation-source-response', inspected.source);
      assert.throws(
        () => parseContract('matter-assistant-source-response', inspected.source),
        ContractValidationError,
      );
      assert.equal(inspected.source.extraction.normalizedText, missing.extraction.normalizedText);
      assert.equal(inspected.source.extraction.textSha256, missing.extraction.textSha256);
      for (const span of secondResult.spans) {
        const source = sources.find((value) => value.document.id === span.documentVersionId);
        assert.ok(source);
        assert.equal(
          Buffer.from(source.extraction.normalizedText)
            .subarray(span.startByte, span.endByte)
            .toString('utf8'),
          span.quote,
        );
        assert.equal(span.documentContentSha256, source.document.contentSha256);
        assert.equal(span.extractionTextSha256, source.extraction.textSha256);
      }
      await t.test(
        'legacy owner endpoints refuse the five-source conversation instead of weakening its source set',
        async () => {
          assert.equal(await runs.get(actor, matter.id, two.run.id), null);
          assert.equal(await runs.getResult(actor, matter.id, two.run.id), null);
          assert.equal(await runs.source(actor, matter.id, two.run.id, missing.document.id), null);
          assert.deepEqual(await runs.list(actor, matter.id), []);
          assert.deepEqual(await runs.listRetrieved(actor, matter.id), []);
        },
      );
      await t.test(
        'revoking an uncited predecessor processing grant prevents the next dispatch',
        async () => {
          const uncited = first.plan.contextSources.find(
            (ref) =>
              !firstResult.spans.some((span) => span.documentVersionId === ref.documentVersionId),
          );
          assert.ok(uncited);
          assert.equal(
            secondResult.spans.some((span) => span.documentVersionId === uncited.documentVersionId),
            false,
          );
          const third = await preview('quincunx', 2, two.turn.id),
            queued = await admit(third.plan);
          await f.operator.setSource(
            {
              firmId: f.principal.firmId,
              matterId: matter.id,
              documentVersionId: uncited.documentVersionId,
              profileId: profile.id,
              configurationSha256: profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Owned uncited predecessor revocation',
          );
          assert.equal(
            await runs.claimConversation('owned-denied-five-source-dispatch', 60000, [profile]),
            null,
          );
          const denied = await service.getTurn(actor, matter.id, conversation.id, queued.turn.id);
          assert.equal(denied.run.status, 'failed');
          assert.equal(denied.run.errorCode, 'PROCESSING_DENIED');
          assert.equal(
            (
              await app!.query(
                'SELECT 1 FROM workbench.matter_assistant_dispatches WHERE run_id=$1',
                [queued.run.id],
              )
            ).rowCount,
            0,
          );
        },
      );
      await t.test(
        'prior thread grants precede retained profile refusal and run contention',
        async () => {
          const pdf = authoredPdfIngestion();
          await transaction(app!, (client) =>
            stagePdfIngestionInTransaction(client, actor, matter.id, pdf.staging),
          );
          const current = await store.detail(actor, matter.id, conversation.id);
          assert.ok(current);
          const request = () => ({
            planId: randomUUID(),
            operationId: randomUUID(),
            expectedRevision: current.conversation.revision,
            expectedHeadTurnId: current.conversation.headTurnId,
            question: 'Owned notice question after profile change',
          });
          await assert.rejects(
            store.createPlan(actor, matter.id, conversation.id, request()),
            SourceProfileUnsupported,
          );
          const held = await owner!.connect();
          try {
            await held.query('BEGIN');
            await held.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
              pdf.staging.id,
            ]);
            await assert.rejects(store.createPlan(actor, matter.id, conversation.id, request()), {
              code: 'CONVERSATION_UNAVAILABLE',
            });
          } finally {
            await held.query('ROLLBACK');
            held.release();
          }
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [missing.document.id, actor],
          );
          assert.equal(await store.detail(actor, matter.id, conversation.id), null);
          assert.equal(await store.createPlan(actor, matter.id, conversation.id, request()), null);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
