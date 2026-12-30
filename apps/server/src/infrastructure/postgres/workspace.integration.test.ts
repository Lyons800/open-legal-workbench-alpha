import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import type {
  DocumentVersion,
  ExtractionVersion,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { createSourceSpan, EvidenceError } from '../../modules/evidence/index.js';
import { createRun, RunConflict } from '../../modules/execution/domain.js';
import { migrate } from './migrate.js';
import { ExecutionRepository } from './execution-repository.js';
import {
  WorkbenchRepository,
  RepositoryAccessDenied,
  RepositoryConflict,
  MAX_ORIGINAL_BYTES,
  type StoreDocumentInput,
} from './repository.js';

const timestamp = '2026-10-26T12:00:00Z';
const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

function fixture(
  matterId: string,
  text = 'Éire: “café ☘️ 😀” — notice 30 days.',
): StoreDocumentInput {
  const bytes = Buffer.from(text);
  const documentVersion: DocumentVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    matterId,
    contentSha256: digest(bytes),
    byteLength: bytes.length,
    mediaType: 'text/plain',
    createdAt: timestamp,
  };
  const extractionVersion: ExtractionVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText: text,
    textSha256: digest(Buffer.from(text)),
    textEncoding: 'utf-8',
    extractorId: 'owned-synthetic-fixture',
    extractorVersion: '1',
    configurationSha256: digest(Buffer.from('{}')),
    createdAt: timestamp,
  };
  return {
    documentVersion,
    extractionVersion,
    filename: 'synthetic.txt',
    warnings: ['Authored synthetic fixture'],
    originalBytes: bytes,
  };
}

function evidence(input: StoreDocumentInput, quote: string): SourceSpan {
  const start = input.extractionVersion.normalizedText.indexOf(quote);
  assert.notEqual(start, -1);
  const startByte = Buffer.byteLength(input.extractionVersion.normalizedText.slice(0, start));
  return createSourceSpan(
    {
      ...input,
      id: randomUUID(),
      startByte,
      endByte: startByte + Buffer.byteLength(quote),
      createdAt: timestamp,
    },
    digest,
  );
}

