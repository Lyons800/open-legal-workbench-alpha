import { LocalQuestion } from '../../application/local-question.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import pg from 'pg';
import { parseContract, type PdfPageMap } from '@open-legal-workbench/contracts';
import { buildPdfIngestionArtifacts } from '../../application/pdf-ingestion-artifacts.js';
import { pdfPageMapBodyBytes, pdfPageMapDigest } from '../../modules/evidence/index.js';
import { authoredPdfIngestion, pdfTestHash as hash } from '../../test-support/pdf-ingestion.js';
import { baselineArtifact } from '../../test-support/release-recovery.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { ownPdfIntakeRuntime, pdfFailureForCode } from '../../application/pdf-ingestion-policy.js';
import { MixedDocumentReadRepository } from './mixed-document-read-repository.js';
import { IngestionRepository } from './ingestion-repository.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from './pdf-ingestion-repository.js';
import { PdfPageEvidenceRepository } from './pdf-page-evidence-repository.js';
import { migrate } from './migrate.js';
import { assertApplicationRoleReady, prepareApplicationRole } from './application-role.js';
import {
  RepositoryAccessDenied,
  RepositoryConflict,
  WorkbenchRepository,
  transaction,
} from './repository.js';

function legacyInput(
  matter: string,
  filename: string,
  mediaType = 'text/plain',
  text = 'Owned Éire e\u0301 😀',
  warnings: string[] = [],
) {
  const bytes = Buffer.from('Owned original identity ' + randomUUID());
  const doc = randomUUID();
  const at = '2026-11-05T12:00:00Z';
  return {
    filename,
    warnings,
    originalBytes: bytes,
    documentVersion: {
      schemaVersion: 1 as const,
      id: doc,
      matterId: matter,
      contentSha256: hash(bytes),
      mediaType,
      byteLength: bytes.length,
      createdAt: at,
    },
    extractionVersion: {
      schemaVersion: 1 as const,
      id: randomUUID(),
      documentVersionId: doc,
      documentContentSha256: hash(bytes),
      normalizedText: text,
      textSha256: hash(text),
      textEncoding: 'utf-8' as const,
      extractorId: 'owned-synthetic',
      extractorVersion: '1',
      configurationSha256: hash('owned synthetic profile'),
      createdAt: at,
    },
  };
}

