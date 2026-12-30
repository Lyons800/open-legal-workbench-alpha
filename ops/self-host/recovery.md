# Recovery and explicit upgrade verification

This is an internal synthetic release rehearsal, not a supported firm backup service. It does not
accept an operator database URL, overwrite a database, start external processing or establish a
production recovery objective. Read the release assembly guide before running the artifact proof.

## Reproduce the proof

Build the server and assemble the current release using the repository's release-assembly command.
Then supply that exact assembled directory and a new absolute report filename:

```sh
node scripts/self-host-recovery.mjs \
  --bundle /absolute/private/release \
  --report /absolute/private/recovery-report.json
```

The command invokes the existing isolated PostgreSQL controller. It creates a fresh private cluster
and generated databases; it never discovers or reuses development, firm or another suite's database.
PostgreSQL 16 or 17 server, `pg_dump` and `pg_restore` tools from the same installed toolchain are
required. The existing controller's binary resolver selects the toolchain; the harness verifies its
major matches the SQL server and both client tools report the same complete version. Set
`LEGAL_POSTGRES_BIN` explicitly to select an installed toolchain. No package is installed. The
controlled application role is recreated explicitly when absent, and ownership and grants are
checked independently of data. No role passwords are dumped or copied. This same-cluster rehearsal
does not prove cross-cluster secret rotation or recovery of an external identity provider.

The report filename must not exist. The report contains counts, digests, tool/build/schema
identities and measured durations; source text, filenames, authentication tokens and receipt bodies
remain in private synthetic state. Temporary archives and historical migration code are deleted
after owned database cleanup. A reported pass requires every assertion to succeed; a failed proof
must not be treated as release acceptance. Keep reports and archives outside Git.

## What is verified

The populated current-schema fixture includes a real repository-owned DOCX and extraction, exact
evidence, source-bound proposals, review decisions, task operation receipts, manual criteria/table
answers and a locked reviewed cell, OIDC session records, inactive principals and revoked source
grants, queued/cancelled/expired-lease ingestion, model invocation journals and an unvalidated
synthetic response receipt. No model transport or provider call is made. The simulated unknown
external outcome stays unknown; recovery must not reinterpret it as permission to send again.

The populated current fixture and the retained historical fixtures also populate fidelity review
history, a ready unapproved candidate, its frozen comparison and attributed observation, and a
validated assessment with exact citations and a saved human-authored promotion receipt. The proof
requires nonzero rows in each relevant history/publication table, then resolves these records
through their repositories after restore and upgrade. Candidate final DOCX bytes are constructed by
the existing owned fixture helper and independently extracted for the comparison; the candidate
validator receipt is explicitly synthetic. No editing engine is exercised and no document fidelity
or Word compatibility claim follows. The assessment response envelope and fidelity/reviewer
attestations are authored test fixtures. Validation exercises the actual receipt decoder, evidence
publication and promotion boundaries, not a model, qualified reviewer or legal-quality evaluation.

The current fixture additionally records an explicit publisher grant, two firm criteria versions,
two independent matter adoptions, a local table pinned to the first adoption, and withdrawal of the
first published version. Restore must preserve both publication and local origins exactly; new
adoption of the withdrawn version remains refused. These are original synthetic questions, not
professionally validated playbooks or verified rights.

A complete custom-format `pg_dump` archive retains schema, data, object ownership and ACLs. A fresh
`template0` target is checked for existing application/public objects before
`pg_restore --single-transaction --exit-on-error`. Complete row fingerprints and separate privilege
fingerprints must match before behavior checks change session idle expiry or recover an expired
lease. The application must still resolve exact original/evidence identities, reject revoked access,
retain decisions and return the original task receipt on replay. A recovered ingestion claim
advances the fence and rejects the old worker handle.

The negative proof rejects a substituted/truncated archive digest, an unreadable truncated archive
even with its own matching digest, and a nonempty target without deleting its existing schema. It
also checks readiness refuses unsafe source mutation grants and a changed migration hash.

