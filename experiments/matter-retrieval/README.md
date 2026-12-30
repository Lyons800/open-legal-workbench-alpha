# Owned passage-retrieval evaluation

This offline experiment measures the **existing product PostgreSQL search adapter**, not an
alternative toy search function or a new Assistant capability. It imports the compiled
`SourceSearchRepository`, stores immutable synthetic originals/extractions through
`WorkbenchRepository`, rebuilds with the actual product passage planner and searches as a separate,
explicitly restricted principal using a constrained database role.

Run from the repository root with the documented development prerequisites:

```sh
pnpm retrieval:evaluate
```

The command builds this checkout and owns a fresh disposable PostgreSQL cluster. It refuses absent
or non-controller administration configuration and independently verifies the server's actual data
directory before creating its uniquely named database/role. Cleanup drains and removes only those
owned resources. It does not use development databases, provider credentials, uploaded files or any
external service. There are no new dependencies, migrations, runtime flags or wire contracts.

To retain the JSON report privately, build first and redirect the experiment itself:

```sh
pnpm build:server
mkdir -p .artifacts/matter-retrieval
node scripts/isolated-postgres.mjs -- node experiments/matter-retrieval/run.mjs \
  > .artifacts/matter-retrieval/report.json
```

`pnpm check` includes eight scoring/corpus invariant tests through
`scripts/retrieval-evaluation.test.mjs`. The real PostgreSQL baseline is a separate explicit
command. The archived `Workbench` job in `docs/historical-workflows/checks.yml` also runs it after
integration tests, in a new controller-owned cluster, and retains the synthetic JSON report for
seven days. These PostgreSQL consumers run sequentially. CI asserts mechanics and successful
execution without a recall/latency quality threshold; a scoring-unit-test pass alone does not
establish a measured retrieval result.

## Corpus and partition discipline

`corpus.json` contains twelve original synthetic cases: six development and six separately frozen
**evaluation** cases. It includes conflicting versions, repeated occurrences, Unicode combining
marks/emoji/BOM/tabs, denied sources, irrelevant keyword matches, missing evidence, natural
questions, synonyms, hostile commentary and pressure on the passage budget. These texts are authored
for this repository; they are not real contracts or external legal material. Their
original/extraction bytes are deliberately identical plaintext. This does not evaluate DOCX/PDF
extraction.

Relevant targets were authored and persisted with exact half-open UTF-8 ranges, literal quotations
and digests before the first baseline execution. They are not inferred from search results, query
word overlap or passage planner cuts. Conflicting source versions can both be relevant; repeated
identical text at another offset is a distinct target. A target counts once only when one returned
passage from that exact source completely contains it. Crossing two passage boundaries does not
count as a hit. Overlapping passages cannot inflate target recall.

Use development cases for iteration. All evaluation material is committed and visible to developers,
so it is **not a blind or independently held-out benchmark**. Separately reporting its unchanged
partition is useful engineering discipline, not independent generalization evidence. If its results
influence tuning, disclose that contamination and introduce a new frozen evaluation version rather
than continuing to describe it as untouched. Additional private/independent representative cases and
qualified legal review remain later gates.

## Search and context budgets

The baseline runs the product `pg-simple-words-v1` profile unchanged: `simple` PostgreSQL all-words
matching, a first search page of at most twenty hits, and document UUID then byte-position ordering.
That is **not relevance ranking**. Stable fixture UUIDs are derived from case/source identities;
random database/role names do not determine retrieval order. Search requests remain within the
product's existing sixteen-searchable-term limit. No query rewriting, embedding, reranking or query
expansion takes place.

The experiment then takes an ordered prefix of **at most four whole passages and 8,192 UTF-8
bytes**. It stops before the first passage that would exceed either bound. It does not trim quotes,
skip a large hit to find a convenient later target, deduplicate overlapping bytes or use relevance
labels for selection. Overlap is charged again because those bytes would occupy context twice. The
product planner's 4,096-byte passage/512-byte overlap rules remain unchanged. This prefix is an
offline comparison policy, not production model context selection.

The report separates recall at the first-page search budget from recall after the context budget,
including each missed target and stopping reason. Partition-level micro recall divides covered
relevant spans by all relevant spans in that partition. A no-target case has `null` recall, rather
than a fabricated perfect score. Its returned-hit indicator exposes keyword distractors but is not
an answerability classifier or a claim that a legal obligation is absent.

## Reproducibility and interpretation

The report binds canonical corpus and partition digests, the complete budget/order profile, actual
executed compiled server/contracts JavaScript, experiment implementation and PostgreSQL
version/collation/encoding. `resultSha256` covers that deterministic result, including exact ordered
hit/range/digest identities, coverage and misses. It deliberately excludes observations such as
wall-clock query durations and Node/platform identity. The executed-file inventory is retained for
inspection. Editing the corpus, profile, executed code or result changes its identity.

Each query has one warm-up and five measured searches, with stable results asserted except for the
product's observation timestamp. Durations include authorized repository reads and canonical passage
verification. These twelve tiny preindexed scopes are not a scale benchmark, a cold-cache
measurement, browser responsiveness or production latency. No p95 release promise is derived from
five samples. Compare retrieval approaches at the same frozen context and source budgets before
adding performance targets or external services.

Byte-valid quotations and recall do not establish citation support for generated claims, answer
correctness, legal usefulness, prompt-injection resistance or safe autonomous behavior. No model is
called. Existing ADR 0061 full-source Assistant behavior, processing permissions, worker execution
and note origins remain unchanged. [ADR 0064](../../docs/decisions/0064-retrieval-evaluation.md)
records this boundary and the contract gates for later retrieved questions.
