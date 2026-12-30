# ADR 0056: Packaged schema-13 to schema-14 upgrades and Library recovery

Status: accepted for bounded implementation, 1 November 2026. Exact-head verification belongs to the
topic PR; this decision does not establish a previous supported release or actual firm acceptance.

## Context

Governed criteria publication introduces migration 14 and explicit publisher authority. The
schema-13 release profiles previously proved a same-schema artifact switch. Raising a version
constant alone would neither establish an upgrade nor preserve the new publication/adoption history.
The native schema-12 to 13 proof and earlier Compose measurements remain historical evidence.

## Compatibility decision

The current native assembler requires the complete ordered fourteen-migration manifest. Inventory
verification recognizes only the known thirteen- and fourteen-migration shapes so the separately
verified historical schema-13 artifact remains inspectable. Neither inventory integrity nor a valid
version count establishes migration compatibility by itself.

The current Compose builder may wrap a historical schema-13 image only when all thirteen migration
identities exactly equal the current ledger prefix and every fixed container asset, security policy
and runtime-lock byte matches its historical Git source. Source/runtime/image identity stays
separate from the administrator package's source. CI pins the unpublished schema-13 baseline to
`703bceaf12c10305cd859faedbad2134df88f376`; it never relabels those bytes as the current image.

Current administrator verification also recognizes the exact original twenty-two-file schema-13
package closure, with every listed byte/hash and actual directory member still checked. Only schema
13 may use that complete legacy closure; no other omission is optional, and schema 14 requires all
twenty-three current files, including `upgrade.md`. Existing installation journals keep their
original package path and identities. The current adapter can verify and administer that old package
without rewriting its files or pretending it came from the current administrator source.

Keep same-ledger artifact replacement and add only a schema-13 to 14 forward transition. Refuse
changed earlier migrations, missing entries, skips, downgrades and PostgreSQL image changes before
quiescing or creating the recovery point. The selected runtime's preflight must report its declared
schema; a schema-13 executable never claims readiness against schema 14.

## Explicit administration and recovery

Upgrade verifies ownership and both artifacts, stops runtime, takes an identified schema-13 recovery
point and retains its matching package. It then selects the candidate, invokes that image's explicit
migrator and role preparation, and verifies exact schema/role and parser readiness. Success remains
stopped until a separate start. Failure preserves the recovery point and a recovery-required
journal; it does not reopen traffic, restart the old executable or restore over the populated
database.

The schema migration remains transactional. A migration failure can roll back its DDL and ledger,
but later role preparation, image administration and host operations are separate effects. Failure
classification must not imply a distributed transaction. An old executable is not a rollback
strategy after the new schema commits. Restore trusted prior material with its matching package into
a new installation and reconcile current authority before any separate traffic switch.

Publisher authority uses the existing identity operator entrypoint with one fixed new subcommand,
`library-publisher`, and a private revision-bound input. A fixed `library-publisher-status`
operation reads only the current revision and active flag so an administrator can recover the CAS
precondition. The shipped administrator refuses both operations on schema 13 before reading inputs
or creating a container. Schema 14 retains the same scoped operator mount and constrained runtime
identities; no administrative credential enters API or ingestion services.

An encrypted schema-14 recovery point includes publisher grants/audit, immutable firm versions,
publication/withdrawal history, adopted local criteria and exact origin records, in addition to
existing matters, documents, review tables and other histories. The custody format is unchanged.
Authentication precedes plaintext publication and SQL restoration; encryption does not establish
archive authorship, off-host durability or independent key custody.

## Verification

Preserve the native historical schema-12 to 13 exercise by executing the pinned historical schema-13
migrator and role implementation. Add a distinct populated schema-13 to 14 exercise using the actual
assembled current migrator: inject a mid-migration failure, prove unchanged prior rows and ledger,
restore its recovery point into a fresh target, upgrade successfully and compare every prior table.
Populate publication/adoption through authorized public operations, take a schema-14 backup, restore
again and verify exact histories, current grants and frozen table criteria.

The fresh Compose consumer builds and initially installs the original schema-13 package with its
historical builder and administrator, then switches only the invoked administrator to the current
adapter against the unchanged old installation journal/package. Both administrator and image source
identities remain explicit. It proves all prior schema-13 table rows survive the stopped transition
before adding new work, grants the publisher capability through the shipped operator, and
publishes/adopts/revises/withdraws through actual authenticated HTTP. Its existing
recipient-encrypted backup, authenticated recovery, fresh-volume restore and fresh sign-in must
retain both original work and these new records. Withdrawal must refuse new adoption while
preserving the recorded origins and local snapshots. No synthetic fixture fallback can substitute
for an unsupported runtime operation.

Python behavioral tests cover refusal and interrupted upgrade states. Actual PostgreSQL tests prove
transactional rollback, privilege and content preservation; clean-runner native/container/Compose
proofs establish only their recorded boundaries. Real firm IdP/TLS, independent operation, legal
usefulness, native Word, rights, signing/support and confidential-data acceptance remain open.

## Sources and consequences

[PostgreSQL transactions](https://www.postgresql.org/docs/17/tutorial-transactions.html) provide the
all-or-nothing database boundary; they do not atomically include Docker or external identity
changes. [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html) takes a consistent
single-database snapshot and omits cluster-wide roles. We continue to create the constrained target
role explicitly. [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) supports
error-stop and a single transaction, but executes source-selected SQL. Trusted archive custody
remains necessary even when checksums and authenticated encryption pass. The PostgreSQL
major/toolchain pin is unchanged.

The extra transition and recovery fixtures cost build time and private test artifacts. That evidence
is necessary for new persisted meaning; it does not create a general upgrade framework or a down
migration promise. See the shipped [upgrade guide](../../ops/self-host/compose/upgrade.md).