The schema-transition baseline is exact unpublished source commit
`4ded49068225cd2ead0d440fc75a9acb59ba5608` at schema 12. The committed baseline manifest binds
historical migration/operator source hashes. The harness reads those Git objects, checks all twelve
migration sources are unchanged, and compiles and executes the original historical migrator and role
setup with the existing pinned TypeScript compiler. It does not recreate migration behavior in a
second implementation or pretend this baseline was a supported release. A shallow checkout must
fetch that exact history before this proof can run.

That historical role setup predates preflight's migration-ledger read grant. The fixture first
verifies current preflight reports `unavailable` when ledger access is missing; it cannot establish
schema compatibility through a permission error. An explicit fixture-operator step then grants
`SELECT` on `workbench.schema_migrations` before the recovery point is frozen. Current preflight can
consequently inspect the complete historical ledger and report `schema-incompatible` for schema 12.
This documented grant is compatibility setup for the synthetic rehearsal, not a hidden startup
migration or a change to historical migration SQL.

An owned database event trigger deliberately fails migration 13 after earlier migration-13 DDL has
been attempted. The pinned historical schema-13 migrator, separately bound to
`703bceaf12c10305cd859faedbad2134df88f376`, must roll back all new objects and ledger changes while
preserving every old row. The harness restores the schema-12 recovery point into another fresh
target, applies that historical schema-13 migrator/role policy and verifies its own preflight and
thirteen-entry ledger. This preserves the actual twelve-to-thirteen exercise; the current schema-23
executable correctly refuses readiness against the resulting schema 13.

A distinct proof starts from that exact schema-13 implementation with populated sources, decisions,
tasks and reviewed/locked table history. A mid-migration-14 event-trigger failure exercises the
pinned historical schema-14 migrator and must leave prior rows and ledger unchanged. Restore its
identified schema-13 archive into a fresh target, apply the pinned historical schema-14
migrator/role policy and compare every prior table before new work is created. Then create the
publication/adoption history through authorized application operations, take a new schema-14 backup
and restore again. Complete row and privilege fingerprints, old work, exact origins and withdrawal
behavior must survive. The report identifies this historical thirteen-to-fourteen transition
separately from the retained historical twelve-to-thirteen proof. No down migration or
PostgreSQL-major upgrade is promised. See
[ADR 0056](../../docs/decisions/0056-schema14-packaged-upgrades.md).

The retained fourteen-to-fifteen proof pins original schema-14 source
`edb4714b11308d409680b5392e907daaeb8b1908` and the original schema-15 migrator at
`6b9b4d78416e4b48b0e38be8a2d3d2360d4b6437`. It tests mid-migration rollback, a matching fresh
restore, complete prior-row retention and a new schema-15 snapshot containing cancelled, queued and
unknown assistance, outstanding holds, receipt/result bindings and exact citations.

The retained fifteen-to-sixteen transition starts from that exact original schema-15 source with old
assessments, receipt history, manual reviewed/locked tables, Library origins and populated
assistance outcomes. A mid-migration-16 event trigger must roll back every new provenance object and
ledger entry. Restore the matching archive into a fresh target, apply the pinned original schema-16
migrator and role explicitly, and compare every prior application table before any new human action.
An explicit save then binds the exact retained result and cell revision to a human answer, ordinary
evidence and immutable provenance. A repeated operation simulates a lost acknowledgement and must
return the original save, not a second answer version. Another complete backup and fresh restore
compares all rows and privileges before reopening old histories, the save, result citations and
exact replay.

