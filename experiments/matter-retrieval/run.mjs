/** Actual product search baseline, synthetic inputs, controller-owned disposable PostgreSQL only. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import pg from 'pg';
import { IdentityRepository } from '../../apps/server/dist/infrastructure/postgres/identity-repository.js';
import { WorkbenchRepository } from '../../apps/server/dist/infrastructure/postgres/repository.js';
import { SourceSearchRepository } from '../../apps/server/dist/infrastructure/postgres/source-search-repository.js';
import { migrate } from '../../apps/server/dist/infrastructure/postgres/migrate.js';
import {
  assertIsolatedTestAdmin,
  cleanupTestDatabase,
} from '../../apps/server/dist/test-support/postgres.js';
import { SOURCE_SEARCH_PROFILE } from '../../apps/server/dist/modules/source-search/index.js';
import { PROFILE, identity, sha256, validateCorpus, scoreCase, aggregate } from './evaluation.mjs';

const root = resolve(import.meta.dirname, '../..');
const corpus = validateCorpus(
  JSON.parse(await readFile(resolve(import.meta.dirname, 'corpus.json'), 'utf8')),
);
assert.equal(
  SOURCE_SEARCH_PROFILE,
  PROFILE.searchProfile,
  'Review the profile after a search change.',
);
// No default PG environment or arbitrary configured database is accepted.
const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
assert.ok(connectionString, 'Run through scripts/isolated-postgres.mjs.');
const admin = new pg.Pool({ connectionString });
const suffix = randomUUID().replaceAll('-', '');
const databaseName = `legal_retrieval_${suffix}`;
const role = `legal_retrieval_${suffix}`;
let owner,
  app,
  created = false,
  roleCreated = false;
const uuid = (value) => {
  const hex = sha256(value);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};
async function executedFiles(directory) {
  const files = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await executedFiles(path)));
    else if (entry.name.endsWith('.js'))
      files.push({ path: relative(root, path), sha256: sha256(await readFile(path)) });
  }
  return files;
}
try {
  await assertIsolatedTestAdmin(admin);
  await admin.query(`CREATE DATABASE ${databaseName}`);
  created = true;
  const address = new URL(connectionString);
  address.pathname = `/${databaseName}`;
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
  app = new pg.Pool({ connectionString: address.toString(), max: 2 });
  const identityStore = new IdentityRepository(owner);
  const workbench = new WorkbenchRepository(owner);
  const search = new SourceSearchRepository(app);
  const author = await identityStore.provisionPrincipal(
    {
      id: uuid('retrieval-author'),
      firmId: uuid('retrieval-firm'),
      displayName: 'Owned retrieval author',
      createFirm: true,
    },
    'Owned retrieval evaluation',
  );
  const reader = await identityStore.provisionPrincipal(
    {
      id: uuid('retrieval-reader'),
      firmId: author.firmId,
      displayName: 'Owned retrieval reader',
      createFirm: false,
    },
    'Owned retrieval evaluation',
  );
  const scopes = new Map();
  for (const item of corpus.cases) {
    const matter = await workbench.createMatter(author.id, {
      id: uuid(`matter:${item.id}`),
      reference: item.id,
      title: `Owned retrieval ${item.id}`,
      jurisdiction: 'ireland',
    });
    await owner.query(
      'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
      [matter.id, reader.id, author.firmId],
    );
    const sources = new Map();
    for (const source of item.sources) {
      const bytes = Buffer.from(source.text);
      const createdAt = '2026-11-03T00:00:00.000Z';
      const documentVersion = {
        schemaVersion: 1,
        id: uuid(`document:${item.id}:${source.id}`),
        matterId: matter.id,
        contentSha256: source.textSha256,
        mediaType: 'text/plain',
        byteLength: bytes.length,
        createdAt,
      };
      const extractionVersion = {
        schemaVersion: 1,
        id: uuid(`extraction:${item.id}:${source.id}`),
        documentVersionId: documentVersion.id,
        documentContentSha256: source.textSha256,
        normalizedText: source.text,
        textSha256: source.textSha256,
        textEncoding: 'utf-8',
        extractorId: 'owned-retrieval-fixture',
        extractorVersion: '1',
        configurationSha256: '0'.repeat(64),
        createdAt,
      };
      await workbench.storeDocument(author.id, matter.id, {
        documentVersion,
        extractionVersion,
        filename: source.filename,
        warnings: [],
        originalBytes: bytes,
      });
      if (source.allowed)
        await owner.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [documentVersion.id, matter.id, reader.id, author.firmId],
        );
      sources.set(documentVersion.id, { source, extractionVersion });
    }
    scopes.set(item.id, { matter, sources });
  }
  let rebuilt = 0;
  while (await search.rebuildNext()) assert.ok(++rebuilt <= 1000, 'Bounded projection work.');
  const results = [],
    measurements = [];
  for (const item of corpus.cases) {
    const { matter, sources } = scopes.get(item.id);
    const input = { query: item.query };
    const warm = await search.search(reader.id, matter.id, input);
    assert.ok(warm);
    assert.deepEqual(warm.coverage, {
      total: item.sources.filter((source) => source.allowed).length,
      ready: item.sources.filter((source) => source.allowed).length,
      pending: 0,
      failed: 0,
      capped: false,
    });
    const times = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      const response = await search.search(reader.id, matter.id, input);
      times.push(performance.now() - start);
      assert.deepEqual(
        { ...response, observedAt: null },
        { ...warm, observedAt: null },
        'Stable identities/order on repeated identical searches.',
      );
    }
    const hits = warm.items.map((hit) => {
      const binding = sources.get(hit.documentVersionId);
      assert.ok(binding?.source.allowed, 'No denied source can reach scoring.');
      assert.equal(hit.extractionVersionId, binding.extractionVersion.id);
      assert.equal(hit.documentContentSha256, binding.source.textSha256);
      assert.equal(hit.extractionTextSha256, binding.source.textSha256);
      return { ...hit, sourceId: binding.source.id };
    });
    results.push({
      ...scoreCase(item, hits),
      coverage: warm.coverage,
      searchHasMore: warm.next !== null,
    });
    measurements.push({ id: item.id, warmedSearchMs: times });
  }
  const engine = (
    await owner.query(
      "SELECT current_setting('server_version') AS version,datcollate AS collate,datctype AS ctype,datlocprovider AS locale_provider,pg_encoding_to_char(encoding) AS encoding FROM pg_database WHERE datname=current_database()",
    )
  ).rows[0];
  const files = [
    ...(await executedFiles(resolve(root, 'apps/server/dist'))),
    ...(await executedFiles(resolve(root, 'packages/contracts/dist'))),
  ];
  for (const name of ['run.mjs', 'evaluation.mjs'])
    files.push({
      path: `experiments/matter-retrieval/${name}`,
      sha256: sha256(await readFile(resolve(import.meta.dirname, name))),
    });
  const result = {
    schemaVersion: 1,
    corpusId: corpus.id,
    corpusSha256: identity(corpus),
    profile: PROFILE,
    profileSha256: identity(PROFILE),
    executedCodeSha256: identity(files),
    engine,
    counts: {
      cases: corpus.cases.length,
      sources: corpus.cases.reduce((sum, item) => sum + item.sources.length, 0),
      sourceBytes: corpus.cases.reduce(
        (sum, item) =>
          sum + item.sources.reduce((n, source) => n + Buffer.byteLength(source.text), 0),
        0,
      ),
    },
    partitions: Object.fromEntries(
      ['development', 'evaluation'].map((partition) => [
        partition,
        {
          corpusSha256: identity(corpus.cases.filter((item) => item.partition === partition)),
          ...aggregate(results.filter((item) => item.partition === partition)),
        },
      ]),
    ),
    cases: results,
    limitations: [
      'Owned synthetic development and public frozen evaluation fixtures; not blind, independently held out or representative legal quality.',
      'Actual product lexical search and passage planner. UUID/byte ordering is not relevance ranking. No query rewriting, embedding or reranker.',
      'Whole-passage prefix/context budgets are experiment-only; the production Assistant still takes explicitly selected complete sources.',
      'Targets measure exact-span containment, not answer correctness, citation support, legal interpretation or resistance to prompt injection.',
      'No-target search hits are diagnostic only; no match cannot establish absence from the matter.',
      'Tiny preindexed, warmed local workload; not end-user, cold-cache, scaled-corpus or production performance.',
    ],
  };
  console.log(
    JSON.stringify(
      {
        resultSha256: identity(result),
        result,
        observations: {
          node: process.version,
          platform: process.platform,
          architecture: process.arch,
          roundsPerCase: 5,
          warmupSearchesPerCase: 1,
          measurements,
        },
        executedFiles: files,
      },
      null,
      2,
    ),
  );
} finally {
  await cleanupTestDatabase({
    admin,
    databaseName,
    created,
    pools: [app, owner],
    afterDrop: async () => {
      if (roleCreated) await admin.query(`DROP ROLE ${role}`);
    },
  });
}
