# Owned keyword-search comparison

`measure.mjs` compares case-sensitive literal matching with the selected PostgreSQL `simple`
all-words profile on eight authored source passages. It separately repeats those passages 250 times
to measure a small GIN workload. No legal corpus, external service or model is involved.

Run from the repository root with Node 24 and the existing disposable-cluster controller:

```sh
node scripts/isolated-postgres.mjs -- node experiments/source-search/measure.mjs
```

The script refuses a non-controller-owned cluster. It prints server version, exact corpus byte
count, index/table sizes, local insert/index timing, 200 warmed query timings and explicit source
labels. Labels describe this experiment's chosen all-words semantics. They are development inputs,
not held-out relevance judgments, representative legal retrieval quality or production latency.

The observed lexical configuration retrieves 21 of 21 authored source/query labels, compared with 12
literal matches under the same all-words targets. Case folding and tab/BOM-separated or separated
words explain the difference. Composed and decomposed accents remain distinct. The separate
2,000-passage workload produced a 40 KiB GIN index on PostgreSQL 17.11; latency is machine- and
cache-dependent and is printed rather than used as an acceptance threshold.

Canonical text is not rewritten. BOM translation is search-only, and PostgreSQL lexeme positions
never become evidence anchors. Product tests independently resolve complete extraction hashes and
half-open UTF-8 ranges before returning a passage. See
[ADR 0062](../../docs/decisions/0062-matter-source-content-search.md) for query, source, passage,
coverage, authority and recovery bounds.
