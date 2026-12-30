import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import { ownPdfIntakeRuntime } from '../../application/pdf-ingestion-policy.js';
import { SourceProfileUnsupported } from '../../application/source-profile.js';
import { SourceSearchUnavailable } from '../../application/source-searchports.js';
import { authoredPdfIngestion, pdfTestHash } from '../../test-support/pdf-ingestion.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole } from './application-role.js';
import { MatterRetrievalRepository } from './matter-retrieval-repository.js';
import { migrate } from './migrate.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from './pdf-ingestion-repository.js';
import { transaction, WorkbenchRepository } from './repository.js';
import { SourceSearchRepository } from './source-search-repository.js';

test(
  'legacy Search and new retrieval refuse an authorized PDF before coverage or plan creation',
  { timeout: 120_000 },
  async () => {
    const url = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(url, 'Use the owned PostgreSQL test controller');
    const admin = new pg.Pool({ connectionString: url });
    const address = new URL(url);
    const name = `legal_legacy_profile_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${name}`);
      created = true;
      address.pathname = `/${name}`;
      const sql = new pg.Pool({ connectionString: address.toString() });
      owner = sql;
      await migrate(sql);
      await prepareApplicationRole(sql);
      address.username = 'legal_workbench_app';
      const application = new pg.Pool({ connectionString: address.toString() });
      app = application;
      const wb = new WorkbenchRepository(application);
      const actor = { id: randomUUID(), firmId: randomUUID(), displayName: 'Owned profile reader' };
      const other = { id: randomUUID(), firmId: randomUUID(), displayName: 'Owned other firm' };
      const adminWorkbench = new WorkbenchRepository(sql);
      await adminWorkbench.bootstrapDevelopmentIdentity(actor);
      await sql.query('INSERT INTO workbench.firms(id) VALUES($1)', [other.firmId]);
      await sql.query(
        'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
        [other.id, other.firmId, other.displayName],
      );
      const matter = await wb.createMatter(actor.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned legacy profile matter',
        jurisdiction: 'ireland',
      });
      const peer = randomUUID();
      await sql.query(
        'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
        [peer, actor.firmId, 'Owned same-matter peer'],
      );
      await sql.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [matter.id, peer, actor.firmId],
      );
      const search = new SourceSearchRepository(application);
      const notice = async (principal: string) => {
        const result = await search.search(principal, matter.id, { query: 'notice' });
        // Fresh reads have different observation timestamps. Compare the entire disclosure.
        return result && { ...result, observedAt: null };
      };
      const retrieval = new MatterRetrievalRepository(application);
      const question = () => ({
        planId: randomUUID(),
        operationId: randomUUID(),
        question: 'What is the notice period?',
      });
      async function legacyDocument(index: number) {
        const id = `00000000-0000-4000-8000-${index.toString(16).padStart(12, '0')}`;
        const text = `Owned notice term for legacy source ${index}.`;
        const bytes = Buffer.from(text);
        const hash = pdfTestHash(bytes);
        const at = '2026-11-05T12:00:00Z';
        await wb.storeDocument(actor.id, matter.id, {
          filename: `Owned ${index}.txt`,
          warnings: [],
          originalBytes: bytes,
          documentVersion: {
            schemaVersion: 1,
            id,
            matterId: matter.id,
            contentSha256: hash,
            byteLength: bytes.length,
            mediaType: 'text/plain',
            createdAt: at,
          },
          extractionVersion: {
            schemaVersion: 1,
            id: randomUUID(),
            documentVersionId: id,
            documentContentSha256: hash,
            normalizedText: text,
            textSha256: hash,
            textEncoding: 'utf-8',
            extractorId: 'owned-profile-fixture',
            extractorVersion: '1',
            configurationSha256: pdfTestHash('owned profile fixture'),
            createdAt: at,
          },
        });
        return id;
      }

      const original = await legacyDocument(1);
      await sql.query(
        'INSERT INTO workbench.document_access(document_version_id,matter_id,firm_id,principal_id) VALUES($1,$2,$3,$4)',
        [original, matter.id, actor.firmId, peer],
      );
      assert.equal(await search.rebuildNext(), true);
      const frozenInput = question();
      const frozen = await retrieval.create(actor.id, matter.id, frozenInput);
      assert.equal(frozen?.plan.outcome, 'ready');
      assert.equal(frozen?.plan.scope.length, 1);
      const peerBaseline = await notice(peer);
      assert.equal(peerBaseline?.coverage.total, 1);

      // The synthetic PDF will sort after the entire old 500-source limit and its sentinel.
      for (let i = 2; i <= 501; ++i) await legacyDocument(i);
      const actorBaseline = await notice(actor.id);
      assert.equal(actorBaseline?.coverage.total, 500);
      assert.equal(actorBaseline?.coverage.ready, 1);
      assert.equal(actorBaseline?.coverage.capped, true);
      const fixture = authoredPdfIngestion();
      const staged = {
        ...fixture.staging,
        documentVersionId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      };
      await transaction(application, (client) =>
        stagePdfIngestionInTransaction(client, actor.id, matter.id, staged),
      );
      const runtime = ownPdfIntakeRuntime({
        configurationSha256: fixture.result.configurationSha256,
        isAvailable: () => true,
        withdraw: () => {},
        quarantine: () => {},
        extract: () => Promise.reject(new Error('Authored storage-state fixture')),
      });
      const intake = new PdfIngestionRepository(application, runtime);
      const refusal = { name: 'SourceProfileUnsupported', code: 'SOURCE_PROFILE_UNSUPPORTED' };
      const proveBlocked = async () => {
        for (const query of ['notice', 'unmatchedword'])
          await assert.rejects(search.search(actor.id, matter.id, { query }), refusal);
        const request = question();
        await assert.rejects(retrieval.create(actor.id, matter.id, request), refusal);
        assert.equal(await retrieval.get(actor.id, matter.id, request.planId), null);
        assert.deepEqual(
          await retrieval.get(actor.id, matter.id, frozenInput.planId),
          frozen?.plan,
        );
        assert.deepEqual(await retrieval.create(actor.id, matter.id, frozenInput), {
          plan: frozen?.plan,
          replay: true,
        });
        assert.deepEqual(await notice(peer), peerBaseline);
        assert.equal(await search.search(other.id, matter.id, { query: 'notice' }), null);
        assert.equal(await retrieval.create(other.id, matter.id, question()), null);
      };
      await proveBlocked();

      const held = await sql.connect();
      try {
        await held.query('BEGIN');
        await held.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
          staged.id,
        ]);
        await assert.rejects(
          search.search(actor.id, matter.id, { query: 'notice' }),
          SourceSearchUnavailable,
        );
        await assert.rejects(retrieval.create(actor.id, matter.id, question()), {
          code: 'RETRIEVAL_UNAVAILABLE',
        });
        assert.deepEqual(await notice(peer), peerBaseline);
      } finally {
        await held.query('ROLLBACK');
        held.release();
      }
      const lease = await intake.claim('owned-legacy-profile', 20_000);
      assert.ok(lease);
      await intake.complete(lease, {
        intakeProfile: 'native-pdf-intake-v1',
        extraction: fixture.result,
      });
      assert.equal(
        (
          await sql.query<{ position: number }>(
            'SELECT count(*)::integer AS position FROM workbench.document_versions WHERE matter_id=$1 AND id<$2',
            [matter.id, staged.documentVersionId],
          )
        ).rows[0]?.position,
        501,
      );
      await proveBlocked();

      await sql.query(
        'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
        [staged.documentVersionId, actor.id],
      );
      assert.deepEqual(await notice(actor.id), actorBaseline);
      const allowed = await retrieval.create(actor.id, matter.id, question());
      assert.equal(allowed?.plan.outcome, 'scope-capped');
      assert.ok(
        allowed?.plan.scope.every((ref) => ref.documentVersionId !== staged.documentVersionId),
      );
      const privatePeer = authoredPdfIngestion();
      await transaction(application, (client) =>
        stagePdfIngestionInTransaction(client, peer, matter.id, privatePeer.staging),
      );
      assert.deepEqual(await notice(actor.id), actorBaseline);
      await assert.rejects(
        search.search(peer, matter.id, { query: 'notice' }),
        SourceProfileUnsupported,
      );
      await assert.rejects(retrieval.create(peer, matter.id, question()), SourceProfileUnsupported);
    } finally {
      await cleanupTestDatabase({ admin, databaseName: name, created, pools: [owner, app] });
    }
  },
);
