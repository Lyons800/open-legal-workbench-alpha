# ADR 0008: PostgreSQL workspace persistence

Status: implemented for the first local inspection flow; enterprise authentication, source sync and
durable workers remain separate gates.

## Decision

Use one PostgreSQL schema, `workbench`, behind a repository (PostgreSQL 16 minimum, tested locally
on 17). Run migrations explicitly with a dedicated operator credential. Record migration hashes and
reject a database whose applied history differs from the server. Development identity bootstrap is a
separate explicit command and refuses a workspace containing a firm. Server startup does not seed or
migrate implicitly.

The initial adapter stores original bytes in PostgreSQL `bytea`, with a **5 MiB maximum per
original**. This is an interim bounded storage choice. The planned local/S3 blob adapter is not
implemented. The repository/application boundary must remain independent of raw PostgreSQL clients
when that adapter is added. Extraction runs before storage, outside a transaction; a
`document.stored` outbox event records the successful atomic insertion of the original, extraction
and initial source grant. It is not an extraction queue or a running worker.

## Authority and immutability

Every matter read checks an active firm, principal and matter membership. Every document metadata,
extraction, original-byte and evidence read additionally requires an active explicit document grant.
Only the creator receives the initial document grant. Matter membership does not confer access to
all sources. Unavailable reads return the same null/empty result as missing records. Writes lock the
authorizing rows until commit, so concurrent revocation has a defined transaction ordering.

Local database grants are authoritative for this slice. They do not implement upstream connector
permission freshness, ethical-wall synchronization, derived-artifact source lineage or production
authentication. The application must establish a trusted principal; a caller-supplied identity is
not authentication. Revocation hides subsequent repository disclosures and prevents writes without
deleting retained originals or work product.

Original bytes, extraction versions and evidence spans have separate UUIDs, database uniqueness and
immutable update/delete triggers. The adapter validates wire schemas, exact identity relationships,
length and SHA-256 before insertion; SQL checks original-byte length/hash again. Evidence is
resolved against the stored document and extraction before commit. Reusing an identity conflicts.
The schema permits multiple immutable extractions per original. Each document pins its initial
extraction through an immutable deferred foreign key, so ordinary detail/list reads are
deterministic. Evidence insertion resolves its exact stored extraction UUID, including a later
extraction, and retains that binding. The current UI creates only the initial extraction. A future
re-extraction API and evidence resolver must select the span's exact extraction rather than reuse
the initial view or look up a latest version.

## Execution and privileges

The internal execution adapter loads authoritative state under a row lock, uses the tested execution
kernel with the database clock, updates by expected revision, and commits completion plus its outbox
event in one transaction. Exact duplicate completion is a receipt lookup, with no second event. A
new lease increments the fence even for the same worker. Current subject/matter access is checked
again, but complete source lineage, approval and processor policy still belong to the application.
The completion record refers to an artifact ID; artifact storage and an actual durable worker are
not implemented. Local receipts do not establish exactly-once external effects.

Integration tests use a separate nonowner application role with only the required SQL privileges; it
cannot mutate identities/ACLs, update/delete immutable versions or create tables. These are
application authorization tests, **not row-level security**: application-role SELECT is not tenant
filtered at SQL level, and direct SQL credentials are trusted. A deployment must provision a
distinct migrator and application role. Production grants, RLS defense in depth and hardened role
provisioning remain acceptance gates. PostgreSQL's
[RLS documentation](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) explains why
owner/superuser tests would not demonstrate that defense.

Because PostgreSQL row locks require UPDATE privilege, fixed-purpose SECURITY DEFINER helpers
perform the authorization-row locks. Their search path is fixed, all relations are schema qualified,
public execution is revoked, and they only return an authorized firm ID. The application role
receives execution on those helpers, rather than UPDATE on authorization records. They do not
authenticate an actor or protect against an attacker holding direct application SQL credentials.

## Verification

`scripts/isolated-postgres.mjs` creates a private temporary PostgreSQL cluster, listens on loopback
and a private Unix socket, injects only its URL into the child test command, then stops and removes
the cluster in `finally`. Trust authentication is confined to that fresh test cluster. Tests create
their own database inside it and cover fresh migration/bootstrap, nonowner privileges, cross-firm
and cross-matter isolation, source/actor/membership revocation, exact Unicode evidence, hash/UUID
rejection, rollback, concurrent claims, expired-lease fencing and atomic completion/outbox retries.
They do not touch an existing database or prove restore/upgrade readiness.

## Subsequent worker composition

[ADR 0011](0011-ingestion-worker.md) implements the durable extraction worker on these persistence
boundaries, including real process-kill/reclaim tests. The separate blob adapter, restore and
installation gates above remain open.
