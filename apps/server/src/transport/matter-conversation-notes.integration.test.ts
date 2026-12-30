import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer as createSocketServer } from 'node:net';
import type { Server } from 'node:http';
import test from 'node:test';
import pg from 'pg';
import {
  parseContract,
  type CreateMatterConversationNoteInput,
} from '@open-legal-workbench/contracts';
import { MatterConversationNotes } from '../application/matter-conversation-notes.js';
import { MatterConversationNotesRepository } from '../infrastructure/postgres/matter-conversation-notes.js';
import { MatterAssistant } from '../application/matter-assistant.js';
import { MatterConversations } from '../application/matter-conversations.js';
import { MatterRetrieval } from '../application/matter-retrieval.js';
import { ReviewTables } from '../application/review-tables.js';
import { Tasks } from '../application/tasks.js';
import { Workbench } from '../application/workbench.js';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { MatterAssistantRepository } from '../infrastructure/postgres/matter-assistant-repository.js';
import { MatterConversationRepository } from '../infrastructure/postgres/matter-conversation-repository.js';
import { MatterRetrievalRepository } from '../infrastructure/postgres/matter-retrieval-repository.js';
import { SourceSearchRepository } from '../infrastructure/postgres/source-search-repository.js';
import { migrate } from '../infrastructure/postgres/migrate.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from '../infrastructure/models/matter-assistant.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { exerciseMatterConversation } from '../test-support/matter-conversation-recovery.js';
import { syntheticConversationReceipt } from '../test-support/conversation-receipt.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { createHttpServer } from './http.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
async function close(server: Server) {
  await new Promise<void>((resolve, reject) => {
    server.close((e) => (e ? reject(e) : resolve()));
    server.closeAllConnections();
  });
}
async function startApi(pool: pg.Pool, actor: string, profiles: readonly ConfiguredProcessor[]) {
  const socket = createSocketServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  assert.ok(address && typeof address !== 'string');
  await new Promise<void>((resolve, reject) => socket.close((e) => (e ? reject(e) : resolve())));
  const origin = `http://127.0.0.1:${address.port}`;
  const server = createHttpServer({
    matterConversationNotes: new MatterConversationNotes({
      store: new MatterConversationNotesRepository(pool),
    }),
    matterConversations: new MatterConversations({
      store: new MatterConversationRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles,
      availableDispatchers: new Set(profiles.map((p) => p.id)),
    }),
    matterRetrieval: new MatterRetrieval({
      plans: new MatterRetrievalRepository(pool),
      runs: new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles,
      availableDispatchers: new Set(profiles.map((p) => p.id)),
    }),
    matterAssistant: new MatterAssistant({
      store: new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles,
      availableDispatchers: new Set(profiles.map((p) => p.id)),
    }),
    reviewTables: new ReviewTables({ store: new ReviewTableRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench: new Workbench({
      store: new WorkbenchRepository(pool),
      newId: randomUUID,
      now: () => new Date(),
      sha256,
    }),
    reviews: new Reviews({ store: new ReviewRepository(pool) }),
    modelReviews: new ModelReviews({
      store: new ModelReviewRepository(pool),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    extractionFidelity: new ExtractionFidelity({ store: new ExtractionFidelityRepository(pool) }),
    ingestions: new IngestionRepository(pool),
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: actor,
    }),
    authenticationMode: 'local-development',
    publicOrigin: origin,
    secureCookies: false,
    allowedOrigins: new Set([origin]),
  });
  server.listen(address.port, '127.0.0.1');
  await once(server, 'listening');
  let cookie = '';
  const request = (path: string, body?: unknown, authenticated = true, requestOrigin = origin) =>
    fetch(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        Origin: requestOrigin,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(authenticated && cookie ? { Cookie: cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
  const login = await request('/api/auth/login', {});
  assert.equal(login.status, 200);
  cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  return { request, close: () => close(server) };
}

test(
  'conversation note HTTP deliberately publishes one exact answer while preserving inherited source authority',
  { timeout: 90000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      databaseName = `legal_conversation_note_http_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    const apis: Awaited<ReturnType<typeof startApi>>[] = [];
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
      app = new pg.Pool({ connectionString: address.href, max: 8 });
      const fixture = await createModelReviewFixture(owner, app),
        foreign = await createModelReviewFixture(owner, app);
      const peer = await new IdentityRepository(owner).provisionPrincipal(
        {
          id: randomUUID(),
          firmId: fixture.principal.firmId,
          displayName: 'Owned published-note colleague',
        },
        'Owned conversation note HTTP fixture',
      );
      await owner.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [fixture.matter.id, peer.id, peer.firmId],
      );
      for (const source of fixture.sources)
        await owner.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [source.documentVersionId, fixture.matter.id, peer.id, peer.firmId],
        );
      const api = await startApi(app, fixture.principal.id, [fixture.profile]),
        colleague = await startApi(app, peer.id, [fixture.profile]),
        outsider = await startApi(app, foreign.principal.id, [fixture.profile]);
      apis.push(api, colleague, outsider);
      const projection = new SourceSearchRepository(app);
      while (await projection.rebuildNext()) {
        /* owned synthetic sources only */
      }
      const thread = await exerciseMatterConversation({
        actorId: fixture.principal.id,
        matterId: fixture.matter.id,
        service: new MatterConversations({
          store: new MatterConversationRepository(app, {
            planDispatch: planMatterAssistantDispatch,
          }),
          profiles: [fixture.profile],
          availableDispatchers: new Set([fixture.profile.id]),
        }),
        store: new MatterAssistantRepository(app, {
          planDispatch: planMatterAssistantDispatch,
          decodeReceipt: decodeMatterAssistantResponse,
        }),
        profile: fixture.profile,
        decodeReceipt: decodeMatterAssistantResponse,
        receipt: syntheticConversationReceipt,
      });
      const root = `/api/matters/${fixture.matter.id}`,
        conversation = `${root}/assistant/conversations/${thread.conversationId}`,
        target = thread.turnCommands[1]!.turnId,
        save = `${conversation}/turns/${target}/notes`,
        notes = `${root}/notes-v3`;
      const command: CreateMatterConversationNoteInput = {
        noteId: randomUUID(),
        operationId: randomUUID(),
        title: 'Human reviewed notice',
        body: 'Owned human interpretation; original citations are retained separately.',
        expectedConversationRevision: 4,
        expectedHeadTurnId: thread.turnCommands[3]!.turnId,
        resultId: thread.resultIds[1]!,
        resultContentSha256: thread.resultSha256s[1]!,
      };
      await t.test(
        'session, origin, method, identifiers, query and closed body boundaries precede publication',
        async () => {
          assert.equal((await api.request(save, command, false)).status, 401);
          assert.equal(
            (await api.request(save, command, true, 'https://untrusted.invalid')).status,
            403,
          );
          assert.equal((await api.request(save, { ...command, sources: [] })).status, 400);
          assert.equal((await api.request(`${save}?context=untrusted`, command)).status, 400);
          assert.equal((await api.request(save)).status, 405);
          assert.equal((await api.request(`${root}/notes-v3/not-a-uuid`)).status, 404);
          assert.equal((await outsider.request(save, command)).status, 404);
          assert.equal((await colleague.request(save, command)).status, 404);
          assert.equal(
            (await api.request(save, { ...command, expectedConversationRevision: 3 })).status,
            409,
          );
          assert.equal(
            (await api.request(save, { ...command, resultContentSha256: 'f'.repeat(64) })).status,
            409,
          );
        },
      );
      const response = await api.request(save, command);
      assert.equal(response.status, 201);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const saved = parseContract('matter-note-mutation-v3', await response.json()),
        note = `${notes}/${command.noteId}`,
        first = saved.note.versions[0]!;
      assert.equal(first.schemaVersion, 3);
      const cited = first.origin.spans[0]!;
      await t.test(
        'authorized matter colleague receives the selected answer, complete restrictions and exact citation without private transcript',
        async () => {
          const list = parseContract(
            'matter-note-list-v3',
            await (await colleague.request(notes)).json(),
          );
          assert.equal(list.notes[0]!.sourceCount, 2);
          assert.equal(list.notes[0]!.schemaVersion, 3);
          assert.equal('body' in list.notes[0]!, false);
          assert.equal('origin' in list.notes[0]!, false);
          const detailResponse = await colleague.request(note);
          assert.equal(detailResponse.status, 200);
          assert.equal(detailResponse.headers.get('cache-control'), 'no-store');
          const detail = parseContract('matter-note-detail-v3', await detailResponse.json());
          assert.deepEqual(detail.versions[0]!.origin, first.origin);
          assert.equal(JSON.stringify(detail).includes(thread.planCommands[0]!.question), false);
          assert.equal((await colleague.request(conversation)).status, 404);
          const exact = parseContract(
            'matter-note-source-response-v3',
            await (await colleague.request(`${note}/sources/${cited.documentVersionId}`)).json(),
          );
          assert.equal(exact.ownerId, command.noteId);
          assert.equal(exact.sources.length, 2);
          assert.equal(
            Buffer.from(exact.extraction.normalizedText)
              .subarray(cited.startByte, cited.endByte)
              .toString('utf8'),
            cited.quote,
          );
          assert.equal((await outsider.request(note)).status, 404);
          assert.equal((await api.request(`${root}/notes/${command.noteId}`)).status, 404);
          assert.equal((await api.request(`${root}/notes-v2/${command.noteId}`)).status, 404);
        },
      );
      await t.test(
        'creation replay and colleague revision preserve immutable origin while refusing changed operation intent',
        async () => {
          const replay = parseContract(
            'matter-note-mutation-v3',
            await (await api.request(save, command)).json(),
          );
          assert.equal(replay.replay, true);
          assert.equal(
            (await api.request(save, { ...command, body: 'Changed operation intent.' })).status,
            409,
          );
          const revisedResponse = await colleague.request(`${note}/versions`, {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: command.title,
            body: 'An independently edited human note.',
          });
          assert.equal(revisedResponse.status, 200);
          const revised = parseContract('matter-note-mutation-v3', await revisedResponse.json());
          assert.equal(revised.note.latestVersion, 2);
          assert.deepEqual(revised.note.versions[1]!.origin, first.origin);
          assert.deepEqual(revised.note.versions[1]!.sources, first.sources);
          const confirmed = parseContract(
            'matter-note-mutation-v3',
            await (await api.request(save, command)).json(),
          );
          assert.equal(confirmed.replay, true);
          assert.equal(confirmed.receipt.appliedVersion, 1);
          assert.equal(confirmed.note.latestVersion, 2);
        },
      );
      await t.test(
        'revoking an uncited inherited source denies all versions, source reads, revisions, replay and listing',
        async () => {
          const uncited = fixture.sources.find(
            (source) =>
              !first.origin.spans.some(
                (span) => span.documentVersionId === source.documentVersionId,
              ),
          );
          assert.ok(uncited);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [fixture.principal.id, uncited.documentVersionId],
          );
          assert.equal((await api.request(note)).status, 404);
          assert.equal(
            (await api.request(`${note}/sources/${cited.documentVersionId}`)).status,
            404,
          );
          assert.equal(
            (
              await api.request(`${note}/versions`, {
                operationId: randomUUID(),
                expectedVersion: 2,
                title: command.title,
                body: 'Cannot sever inherited source restrictions.',
              })
            ).status,
            404,
          );
          assert.equal((await api.request(save, command)).status, 404);
          assert.equal(
            parseContract('matter-note-list-v3', await (await api.request(notes)).json()).notes
              .length,
            0,
          );
          assert.equal((await colleague.request(note)).status, 200);
        },
      );
    } finally {
      for (const api of apis) await api.close();
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
