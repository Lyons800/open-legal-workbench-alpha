# ADR 0004: Immutable document and evidence identity

Status: Accepted for the kernel; persistence and document engines remain separate decisions.

## Decision

Keep original document bytes, extracted text, and evidence spans as separately versioned records. A
document version binds a UUID and matter to a lowercase SHA-256 digest of original bytes. An
extraction binds its own UUID to that document UUID and digest, its immutable normalized text, text
digest, and extractor/configuration versions.

Source spans bind both UUIDs and both hashes. Their nonempty half-open ranges use **UTF-8 byte
offsets in the exact normalized text**, not JavaScript UTF-16 offsets, PDF coordinates, or offsets
in the original binary. Start/end must be code-point boundaries. Quote bytes and quote digest must
match exactly. A decomposed accent is not silently normalized into a composed accent. Unpaired
UTF-16 surrogates are rejected.

The kernel resolves only the versions supplied. It does not look up a latest version, migrate an
anchor, fuzzy-match a passage, or infer authorization. Re-extraction produces a new extraction
identity; old evidence remains bound to its original version. Returned validated records are frozen
copies so caller mutation cannot change an accepted result.

TypeBox definitions are the sole source of wire types, runtime JSON Schema validation and generated
JSON Schema files. Wire records reject unknown fields. UUID/date-time/hash shape checks are
structural; cross-record relationships and byte/hash checks belong in the evidence domain. The
SHA-256 function is injected, keeping Node crypto out of the kernel.

## Boundaries and consequences

- The acquisition/storage boundary must verify original bytes against the document digest and
  prevent reuse of an existing UUID for different content. This in-memory kernel cannot enforce
  database uniqueness or claim persisted immutability.
- A source span proves a quoted passage matches a particular extraction. It does not prove
  extraction fidelity, legal currentness, proposition support, or access permission.
- An editing anchor is a different contract. Editing engines must bind changes to an editable
  version and expected text and reject ambiguous/stale targets. Source byte offsets cannot be reused
  as OOXML mutation coordinates.
- Page/layout mappings and provider identity can be added through explicitly versioned contracts. Do
  not add undocumented extension fields to these records.
- No external corpus is bundled. Initial kernel fixtures are authored synthetic strings; they
  establish Unicode and version invariants, not UK or Irish legal competence.

## Verification

Tests cover smart quotes, accents, emoji, invalid/mid-byte ranges, malformed Unicode, incorrect
quotes/digests, wrong versions, re-extraction, unknown fields and frozen snapshots.
`contracts:generate` creates deterministic Draft 7 JSON Schema files; `contracts:check` fails on
missing, changed or unexpected schema files without writing them.