test('PostgreSQL workspace, authorization, immutable evidence and atomic execution', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(
    connectionString,
    'Use scripts/isolated-postgres.mjs; no default database connection is allowed',
  );
  const admin = new pg.Pool({ connectionString });
  const suffix = randomUUID().replaceAll('-', '');
  const databaseName = `legal_test_${suffix}`;
  const roleName = `legal_app_${suffix}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.pathname = `/${databaseName}`;
  let owner: pg.Pool | undefined;
  let application: pg.Pool | undefined;
  let databaseCreated = false;
  let roleCreated = false;
  try {
    // Identifier interpolation is confined to generated lowercase hexadecimal names.
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    owner = new pg.Pool({ connectionString: databaseUrl.toString() });
    await migrate(owner);
    const ownerRepository = new WorkbenchRepository(owner);
    const principal = {
      id: randomUUID(),
      firmId: randomUUID(),
      displayName: 'Synthetic Solicitor',
    };

    await t.test(
      'migrations are repeatable, detect history drift and bootstrap is explicit and fresh-only',
      async () => {
        await migrate(owner!);
        const version = await owner!.query<{ sha256: string }>(
          'SELECT sha256 FROM workbench.schema_migrations WHERE version = 1',
        );
        await owner!.query(
          "UPDATE workbench.schema_migrations SET sha256 = 'changed' WHERE version = 1",
        );
        await assert.rejects(migrate(owner!), /migration history/);
        await owner!.query('UPDATE workbench.schema_migrations SET sha256 = $1 WHERE version = 1', [
          version.rows[0]?.sha256,
        ]);
        assert.equal(await ownerRepository.getPrincipal(principal.id), null);
        assert.deepEqual(await ownerRepository.bootstrapDevelopmentIdentity(principal), principal);
        await assert.rejects(
          ownerRepository.bootstrapDevelopmentIdentity({
            ...principal,
            id: randomUUID(),
            firmId: randomUUID(),
          }),
          RepositoryConflict,
        );
      },
    );

    await admin.query(
      `CREATE ROLE ${roleName} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION`,
    );
    roleCreated = true;
    await owner.query(`GRANT USAGE ON SCHEMA workbench TO ${roleName}`);
    await owner.query(`GRANT SELECT ON ALL TABLES IN SCHEMA workbench TO ${roleName}`);
    await owner.query(`GRANT INSERT ON workbench.matters, workbench.matter_memberships,
      workbench.document_versions, workbench.extraction_versions, workbench.document_access,
      workbench.evidence_spans, workbench.execution_runs, workbench.outbox TO ${roleName}`);
    await owner.query(
      `GRANT UPDATE (snapshot, revision) ON workbench.execution_runs TO ${roleName}`,
    );
    await owner.query(`GRANT EXECUTE ON FUNCTION workbench.lock_active_principal(uuid),
      workbench.lock_authorized_matter(uuid, uuid), workbench.lock_authorized_document(uuid, uuid, uuid) TO ${roleName}`);
    const applicationUrl = new URL(databaseUrl);
    applicationUrl.username = roleName;
    application = new pg.Pool({ connectionString: applicationUrl.toString(), max: 6 });
    const repo = new WorkbenchRepository(application);
    const execution = new ExecutionRepository(application);
    const newMatter = () =>
      repo.createMatter(principal.id, {
        id: randomUUID(),
        reference: `SYN-${randomUUID()}`,
        title: 'Owned synthetic matter',
        jurisdiction: 'ireland',
      });

    await t.test(
      'repository operates as nonowner with restricted SQL privileges, without claiming RLS',
      async () => {
        const role = await application!.query<{ rolsuper: boolean; rolcreatedb: boolean }>(
          'SELECT rolsuper, rolcreatedb FROM pg_roles WHERE rolname = current_user',
        );
        assert.deepEqual(role.rows[0], { rolsuper: false, rolcreatedb: false });
        assert.deepEqual(await repo.getPrincipal(principal.id), principal);
        await assert.rejects(
          application!.query('UPDATE workbench.principals SET active = false'),
          /permission denied/,
        );
        await assert.rejects(
          application!.query('CREATE TABLE workbench.forbidden(id integer)'),
          /permission denied/,
        );
        await assert.rejects(
          application!.query('DELETE FROM workbench.document_versions'),
          /permission denied/,
        );
        await assert.rejects(
          application!.query("UPDATE workbench.document_versions SET filename = 'changed'"),
          /permission denied/,
        );
      },
    );

    await t.test(
      'matter and document/extraction/evidence round-trip across new repository instances',
      async () => {
        const matter = await newMatter();
        const input = fixture(matter.id);
        const stored = await repo.storeDocument(principal.id, matter.id, input);
        const span = evidence(input, '“café ☘️ 😀”');
        await repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, span);
        const fresh = new WorkbenchRepository(application!);
        assert.deepEqual(await fresh.getMatter(principal.id, matter.id), matter);
        assert.ok((await fresh.listMatters(principal.id)).some((item) => item.id === matter.id));
        assert.deepEqual(
          await fresh.getDocument(principal.id, matter.id, input.documentVersion.id),
          stored,
        );
        assert.deepEqual(await fresh.listDocuments(principal.id, matter.id), [stored]);
        assert.deepEqual(
          await fresh.getOriginalBytes(principal.id, matter.id, input.documentVersion.id),
          new Uint8Array(input.originalBytes),
        );
        assert.deepEqual(
          await fresh.getEvidence(principal.id, matter.id, input.documentVersion.id, span.id),
          span,
        );
        assert.deepEqual(
          await fresh.listEvidence(principal.id, matter.id, input.documentVersion.id),
          [span],
        );
        const event = await owner!.query<{ payload: unknown }>(
          "SELECT payload FROM workbench.outbox WHERE aggregate_id = $1 AND event_type = 'document.stored'",
          [input.documentVersion.id],
        );
        assert.equal(event.rowCount, 1);
        assert.deepEqual(event.rows[0]?.payload, {
          matterId: matter.id,
          documentVersionId: input.documentVersion.id,
          extractionVersionId: input.extractionVersion.id,
          createdBy: principal.id,
        });
        await assert.rejects(
          owner!.query(
            "UPDATE workbench.document_versions SET filename = 'changed' WHERE id = $1",
            [input.documentVersion.id],
          ),
          /Immutable version/,
        );
        await assert.rejects(
          owner!.query('DELETE FROM workbench.extraction_versions WHERE id = $1', [
            input.extractionVersion.id,
          ]),
          /Immutable version/,
        );
        await assert.rejects(
          owner!.query("UPDATE workbench.evidence_spans SET metadata = '{}' WHERE id = $1", [
            span.id,
          ]),
          /Immutable version/,
        );
      },
    );

    await t.test(
      'multiple immutable extractions keep document selection pinned and evidence bound to the exact extraction',
      async () => {
        const matter = await newMatter();
        const input = fixture(matter.id);
        await repo.storeDocument(principal.id, matter.id, input);
        const firstSpan = evidence(input, 'notice');
        await repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, firstSpan);
        const newText = `Second extraction: ${input.extractionVersion.normalizedText}`;
        const second: StoreDocumentInput = {
          ...input,
          extractionVersion: {
            ...input.extractionVersion,
            id: randomUUID(),
            normalizedText: newText,
            textSha256: digest(Buffer.from(newText)),
            extractorVersion: '2',
          },
        };
        await application!.query(
          'INSERT INTO workbench.extraction_versions(id, document_version_id, metadata) VALUES ($1, $2, $3::jsonb)',
          [
            second.extractionVersion.id,
            input.documentVersion.id,
            JSON.stringify(second.extractionVersion),
          ],
        );
        const secondSpan = evidence(second, 'notice');
        await repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, secondSpan);
        const detail = await repo.getDocument(principal.id, matter.id, input.documentVersion.id);
        assert.deepEqual(detail?.extractionVersion, input.extractionVersion);
        const listed = await repo.listDocuments(principal.id, matter.id);
        assert.equal(listed.length, 1);
        assert.deepEqual(listed[0]?.extractionVersion, input.extractionVersion);
        assert.deepEqual(
          await repo.getEvidence(principal.id, matter.id, input.documentVersion.id, firstSpan.id),
          firstSpan,
        );
        assert.deepEqual(
          await repo.getEvidence(principal.id, matter.id, input.documentVersion.id, secondSpan.id),
          secondSpan,
        );
        assert.notEqual(firstSpan.extractionVersionId, secondSpan.extractionVersionId);
        assert.notEqual(firstSpan.startByte, secondSpan.startByte);
        assert.deepEqual(
          await repo.getEvidenceBinding(
            principal.id,
            matter.id,
            input.documentVersion.id,
            firstSpan.id,
          ),
          {
            documentVersion: input.documentVersion,
            extractionVersion: input.extractionVersion,
            span: firstSpan,
          },
        );
        assert.deepEqual(
          await repo.getEvidenceBinding(
            principal.id,
            matter.id,
            input.documentVersion.id,
            secondSpan.id,
          ),
          {
            documentVersion: input.documentVersion,
            extractionVersion: second.extractionVersion,
            span: secondSpan,
          },
        );
      },
    );

    await t.test(
      'mismatched bytes, hashes, extraction identity, malformed records and oversized originals never commit',
      async () => {
        const matter = await newMatter();
        const input = fixture(matter.id);
        const broken: StoreDocumentInput[] = [
          { ...input, originalBytes: Buffer.from('different') },
          { ...input, documentVersion: { ...input.documentVersion, byteLength: 0 } },
          {
            ...input,
            extractionVersion: { ...input.extractionVersion, documentVersionId: randomUUID() },
          },
          {
            ...input,
            extractionVersion: {
              ...input.extractionVersion,
              documentContentSha256: '0'.repeat(64),
            },
          },
          {
            ...input,
            extractionVersion: { ...input.extractionVersion, normalizedText: 'changed' },
          },
          { ...input, extractionVersion: { ...input.extractionVersion, normalizedText: '\ud800' } },
          {
            ...input,
            extractionVersion: { ...input.extractionVersion, normalizedText: 'nul\0text' },
          },
          {
            ...input,
            documentVersion: {
              ...input.documentVersion,
              schemaVersion: 2,
            } as unknown as DocumentVersion,
          },
        ];
        const oversized = fixture(matter.id, 'x'.repeat(MAX_ORIGINAL_BYTES + 1));
        broken.push(oversized);
        for (const candidate of broken)
          await assert.rejects(repo.storeDocument(principal.id, matter.id, candidate));
        assert.deepEqual(await repo.listDocuments(principal.id, matter.id), []);
        const event = await owner!.query('SELECT 1 FROM workbench.outbox WHERE aggregate_id = $1', [
          input.documentVersion.id,
        ]);
        assert.equal(event.rowCount, 0);
      },
    );

    await t.test(
      'UUID reuse and late insertion failure roll back documents, extraction, access and outbox together',
      async () => {
        const matter = await newMatter();
        const first = fixture(matter.id, 'First original');
        await repo.storeDocument(principal.id, matter.id, first);
        const second = fixture(matter.id, 'Different original');
        const reused = {
          ...second,
          documentVersion: { ...second.documentVersion, id: first.documentVersion.id },
          extractionVersion: {
            ...second.extractionVersion,
            documentVersionId: first.documentVersion.id,
          },
        };
        await assert.rejects(
          repo.storeDocument(principal.id, matter.id, reused),
          RepositoryConflict,
        );
        // A duplicate extraction ID fails after the document insert, proving transaction rollback.
        const lateFailure = {
          ...second,
          extractionVersion: { ...second.extractionVersion, id: first.extractionVersion.id },
        };
        await assert.rejects(
          repo.storeDocument(principal.id, matter.id, lateFailure),
          RepositoryConflict,
        );
        assert.equal(
          await repo.getDocument(principal.id, matter.id, second.documentVersion.id),
          null,
        );
        assert.equal((await repo.listDocuments(principal.id, matter.id)).length, 1);
        const rows = await owner!.query('SELECT 1 FROM workbench.document_versions WHERE id = $1', [
          second.documentVersion.id,
        ]);
        assert.equal(rows.rowCount, 0);
        const receipts = await owner!.query(
          'SELECT 1 FROM workbench.outbox WHERE aggregate_id = $1',
          [second.documentVersion.id],
        );
        assert.equal(receipts.rowCount, 0);
      },
    );

    await t.test(
      'evidence is revalidated against stored immutable versions and reused IDs conflict',
      async () => {
        const matter = await newMatter();
        const input = fixture(matter.id);
        await repo.storeDocument(principal.id, matter.id, input);
        const span = evidence(input, 'café');
        for (const malformed of [
          { ...span, quote: 'fake' },
          { ...span, extractionVersionId: randomUUID() },
          { ...span, documentContentSha256: '0'.repeat(64) },
          { ...span, startByte: span.startByte + 1 },
        ])
          await assert.rejects(
            repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, malformed),
            EvidenceError,
          );
        assert.deepEqual(
          await repo.listEvidence(principal.id, matter.id, input.documentVersion.id),
          [],
        );
        await repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, span);
        const other = { ...evidence(input, 'notice'), id: span.id };
        await assert.rejects(
          repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, other),
          RepositoryConflict,
        );
        assert.deepEqual(
          await repo.getEvidence(principal.id, matter.id, input.documentVersion.id, span.id),
          span,
        );
      },
    );

    await t.test(
      'matter membership never widens source access; source, actor and membership revocation hide all disclosures',
      async () => {
        const matter = await newMatter();
        const input = fixture(matter.id);
        await repo.storeDocument(principal.id, matter.id, input);
        const span = evidence(input, 'notice');
        await repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, span);
        const colleague = randomUUID();
        await owner!.query(
          'INSERT INTO workbench.principals(id, firm_id, display_name) VALUES ($1, $2, $3)',
          [colleague, principal.firmId, 'Synthetic colleague'],
        );
        await owner!.query(
          'INSERT INTO workbench.matter_memberships(matter_id, principal_id, firm_id) VALUES ($1, $2, $3)',
          [matter.id, colleague, principal.firmId],
        );
        const hidden = async (actor: string) => {
          assert.equal(await repo.getDocument(actor, matter.id, input.documentVersion.id), null);
          assert.deepEqual(await repo.listDocuments(actor, matter.id), []);
          assert.equal(
            await repo.getOriginalBytes(actor, matter.id, input.documentVersion.id),
            null,
          );
          assert.equal(
            await repo.getEvidence(actor, matter.id, input.documentVersion.id, span.id),
            null,
          );
          assert.deepEqual(await repo.listEvidence(actor, matter.id, input.documentVersion.id), []);
          assert.equal(
            await repo.getEvidenceBinding(actor, matter.id, input.documentVersion.id, span.id),
            null,
          );
          await assert.rejects(
            repo.storeEvidence(actor, matter.id, input.documentVersion.id, {
              ...span,
              id: randomUUID(),
            }),
            RepositoryAccessDenied,
          );
        };
        assert.ok(await repo.getMatter(colleague, matter.id));
        await hidden(colleague);
        await owner!.query(
          'INSERT INTO workbench.document_access(document_version_id, matter_id, principal_id, firm_id) VALUES ($1, $2, $3, $4)',
          [input.documentVersion.id, matter.id, colleague, principal.firmId],
        );
        assert.ok(await repo.getDocument(colleague, matter.id, input.documentVersion.id));
        await owner!.query(
          'UPDATE workbench.document_access SET active = false WHERE document_version_id = $1 AND principal_id = $2',
          [input.documentVersion.id, colleague],
        );
        await hidden(colleague);
        await owner!.query(
          'UPDATE workbench.document_access SET active = true WHERE document_version_id = $1 AND principal_id = $2',
          [input.documentVersion.id, colleague],
        );
        await owner!.query(
          'UPDATE workbench.matter_memberships SET active = false WHERE matter_id = $1 AND principal_id = $2',
          [matter.id, colleague],
        );
        await hidden(colleague);
        assert.equal(await repo.getMatter(colleague, matter.id), null);
        await assert.rejects(
          repo.storeDocument(colleague, matter.id, fixture(matter.id)),
          RepositoryAccessDenied,
        );
        await owner!.query(
          'UPDATE workbench.matter_memberships SET active = true WHERE matter_id = $1 AND principal_id = $2',
          [matter.id, colleague],
        );
        await owner!.query('UPDATE workbench.principals SET active = false WHERE id = $1', [
          colleague,
        ]);
        await hidden(colleague);
        assert.equal(await repo.getPrincipal(colleague), null);
        await assert.rejects(
          repo.createMatter(colleague, {
            id: randomUUID(),
            reference: 'DENIED',
            title: 'Denied',
            jurisdiction: 'ireland',
          }),
          RepositoryAccessDenied,
        );
        // Revocation does not erase retained originals or evidence.
        assert.ok(await repo.getDocument(principal.id, matter.id, input.documentVersion.id));
        assert.ok(
          await repo.getEvidence(principal.id, matter.id, input.documentVersion.id, span.id),
        );
      },
    );

    await t.test(
      'cross-matter and cross-firm IDs, including metadata and evidence, fail closed',
      async () => {
        const matter = await newMatter();
        const otherMatter = await newMatter();
        const input = fixture(matter.id);
        await repo.storeDocument(principal.id, matter.id, input);
        const span = evidence(input, 'notice');
        await repo.storeEvidence(principal.id, matter.id, input.documentVersion.id, span);
        assert.equal(
          await repo.getDocument(principal.id, otherMatter.id, input.documentVersion.id),
          null,
        );
        assert.equal(
          await repo.getOriginalBytes(principal.id, otherMatter.id, input.documentVersion.id),
          null,
        );
        assert.equal(
          await repo.getEvidence(principal.id, otherMatter.id, input.documentVersion.id, span.id),
          null,
        );
        const foreignFirm = randomUUID();
        const foreignPrincipal = randomUUID();
        await owner!.query('INSERT INTO workbench.firms(id) VALUES ($1)', [foreignFirm]);
        await owner!.query(
          'INSERT INTO workbench.principals(id, firm_id, display_name) VALUES ($1, $2, $3)',
          [foreignPrincipal, foreignFirm, 'Other firm'],
        );
        assert.deepEqual(await repo.listMatters(foreignPrincipal), []);
        assert.equal(await repo.getMatter(foreignPrincipal, matter.id), null);
        assert.equal(
          await repo.getDocument(foreignPrincipal, matter.id, input.documentVersion.id),
          null,
        );
        assert.equal(
          await repo.getEvidence(foreignPrincipal, matter.id, input.documentVersion.id, span.id),
          null,
        );
        await assert.rejects(
          owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id, principal_id, firm_id) VALUES ($1, $2, $3)',
            [matter.id, foreignPrincipal, foreignFirm],
          ),
          /foreign key/,
        );
        assert.equal(await repo.getDocument('invalid', matter.id, input.documentVersion.id), null);
        await owner!.query('UPDATE workbench.firms SET active = false WHERE id = $1', [
          principal.firmId,
        ]);
        assert.equal(
          await repo.getDocument(principal.id, matter.id, input.documentVersion.id),
          null,
        );
        assert.equal(await repo.getPrincipal(principal.id), null);
        await owner!.query('UPDATE workbench.firms SET active = true WHERE id = $1', [
          principal.firmId,
        ]);
      },
    );

    await t.test(
      'revocation that wins the authorization-row lock prevents an in-flight evidence commit',
      async () => {
        const matter = await newMatter();
        const input = fixture(matter.id);
        await repo.storeDocument(principal.id, matter.id, input);
        const span = evidence(input, 'notice');
        const revoker = await owner!.connect();
        try {
          await revoker.query('BEGIN');
          await revoker.query(
            'UPDATE workbench.document_access SET active = false WHERE document_version_id = $1 AND principal_id = $2',
            [input.documentVersion.id, principal.id],
          );
          const pending = repo
            .storeEvidence(principal.id, matter.id, input.documentVersion.id, span)
            .then(
              () => ({ accepted: true as const }),
              (error: unknown) => ({ accepted: false as const, error }),
            );
          let blocked = false;
          for (let attempt = 0; attempt < 50; attempt++) {
            const waiting = await owner!.query(
              `SELECT 1 FROM pg_stat_activity WHERE datname = $1
            AND usename = $2 AND wait_event_type = 'Lock'`,
              [databaseName, roleName],
            );
            if (waiting.rowCount) {
              blocked = true;
              break;
            }
            await delay(5);
          }
          assert.ok(blocked, 'The repository must wait for the concurrent ACL update');
          await revoker.query('COMMIT');
          const result = await pending;
          assert.equal(result.accepted, false);
          if (!result.accepted) assert.ok(result.error instanceof RepositoryAccessDenied);
          const persisted = await owner!.query(
            'SELECT 1 FROM workbench.evidence_spans WHERE id = $1',
            [span.id],
          );
          assert.equal(persisted.rowCount, 0);
        } finally {
          await revoker.query('ROLLBACK');
          revoker.release();
        }
      },
    );

    await t.test(
      'concurrent claims CAS one winner; completion and outbox receipt commit once across retries',
      async () => {
        const matter = await newMatter();
        const run = createRun({
          id: randomUUID(),
          firmId: principal.firmId,
          matterId: matter.id,
          subjectId: principal.id,
          inputSha256: digest(Buffer.from('synthetic inputs')),
        });
        await execution.create(run);
        const claims = await Promise.allSettled([
          execution.claim(run.id, 0, 'worker-one', 10_000),
          execution.claim(run.id, 0, 'worker-two', 10_000),
        ]);
        const winners = claims.filter(
          (item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof execution.claim>>> =>
            item.status === 'fulfilled',
        );
        const losers = claims.filter(
          (item): item is PromiseRejectedResult => item.status === 'rejected',
        );
        assert.equal(winners.length, 1);
        assert.equal(losers.length, 1);
        assert.ok(losers[0]?.reason instanceof RunConflict);
        const winner = winners[0]?.value;
        assert.ok(winner?.lease);
        assert.equal(winner.revision, 1);
        const renewed = await execution.heartbeat(
          run.id,
          winner.revision,
          winner.lease.workerId,
          winner.lease.token,
          20_000,
        );
        assert.equal(renewed.revision, 2);
        const commit = {
          idempotencyKey: randomUUID(),
          argumentsSha256: digest(Buffer.from('exact arguments')),
          artifactVersionId: randomUUID(),
        };
        const event = {
          id: randomUUID(),
          type: 'run.completed',
          payload: { artifactVersionId: commit.artifactVersionId },
        };
        const completed = await execution.complete(
          run.id,
          renewed.revision,
          winner.lease.workerId,
          winner.lease.token,
          commit,
          event,
        );
        assert.equal(completed.status, 'completed');
        assert.deepEqual(
          await execution.complete(
            run.id,
            renewed.revision,
            winner.lease.workerId,
            winner.lease.token,
            commit,
            { ...event, id: randomUUID() },
          ),
          completed,
        );
        await assert.rejects(
          execution.complete(
            run.id,
            renewed.revision,
            winner.lease.workerId,
            winner.lease.token,
            { ...commit, argumentsSha256: '0'.repeat(64) },
            event,
          ),
          RunConflict,
        );
        const events = await owner!.query(
          'SELECT 1 FROM workbench.outbox WHERE aggregate_id = $1',
          [run.id],
        );
        assert.equal(events.rowCount, 1);
        assert.deepEqual(await new ExecutionRepository(application!).get(run.id), completed);
      },
    );

    await t.test(
      'same-worker expired lease gets a new fence; stale completion and heartbeat cannot persist',
      async () => {
        const matter = await newMatter();
        const run = createRun({
          id: randomUUID(),
          firmId: principal.firmId,
          matterId: matter.id,
          subjectId: principal.id,
          inputSha256: 'a'.repeat(64),
        });
        await execution.create(run);
        const first = await execution.claim(run.id, 0, 'same-worker', 15);
        await delay(30);
        const second = await execution.claim(run.id, first.revision, 'same-worker', 10_000);
        assert.equal(second.fence, first.fence + 1);
        await assert.rejects(
          execution.heartbeat(run.id, second.revision, 'same-worker', first.fence, 10_000),
          RunConflict,
        );
        await assert.rejects(
          execution.complete(
            run.id,
            second.revision,
            'same-worker',
            first.fence,
            {
              idempotencyKey: randomUUID(),
              argumentsSha256: 'a'.repeat(64),
              artifactVersionId: randomUUID(),
            },
            { id: randomUUID(), type: 'run.completed', payload: {} },
          ),
          RunConflict,
        );
        assert.deepEqual(await execution.get(run.id), second);
        await execution.cancel(run.id, second.revision);
        await assert.rejects(
          execution.heartbeat(run.id, second.revision, 'same-worker', second.fence, 10_000),
          RunConflict,
        );
      },
    );

    await t.test(
      'outbox insertion failure rolls back completion; subject revocation blocks a current lease',
      async () => {
        const matter = await newMatter();
        const run = createRun({
          id: randomUUID(),
          firmId: principal.firmId,
          matterId: matter.id,
          subjectId: principal.id,
          inputSha256: 'b'.repeat(64),
        });
        await execution.create(run);
        const claimed = await execution.claim(run.id, 0, 'worker', 10_000);
        const event = { id: randomUUID(), type: 'run.completed', payload: {} };
        await owner!.query(
          'INSERT INTO workbench.outbox(id, event_type, aggregate_id, payload) VALUES ($1, $2, $3, $4)',
          [event.id, 'existing', randomUUID(), '{}'],
        );
        const commit = {
          idempotencyKey: randomUUID(),
          argumentsSha256: 'b'.repeat(64),
          artifactVersionId: randomUUID(),
        };
        await assert.rejects(
          execution.complete(run.id, claimed.revision, 'worker', claimed.fence, commit, event),
          RepositoryConflict,
        );
        assert.deepEqual(await execution.get(run.id), claimed);
        await owner!.query(
          'UPDATE workbench.matter_memberships SET active = false WHERE matter_id = $1 AND principal_id = $2',
          [matter.id, principal.id],
        );
        await assert.rejects(
          execution.complete(run.id, claimed.revision, 'worker', claimed.fence, commit, {
            ...event,
            id: randomUUID(),
          }),
          RepositoryAccessDenied,
        );
        assert.deepEqual(await execution.get(run.id), claimed);
      },
    );
  } finally {
    await cleanupTestDatabase({
      admin,
      databaseName,
      created: databaseCreated,
      pools: [application, owner],
      afterDrop: async () => {
        if (roleCreated) await admin.query(`DROP ROLE ${roleName}`);
      },
    });
  }
});
