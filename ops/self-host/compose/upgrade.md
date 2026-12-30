# Explicit schema upgrades

Schema 23 adds explicitly saved conversation answers as version-3 matter notes. A creator selects
one answered turn and confirms the exact current conversation revision/head and result digest. The
save freezes the complete source restriction union at that point, including uncited and later
attempts, while retaining only the selected answer's original question, result and citations. Human
prose has its own attributed immutable versions. Saving shares the note with authorized matter
readers; it does not share the private conversation or send another model request. Existing
version-1 and version-2 notes retain their meanings. The manual package keeps all model dispatch
disabled; synthetic acceptance drivers do not enable a shipped inference worker.

Schema transitions require stopping **every API and worker**, applying the migration, and replacing
all runtime binaries together before explicit startup. This includes optional model workers operated
outside this Compose package. Schema-22 preflight refuses the schema-23 ledger. Mixed-version
operation and rolling upgrades are unsupported; startup preflight cannot fence an already-running
old worker. Do not run old binaries against the upgraded database.

The administrator supports only adjacent schema-13 → 14, schema-14 → 15, schema-15 → 16, schema-16 →
17, schema-17 → 18, schema-18 → 19, schema-19 → 20, schema-20 → 21, schema-21 → 22 and schema-22 →
23 transitions with an exact unchanged ledger prefix, plus replacement between artifacts with the
same complete ledger. It refuses skips, downgrades, changed earlier migrations and a changed
PostgreSQL image. Apply each transition separately. This is not general historical compatibility or
a database-major upgrade. Exact-source PR checks own acceptance. The retained
[schema-14 decision](../../../docs/decisions/0056-schema14-packaged-upgrades.md) records the earlier
transition.

## Keep the recovery package and stop traffic

Retain the complete trusted schema-22 package and its expected identities. Receive the schema-23
package through the same reviewed build and private custody path. Quiesce external traffic at the
separately administered proxy; the tool does not switch public traffic.

Use the current administrator adapter, which can inspect both supported manifest shapes. The
existing installation state still identifies the package it currently runs.

The original schema-13 package has twenty-two fixed files. The current adapter accepts that exact
complete closure and checks every recorded file and directory member; it does not require rewriting
the old package or adding the new guide. Schema-14, schema-15, schema-16, schema-17, schema-18,
schema-19, schema-20, schema-21, schema-22 and schema-23 packages require the complete
twenty-three-file closure. Keep each original recovery package and its identities intact.

Supply a new private backup path:

```sh
python3 /absolute/schema23-package/admin.py \
  --installation /absolute/private/installation upgrade \
  --package /absolute/schema23-package \
  --backup /absolute/private/schema22-pre-upgrade
```

The command verifies both packages and captured resources, stops runtime, records the old recovery
point, runs the candidate's explicit migration/role preparation and verifies preflight/parser state.
It remains stopped. Protect and, when required, [encrypt](custody.md) the old recovery point with
independently recoverable recipients. The original archive remains plaintext until its custody is
handled explicitly; the upgrade command does not delete it or encrypt it automatically.

Inspect status and the retained `previousRelease` binding before a separate start:

```sh
python3 /absolute/schema23-package/admin.py \
  --installation /absolute/private/installation status

python3 /absolute/schema23-package/admin.py \
  --installation /absolute/private/installation start
```

## Handle a failed or interrupted upgrade

Leave public traffic closed. Retain the installation journal, both packages and the old recovery
point. Failure leaves the installation recovery-required; it never automatically restarts the old
image, performs a down migration or restores over the current database. Investigate actual schema,
role and container state before choosing a recovery action. Migration DDL/ledger rollback does not
prove every later administration step rolled back.

