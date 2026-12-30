/** Authored synthetic retrieval/workload corpus. Run only with scripts/isolated-postgres.mjs.
 * Measures mechanics, not legal quality or production latency. No external source material. */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import pg from 'pg';
// Refuse absent/non-controller configuration before attempting any connection.
const address = new URL(process.env.LEGAL_TEST_DATABASE_URL ?? '');
assert.ok(
  ['postgres:', 'postgresql:'].includes(address.protocol) &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) &&
    address.pathname === '/postgres',
);
assert.match(
  process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY ?? '',
  /^\/tmp\/legal-workbench-pg-[A-Za-z0-9]+\/data$/,
);
const p = new pg.Pool({ connectionString: address.toString() });
const c = await p.connect();
const corpus = [
  ['termination', 'The Termination clause requires notice.'],
  ['phrase', 'The notice period is thirty days.'],
  ['repeated', 'notice period. A second notice period.'],
  ['accent', 'Café and Café are distinct Unicode forms.'],
  ['emoji', '🙂 notice is allowed.'],
  ['punctuation', 'The section 3.1 and non-compete conditions apply.'],
  ['bom', '\uFEFFNotice\tperiod shall apply.'],
  ['separated', 'Notice is given. A separate period applies.'],
];
const expectedLexical = [
  ['termination'],
  ['phrase', 'repeated', 'bom', 'separated'],
  ['termination', 'phrase', 'repeated', 'emoji', 'bom', 'separated'],
  ['accent'],
  ['emoji'],
  ['punctuation'],
  ['punctuation'],
  ['termination', 'phrase', 'repeated', 'emoji', 'bom', 'separated'],
];
const queries = [
  'termination',
  'notice period',
  'notice',
  'Café',
  '🙂',
  '3.1',
  'non-compete',
  'Notice',
];
try {
  assert.equal(
    (await c.query("SELECT current_setting('data_directory') AS directory")).rows[0].directory,
    process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY,
  );
  await c.query(
    "CREATE TEMP TABLE owned_search_measure(id integer,name text,body text,terms tsvector GENERATED ALWAYS AS(to_tsvector('simple',translate(body,chr(65279),' '))) STORED)",
  );
  const began = performance.now();
  await c.query(
    'INSERT INTO owned_search_measure SELECT n*8+v.i,v.name,v.body FROM generate_series(0,249) n CROSS JOIN unnest($1::int[],$2::text[],$3::text[]) v(i,name,body)',
    [corpus.map((_, i) => i), corpus.map((x) => x[0]), corpus.map((x) => x[1])],
  );
  await c.query('CREATE INDEX owned_search_measure_terms ON owned_search_measure USING gin(terms)');
  const indexMs = performance.now() - began;
  await c.query('ANALYZE owned_search_measure');
  const size = (
    await c.query(
      "SELECT pg_relation_size('owned_search_measure') heap_bytes,pg_relation_size('owned_search_measure_terms') index_bytes",
    )
  ).rows[0];
  const times = [];
  for (let round = 0; round < 25; round++)
    for (const q of queries) {
      const start = performance.now();
      await c.query(
        "SELECT id FROM owned_search_measure WHERE terms @@ plainto_tsquery('simple',translate($1,chr(65279),' ')) ORDER BY id LIMIT 21",
        [q],
      );
      times.push(performance.now() - start);
    }
  times.sort((a, b) => a - b);
  const labels = [];
  for (const [index, q] of queries.entries()) {
    const rows = (
      await c.query(
        "SELECT name,strpos(body,$1)>0 literal, terms @@ plainto_tsquery('simple',translate($1,chr(65279),' ')) lexical FROM owned_search_measure WHERE id<8 ORDER BY id",
        [q],
      )
    ).rows;
    assert.deepEqual(
      rows.filter((r) => r.lexical).map((r) => r.name),
      expectedLexical[index],
    );
    labels.push({
      query: q,
      literal: rows.filter((r) => r.literal).map((r) => r.name),
      lexical: rows.filter((r) => r.lexical).map((r) => r.name),
    });
  }
  console.log(
    JSON.stringify(
      {
        postgres: (await c.query('SHOW server_version')).rows[0].server_version,
        rows: 2000,
        sourceBytes: corpus.reduce((n, x) => n + Buffer.byteLength(x[1]), 0) * 250,
        indexBuildIncludingInsertMs: indexMs,
        ...size,
        queries: times.length,
        warmP50Ms: times[Math.floor(times.length * 0.5)],
        warmP95Ms: times[Math.floor(times.length * 0.95)],
        labels,
        labelledFirstEightPassageRecallAt20: {
          targetMatches: expectedLexical.reduce((n, x) => n + x.length, 0),
          lexicalRetrieved: labels.reduce((n, x) => n + x.lexical.length, 0),
          literalRetrieved: labels.reduce(
            (n, x) => n + x.literal.filter((name) => x.lexical.includes(name)).length,
            0,
          ),
          note: 'All-words retrieval labels on eight authored sources; no held-out or legal-quality claim.',
        },
      },
      null,
      2,
    ),
  );
} finally {
  c.release();
  await p.end();
}
