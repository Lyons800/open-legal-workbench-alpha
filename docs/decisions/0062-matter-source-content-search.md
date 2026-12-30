# ADR 0062: Matter content search and exact evidence capture

Date: 3 November 2026. Status: accepted implementation; topic-head verification required. Builds on
the [matter knowledge plan](../plans/matter-knowledge.md) and the existing
[evidence boundary](0004-document-evidence-identity.md).

## Context and decision

A lawyer needs to find a passage across accessible matter files, inspect its original context and
save exact evidence. Add a `source-search` owner to the existing modular monolith. PostgreSQL is the
first adapter; no search service, model, embeddings or hosted dependency is required. Files gains an
explicit Search file content mode inside the existing list/reader workspace. Filename filtering,
evidence ownership and the Ace visual system retain their existing meanings.

Only original ready DOCX/TXT initial extraction versions in the selected matter enter the corpus.
Notes, answers, assessments, criteria, candidate artifacts and other matters remain outside it.
Human evidence-backed note attachments are a subsequent boundary, not part of this implementation.
PDF extraction remains an independent experiment.

## Query profile and bounded projection

Use profile `pg-simple-words-v1`: PostgreSQL `simple` tokenization, case folding and all surviving
words combined with AND within one planned passage. Do not enable stemming, phrase/operator syntax,
semantic ranking or substring highlighting. Search-only BOM translation to an ASCII space avoids a
BOM becoming part of a lexeme; canonical source text is never normalized again. Composed and
combining Unicode spellings remain distinct. These semantics follow the owned
[comparison](../../experiments/source-search/measure.mjs), not a claim of legal retrieval quality.

A query is at most 200 Unicode code points, 512 UTF-8 bytes and 16 parsed terms. Empty,
punctuation-only, NUL and ill-formed Unicode queries fail validation. Inspect at most the first 500
currently accessible ready originals, ordered by immutable document UUID. Disclose a cap only when
another accessible original exists. Return at most 20 canonical passages with a document/start-byte
keyset cursor. Order is deterministic, not relevance. Pages are live authorized reads, not a frozen
historical search session; changed corpus membership can change subsequent pages.

Index at most 5 MiB of canonical UTF-8 text per source. Plan at ASCII whitespace/BOM boundaries, at
most 4096 bytes per passage with at most 512 bytes of overlap. Preserve BOMs, combining marks,
repeated occurrences and exact half-open byte ranges. Refuse whitespace-free runs over 1024 bytes
rather than silently losing oversized PostgreSQL lexemes. Unsupported sources receive a failed index
state; they remain successfully extracted originals. Never truncate a document and call it fully
indexed.

Migration 19 adds disposable source projection manifests and passage rows with exact extraction
identities, original/text digests, profile, state and literal quote hashes. The extraction worker
backfills and indexes one source per tick. Plan and publish each source in one bounded transaction,
using a transaction advisory lock and a current identity recheck. There is no lease crossing an
external effect: rollback releases ownership and removes partial publication. Concurrent workers
skip locked sources. A missing/stale projection can be rebuilt; a failed supported-profile source
remains explicit until operator reset or a future profile change. Index refresh failure cannot
rewrite a committed ingestion result. API/worker startup never applies migrations implicitly.

## Authority and exact evidence

Authorize matter and current source grants before coverage, matching or pagination. Hold source
permission locks through one repeatable-read query transaction; lock/statement timeouts fail closed.
No global ranking statistics, inaccessible filenames or inaccessible failure counts enter responses.
Coverage reports ready/pending/failed **index** states among the bounded accessible extraction set;
it does not count unfinished upload jobs. The selected canonical extraction independently validates
candidate identities, complete text digest, byte range, literal quotation and quotation digest
before any hit leaves the server. Corrupt candidates return unavailable instead of a plausible
passage.

An unsaved hit is not evidence and is never an authorization token. Opening it uses the existing
authorized immutable source endpoint; the browser independently checks document/extraction identity,
complete text digest and UTF-8 quote range. Saving calls the ordinary evidence owner, which locks
current authority and resolves exact initial-extraction bytes at commit. Repeated quotations do not
fuzzy-retarget. The Files form asks for a word or number; the API checks its parsed term budget.
Ordinary evidence POST keeps its existing server semantics. Browser save recovery recognizes an
exact authorized existing span and retains ambiguous attempts in a private matter-scoped map. Only
positive current read confirmation clears an unknown outcome. A full tab reload does not retain that
map; no durable command receipt or exactly-once guarantee is introduced. No inherited
derived-assessment or assistant evidence restriction is weakened.

POST `/api/matters/:matterId/source-search` is a read with a bounded 4096-byte JSON body, trusted
origin, authenticated session and `no-store` response. Reject URL query parameters. Query text stays
out of URLs, routine logs and analytics. Four additive named v1 wire schemas define input, cursor,
hit and response. Existing schemas and migrations 1–18 retain their exact bytes and meanings.

## Browser and recovery

Keep query/results scoped to the signed-in matter. Fence query, page and selected-source reads;
evict bodies and result metadata on authority change, hidden-pane transitions and revalidation.
Stale responses cannot restore old selections. Show query validation, partial coverage, no matches,
transport failure and unavailable exact versions separately. Desktop uses the existing list/reader;
phone uses Back to results with restored focus and scroll. Extraction warnings stay inspectable.

Treat search rows as rebuildable and saved evidence as immutable authoritative data. Preserve the
original historical upgrade proofs, pin genuine schema-18 source
`318f2b8d4e1efc2c9183505c085ec6b1feb7942c`, and add populated 18→19 rollback, upgrade, restart and
fresh restore. Exercise shipped native/container/Compose owners, including search and exact
evidence, without relabelling a historical runtime or using production data.

## Alternatives and verification

Literal phrase search is simple but misses case differences and whitespace-separated legal terms. An
embedding service introduces an additional retrieval/evaluation and data-processing boundary; it is
not needed to establish exact manual evidence capture. Global snippets or index offsets cannot
replace the source owner's byte coordinates. PostgreSQL query helpers and lexeme limits are recorded
in the [official controls](https://www.postgresql.org/docs/17/textsearch-controls.html) and
[limitations](https://www.postgresql.org/docs/17/textsearch-limitations.html).

Require domain/contracts, restricted-role PostgreSQL, real HTTP and built/Vite/forwarded browser
proofs; cover Unicode/BOMs, repeated text, cap/pagination, revoked/foreign authority, corrupt/stale
projections, concurrent rebuild, interrupted publication, late responses and ordinary evidence
reopen. Inspect desktop/tablet/phone renders and obtain independent actual-diff and rendered
reviews. Synthetic retrieval/runtime measurements are not production latency, qualified legal
usefulness, PDF fidelity, native Word acceptance or independent firm acceptance.