For prior-state recovery, authenticate/unseal the trusted old recovery point if encrypted, then use
its matching schema-22 package to restore into a different fresh installation. The existing
[restore workflow](README.md#restore-into-a-fresh-installation) still requires a matching complete
ledger. It deliberately refuses restoring a schema-22 archive directly with a schema-23 package.
Reconcile sessions, source restrictions, publisher grants and other changes after the snapshot
before explicit startup or an independently authorized traffic switch. A fresh schema-22 recovery
can be upgraded again using the reviewed forward path after the failure is understood.

## Provision a publisher explicitly

After schema 14, 15, 16, 17, 18, 19, 20, 21, 22 or 23 is installed and stopped, prepare a private
JSON input with `operator`, `firmId`, `principalId`, `active` and `expectedRevision`. Use revision
zero for a principal with no prior publisher record. These are explicit local capabilities;
identity-provider groups or ordinary firm membership do not create them.

First inspect the current revision using a separate private input containing only `operator`,
`firmId` and `principalId`:

```sh
python3 /absolute/schema23-package/admin.py \
  --installation /absolute/private/installation identity \
  --operation library-publisher-status --input /absolute/private/publisher-status.json
```

The bounded `publisher` result contains only `revision` and `active`; no prior grant reports
revision zero and inactive. Inspection does not grant publishing authority. Use that revision in the
separate grant/change input; competing changes still require a fresh inspection after a conflict.

```sh
python3 /absolute/schema23-package/admin.py \
  --installation /absolute/private/installation identity \
  --operation library-publisher --input /absolute/private/publisher-grant.json
```

Keep attributed inputs outside Git and supply the current revision when changing a grant. The
administrator refuses both publisher subcommands on schema 13 before staging their inputs. Runtime
startup does not grant publishing authority. Revocation, withdrawal and snapshot recovery have
distinct meanings; recovering a historical database cannot discover post-snapshot authority changes.

## Verify the resulting recovery point

Take a new schema-23 backup after the checked upgrade and new work. Its complete snapshot includes
publisher grants/audit, publication and withdrawal history, adopted criteria and exact origin
records, alongside prior documents, review tables, old assessment receipts and new assistance
journals, validated results, explicit human-save provenance, exact protected citation identities,
frozen batch selections, child identities and enqueue/cancellation receipts, and matter-question
receipts, exact cited results, complete note origin/source unions, immutable human-selected evidence
links and all note revisions. Schema-21 and later snapshots additionally retain exact retrieval
plans, scope and passage hashes, request manifests, results and literal citation offsets, operation
receipts, queued and cancelled requests, uncertain dispatch metadata and reserved budget holds.
Schema-22 snapshots also retain private conversation journals, exact ancestor/source bindings and
turn operation receipts. Schema-23 snapshots retain immutable conversation-note origin, the frozen
save revision/head and complete source union, human note versions and operation receipts. An
explicit human save creates separate work product; retries retain its original receipt. Fresh-target
restore uses the matching schema-23 package, then explicit inspection and startup. Existing
adoptions retain their original versions; new adoption of a withdrawn publication is refused.
Restoring a snapshot does not verify rights or approve professional content.

The current CI protocol initially installs the actual unpublished schema-22 package built by its
historical tools at `5b2abf71beda6c45a2312001ca83cd874ad4065e`, then invokes the current adapter
against that unchanged old package/journal to upgrade to the actual schema-23 image. Topic-head CI
owns execution evidence; this protocol is not acceptance of a previously supported release. Original
schema-22 compiled owners author assistance, human-save, bounded-batch, matter questions, versioned
evidence notes, exact retrieval plans/results and private conversations before upgrade. Their
complete retained row fingerprint must remain unchanged immediately afterward. The new artifact then
saves one conversation answer as a versioned note. Exact origin, citations, replay receipts,
cancelled and unknown attempts and budget holds must survive actual runtime/database restart and
encrypted fresh-volume restore. Native recovery preserves all earlier adjacent transitions,
including genuine original-21 to original-22 execution, and adds atomic migration-23 rollback,
original-22 runtime refusal, retained privileges and fresh-target restoration from that populated
schema-22 checkpoint.

Assistance rows come from an external owned fixture driver calling the image's actual
application-role repository, planner and decoder. Response bytes are authored synthetic fixtures; no
inference is sent. Citations remain result-scoped until explicit save. Saved citations require
access to the complete table and criteria source union, including ordinary evidence routes. The
controller's bounded attributed processing-policy rows are fixture preparation, not administrator
processing-policy acceptance. No fixture driver, provider credential or enabled model worker is
shipped in this manual package. Independent firm acceptance, off-host/key-custody acceptance, a
recovery SLA and permission to use confidential client data remain separate gates.