The retained sixteen-to-seventeen transition pins original schema-16 source
`147abe28b328460f18d6143c8f03bd98cbdcd8f6`. Its original migrator, role/preflight and complete
hash-bound fixture runtime create old work and explicit human-save provenance before the recovery
point. A deliberate migration-17 DDL failure must leave the complete original ledger and rows
unchanged. A fresh restore receives the migration/role policy for that transition; old saved
evidence remains resolvable under its complete source restrictions. A separate synthetic three-cell
batch then records a validated child, an unknown child with its outstanding hold, and cancellation
of a queued child. The owned driver passes a complete profile catalog and briefly holds unrelated
old queued run/execution rows on a separate bounded connection, exercising the actual worker
`FOR UPDATE SKIP LOCKED` behavior without consuming or reconciling that old work. It compares those
rows and publicly verifies the old queue after releasing the locks. A second fresh restore must
retain every batch/child identity, exact enqueue and cancellation receipts, result digest and
original human-save provenance. No network inference is sent and the unknown outcome never permits
redispatch. Native and Compose evidence remain separate from independent administrator, encrypted
key custody, real-firm IdP/TLS and native Word acceptance.

Old fixtures execute original code privately. The manifests pin their entire bounded own-module
import closures and four fixed DOCX/parser assets. AST derivation selects only the original named
fixture/verification declarations and required imports; historical test registration never executes.
The loader rejects missing bindings, unpinned imports, computed imports, unexpected paths and
oversized source. Bare dependencies and unchanged legacy named contracts use the locked install;
reuse of the contracts package relies on all 149 pre-save wire schemas and all 153 schema-16 wire
schemas retaining their original bytes while new named batch contracts are additive. The separate
original twenty-four-module assessment closure remains checked. No current production query is
relaxed or conditionally bypassed for an older ledger.

No external inference is sent; owned response fixtures establish persistence behavior, not model
quality. Old manual answers retain their meaning. Native fixtures approve processing through the
existing policy owner. The Compose controller creates attributed, bounded synthetic policy rows for
its ordinary-app-role exercise; fixture setup is not administrator processing-policy acceptance. The
manual package keeps external execution disabled, and test drivers are not shipped.

The schema-19 → 20 proof pins the original schema-19 implementation at
`eedc9bc909ad6b153871a1e05710a1097ebf43e5`. Its migrator, role/preflight and complete bounded
fixture closure populate and verify the historical ledger before the separately pinned schema-20
owners run. Their exact compiled source and 98-module fixture closure come from
`4439f26e15a4a3d835ae330d0c8489d132d0e964`; no current repository is disguised as an older runtime.
The separate preceding 18 → 19 proof continues to execute those original schema-19 owners. Migration
20 failure after its first evidence-link table must roll back the complete ledger and retained data.
Successful upgrade preserves every previous note and captured evidence record, then explicitly
creates and revises a human-authored note with frozen saved evidence. Exact source/extraction
identities, quotations, byte ranges, operation receipts and immutable links must survive repository
restart and a fresh-target restore. The old v1 note boundary must continue to refuse the new format.
The shared packaged browser driver repeats ordinary Notes-picker creation and exact source
inspection on native, container and Compose installations; exact-head checks own the results.

The separate schema-20 → 21 proof starts from that populated original schema-20 archive. An injected
migration-21 failure must leave its complete row fingerprint, old ledger and compatible old-runtime
preflight unchanged. The successful forward upgrade preserves every old table before new retrieval
work is authored. Exact plans, bounded literal contexts, results, no-match plans, queued/cancelled
requests, uncertain dispatch metadata, reserved budget holds and operation receipts must survive
fresh repository owners and a complete fresh-target restore, alongside immutable human evidence
notes. Row and privilege fingerprints are checked independently. Original schema-20 preflight must
reject the resulting schema-21 ledger. No inference is sent.

The schema-21 → 22 proof begins with the genuine original-21 implementation pinned at
`cc1894ab6cac21705265661a4200ed8819091ae4` and its closed source/asset graph. Injected migration-22
failure must retain the complete old ledger, rows and compatible original runtime. After successful
upgrade, all existing tables are fingerprinted before new work. Two completed conversation turns,
retained canonical evidence, cancelled and unknown attempts, exact replay, private history and
reserved unknown budget must survive new repository instances and a complete fresh-target restore.
Original-21 preflight must refuse the new ledger. This remains owned synthetic persistence evidence,
not a real provider send, supported historical release claim or firm acceptance.