test(
  'mixed v2 original inventory and source reads: owned metadata mechanics, not parser or admission proof',
  { timeout: 120000 },
  async (t) => {
    const url = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(url, 'Use an owned isolated PostgreSQL controller');
    const admin = new pg.Pool({ connectionString: url });
    const address = new URL(url);
    const databaseName = 'legal_mixed_reads_' + randomUUID().replaceAll('-', '');
    const privateDir = await mkdtemp(join(tmpdir(), 'legal-mixed-read-history-'));
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query('CREATE DATABASE ' + databaseName);
      created = true;
      address.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: address.toString() });
      const sql = owner;
      // Establish actual pinned23 SQL before inserting the owned historical unmapped record.
      // This is a read-state fixture, not a claim that a historical shipped binary parsed a PDF.
      const historical = await baselineArtifact(privateDir, 23);
      await historical.migrate(sql);
      const workbench = new WorkbenchRepository(sql);
      const actor = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Owned mixed-source reader',
      };
      await workbench.bootstrapDevelopmentIdentity(actor);
      const matter = await workbench.createMatter(actor.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned mixed source reads',
        jurisdiction: 'ireland',
      });
      const unmapped = legacyInput(matter.id, 'Historical.pdf', 'application/pdf');
      await workbench.storeDocument(actor.id, matter.id, unmapped);
      const historicalBefore = (
        await sql.query(
          'SELECT metadata,original_bytes FROM workbench.document_versions WHERE id=$1',
          [unmapped.documentVersion.id],
        )
      ).rows[0] as unknown;
      await migrate(sql);
      await prepareApplicationRole(sql);
      const appUrl = new URL(address);
      appUrl.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appUrl.toString(), max: 2 });
      await assertApplicationRoleReady(app);
      const application = app;
      const reader = new MixedDocumentReadRepository(application);
      const peer = randomUUID();
      await sql.query(
        'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
        [peer, actor.firmId, 'Owned peer'],
      );
      await sql.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [matter.id, peer, actor.firmId],
      );
      const share = async (id: string) => {
        await sql.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,firm_id,principal_id) VALUES($1,$2,$3,$4)',
          [id, matter.id, actor.firmId, peer],
        );
      };
      await share(unmapped.documentVersion.id);
      const oldNames = ['../old\tlabel.pdf', 'é'.repeat(300)];
      const disclosures = ['x'.repeat(513), ...Array.from({ length: 33 }, () => 'same')];
      const oldDocs: ReturnType<typeof legacyInput>[] = [];
      for (let i = 0; i < 18; i++) {
        const input = legacyInput(
          matter.id,
          oldNames[i] ?? `Owned ${i}.txt`,
          'text/plain',
          undefined,
          i === 0 ? disclosures : [],
        );
        await workbench.storeDocument(actor.id, matter.id, input);
        oldDocs.push(input);
        await share(input.documentVersion.id);
      }
      const pdf = authoredPdfIngestion();
      await transaction(application, (c) =>
        stagePdfIngestionInTransaction(c, actor.id, matter.id, pdf.staging),
      );
      const runtime = ownPdfIntakeRuntime({
        configurationSha256: pdf.result.configurationSha256,
        isAvailable: () => true,
        withdraw: () => {},
        quarantine: () => {},
        extract: () => Promise.reject(new Error('No parser in read-state fixtures')),
      });
      const store = new PdfIngestionRepository(application, runtime);
      const lease = await store.claim('owned-reader', 20000);
      assert.ok(lease);
      await store.complete(lease, {
        intakeProfile: 'native-pdf-intake-v1',
        extraction: pdf.result,
      });
      await share(pdf.staging.documentVersionId);
      const extra = legacyInput(matter.id, 'After PDF.txt');
      await workbench.storeDocument(actor.id, matter.id, extra);
      await share(extra.documentVersion.id);
      const failed = authoredPdfIngestion();
      await transaction(application, (c) =>
        stagePdfIngestionInTransaction(c, actor.id, matter.id, failed.staging),
      );
      const failedLease = await store.claim('owned-reader-failure', 20000);
      assert.ok(failedLease);
      const failure = pdfFailureForCode('PDF_ENCRYPTED');
      await store.fail(failedLease, failure.code, failure.retryable);
      const cancelled = await new IngestionRepository(application).submit(actor.id, matter.id, {
        filename: 'Cancelled.txt',
        mediaType: 'text/plain',
        bytes: Buffer.from('Owned cancelled input'),
      });
      await new IngestionRepository(application).cancel(actor.id, matter.id, cancelled.id);
      const pending = authoredPdfIngestion();
      await transaction(application, (c) =>
        stagePdfIngestionInTransaction(c, actor.id, matter.id, pending.staging),
      );
      const peerPending = authoredPdfIngestion();
      await transaction(application, (c) =>
        stagePdfIngestionInTransaction(c, peer, matter.id, peerPending.staging),
      );
      const other = await workbench.createMatter(actor.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned different matter',
        jurisdiction: 'ireland',
      });
      const all = async (who = actor.id) => {
        const items = [];
        let cursor: string | null = null;
        do {
          const page = await reader.list(who, matter.id, cursor);
          parseContract('document-list-v2', page);
          items.push(...page.documents);
          cursor = page.nextCursor;
        } while (cursor);
        return items;
      };

      await t.test(
        'mixed questions cite exact UTF-8 bytes and reauthorize uncited sources before publication',
        async () => {
          const rows = await all();
          const scope = await reader.questionScope(actor.id, matter.id);
          assert.equal(scope.nextCursor, null);
          assert.deepEqual(scope.documents, rows);
          const documents = rows.flatMap((row) =>
            row.kind === 'committed' &&
            row.representation.state !== 'unavailable' &&
            row.representation.textState === 'text-present'
              ? [row.original.documentVersion.id]
              : [],
          );
          const input = {
            schemaVersion: 2 as const,
            profile: 'mixed-docx-txt-pdf-v1' as const,
            processor: 'local-qwen-synthetic-v1' as const,
            question: 'Same clause?',
            documents,
          };
          const ask = (service: LocalQuestion, scopeId = matter.id) =>
            service.ask(
              actor.id,
              scopeId,
              input,
              () => Promise.resolve(true),
              new AbortController().signal,
            );
          let calls = 0;
          const service = new LocalQuestion(reader, (_question, snippets) => {
            calls++;
            const source = snippets.findIndex((x) => x.includes('Same clause')) + 1;
            assert.ok(source > 0);
            return Promise.resolve([{ text: 'Same clause', source }]);
          });
          const result = parseContract('local-answer-v2', await ask(service));
          assert.equal(result.considered, documents.length);
          const hit = result.claims[0]!.citation;
          assert.equal(hit.documentVersionId, pdf.staging.documentVersionId);
          assert.equal(hit.location.kind === 'pdf-page' && hit.location.page, 3);
          assert.equal(hit.startByte, pdf.result.pages[2]!.startByte);
          assert.equal(hit.quote, 'Same clause');
          assert.equal(hit.quoteSha256, hash(hit.quote));
          await assert.rejects(ask(service, other.id), /file list changed/);
          assert.equal(calls, 1);
          for (const raw of [
            [{ source: 999, text: 'Invented' }],
            [{ source: 1, text: 'Pay EUR 888.' }],
            { claims: [] },
          ]) {
            await assert.rejects(
              ask(new LocalQuestion(reader, () => Promise.resolve(raw))),
              /verify its citations/,
            );
          }
          assert.deepEqual(
            (await ask(new LocalQuestion(reader, () => Promise.resolve([])))).claims,
            [],
          );
          const revoke = new LocalQuestion(reader, async () => {
            await sql.query(
              'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
              [extra.documentVersion.id, actor.id],
            );
            return [{ text: 'Same clause', source: 1 }];
          });
          try {
            await assert.rejects(ask(revoke), /file list changed/);
          } finally {
            await sql.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [extra.documentVersion.id, actor.id],
            );
          }
        },
      );

      await t.test(
        'keyset pages expose the complete authorized original union, never private peer intake or duplicate success',
        async () => {
          const first = await reader.list(actor.id, matter.id);
          assert.equal(first.documents.length, 20);
          assert.ok(first.nextCursor);
          const items = await all();
          assert.equal(items.length, 24);
          assert.equal(items.filter((x) => x.kind === 'committed').length, 21);
          assert.equal(items.filter((x) => x.kind === 'retained-intake').length, 3);
          assert.equal(
            items.filter(
              (x) =>
                x.original.kind === 'committed' &&
                x.original.documentVersion.id === pdf.staging.documentVersionId,
            ).length,
            1,
          );
          assert.equal(
            items.some(
              (x) =>
                x.original.kind === 'retained-intake' &&
                x.original.intakeId === peerPending.staging.id,
            ),
            false,
          );
          assert.ok(
            items.every((x) => !x.representation || !('normalizedText' in x.representation)),
          );
        },
      );
      await t.test(
        'committed read labels and disclosures retain historical bytes and order',
        async () => {
          const value = (
            await reader.detail(actor.id, matter.id, {
              kind: 'committed',
              id: oldDocs[0]!.documentVersion.id,
            })
          ).document;
          assert.equal(value.filename, oldNames[0]);
          assert.equal(value.representation?.state, 'canonical-text');
          if (value.representation?.state === 'canonical-text')
            assert.deepEqual(value.representation.warnings, disclosures);
          assert.equal(
            (
              await reader.detail(actor.id, matter.id, {
                kind: 'committed',
                id: oldDocs[1]!.documentVersion.id,
              })
            ).document.filename,
            oldNames[1],
          );
        },
      );
      await t.test(
        'historical unmapped original remains visible, inspectable and unchanged',
        async () => {
          const result = await reader.detail(actor.id, matter.id, {
            kind: 'committed',
            id: unmapped.documentVersion.id,
          });
          assert.deepEqual(result.document.representation, {
            state: 'unavailable',
            reason: 'missing-page-map',
          });
          const original = await reader.original(actor.id, matter.id, {
            kind: 'committed',
            id: unmapped.documentVersion.id,
          });
          assert.equal(original.contentBase64, unmapped.originalBytes.toString('base64'));
          assert.deepEqual(
            (
              await sql.query(
                'SELECT metadata,original_bytes FROM workbench.document_versions WHERE id=$1',
                [unmapped.documentVersion.id],
              )
            ).rows[0],
            historicalBefore,
          );
        },
      );
      await t.test(
        'canonical PDF detail preserves exact Unicode, empty physical pages and genuine map identity',
        async () => {
          const result = await reader.detail(actor.id, matter.id, {
            kind: 'committed',
            id: pdf.staging.documentVersionId,
          });
          const rep = result.document.representation;
          assert.equal(rep?.state, 'pdf-page-text');
          if (rep?.state === 'pdf-page-text') {
            assert.equal(rep.extractionVersion.normalizedText, pdf.result.normalizedText);
            assert.deepEqual(rep.pageMap.pages, pdf.result.pages);
            assert.equal(rep.pageMap.id, pdf.staging.pageMapId);
            assert.equal(rep.pageMap.pages[1]?.state, 'no-extractable-text');
          }
          assert.ok(Object.isFrozen(result));
          assert.ok(Object.isFrozen(rep));
        },
      );
      await t.test(
        'pending, failed and cancelled inputs retain real creator-only originals with no fake extraction',
        async () => {
          for (const [id, status] of [
            [pending.staging.id, 'queued'],
            [failed.staging.id, 'failed'],
            [cancelled.id, 'cancelled'],
          ] as const) {
            const value = (
              await reader.detail(actor.id, matter.id, { kind: 'retained-intake', id })
            ).document;
            assert.equal(value.kind, 'retained-intake');
            assert.equal(value.representation, null);
            if (value.kind === 'retained-intake') {
              assert.equal(value.job.status, status);
              assert.equal('extractionVersion' in value, false);
            }
          }
          const failureView = await reader.ingestion(actor.id, matter.id, failed.staging.id);
          assert.equal(failureView.status, 'failed');
          if (
            failureView.status === 'failed' &&
            failureView.intakeProfile === 'native-pdf-intake-v1'
          )
            assert.equal(failureView.pdfErrorCode, 'PDF_ENCRYPTED');
          assert.equal(
            (
              await reader.original(actor.id, matter.id, {
                kind: 'retained-intake',
                id: pending.staging.id,
              })
            ).contentBase64,
            pending.originalBytes.toString('base64'),
          );
          await assert.rejects(
            reader.original(peer, matter.id, { kind: 'retained-intake', id: pending.staging.id }),
            RepositoryAccessDenied,
          );
        },
      );
      await t.test(
        'completed retained references promote to the genuine document and never bypass revocation',
        async () => {
          const result = await reader.detail(actor.id, matter.id, {
            kind: 'retained-intake',
            id: pdf.staging.id,
          });
          assert.equal(result.document.kind, 'committed');
          assert.equal(
            (await reader.ingestion(actor.id, matter.id, pdf.staging.id)).status,
            'succeeded',
          );
          assert.equal(
            (
              await reader.original(actor.id, matter.id, {
                kind: 'retained-intake',
                id: pdf.staging.id,
              })
            ).contentBase64,
            pdf.originalBytes.toString('base64'),
          );
          await sql.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [pdf.staging.documentVersionId, actor.id],
          );
          try {
            await assert.rejects(
              reader.original(actor.id, matter.id, { kind: 'retained-intake', id: pdf.staging.id }),
              RepositoryAccessDenied,
            );
            await assert.rejects(
              reader.detail(actor.id, matter.id, { kind: 'retained-intake', id: pdf.staging.id }),
              RepositoryAccessDenied,
            );
            await assert.rejects(
              reader.ingestion(actor.id, matter.id, pdf.staging.id),
              RepositoryAccessDenied,
            );
            assert.equal(
              (await all()).some(
                (x) =>
                  x.original.kind === 'committed' &&
                  x.original.documentVersion.id === pdf.staging.documentVersionId,
              ),
              false,
            );
          } finally {
            await sql.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [pdf.staging.documentVersionId, actor.id],
            );
          }
        },
      );
      await t.test(
        'shared-document cursor never exposes another creator private intake timestamp',
        async () => {
          const first = await reader.list(peer, matter.id);
          assert.ok(first.nextCursor);
          const cursor = JSON.parse(Buffer.from(first.nextCursor, 'base64url').toString()) as {
            time: string;
            id: string;
          };
          assert.equal(cursor.id, pdf.staging.documentVersionId);
          const expected = (
            await sql.query<{ time: string }>(
              `SELECT to_char(stored_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS time FROM workbench.document_versions WHERE id=$1`,
              [pdf.staging.documentVersionId],
            )
          ).rows[0]!.time;
          assert.equal(cursor.time, expected);
          await assert.rejects(reader.list(actor.id, matter.id, first.nextCursor), TypeError);
          await assert.rejects(reader.list(peer, other.id, first.nextCursor), TypeError);
        },
      );
      await t.test(
        'private peer intake is concealed even while its run is exclusively locked',
        async () => {
          const control = await sql.connect();
          await control.query('BEGIN');
          await control.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
            peerPending.staging.id,
          ]);
          try {
            const reference = { kind: 'retained-intake' as const, id: peerPending.staging.id };
            await assert.rejects(
              reader.detail(actor.id, matter.id, reference),
              RepositoryAccessDenied,
            );
            await assert.rejects(
              reader.original(actor.id, matter.id, reference),
              RepositoryAccessDenied,
            );
            await assert.rejects(
              reader.ingestion(actor.id, matter.id, reference.id),
              RepositoryAccessDenied,
            );
          } finally {
            await control.query('ROLLBACK');
            control.release();
          }
        },
      );
      await t.test(
        'a brief worker claim does not lose an already-committed job receipt',
        async () => {
          const control = await sql.connect();
          try {
            await control.query('BEGIN');
            await control.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
              pdf.staging.id,
            ]);
            const result = reader.ingestion(actor.id, matter.id, pdf.staging.id);
            const released = async () => {
              await new Promise((resolve) => setTimeout(resolve, 35));
              await control.query('ROLLBACK');
            };
            const releaseLock = released();
            const [job] = await Promise.all([result, releaseLock]).finally(() => releaseLock);
            assert.equal(job.id, pdf.staging.id);
            assert.equal(job.status, 'succeeded');
          } finally {
            await control.query('ROLLBACK');
            control.release();
          }
        },
      );
      await t.test(
        'worker run lock contention refuses the whole view instead of leaking partial status',
        async () => {
          const control = await sql.connect();
          await control.query('BEGIN');
          await control.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
            pdf.staging.id,
          ]);
          try {
            await assert.rejects(reader.list(actor.id, matter.id), RepositoryConflict);
            await assert.rejects(
              reader.detail(actor.id, matter.id, { kind: 'retained-intake', id: pdf.staging.id }),
              RepositoryConflict,
            );
          } finally {
            await control.query('ROLLBACK');
            control.release();
          }
          assert.equal((await reader.list(actor.id, matter.id)).documents.length, 20);
        },
      );
      await t.test(
        'current actor/matter/grant checks precede metadata and binary responses',
        async () => {
          await assert.rejects(reader.list(randomUUID(), matter.id), RepositoryAccessDenied);
          await assert.rejects(
            reader.detail(actor.id, other.id, {
              kind: 'committed',
              id: pdf.staging.documentVersionId,
            }),
            RepositoryAccessDenied,
          );
          await sql.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [matter.id, actor.id],
          );
          try {
            await assert.rejects(reader.list(actor.id, matter.id), RepositoryAccessDenied);
            await assert.rejects(
              reader.original(actor.id, matter.id, {
                kind: 'committed',
                id: pdf.staging.documentVersionId,
              }),
              RepositoryAccessDenied,
            );
          } finally {
            await sql.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
              [matter.id, actor.id],
            );
          }
        },
      );
      await t.test(
        'malformed, cross-profile and cross-owner cursors cannot retarget the source query',
        async () => {
          const page = await reader.list(actor.id, matter.id);
          assert.ok(page.nextCursor);
          const c = JSON.parse(Buffer.from(page.nextCursor, 'base64url').toString()) as Record<
            string,
            unknown
          >;
          for (const patch of [
            { profile: 'other' },
            { version: 1 },
            { rank: 3 },
            { time: '0000-01-01T00:00:00.000000Z' },
            { time: '2026-02-31T00:00:00.000000Z' },
            { extra: true },
          ])
            await assert.rejects(
              reader.list(
                actor.id,
                matter.id,
                Buffer.from(JSON.stringify({ ...c, ...patch })).toString('base64url'),
              ),
              TypeError,
            );
          for (const raw of ['?', page.nextCursor + '=', 'a'.repeat(2049)])
            await assert.rejects(reader.list(actor.id, matter.id, raw), TypeError);
        },
      );
      await t.test(
        'unsupported originals remain explicit and original reads do not depend on extraction',
        async () => {
          const unsupported = legacyInput(matter.id, 'Owned binary', 'application/octet-stream');
          await workbench.storeDocument(actor.id, matter.id, unsupported);
          const value = (
            await reader.detail(actor.id, matter.id, {
              kind: 'committed',
              id: unsupported.documentVersion.id,
            })
          ).document;
          assert.deepEqual(value.representation, {
            state: 'unavailable',
            reason: 'unsupported-profile',
          });
          assert.equal(
            (
              await reader.original(actor.id, matter.id, {
                kind: 'committed',
                id: unsupported.documentVersion.id,
              })
            ).contentBase64,
            unsupported.originalBytes.toString('base64'),
          );
          assert.ok(
            (await all()).some(
              (x) =>
                x.original.kind === 'committed' &&
                x.original.documentVersion.id === unsupported.documentVersion.id,
            ),
          );
        },
      );
      await t.test('reference fields are captured without invoking accessors', async () => {
        let calls = 0;
        for (const key of ['kind', 'id']) {
          const ref = { kind: 'committed' as const, id: pdf.staging.documentVersionId };
          Object.defineProperty(ref, key, {
            enumerable: true,
            get() {
              calls++;
              return key === 'kind' ? 'committed' : pdf.staging.documentVersionId;
            },
          });
          await assert.rejects(reader.original(actor.id, matter.id, ref), TypeError);
        }
        assert.equal(calls, 0);
      });
      await t.test('reference identity is owned before waiting for a connection', async () => {
        const delayed = new pg.Pool({ connectionString: appUrl.toString(), max: 1 });
        const blocker = await delayed.connect();
        const reference = { kind: 'committed' as const, id: pdf.staging.documentVersionId };
        const response = new MixedDocumentReadRepository(delayed).original(
          actor.id,
          matter.id,
          reference,
        );
        try {
          assert.equal(delayed.waitingCount, 1);
          reference.id = oldDocs[0]!.documentVersion.id;
        } finally {
          blocker.release();
        }
        try {
          assert.equal((await response).contentBase64, pdf.originalBytes.toString('base64'));
        } finally {
          await delayed.end();
        }
      });
      await t.test(
        'current grant revocation during a policy-lock wait prevents disclosure',
        async () => {
          const delayed = new pg.Pool({ connectionString: appUrl.toString(), max: 1 });
          const setup = await delayed.connect();
          const pid = (await setup.query<{ id: number }>('SELECT pg_backend_pid() AS id')).rows[0]!
            .id;
          setup.release();
          const control = await sql.connect();
          await control.query('BEGIN');
          await control.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [pdf.staging.documentVersionId, actor.id],
          );
          const refused = assert.rejects(
            new MixedDocumentReadRepository(delayed).original(actor.id, matter.id, {
              kind: 'committed',
              id: pdf.staging.documentVersionId,
            }),
            RepositoryAccessDenied,
          );
          try {
            let blocked = false;
            for (let attempt = 0; attempt < 100; attempt++) {
              blocked =
                (
                  await sql.query<{ blocked: boolean }>(
                    "SELECT wait_event_type='Lock' AS blocked FROM pg_stat_activity WHERE pid=$1",
                    [pid],
                  )
                ).rows[0]?.blocked === true;
              if (blocked) break;
              await new Promise((resolve) => setTimeout(resolve, 10));
            }
            assert.equal(
              blocked,
              true,
              'Read must actually wait behind the pending grant revocation',
            );
            await control.query('COMMIT');
            await refused;
          } finally {
            await control.query('ROLLBACK');
            control.release();
            await sql.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [pdf.staging.documentVersionId, actor.id],
            );
            await delayed.end();
          }
        },
      );
      await t.test(
        'legacy UUID spelling survives reads while request selectors use UUID equivalence',
        async () => {
          const original = legacyInput(matter.id.toUpperCase(), 'Owned uppercase IDs');
          const upper = {
            ...original,
            documentVersion: {
              ...original.documentVersion,
              id: original.documentVersion.id.toUpperCase(),
            },
            extractionVersion: {
              ...original.extractionVersion,
              id: original.extractionVersion.id.toUpperCase(),
              documentVersionId: original.documentVersion.id.toUpperCase(),
            },
          };
          await workbench.storeDocument(actor.id, matter.id.toUpperCase(), upper);
          const view = (
            await reader.detail(actor.id.toUpperCase(), matter.id.toUpperCase(), {
              kind: 'committed',
              id: upper.documentVersion.id,
            })
          ).document;
          assert.equal(view.kind, 'committed');
          if (view.kind === 'committed')
            assert.deepEqual(view.original.documentVersion, upper.documentVersion);
          if (view.representation?.state === 'canonical-text')
            assert.deepEqual(view.representation.extractionVersion, upper.extractionVersion);
          else assert.fail('Legacy canonical text must remain readable');
          assert.equal(
            (
              await reader.original(actor.id, matter.id, {
                kind: 'committed',
                id: upper.documentVersion.id,
              })
            ).contentBase64,
            upper.originalBytes.toString('base64'),
          );
        },
      );
      await t.test(
        'self-consistent but semantically corrupt page data remains visible as unavailable',
        async () => {
          const saved = (
            await sql.query<{ metadata: PdfPageMap; canonical_bytes: Buffer; map_sha256: string }>(
              'SELECT metadata,canonical_bytes,map_sha256 FROM workbench.pdf_page_maps WHERE id=$1',
              [pdf.staging.pageMapId],
            )
          ).rows[0]!;
          const damaged = {
            ...saved.metadata,
            pages: saved.metadata.pages.map((p, i) =>
              i === 0 ? { ...p, endByte: p.endByte + 1 } : p,
            ),
          };
          damaged.sha256 = pdfPageMapDigest(damaged, hash);
          const replace = async (metadata: PdfPageMap, bytes: Buffer, sha: string) =>
            transaction(sql, async (c) => {
              // Explicit logical-corruption injection only in this disposable database; constraints stay enabled.
              await c.query('ALTER TABLE workbench.pdf_page_maps DISABLE TRIGGER USER');
              await c.query(
                'UPDATE workbench.pdf_page_maps SET metadata=$1::jsonb,canonical_bytes=$2,map_sha256=$3 WHERE id=$4',
                [JSON.stringify(metadata), bytes, sha, pdf.staging.pageMapId],
              );
              await c.query('ALTER TABLE workbench.pdf_page_maps ENABLE TRIGGER USER');
            });
          await replace(damaged, Buffer.from(pdfPageMapBodyBytes(damaged)), damaged.sha256);
          try {
            assert.deepEqual(
              (
                await reader.detail(actor.id, matter.id, {
                  kind: 'committed',
                  id: pdf.staging.documentVersionId,
                })
              ).document.representation,
              { state: 'unavailable', reason: 'invalid-representation' },
            );
            assert.ok(
              (await all()).some(
                (x) =>
                  x.original.kind === 'committed' &&
                  x.original.documentVersion.id === pdf.staging.documentVersionId &&
                  x.representation?.state === 'unavailable',
              ),
            );
            assert.equal(
              (
                await reader.original(actor.id, matter.id, {
                  kind: 'committed',
                  id: pdf.staging.documentVersionId,
                })
              ).contentBase64,
              pdf.originalBytes.toString('base64'),
            );
          } finally {
            await replace(saved.metadata, saved.canonical_bytes, saved.map_sha256);
          }
        },
      );
      await t.test(
        'over-limit legacy metadata refuses the page rather than returning a filtered complete-looking result',
        async () => {
          const isolated = await workbench.createMatter(actor.id, {
            id: randomUUID(),
            reference: randomUUID(),
            title: 'Owned oversized metadata',
            jurisdiction: 'ireland',
          });
          const input = legacyInput(isolated.id, 'x'.repeat(262145));
          await workbench.storeDocument(actor.id, isolated.id, input);
          await assert.rejects(reader.list(actor.id, isolated.id), RepositoryConflict);
          assert.equal(
            (
              await reader.original(actor.id, isolated.id, {
                kind: 'committed',
                id: input.documentVersion.id,
              })
            ).contentBase64,
            input.originalBytes.toString('base64'),
          );
        },
      );
      await t.test(
        'TOAST compression cannot hide over-limit historical warning disclosures',
        async () => {
          const input = legacyInput(
            other.id,
            'Owned compressed warnings.txt',
            'text/plain',
            undefined,
            ['x'.repeat(524288)],
          );
          await workbench.storeDocument(actor.id, other.id, input);
          const sizes = (
            await sql.query<{ stored: number; serialized: number }>(
              'SELECT pg_column_size(warnings) AS stored,octet_length(warnings::text) AS serialized FROM workbench.document_versions WHERE id=$1',
              [input.documentVersion.id],
            )
          ).rows[0]!;
          assert.ok(sizes.stored < 262144 && sizes.serialized > 262144);
          await assert.rejects(reader.list(actor.id, other.id), RepositoryConflict);
          assert.equal(
            (
              await reader.original(actor.id, other.id, {
                kind: 'committed',
                id: input.documentVersion.id,
              })
            ).contentBase64,
            input.originalBytes.toString('base64'),
          );
        },
      );
      await t.test(
        'large legacy extraction metadata is unavailable while its original remains readable',
        async () => {
          const input = legacyInput(matter.id, 'Owned large extractor identity.txt');
          input.extractionVersion.extractorId = 'x'.repeat(524288);
          await workbench.storeDocument(actor.id, matter.id, input);
          const result = await reader.detail(actor.id, matter.id, {
            kind: 'committed',
            id: input.documentVersion.id,
          });
          assert.deepEqual(result.document.representation, {
            state: 'unavailable',
            reason: 'input-limit',
          });
          assert.equal(
            (
              await reader.original(actor.id, matter.id, {
                kind: 'committed',
                id: input.documentVersion.id,
              })
            ).contentBase64,
            input.originalBytes.toString('base64'),
          );
        },
      );
      await t.test(
        'historical empty committed originals preserve their exact downloadable bytes',
        async () => {
          const input = legacyInput(matter.id, 'Owned empty.txt', 'text/plain', '');
          input.originalBytes = Buffer.alloc(0);
          input.documentVersion.byteLength = 0;
          input.documentVersion.contentSha256 = hash(input.originalBytes);
          input.extractionVersion.documentContentSha256 = input.documentVersion.contentSha256;
          await workbench.storeDocument(actor.id, matter.id, input);
          const result = await reader.original(actor.id, matter.id, {
            kind: 'committed',
            id: input.documentVersion.id,
          });
          assert.equal(result.contentBase64, '');
          assert.equal(result.original.kind, 'committed');
          assert.deepEqual(
            (
              await reader.detail(actor.id, matter.id, {
                kind: 'committed',
                id: input.documentVersion.id,
              })
            ).document.representation,
            { state: 'unavailable', reason: 'input-limit' },
          );
        },
      );
      await t.test(
        'maximal-profile page measures real elapsed time and OS peak RSS with ID-only sentinel',
        async () => {
          const isolated = await workbench.createMatter(actor.id, {
            id: randomUUID(),
            reference: randomUUID(),
            title: 'Owned read resource observation',
            jurisdiction: 'ireland',
          });
          const text = 'é'.repeat(1048576);
          const bytes = Buffer.alloc(5242880, 0x62);
          const originalHash = hash(bytes);
          const metadataStore = new PdfPageEvidenceRepository(application);
          // Authored maximum identity/text metadata, not valid PDFs or a parser-fidelity corpus.
          for (let i = 0; i < 21; i++) {
            const fixture = authoredPdfIngestion([text]);
            const at = new Date().toISOString();
            const artifacts = buildPdfIngestionArtifacts({
              documentVersionId: fixture.staging.documentVersionId,
              extractionVersionId: fixture.staging.extractionVersionId,
              pageMapId: fixture.staging.pageMapId,
              matterId: isolated.id,
              originalBytes: bytes,
              originalSha256: originalHash,
              documentCreatedAt: at,
              extractionCreatedAt: at,
              pageMapCreatedAt: at,
              result: { ...fixture.result, inputSha256: originalHash },
            });
            await metadataStore.storeDocument(actor.id, isolated.id, {
              ...artifacts,
              pageMap: parseContract('pdf-page-map', structuredClone(artifacts.pageMap)),
              originalBytes: bytes,
              filename: `Owned resource ${i}.pdf`,
            });
          }
          const started = performance.now();
          const rssBefore = process.memoryUsage().rss;
          const value = await reader.list(actor.id, isolated.id);
          const elapsed = performance.now() - started;
          assert.equal(value.documents.length, 20);
          assert.ok(value.nextCursor);
          assert.ok(value.documents.every((x) => x.representation?.state === 'pdf-page-text'));
          assert.equal(
            (await reader.list(actor.id, isolated.id, value.nextCursor)).documents.length,
            1,
          );
          t.diagnostic(
            JSON.stringify({
              kind: 'owned-read-resource-observation',
              pageSize: 20,
              originalBytesEach: 5242880,
              textBytesEach: 2097152,
              elapsedMs: Math.round(elapsed),
              rssBefore,
              osPeakRssBytes: process.resourceUsage().maxRSS * 1024,
              scope: 'fixture setup plus read; not a product latency acceptance threshold',
            }),
          );
        },
      );
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName,
        created,
        pools: [app, owner],
        afterDrop: () => rm(privateDir, { recursive: true, force: true }),
      });
    }
  },
);
