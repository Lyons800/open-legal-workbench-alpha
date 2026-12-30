import { migrate } from './migrate.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg, { type PoolClient } from 'pg';
import type {
  DocumentVersion,
  ExtractionVersion,
  PdfPageMap,
} from '@open-legal-workbench/contracts';
import {
  canonicalPdfParserConfiguration,
  pdfPageMapBodyBytes,
  pdfPageMapDigest,
} from '../../modules/evidence/index.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { syntheticPdfParserConfiguration } from '../../test-support/pdf-parser-configuration.js';
import {
  PdfPageEvidenceRepository,
  storePdfDocumentInTransaction,
  type StorePdfDocumentInput,
} from './pdf-page-evidence-repository.js';
import { baselineArtifact } from '../../test-support/release-recovery.js';
import {
  WorkbenchRepository,
  RepositoryConflict,
  transaction,
  storeDocumentInTransaction,
} from './repository.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const hash = (text: string) => sha256(Buffer.from(text, 'utf8'));
// Deliberately incomplete config: these direct SQL tests measure DB identity backstops, not
// runtime adoption. The future application adapter must additionally validate the full closure.
const configuration = {
  schemaVersion: 1,
  kind: 'pdf-parser-runtime-configuration',
  profileId: 'pypdf-6.21.4-strict-plain-structure-v2',
  extractorId: 'open-legal-workbench-pypdf-native-text',
  extractorVersion: '6.21.4',
  representationProfile: 'pdf-exact-page-text-lf-v1',
};
const configBytes = Buffer.from(JSON.stringify(configuration), 'utf8');
const configSha256 = sha256(configBytes);

