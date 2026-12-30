# ADR 0072: Immutable PDF extraction configuration and page-map storage

Date: 5 November 2026. Status: **schema-24 activation in progress; no PDF admission**. Baseline:
local frontier integration `9a0a7fa764466ee44aa332b1eff3a3c75be75aae`, merged product schema 23.
Migration 24 is reserved for this coupled continuation.

## Boundary

ADR 0070's complete PDF workflow remains the objective. This increment prepares durable evidence
storage. It does not enable upload, execute a parser, expose a PDF-capable route, add a viewer or
change an existing closed wire schema. Its synthetic database records establish persistence
invariants, not extraction truth, visual fidelity or legal quality.

An extraction's configuration digest must identify an inspectable immutable record. The closed
`pdf-parser-runtime-configuration` v1 record binds the exact supported parser, structural policy,
representation and resource bounds plus the complete declared executable, standard-library,
native-library, package, worker, bootstrap, profile, seccomp and notice closure. Portable logical
paths, file bytes/hashes/modes and supported Python version/ABI participate. Host paths, timestamps,
Git status, deployment prose and this record's own digest do not. Native and container closures may
produce different identities. Constructing a consistent record does not prove that its inventory
exists: the runtime owner must verify and confine the complete physical closure before capability is
available.

The evidence owner validates the closed configuration and emits canonical compact UTF-8 JSON and its
digest. Parsing persisted bytes requires fatal UTF-8, exact canonical re-encoding and the expected
digest. Closure paths are sorted independently of input order and duplicates are refused. Callers
receive deeply frozen copies and an immutable JSON string.

## Persistence and authority

Add `pdf_parser_configurations`, content-addressed by the full configuration digest, and
`pdf_page_maps`, with one map per genuine extraction. Map foreign keys bind the exact original,
extraction, matter, firm and configuration. Keep DocumentVersion, ExtractionVersion and SourceSpan
v1 unchanged. The map's existing canonical body field order and digest identity remain unchanged;
the evidence owner exposes those body bytes rather than duplicating serialization in SQL adapters.

The internal storage adapter snapshots original bytes, version metadata, nested pages and warnings
before its first await. It validates the complete configuration, canonical map, exact extraction
identity and adopted 128-page/2-MiB text bounds before storage. The existing document owner rechecks
current actor/matter authority and validates original bytes; document, extraction, creator grant,
outbox, configuration and map share the caller's transaction. Future ingestion must additionally
commit its fenced run/job/receipt in that transaction. Receipt replay must use the retained map
identity/time, never generate a new map digest from a fresh clock.

SQL enforces immutable rows, canonical-body/metadata/digest agreement, unique extraction mapping,
genuine cross-record identity, exact page hashes and UTF-8 boundaries, complete final coverage and
single-LF separators. These are independent backstops; application validators still own the complete
closed semantic profile. The constrained application role receives SELECT/INSERT only on the two new
tables. UPDATE, DELETE and TRUNCATE are not granted; immutable triggers also reject ordinary owner
UPDATE/DELETE.

A deferred constraint on **new extraction inserts** requires a corresponding PDF map before commit.
Existing pre-migration PDF rows remain byte-identical and unmapped. The migration never invents an
extraction/map or silently backfills them. No new route admits a PDF until the closed v2 consumer,
capability and legacy-compatibility gates in ADR 0070 are delivered together.

An exact page-map read locks authoritative current source access before reading any private
metadata. It reconstructs and validates both canonical records against the genuine stored
original/extraction before returning frozen values. Missing mappings remain explicit absence for the
future profile-aware caller. A derived note/review/conversation operation must additionally
authorize its own complete source union; this low-level original reader grants no derived-work
access or client processing permission.

## Activation and acceptance

Migration registration, least-privilege preflight, package/ledger checks and the genuine schema
23-to-24 native/container upgrade and populated restore acceptance must be coupled before handoff.
Keep every historical migration/checkpoint byte intact; do not relabel a schema-15 baseline or claim
a direct upgrade across unaccepted transitions. Stop every API/worker for an explicit upgrade;
mixed-version operation is not supported.

Required behavioral evidence includes all-or-nothing original/map/config/grant/outbox rollback,
wrong original/extraction/config hashes, resealed wrong page boundaries and UTF-8 splits, immutable
SQL roles, unauthorized/revoked and cross-matter reads, caller mutation while connection acquisition
is held, exact completed receipt replay and stale-fence denial when ingestion is connected. Repeat
these checks against the assembled runtime and populated fresh restore. Pure mapping, database
identity and parser confinement remain distinct from truthful extraction, visual-page fidelity and
qualified legal acceptance.

Current status: schema-24 registration and package/recovery changes are in progress on an isolated
development branch. Product PDF admission remains disabled; the running preview remains schema23. No
PDF upload, deployment or release readiness is claimed.
