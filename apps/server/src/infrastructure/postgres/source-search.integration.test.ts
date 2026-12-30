import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type { DocumentVersion, ExtractionVersion } from '@open-legal-workbench/contracts';
import { SourceSearchUnavailable } from '../../application/source-searchports.js';
import { SourceSearchValidationError } from '../../modules/source-search/index.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { IdentityRepository } from './identity-repository.js';
import { migrate } from './migrate.js';
import { WorkbenchRepository } from './repository.js';
import { SourceSearchRepository } from './source-search-repository.js';
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
test(
  'source search authorizes before coverage and matching, returns exact Unicode passages, and rebuilds disposable projections',
  { timeout: 60000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString }),
      suffix = randomUUID().replaceAll('-', ''),
      name = `legal_search_${suffix}`,
      role = `legal_search_${suffix}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false,
      roleCreated = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${name}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${name}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await owner.query(
        `CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS`,
      );
      roleCreated = true;
      await owner.query(`GRANT USAGE ON SCHEMA workbench TO ${role}`);
      await owner.query(`GRANT SELECT ON ALL TABLES IN SCHEMA workbench TO ${role}`);
      await owner.query(
        `GRANT INSERT,DELETE ON workbench.source_search_projections,workbench.source_search_passages TO ${role}`,
      );
      await owner.query(
        `GRANT EXECUTE ON FUNCTION workbench.lock_authorized_matter(uuid,uuid),workbench.lock_authorized_document(uuid,uuid,uuid) TO ${role}`,
      );
      address.username = role;
      app = new pg.Pool({ connectionString: address.toString(), max: 4 });
      const identity = new IdentityRepository(owner),
        wb = new WorkbenchRepository(owner),
        store = new SourceSearchRepository(app);
      const principal = await identity.provisionPrincipal(
        {
          id: randomUUID(),
          firmId: randomUUID(),
          displayName: 'Owned search fixture',
          createFirm: true,
        },
        'Owned source-search fixture',
      );
      const actor = principal.id;
      const matter = await wb.createMatter(actor, {
        id: randomUUID(),
        reference: 'SEARCH',
        title: 'Owned synthetic search',
        jurisdiction: 'ireland',
      });
      const add = async (text: string, filename = 'duplicate.txt') => {
        const bytes = Buffer.from(text),
          createdAt = new Date().toISOString();
        const documentVersion: DocumentVersion = {
          schemaVersion: 1,
          id: randomUUID(),
          matterId: matter.id,
          contentSha256: hash(bytes),
          mediaType: 'text/plain',
          byteLength: bytes.length,
          createdAt,
        };
        const extractionVersion: ExtractionVersion = {
          schemaVersion: 1,
          id: randomUUID(),
          documentVersionId: documentVersion.id,
          documentContentSha256: documentVersion.contentSha256,
          normalizedText: text,
          textSha256: hash(bytes),
          textEncoding: 'utf-8',
          extractorId: 'owned-search-fixture',
          extractorVersion: '1',
          configurationSha256: '0'.repeat(64),
          createdAt,
        };
        await wb.storeDocument(actor, matter.id, {
          documentVersion,
          extractionVersion,
          filename,
          warnings: [],
          originalBytes: bytes,
        });
        return { documentVersion, extractionVersion };
      };
      const unicode = await add('\uFEFFTermination — Café 🙂. Notice\tperiod. Notice period.');
      await add('Only a termination condition.');
      await add('Notice is given. A separate period is thirty days.');
      await add('Café has a composed accent.');
      await add('No matching obligation here.');
      await add('a'.repeat(1025));
      await t.test(
        'existing extraction backfill is pending, bounded, idempotent and failure isolated',
        async () => {
          const initial = await store.search(actor, matter.id, { query: 'notice' });
          assert.ok(initial);
          assert.equal(initial?.coverage.pending, 6);
          assert.equal(initial.items.length, 0);
          let count = 0;
          while (await store.rebuildNext()) count++;
          assert.equal(count, 6);
          assert.equal(await store.rebuildNext(), false);
          const result = await store.search(actor, matter.id, { query: 'notice period' });
          assert.ok(result);
          assert.deepEqual(result?.coverage, {
            total: 6,
            ready: 5,
            pending: 0,
            failed: 1,
            capped: false,
          });
          assert.equal(result.items.length, 2); // AND semantics, including separated words.
          assert.equal(
            (await store.search(actor, matter.id, { query: 'termination' }))?.items.length,
            2,
          );
          const hit = result.items.find((i) => i.documentVersionId === unicode.documentVersion.id)!;
          assert.ok(hit);
          assert.equal(hit.quote, unicode.extractionVersion.normalizedText);
          assert.equal(hit.extractionVersionId, unicode.extractionVersion.id);
          assert.equal(hit.startByte, 0);
          assert.equal(hit.endByte, Buffer.byteLength(hit.quote));
          assert.equal(hash(Buffer.from(hit.quote)), hit.quoteSha256);
          assert.equal((await store.search(actor, matter.id, { query: 'Café' }))?.items.length, 1);
          assert.equal((await store.search(actor, matter.id, { query: 'Café' }))?.items.length, 1);
          assert.equal(
            (await store.search(actor, matter.id, { query: 'unknownword' }))?.items.length,
            0,
          );
          await assert.rejects(
            store.search(actor, matter.id, { query: '!!!' }),
            SourceSearchValidationError,
          );
          await assert.rejects(
            store.search(actor, matter.id, {
              query: Array.from({ length: 17 }, (_, i) => `term${i}`).join(' '),
            }),
            SourceSearchValidationError,
          );
          assert.equal(
            (await wb.getDocument(actor, matter.id, unicode.documentVersion.id))?.status,
            'ready',
          );
        },
      );
      await t.test(
        'foreign identities, matter membership and grants cannot affect disclosed counts or results',
        async () => {
          assert.equal(await store.search(randomUUID(), matter.id, { query: 'notice' }), null);
          assert.equal(await store.search(actor, randomUUID(), { query: 'notice' }), null);
          const reader = await identity.provisionPrincipal(
            {
              id: randomUUID(),
              firmId: principal.firmId,
              displayName: 'Owned restricted reader',
              createFirm: false,
            },
            'Owned source-search fixture',
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [matter.id, reader.id, principal.firmId],
          );
          const empty = await store.search(reader.id, matter.id, { query: 'notice' });
          assert.equal(empty?.coverage.total, 0);
          await owner!.query(
            'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
            [unicode.documentVersion.id, matter.id, reader.id, principal.firmId],
          );
          const visible = await store.search(reader.id, matter.id, { query: 'termination' });
          assert.ok(visible);
          assert.equal(visible?.items.length, 1);
          assert.equal(visible.coverage.total, 1);
          assert.equal(visible.coverage.failed, 0);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1',
            [reader.id],
          );
          assert.equal(
            (await store.search(reader.id, matter.id, { query: 'termination' }))?.coverage.total,
            0,
          );
          await assert.rejects(
            app!.query('UPDATE workbench.document_access SET active=true'),
            /permission denied/,
          );
          await assert.rejects(
            app!.query('UPDATE workbench.extraction_versions SET metadata=metadata'),
            /permission denied/,
          );
        },
      );
      await t.test(
        'stale source digests are pending and bounded rebuild repairs missing and stale projections',
        async () => {
          await owner!.query(
            'UPDATE workbench.source_search_projections SET extraction_sha256=$2 WHERE document_version_id=$1',
            [unicode.documentVersion.id, 'f'.repeat(64)],
          );
          assert.equal(
            (await store.search(actor, matter.id, { query: 'Café' }))?.coverage.pending,
            1,
          );
          assert.equal((await store.search(actor, matter.id, { query: 'Café' }))?.items.length, 0);
          assert.equal(await store.rebuildNext(), true);
          await owner!.query(
            'DELETE FROM workbench.source_search_passages WHERE document_version_id=$1',
            [unicode.documentVersion.id],
          );
          assert.equal(
            (await store.search(actor, matter.id, { query: 'Café' }))?.coverage.pending,
            1,
          );
          assert.equal(await store.rebuildNext(), true);
          assert.equal((await store.search(actor, matter.id, { query: 'Café' }))?.items.length, 1);
        },
      );
      await t.test(
        'index publication interruption rolls back projection while retaining successful extraction',
        async () => {
          await owner!.query(
            'DELETE FROM workbench.source_search_projections WHERE document_version_id=$1',
            [unicode.documentVersion.id],
          );
          await owner!.query(
            `CREATE FUNCTION workbench.reject_owned_search_publication() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Owned simulated index interruption'; END; $$`,
          );
          await owner!.query(
            `CREATE TRIGGER reject_owned_search_publication BEFORE INSERT ON workbench.source_search_passages FOR EACH ROW EXECUTE FUNCTION workbench.reject_owned_search_publication()`,
          );
          await assert.rejects(store.rebuildNext(), /Owned simulated index interruption/);
          assert.equal(
            (await store.search(actor, matter.id, { query: 'Café' }))?.coverage.pending,
            1,
          );
          assert.equal(
            (await wb.getDocument(actor, matter.id, unicode.documentVersion.id))?.status,
            'ready',
          );
          await owner!.query(
            'DROP TRIGGER reject_owned_search_publication ON workbench.source_search_passages',
          );
          await owner!.query('DROP FUNCTION workbench.reject_owned_search_publication()');
          assert.equal(await store.rebuildNext(), true);
        },
      );
      await t.test(
        'query pagination returns deterministic exact passage identities beyond four sources',
        async () => {
          for (let i = 0; i < 24; i++) await add(`Paginationword owned source ${i}.`);
          while (await store.rebuildNext()) {
            /* one bounded source per transaction */
          }
          const first = await store.search(actor, matter.id, { query: 'paginationword' });
          assert.ok(first);
          assert.equal(first?.items.length, 20);
          assert.ok(first.next);
          const second = await store.search(actor, matter.id, {
            query: 'paginationword',
            after: first.next,
          });
          assert.ok(second);
          assert.equal(second.items.length, 4);
          assert.equal(second.next, null);
          assert.equal(
            new Set(
              [...first.items, ...second.items].map((i) => `${i.documentVersionId}:${i.startByte}`),
            ).size,
            24,
          );
          const order = [...first.items, ...second.items].map((i) => i.documentVersionId);
          assert.deepEqual(order, [...order].sort());
        },
      );
      await t.test(
        'corrupt candidate ranges fail closed; resetting disposable projection rebuilds canonical state',
        async () => {
          const replacement =
            'Corruptword' +
            ' '.repeat(
              Buffer.byteLength(unicode.extractionVersion.normalizedText) - 'Corruptword'.length,
            );
          await owner!.query(
            'UPDATE workbench.source_search_passages SET quote=$2,quote_sha256=$3 WHERE document_version_id=$1',
            [unicode.documentVersion.id, replacement, hash(Buffer.from(replacement))],
          );
          await assert.rejects(
            store.search(actor, matter.id, { query: 'Corruptword' }),
            SourceSearchUnavailable,
          );
          await owner!.query(
            'DELETE FROM workbench.source_search_projections WHERE document_version_id=$1',
            [unicode.documentVersion.id],
          );
          assert.equal(await store.rebuildNext(), true);
          assert.equal((await store.search(actor, matter.id, { query: 'Café' }))?.items.length, 1);
        },
      );
      await t.test(
        'concurrent workers publish at most one projection, without changing originals or evidence',
        async () => {
          await owner!.query(
            'DELETE FROM workbench.source_search_projections WHERE document_version_id=$1',
            [unicode.documentVersion.id],
          );
          const results = await Promise.all([store.rebuildNext(), store.rebuildNext()]);
          assert.equal(results.filter(Boolean).length, 1);
          assert.equal(
            (await wb.getDocument(actor, matter.id, unicode.documentVersion.id))?.extractionVersion
              .textSha256,
            unicode.extractionVersion.textSha256,
          );
          assert.equal(
            (await wb.listEvidence(actor, matter.id, unicode.documentVersion.id)).length,
            0,
          );
        },
      );
      await t.test(
        'coverage explicitly caps the first 500 authorized sources before search and ignores denied material',
        async () => {
          const additions = Array.from({ length: 475 }, () => ({
            document: randomUUID(),
            extraction: randomUUID(),
          }));
          const client = await owner!.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              `INSERT INTO workbench.document_versions(id,matter_id,firm_id,created_by,initial_extraction_version_id,filename,metadata,warnings,original_bytes)
            SELECT x.document,d.matter_id,d.firm_id,d.created_by,x.extraction,d.filename,jsonb_set(d.metadata,'{id}',to_jsonb(x.document::text)),d.warnings,d.original_bytes
            FROM workbench.document_versions d CROSS JOIN jsonb_to_recordset($2::jsonb) x(document uuid,extraction uuid) WHERE d.id=$1`,
              [unicode.documentVersion.id, JSON.stringify(additions)],
            );
            await client.query(
              `INSERT INTO workbench.extraction_versions(id,document_version_id,metadata)
            SELECT x.extraction,x.document,jsonb_set(jsonb_set(e.metadata,'{id}',to_jsonb(x.extraction::text)),'{documentVersionId}',to_jsonb(x.document::text))
            FROM workbench.extraction_versions e CROSS JOIN jsonb_to_recordset($2::jsonb) x(document uuid,extraction uuid) WHERE e.id=$1`,
              [unicode.extractionVersion.id, JSON.stringify(additions)],
            );
            await client.query(
              `INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id)
            SELECT x.document,$1,$2,$3 FROM jsonb_to_recordset($4::jsonb) x(document uuid)`,
              [matter.id, actor, principal.firmId, JSON.stringify(additions)],
            );
            await client.query('COMMIT');
          } catch (error) {
            await client.query('ROLLBACK');
            throw error;
          } finally {
            client.release();
          }
          const result = await store.search(actor, matter.id, { query: 'notice' });
          assert.ok(result);
          assert.equal(result.coverage.total, 500);
          assert.equal(result.coverage.capped, true);
          assert.equal(
            result.coverage.ready + result.coverage.pending + result.coverage.failed,
            500,
          );
          const reader = await identity.provisionPrincipal(
            {
              id: randomUUID(),
              firmId: principal.firmId,
              displayName: 'Owned cap reader',
              createFirm: false,
            },
            'Owned source-search fixture',
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [matter.id, reader.id, principal.firmId],
          );
          await owner!.query(
            'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
            [unicode.documentVersion.id, matter.id, reader.id, principal.firmId],
          );
          const restricted = await store.search(reader.id, matter.id, { query: 'notice' });
          assert.ok(restricted);
          assert.equal(restricted.coverage.total, 1);
          assert.equal(restricted.coverage.capped, false);
        },
      );
      await t.test(
        'cap metadata reauthorizes the 501st grant after a concurrent revocation commits',
        async () => {
          let revokedDocument: string | undefined;
          const racingPool = new Proxy(app!, {
            get(target, key) {
              if (key !== 'connect') return Reflect.get(target, key) as unknown;
              return async () => {
                const client = await target.connect();
                return new Proxy(client, {
                  get(target, key) {
                    if (key !== 'query') return Reflect.get(target, key) as unknown;
                    return async (text: string, values?: unknown[]) => {
                      const response = await target.query(text, values);
                      if (
                        !revokedDocument &&
                        text.includes('JOIN workbench.document_access') &&
                        text.includes('ORDER BY d.id LIMIT 501')
                      ) {
                        assert.equal(response.rows.length, 501);
                        const final = response.rows[500] as { id: string };
                        revokedDocument = final.id;
                        // A separate connection commits after the RR candidate snapshot, before
                        // the next authority-lock statement. No production hook or timing sleep.
                        const revoked = await owner!.query(
                          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2 AND active',
                          [revokedDocument, actor],
                        );
                        assert.equal(revoked.rowCount, 1);
                      }
                      return response;
                    };
                  },
                });
              };
            },
          });
          const racingStore = new SourceSearchRepository(racingPool);
          try {
            await assert.rejects(
              racingStore.search(actor, matter.id, { query: 'notice' }),
              SourceSearchUnavailable,
            );
            assert.ok(revokedDocument);
            assert.equal(
              (
                await owner!.query<{ active: boolean }>(
                  'SELECT active FROM workbench.document_access WHERE document_version_id=$1 AND principal_id=$2',
                  [revokedDocument, actor],
                )
              ).rows[0]?.active,
              false,
            );
          } finally {
            if (revokedDocument)
              await owner!.query(
                'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
                [revokedDocument, actor],
              );
          }
        },
      );
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName: name,
        created,
        pools: [app, owner],
        afterDrop: async () => {
          if (roleCreated) await admin.query(`DROP ROLE ${role}`);
        },
      });
    }
  },
);