function owned(matterId: string, texts = ['Éire e\u0301 😀', '', 'Repeated clause.']) {
  // Authored identity bytes only; this is not a parser or truthful original-PDF extraction test.
  const originalBytes = Buffer.from('owned synthetic original identity');
  const createdAt = '2026-11-05T06:00:00Z';
  const documentVersion: DocumentVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    matterId,
    contentSha256: sha256(originalBytes),
    mediaType: 'application/pdf',
    byteLength: originalBytes.length,
    createdAt,
  };
  const normalizedText = texts.join('\n');
  const extractionVersion: ExtractionVersion = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    normalizedText,
    textSha256: hash(normalizedText),
    textEncoding: 'utf-8',
    extractorId: configuration.extractorId,
    extractorVersion: configuration.extractorVersion,
    configurationSha256: configSha256,
    createdAt,
  };
  let startByte = 0;
  const pages: PdfPageMap['pages'] = texts.map((text, index) => {
    const endByte = startByte + Buffer.byteLength(text, 'utf8');
    const page = {
      page: index + 1,
      startByte,
      endByte,
      textSha256: hash(text),
      state: text.trim().length ? ('text-present' as const) : ('no-extractable-text' as const),
      warnings: [],
    };
    startByte = endByte + 1;
    return page;
  });
  const body: Omit<PdfPageMap, 'sha256'> = {
    schemaVersion: 1,
    id: randomUUID(),
    documentVersionId: documentVersion.id,
    documentContentSha256: documentVersion.contentSha256,
    extractionVersionId: extractionVersion.id,
    extractionTextSha256: extractionVersion.textSha256,
    extractorId: extractionVersion.extractorId,
    extractorVersion: extractionVersion.extractorVersion,
    configurationSha256: configSha256,
    representationProfile: 'pdf-exact-page-text-lf-v1',
    offsetUnit: 'utf8-byte',
    pageCount: pages.length,
    pages,
    createdAt,
  };
  return {
    documentVersion,
    extractionVersion,
    originalBytes,
    filename: 'owned-identity.pdf',
    warnings: [],
    map: { ...body, sha256: pdfPageMapDigest(body, sha256) },
  };
}
type Owned = ReturnType<typeof owned>;
function reseal(input: Owned) {
  input.map.sha256 = pdfPageMapDigest(input.map, sha256);
}
async function insertConfig(client: PoolClient) {
  await client.query(
    'INSERT INTO workbench.pdf_parser_configurations(sha256,canonical_bytes,metadata) VALUES($1,$2,$3::jsonb) ON CONFLICT DO NOTHING',
    [configSha256, configBytes, JSON.stringify(configuration)],
  );
}
async function insertMap(client: PoolClient, input: Owned, firmId: string) {
  await client.query(
    `
    INSERT INTO workbench.pdf_page_maps
    (id,document_version_id,extraction_version_id,matter_id,firm_id,configuration_sha256,map_sha256,canonical_bytes,metadata)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
    [
      input.map.id,
      input.documentVersion.id,
      input.extractionVersion.id,
      input.documentVersion.matterId,
      firmId,
      input.map.configurationSha256,
      input.map.sha256,
      Buffer.from(pdfPageMapBodyBytes(input.map)),
      JSON.stringify(input.map),
    ],
  );
}
const snapshotLegacySources = (pool: pg.Pool) =>
  Promise.all(
    ['document_versions', 'extraction_versions', 'document_access', 'outbox'].map(
      async (table) =>
        (
          await pool.query<{ body: unknown }>(
            `SELECT to_jsonb(record) AS body FROM workbench.${table} record ORDER BY to_jsonb(record)::text`,
          )
        ).rows,
    ),
  );

const databaseCode = (expected: string) => (error: unknown) =>
  error !== null && typeof error === 'object' && 'code' in error && error.code === expected;

test(
  'PDF sidecar migration preserves legacy rows and enforces atomic immutable exact-page storage',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the owned isolated PostgreSQL controller');
    const address = new URL(connectionString);
    const databaseName = 'legal_pdf_evidence_' + randomUUID().replaceAll('-', '');
    const roleName = 'legal_pdf_' + randomUUID().replaceAll('-', '');
    const admin = new pg.Pool({ connectionString });
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
    const auxiliaryPools: pg.Pool[] = [];
    const privateDirectory = await mkdtemp(join(tmpdir(), 'legal-pdf-schema23-'));
    let created = false,
      roleCreated = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query('CREATE DATABASE ' + databaseName);
      created = true;
      address.pathname = '/' + databaseName;
      owner = new pg.Pool({ connectionString: address.toString() });
      const legacy = await baselineArtifact(privateDirectory, 23);
      await legacy.migrate(owner);
      await legacy.prepareApplicationRole(owner);
      const operationalAddress = new URL(address);
      operationalAddress.username = 'legal_workbench_app';
      const operationalPool = new pg.Pool({
        connectionString: operationalAddress.toString(),
        max: 1,
      });
      auxiliaryPools.push(operationalPool);
      const oldTablePrivileges = await owner.query<{ table_name: string; acl: string | null }>(
        "SELECT relname AS table_name,relacl::text AS acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='workbench' AND c.relkind='r' ORDER BY relname",
      );

      assert.equal(
        (
          await owner.query<{ n: number }>(
            'SELECT max(version) AS n FROM workbench.schema_migrations',
          )
        ).rows[0]!.n,
        23,
      );
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Owned PDF identity tester',
      };
      const repository = new WorkbenchRepository(owner);
      await repository.bootstrapDevelopmentIdentity(principal);
      const matter = await repository.createMatter(principal.id, {
        id: randomUUID(),
        reference: randomUUID(),
        title: 'Owned PDF storage test',
        jurisdiction: 'ireland',
      });
      const historical = owned(matter.id);
      await repository.storeDocument(principal.id, matter.id, historical);
      const before = await snapshotLegacySources(owner);
      // Actual c63 schema23 created these rows. Only the current migration owner performs the upgrade.
      const schema24 = await baselineArtifact(privateDirectory, 24);
      await schema24.migrate(owner);
      assert.ok(schema24.inspectDatabasePreflight);
      const inspectSchema24 = schema24.inspectDatabasePreflight;
      assert.equal(
        (
          await owner.query<{ n: number }>(
            'SELECT max(version) AS n FROM workbench.schema_migrations',
          )
        ).rows[0]!.n,
        24,
      );
      assert.deepEqual(await snapshotLegacySources(owner), before);
      await t.test(
        'real operator upgrades the existing schema23 application role with only required PDF privileges',
        async () => {
          assert.equal((await inspectSchema24(operationalPool)).status, 'role-refused');
          await schema24.prepareApplicationRole(owner!);
          assert.equal((await inspectSchema24(operationalPool)).status, 'compatible');
          await schema24.prepareApplicationRole(owner!);
          assert.equal((await inspectSchema24(operationalPool)).status, 'compatible');
          const oldAfter = await owner!.query<{ table_name: string; acl: string | null }>(
            "SELECT relname AS table_name,relacl::text AS acl FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='workbench' AND c.relkind='r' AND relname NOT IN ('pdf_page_maps','pdf_parser_configurations') ORDER BY relname",
          );
          assert.deepEqual(oldAfter.rows, oldTablePrivileges.rows);
          for (const table of ['pdf_page_maps', 'pdf_parser_configurations']) {
            const privileges = await owner!.query<{
              readable: boolean;
              insertable: boolean;
              mutable: boolean;
              removable: boolean;
              truncatable: boolean;
            }>(
              `SELECT
            has_table_privilege('legal_workbench_app',$1,'SELECT') AS readable,
            has_table_privilege('legal_workbench_app',$1,'INSERT') AS insertable,
            has_table_privilege('legal_workbench_app',$1,'UPDATE') AS mutable,
            has_table_privilege('legal_workbench_app',$1,'DELETE') AS removable,
            has_table_privilege('legal_workbench_app',$1,'TRUNCATE') AS truncatable`,
              ['workbench.' + table],
            );
            assert.deepEqual(privileges.rows[0], {
              readable: true,
              insertable: true,
              mutable: false,
              removable: false,
              truncatable: false,
            });
          }
        },
      );

      assert.equal(
        (await owner.query<{ n: number }>('SELECT count(*)::int AS n FROM workbench.pdf_page_maps'))
          .rows[0]!.n,
        0,
      );

      const ownedPool = owner;
      const counts = async () =>
        (
          await ownedPool.query<{
            documents: number;
            extractions: number;
            grants: number;
            outbox: number;
            maps: number;
            configurations: number;
          }>(`
      SELECT (SELECT count(*)::int FROM workbench.document_versions) AS documents,
      (SELECT count(*)::int FROM workbench.extraction_versions) AS extractions,
      (SELECT count(*)::int FROM workbench.document_access) AS grants,
      (SELECT count(*)::int FROM workbench.outbox) AS outbox,
      (SELECT count(*)::int FROM workbench.pdf_page_maps) AS maps,
      (SELECT count(*)::int FROM workbench.pdf_parser_configurations) AS configurations`)
        ).rows[0];
      const store = (input: Owned, includeMap = true) =>
        transaction(ownedPool, async (client) => {
          await storeDocumentInTransaction(client, principal.id, matter.id, input);
          await insertConfig(client);
          if (includeMap) await insertMap(client, input, principal.firmId);
        });
      await t.test(
        'missing map fails deferred commit and rolls back original, extraction, grant, outbox and config',
        async () => {
          const snapshot = await counts();
          await assert.rejects(store(owned(matter.id), false), databaseCode('23514'));
          assert.deepEqual(await counts(), snapshot);
        },
      );
      const accepted = owned(matter.id);
      await t.test(
        'Unicode, blank physical page and canonical map/config bytes commit together',
        async () => {
          await store(accepted);
          const result = await ownedPool.query<{
            map_sha256: string;
            canonical_bytes: Buffer;
            metadata: unknown;
          }>(
            'SELECT map_sha256, canonical_bytes, metadata FROM workbench.pdf_page_maps WHERE id=$1',
            [accepted.map.id],
          );
          assert.equal(result.rows[0]!.map_sha256, accepted.map.sha256);
          assert.deepEqual(result.rows[0]!.metadata, accepted.map);
          assert.deepEqual(
            result.rows[0]!.canonical_bytes,
            Buffer.from(pdfPageMapBodyBytes(accepted.map)),
          );
          assert.equal(accepted.map.pages[1]!.startByte, accepted.map.pages[1]!.endByte);
        },
      );
      await t.test(
        'resealed identity, page hash, separator and UTF8-boundary forgeries are refused atomically',
        async () => {
          const mutations: ((input: Owned) => void)[] = [
            (input) => {
              input.map.documentContentSha256 = '0'.repeat(64);
            },
            (input) => {
              input.map.extractionTextSha256 = '0'.repeat(64);
            },
            (input) => {
              input.map.extractorVersion = 'different';
            },
            (input) => {
              input.map.pages[0]!.textSha256 = '0'.repeat(64);
            },
            (input) => {
              input.map.pages[1]!.startByte += 1;
            },
            (input) => {
              input.map.pages[0]!.endByte = 1;
              input.map.pages[0]!.textSha256 = sha256(
                Buffer.from(input.extractionVersion.normalizedText).subarray(0, 1),
              );
            },
          ];
          for (const mutate of mutations) {
            const input = owned(matter.id);
            mutate(input);
            reseal(input);
            const snapshot = await counts();
            await assert.rejects(store(input));
            assert.deepEqual(await counts(), snapshot);
          }
        },
      );
      await t.test('same extraction cannot gain a second page map', async () => {
        const duplicate = { ...accepted, map: { ...accepted.map, id: randomUUID() } };
        reseal(duplicate);
        await assert.rejects(
          transaction(ownedPool, (client) => insertMap(client, duplicate, principal.firmId)),
          RepositoryConflict,
        );
      });
      await t.test('canonical-body metadata and digest cannot disagree', async () => {
        await assert.rejects(
          ownedPool.query(
            'INSERT INTO workbench.pdf_parser_configurations(sha256,canonical_bytes,metadata) VALUES($1,$2,$3::jsonb)',
            ['0'.repeat(64), configBytes, JSON.stringify(configuration)],
          ),
          databaseCode('23514'),
        );
        const changed = { ...configuration, extractorVersion: 'different' };
        const changedBytes = Buffer.from(JSON.stringify(changed));
        await assert.rejects(
          ownedPool.query(
            'INSERT INTO workbench.pdf_parser_configurations(sha256,canonical_bytes,metadata) VALUES($1,$2,$3::jsonb)',
            [sha256(changedBytes), changedBytes, JSON.stringify(configuration)],
          ),
          databaseCode('23514'),
        );
      });
      await t.test(
        'immutability survives owner writes and constrained application grants',
        async () => {
          for (const table of ['pdf_page_maps', 'pdf_parser_configurations']) {
            const column = table === 'pdf_page_maps' ? 'map_sha256' : 'sha256';
            await assert.rejects(
              ownedPool.query('UPDATE workbench.' + table + ' SET ' + column + '=' + column),
              databaseCode('55000'),
            );
            await assert.rejects(
              ownedPool.query('DELETE FROM workbench.' + table),
              databaseCode('55000'),
            );
          }
          await admin.query(
            'CREATE ROLE ' +
              roleName +
              ' LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS',
          );
          roleCreated = true;
          await ownedPool.query(
            'GRANT USAGE ON SCHEMA workbench TO ' +
              roleName +
              '; GRANT SELECT, INSERT ON workbench.pdf_page_maps,workbench.pdf_parser_configurations TO ' +
              roleName,
          );
          const appAddress = new URL(address);
          appAddress.username = roleName;
          app = new pg.Pool({ connectionString: appAddress.toString() });
          for (const table of ['pdf_page_maps', 'pdf_parser_configurations']) {
            const column = table === 'pdf_page_maps' ? 'map_sha256' : 'sha256';
            await assert.rejects(
              app.query('UPDATE workbench.' + table + ' SET ' + column + '=' + column),
              databaseCode('42501'),
            );
            await assert.rejects(
              app.query('DELETE FROM workbench.' + table),
              databaseCode('42501'),
            );
            await assert.rejects(app.query('TRUNCATE workbench.' + table), databaseCode('42501'));
          }
        },
      );

      const appPool = operationalPool;
      const adapter = new PdfPageEvidenceRepository(appPool);
      // Full valid owned metadata, still no installed interpreter or truthful PDF extraction claim.
      const fullConfiguration = canonicalPdfParserConfiguration(
        syntheticPdfParserConfiguration('historical'),
        sha256,
      );
      const inputFor = (version = fullConfiguration) => {
        const input = owned(matter.id);
        input.extractionVersion.configurationSha256 = version.sha256;
        input.map.configurationSha256 = version.sha256;
        reseal(input);
        return { ...input, pageMap: input.map, configurationCanonicalJson: version.canonicalJson };
      };
      const adapterInput = inputFor();
      await t.test(
        'real adapter full configuration reads preserve exact source authority and unmapped history',
        async () => {
          const saved = await adapter.storeDocument(principal.id, matter.id, adapterInput);
          assert.equal(
            saved.pageEvidence.configurationCanonicalJson,
            fullConfiguration.canonicalJson,
          );
          const read = () =>
            adapter.get(
              principal.id,
              matter.id,
              adapterInput.documentVersion.id,
              adapterInput.extractionVersion.id,
            );
          assert.deepEqual(await read(), saved.pageEvidence);
          const foreignMatter = await repository.createMatter(principal.id, {
            id: randomUUID(),
            reference: randomUUID(),
            title: 'Owned second authorized matter',
            jurisdiction: 'ireland',
          });

          assert.ok(Object.isFrozen((await read())?.configuration.closure[0]));
          assert.equal(
            await adapter.get(
              principal.id,
              matter.id,
              historical.documentVersion.id,
              historical.extractionVersion.id,
            ),
            null,
          );
          assert.equal(
            await adapter.get(
              principal.id,
              foreignMatter.id,
              adapterInput.documentVersion.id,
              adapterInput.extractionVersion.id,
            ),
            null,
          );
          assert.equal(
            await adapter.get(
              principal.id,
              matter.id,
              adapterInput.documentVersion.id,
              accepted.extractionVersion.id,
            ),
            null,
          );
          const colleague = randomUUID();
          await ownedPool.query(
            'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
            [colleague, principal.firmId, 'Owned colleague'],
          );
          await ownedPool.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [matter.id, colleague, principal.firmId],
          );
          assert.equal(
            await adapter.get(
              colleague,
              matter.id,
              adapterInput.documentVersion.id,
              adapterInput.extractionVersion.id,
            ),
            null,
          );
          await ownedPool.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [adapterInput.documentVersion.id, principal.id],
          );
          assert.equal(await read(), null);
          await ownedPool.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [adapterInput.documentVersion.id, principal.id],
          );
          assert.ok(await read());
          await ownedPool.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [matter.id, principal.id],
          );
          assert.equal(await read(), null);
          await ownedPool.query(
            'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
            [matter.id, principal.id],
          );
          assert.ok(await read());
        },
      );

      const withOriginal = (raw: Uint8Array) => {
        const input: StorePdfDocumentInput = { ...inputFor(), originalBytes: raw };
        const expected = new Uint8Array(raw);
        const originalSha256 = sha256(expected);
        input.documentVersion.contentSha256 = originalSha256;
        input.documentVersion.byteLength = expected.byteLength;
        input.extractionVersion.documentContentSha256 = originalSha256;
        input.pageMap.documentContentSha256 = originalSha256;
        input.pageMap.sha256 = pdfPageMapDigest(input.pageMap, sha256);
        return { input, expected };
      };
      for (const kind of ['Uint8Array', 'Buffer', 'offset-view'] as const) {
        await t.test(
          'PDF storage owns intrinsic ' + kind + ' bytes without caller property reads',
          async () => {
            const raw =
              kind === 'Buffer'
                ? Buffer.alloc(16, 7)
                : kind === 'offset-view'
                  ? new Uint8Array(new ArrayBuffer(6 * 1024 * 1024), 17, 16).fill(7)
                  : new Uint8Array(16).fill(7);
            const { input, expected } = withOriginal(raw);
            let calls = 0;
            for (const key of [
              'length',
              'byteLength',
              'buffer',
              'byteOffset',
              'constructor',
              Symbol.iterator,
            ])
              Object.defineProperty(raw, key, {
                get() {
                  calls++;
                  throw new Error('Owned caller byte property executed');
                },
              });
            const stored = await adapter.storeDocument(principal.id, matter.id, input);
            assert.equal(calls, 0);
            assert.equal(stored.document.documentVersion.byteLength, expected.byteLength);
            assert.equal(stored.document.documentVersion.contentSha256, sha256(expected));
            assert.deepEqual(
              await repository.getOriginalBytes(principal.id, matter.id, input.documentVersion.id),
              new Uint8Array(expected),
            );
          },
        );
      }
      for (const size of [0, 5242881]) {
        await t.test(
          'PDF storage refuses intrinsic original size ' +
            size +
            ' before connection or caller length',
          async () => {
            const raw = new Uint8Array(size),
              { input } = withOriginal(raw);
            let calls = 0;
            Object.defineProperty(raw, 'length', {
              get() {
                calls++;
                return 16;
              },
            });
            const guardedAddress = new URL(address);
            guardedAddress.username = 'legal_workbench_app';
            const guardedPool = new pg.Pool({
              connectionString: guardedAddress.toString(),
              max: 1,
            });
            auxiliaryPools.push(guardedPool);
            let acquired = 0;
            guardedPool.on('acquire', () => {
              acquired++;
            });
            const before = await counts();
            await assert.rejects(
              new PdfPageEvidenceRepository(guardedPool).storeDocument(
                principal.id,
                matter.id,
                input,
              ),
              TypeError,
            );
            assert.equal(calls, 0);
            assert.equal(acquired, 0);
            assert.equal(guardedPool.totalCount, 0);
            assert.deepEqual(await counts(), before);
          },
        );
      }
      await t.test(
        'PDF storage accepts exact5MiB intrinsic originals and32 ordered unnormalized warnings',
        async () => {
          const { input, expected } = withOriginal(new Uint8Array(5242880).fill(13));
          const warningValues = Array.from({ length: 32 }, (_, i) =>
            i % 2 ? '' : '  Owned warning Éire e\u0301 🙂  ',
          );
          const stored = await adapter.storeDocument(principal.id, matter.id, {
            ...input,
            warnings: warningValues,
          });
          assert.equal(stored.document.documentVersion.byteLength, 5242880);
          assert.equal(stored.document.documentVersion.contentSha256, sha256(expected));
          assert.deepEqual(stored.document.warnings, warningValues);
        },
      );
      for (const kind of ['iterator', 'index-accessor', 'sparse', 'over-cap'] as const) {
        await t.test(
          'PDF storage refuses warning ' + kind + ' before connection without invoking caller code',
          async () => {
            const warningValues =
              kind === 'sparse'
                ? new Array<string>(1)
                : kind === 'over-cap'
                  ? Array<string>(33).fill('Owned warning')
                  : ['Owned warning'];
            let calls = 0;
            if (kind === 'iterator')
              Object.defineProperty(warningValues, Symbol.iterator, {
                value: function* () {
                  calls++;
                  yield 'Owned finite caller warning';
                },
              });
            if (kind === 'index-accessor')
              Object.defineProperty(warningValues, '0', {
                enumerable: true,
                get() {
                  calls++;
                  return 'Owned finite caller warning';
                },
              });
            const input: StorePdfDocumentInput = { ...inputFor(), warnings: warningValues };
            const guardedAddress = new URL(address);
            guardedAddress.username = 'legal_workbench_app';
            const guardedPool = new pg.Pool({
              connectionString: guardedAddress.toString(),
              max: 1,
            });
            auxiliaryPools.push(guardedPool);
            let acquired = 0;
            guardedPool.on('acquire', () => {
              acquired++;
            });
            const before = await counts();
            await assert.rejects(
              new PdfPageEvidenceRepository(guardedPool).storeDocument(
                principal.id,
                matter.id,
                input,
              ),
              TypeError,
            );
            assert.equal(calls, 0);
            assert.equal(acquired, 0);
            assert.equal(guardedPool.totalCount, 0);
            assert.deepEqual(await counts(), before);
          },
        );
      }
      await t.test(
        'held connection acquisition cannot change snapshotted original, mapping or configuration',
        async () => {
          const heldAddress = new URL(address);
          heldAddress.username = 'legal_workbench_app';
          const heldPool = new pg.Pool({ connectionString: heldAddress.toString(), max: 1 });
          auxiliaryPools.push(heldPool);
          const heldAdapter = new PdfPageEvidenceRepository(heldPool);
          const lease = await heldPool.connect();
          const input = inputFor();
          const expected = structuredClone(input);
          let pending: ReturnType<PdfPageEvidenceRepository['storeDocument']>;
          try {
            pending = heldAdapter.storeDocument(principal.id, matter.id, input);
            input.originalBytes.fill(0);
            input.documentVersion.contentSha256 = '0'.repeat(64);
            input.extractionVersion.normalizedText = 'changed after request';
            input.pageMap.pages[0]!.warnings.push('CALLER_CHANGED');
            input.pageMap.pages[0]!.endByte = 0;
            input.filename = 'changed-after-request.pdf';
            input.configurationCanonicalJson = '{}';
          } finally {
            lease.release();
          }
          const saved = await pending;
          assert.deepEqual(saved.pageEvidence.pageMap, expected.pageMap);
          assert.equal(
            saved.document.documentVersion.contentSha256,
            expected.documentVersion.contentSha256,
          );
          assert.equal(
            saved.document.extractionVersion.normalizedText,
            expected.extractionVersion.normalizedText,
          );
          assert.equal(saved.document.filename, expected.filename);
          assert.ok(
            await heldAdapter.get(
              principal.id,
              matter.id,
              expected.documentVersion.id,
              expected.extractionVersion.id,
            ),
          );
        },
      );
      await t.test(
        'abort after real adapter storage rolls back original, new configuration, map, grant and outbox',
        async () => {
          const synthetic = syntheticPdfParserConfiguration('historical');
          const alternate = canonicalPdfParserConfiguration(
            { ...synthetic, python: { ...synthetic.python, version: '3.13.6' } },
            sha256,
          );
          const input = inputFor(alternate);
          const snapshot = await counts();
          await assert.rejects(
            transaction(appPool, async (client) => {
              await storePdfDocumentInTransaction(client, principal.id, matter.id, input);
              const inside = await client.query<{ n: number }>(
                'SELECT count(*)::int AS n FROM workbench.pdf_page_maps WHERE id=$1',
                [input.pageMap.id],
              );
              assert.equal(inside.rows[0]!.n, 1);
              throw new Error('Owned rollback after PDF storage');
            }),
            /Owned rollback after PDF storage/,
          );
          assert.deepEqual(await counts(), snapshot);
        },
      );
      await t.test(
        'reader upgrade preserves historical bytes and refuses mixed version pairs',
        async () => {
          await migrate(ownedPool);
          await migrate(ownedPool);
          const historical = await adapter.get(
            principal.id,
            matter.id,
            adapterInput.documentVersion.id,
            adapterInput.extractionVersion.id,
          );
          assert.equal(historical?.configurationCanonicalJson, fullConfiguration.canonicalJson);
          const current = syntheticPdfParserConfiguration();
          const insert = (record: unknown) => {
            const bytes = Buffer.from(JSON.stringify(record));
            return ownedPool.query(
              'INSERT INTO workbench.pdf_parser_configurations(sha256,canonical_bytes,metadata) VALUES($1,$2,$3::jsonb)',
              [sha256(bytes), bytes, bytes.toString('utf8')],
            );
          };
          await insert(current);
          await assert.rejects(
            insert({ ...current, profileId: configuration.profileId }),
            databaseCode('23514'),
          );
          await assert.rejects(
            insert({ ...current, extractorVersion: configuration.extractorVersion }),
            databaseCode('23514'),
          );
          await assert.rejects(insert({ ...current, profileId: null }), databaseCode('23514'));
        },
      );
    } finally {
      try {
        await cleanupTestDatabase({
          admin,
          databaseName,
          created,
          pools: [owner, app, ...auxiliaryPools],
          afterDrop: async () => {
            if (roleCreated) await admin.query('DROP ROLE ' + roleName);
          },
        });
      } finally {
        await rm(privateDirectory, { recursive: true, force: true });
      }
    }
  },
);