The schema-22 → 23 proof begins with that genuine original-22 implementation pinned at
`5b2abf71beda6c45a2312001ca83cd874ad4065e`, its closed source/asset graph and populated conversation
checkpoint. An injected migration-23 DDL failure must preserve the old ledger, every old row and
original-22 preflight compatibility. Successful upgrade preserves all old tables before explicitly
saving an exact answered turn with its complete current conversation source union. Immutable note
origin, original result/citations, attributed human revisions and exact operation replay must
survive new repository instances and fresh-target dump/restore, alongside all previous histories and
unknown holds. Row and privilege fingerprints remain independent checks. Original-22 preflight must
refuse the schema-23 ledger; existing legacy note readers refuse version-3 notes. Native repository
resumption does not claim a process restart; the separate Compose proof exercises actual API and
PostgreSQL restarts and encrypted fresh-volume restoration.

Stop every API and worker before migration and replace their binaries together. Startup preflight is
a compatibility check, not a fence on an old process already running. Mixed-version operation and
rolling upgrades are unsupported. The Compose package does not ship an enabled model worker;
operators running optional workers separately must stop them explicitly.

## Operator recovery policy still required for a pilot

Before accepting real confidential data, the installation owner must choose and test encrypted
backup storage, independently controlled recovery keys, backup access controls and retention,
off-host availability, complete private configuration/certificate custody, and clean-host recovery
with an actual supported identity provider. Database sessions are sensitive recovery material even
when only token digests are stored; operators must choose and exercise session revocation after a
security incident rather than blindly preserving compromised sessions.

A per-database logical backup omits cluster roles and tablespaces. Re-establish the documented
role/owner configuration deliberately in a clean target, preserving least privilege and supplying
rotated credentials from the private secret store. Do not restore arbitrary cluster-wide roles into
a shared server. Verify the complete migration history and restricted role before opening service
traffic. A database-only snapshot also omits external identity state, private keys and future
separate blob storage; those require a coordinated recovery inventory.

Keep assessment and connector dispatch disabled on a recovered installation until an operator has
reconciled pending effects against authoritative external records. A backup may predate a request,
receipt or revocation. Restoring it cannot prove that a remote effect did not occur, nor discover
changes that happened after the backup snapshot. Apply post-snapshot authority and incident records
before returning access to users.

Take a complete recovery point before an explicit upgrade. Application rollback is permitted only
inside a separately declared schema compatibility window; this release makes no such window or
down-migration promise. Otherwise restore the full recovery point into a fresh target and verify it
before switching traffic. The small fixture's archive size and elapsed durations are observations,
not RPO, RTO, throughput or availability guarantees. Continuous archiving, database-major upgrades,
large-data restore, encrypted-key recovery and independent-administrator acceptance remain gates.

## Primary research

Official PostgreSQL 16 and 17 documentation checked 31 October 2026. The flags and snapshot
semantics used here are documented for both. Local measurements use the recorded installed version;
CI results must establish any second version before claiming that measured matrix:

- [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html): consistent per-database snapshots,
  custom archives and tool/server compatibility. A dump client refuses a newer server major; loading
  into an older major is not guaranteed.
- [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html): single-transaction
  restoration implies exit on error; archive restoration executes SQL chosen by the source owner.
  Only trusted archives with authorized custody belong in the operator recovery path.
- [SQL dump recovery](https://www.postgresql.org/docs/17/backup-dump.html): fresh `template0`
  databases, required pre-existing roles and ownership/privilege preservation.
- [pg_dumpall](https://www.postgresql.org/docs/17/app-pg-dumpall.html): roles and tablespaces are
  cluster-wide objects. `--no-role-passwords` omits password material and requires deliberate
  credential provisioning after restore; it is not an automatic application-credential backup.

The corresponding PostgreSQL 16 references are
[pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html),
[pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html) and
[SQL dump recovery](https://www.postgresql.org/docs/16/backup-dump.html). This is a same-major
restore rehearsal on either supported test toolchain, never a PostgreSQL-major upgrade.
