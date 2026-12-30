# Independent administrator acceptance collection

`acceptance.py` creates a private, offline observation packet for the actual shipped Compose
package. It never connects an IdP, configures TLS, invokes Docker, reads a key, encrypts a backup,
performs a restore, transfers evidence or approves traffic. An administrator performs those explicit
operations through the [administrator guide](README.md), [firm identity guide](firm-identity.md) and
[encrypted custody guide](custody.md), then records what they actually observed.

**Actual firm acceptance is pending.** No firm target, independent administrator or real tenant has
been supplied for this milestone. The implemented tooling and synthetic regressions prepare that
exercise; they do not complete it. A passing CI consumer is separate synthetic evidence.

Read [ADR 0051](../../../docs/decisions/0051-independent-administrator-acceptance.md). All names,
qualifications, environment descriptions, permission, independence, off-host custody and browser
observations remain **unverified human attestations**. A challenge correlates a packet and its
observations; it does not authenticate a person or prove that an action occurred. Hashes establish
exact bytes under trusted custody, not artifact authorship or independent certification.

## Prepare a private plan

Use the matching shipped package on Linux with host Python. Keep the package, plan, state snapshots,
backup material and packet in separate owner-controlled private directories with trusted ancestry.
The commands use the same private path checks as the administrator: real canonical paths, no
symlinks or hardlinks, private 0700 directories and 0600 input files. Actual root installation state
requires the authorized root administrator. Do not change a real installation's ownership merely to
make the acceptance collector read it.

The plan has a closed version-one schema. This is an **uncompleted preparation example**, not an
observation or permission. Replace the manifest digest with the expected raw SHA-256 of
`release-manifest.json` received through the approved artifact channel. Replace the identities and
configuration with their actual private values only when an exercise is authorized:

```json
{
  "schemaVersion": 1,
  "environment": "pilot-preparation",
  "expectedPackageSha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "scope": {
    "firmReference": "not-selected",
    "environmentReference": "not-provisioned",
    "permissionReference": "not-authorized",
    "excludedConfidentialData": true
  },
  "configuration": {
    "schemaVersion": 1,
    "publicOrigin": "https://legal.example.invalid",
    "oidcIssuer": "https://identity.example.invalid",
    "oidcClientId": "not-registered",
    "apiPort": 4310
  },
  "operator": {
    "id": "pending-operator",
    "name": "not-appointed",
    "role": "not-assessed",
    "priorInvolvement": true,
    "conflicts": "not-assessed"
  },
  "reviewer": {
    "id": "pending-reviewer",
    "name": "not-appointed",
    "role": "not-assessed",
    "priorInvolvement": true,
    "conflicts": "not-assessed"
  }
}
```

`environment` is `pilot-preparation`, `synthetic-rehearsal` or `actual-firm-staging`. These are
operator declarations. A pilot or synthetic packet cannot record a positive actual-firm identity
stage or reach complete collection. A new environment needs a new packet; do not edit a frozen plan.
The actual-firm exercise initially uses owned synthetic documents and explicitly excludes
confidential client data. This collector supplies no confidential-data approval path.

The operator and final reviewer must have distinct IDs. Record their actual roles, qualifications in
the role description, prior involvement and conflicts. Positive observations require an affirmative
independence attestation and `priorInvolvement: false` for the applicable observer. Do not change a
true declaration to satisfy the importer. The initial collector does not verify identity,
investigate conflicts or certify independence; an independent administrator and the firm's
governance process must assess those declarations separately.

```sh
python3 /absolute/administrator-package/acceptance.py prepare \
  --package /absolute/administrator-package \
  --plan /absolute/private/acceptance-plan.json \
  --out /absolute/private/new-acceptance-packet

python3 /absolute/administrator-package/acceptance.py summary \
  --packet /absolute/private/new-acceptance-packet
```

The output path must be absent. Preparation revalidates the full package closure and actual image
archive before binding the expected manifest, assembler/runtime commits, image and archive,
PostgreSQL image and complete schema ledger. It writes `packet.json`, its checksum, a writer lock,
seven not-run `sheets/` and empty private `evidence/` and `records/` directories. It binds the exact
collector/administrator/package/custody implementation. Changed tooling refuses old packets rather
than reinterpreting their history; retain the matching trusted package with the evidence.

## Perform and record the stages

Perform each stage in order. Every generated check row must retain its exact ID and order. Complete
all applicable observations; do not infer a pass from a checklist's existence. Supporting notes must
explain what was observed, with substantive notes for each check. Record UTC time in
`YYYY-MM-DDTHH:MM:SSZ` form. `observedAt` cannot precede packet preparation.

| Stage                | Operations and required private inputs                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preparation`        | Confirm authorized staging scope, trusted artifact receipt, the actual independent administrator and supported host/tool preparation. No machine-state input.                                                                                                                                                                                                                                                                                                           |
| `fresh-install`      | Use an absent installation root and the shipped Python interface; inspect effective confinement, secret scope and network topology. `inputs.installationState` is an absolute path to a private copy of the resulting running `state.json`.                                                                                                                                                                                                                             |
| `firm-identity-tls`  | Follow the firm identity guide against the actual approved tenant and HTTPS proxy: exact client/callback/issuer, certificate chain/hostname/validity, canonical Host/cache policy, browser login/logout/session and explicit principal linkage. Supply a running state checkpoint for the same installation.                                                                                                                                                            |
| `continuity`         | Use an owned synthetic DOCX; retain its original-byte identity, extraction/worker outcome, evidence/review/task/table history and restart/session observations. Confirm external dispatch stays disabled. Supply a running state checkpoint for the same installation.                                                                                                                                                                                                  |
| `encrypted-custody`  | Take a quiesced recovery point and leave runtime stopped; use the pinned custody tool; confirm the recipient policy, separately recoverable key, actual off-host copy and recovery inventory for configuration/credentials/certificates. `inputs.backup` and `inputs.sealed` are absolute paths to the private backup and sealed directories; `expectedCiphertextSha256` is the separately trusted ciphertext identity.                                                 |
| `recovery`           | Retrieve the off-host ciphertext and separately held key, unseal through the pinned tool, and restore into different fresh resources. Capture the restored installation while stopped before explicit startup, reconcile post-snapshot authority, then explicitly start and inspect retained browser work. Inputs are `recoveredBackup`, `sealed`, `restoredStoppedState` and `restoredRunningState`, all absolute private paths; repeat the trusted ciphertext digest. |
| `independent-review` | The distinct reviewer assesses every exact-bound record, independence/conflicts, declared scope, unresolved issues and remaining release gates. No machine-state input.                                                                                                                                                                                                                                                                                                 |

State snapshots must be private copies captured at their named checkpoint. The collector reads their
bytes; it does not query the daemon or prove that the snapshot describes a live host. Supporting
private evidence and the independent review must substantiate the operation. Never copy a secret
file, raw token, authorization header, credential-bearing browser trace, database dump or private
key into a sheet or ordinary supporting evidence. State contains private configuration/paths and
must remain private even though it omits secret values.

Keep `acceptanceId`, `challenge`, `packetSha256`, stage, check IDs and the assigned observer ID from
the generated sheet. For a completed positive observation set `disposition` to `observed-no-issue`,
each check's `status` to `pass`, `independenceAttested` to true only when accurate, and complete the
notes, time, inputs and evidence paths. Otherwise use `needs-attention` with actual statuses and a
substantive explanation. For a failed stage without a valid machine checkpoint, input paths and the
ciphertext expectation may remain null only for `needs-attention`. An attention record is explicitly
observation-only with `mechanicalVerification: "not-established"`; it does not read or claim to
verify those inputs, even if some paths are supplied. Its evidence and notes remain required and it
blocks advancement. `not-run` templates cannot be imported.

Put supporting JSON/text, PNG/JPEG or PDF files beneath `evidence/`, then set `evidenceFiles` to
their packet-relative paths, for example `evidence/install-confinement.txt`. Each observation
requires one to eight nonempty files, each at most 4 MiB and at most 16 MiB total. The collector
preserves their exact bytes in the record; a filename extension is not a content or authenticity
validator. Use only approved, minimized evidence. Keep identity subjects, tenant details and
operator notes private.

```sh
python3 /absolute/administrator-package/acceptance.py record \
  --packet /absolute/private/new-acceptance-packet \
  --sheet sheets/preparation.json

python3 /absolute/administrator-package/acceptance.py summary \
  --packet /absolute/private/new-acceptance-packet
```

Repeat for each completed stage sheet. Later stages require all preceding stages to have positive
observations. Existing observations cannot be replaced. Exact replay of an unchanged observation
UUID validates its original inputs and evidence again; changing the same UUID conflicts. A later
observation uses a new UUID. Only one positive observation per stage is accepted; changed package,
configuration or installation scope requires a new packet.

## Exact recovery binding and custody

The collector verifies the actual backup archive and metadata, matching the original installation,
package, runtime/image and complete migration ledger. It separately records the raw metadata digest
and canonical descriptor digest; `restoredFrom` must match the latter. Recovery requires identical
recovered backup bindings, the same trusted ciphertext, a distinct installation UUID and different
network and volume identities. The restored stopped and running checkpoints must bind the same new
resources and configuration. The package must be the same exact artifact for this initial protocol;
a later compatible-image recovery needs a separately reviewed protocol.

The custody receipt mechanically binds ciphertext bytes and size. It does not prove the ciphertext
contains this backup, authenticate its sender, establish off-host storage or establish key recovery.
Actual unsealing and the recovered archive comparison, together with human observations, address
those different questions. The protocol tests use visibly synthetic archive/ciphertext framing;
those tests are not cryptography or restore evidence. Actual pinned-tool encryption/decryption and
fresh-volume restore are separate CI checks.

The collector retains exact evidence and mechanically derived bindings, not extra copies of a
plaintext backup, secret or key. Summaries revalidate retained records, their chain, closed schemas,
evidence bytes and matching implementation. They do not require perpetual plaintext backup retention
and do not continuously revalidate a live host or an external custody object. Same-UUID record
replay additionally requires the original input paths and current input bytes. Retain private
recovery artifacts according to the approved custody policy rather than deleting evidence to clear a
conflict. This tool does not delete plaintext or promise secure erasure.

## Outcomes and interrupted collection

Summary emits fixed gate statuses, counts and packet/package identities. It never prints people,
notes, firm endpoints, client/subject identifiers, input paths or evidence contents. Even a complete
actual-firm collection says `complete-unverified-attestations`; independence remains
`self-attested-not-verified`, with `productionApproved: false` and `confidentialUseApproved: false`.
An incomplete collection remains `pending`; any retained attention keeps it `needs-attention`. No
observation automatically authorizes traffic, artifact approval, export or confidential operation.

Attention cannot be erased or automatically reconciled in version one. Preserve the blocked packet;
resolve the issue outside the tool, then create a new scoped packet referencing the prior issue in
its private permission/scope notes. No positive history is silently transferred. Monitoring/sizing,
rotation, actual disaster-recovery objectives, security support/signing, source-distribution review,
DOCX/Word and legal-quality gates still need their own acceptance.

A writer holds an exclusive advisory lock on the existing private `lock` file and publishes a
complete observation directory atomically. The maximum is 1,000 records; exact replay remains
available at the cap. Process exit releases the advisory lock without deleting it. A killed write
can leave `.pending-<observation UUID>` staging material. Confirm no collector is active, inspect
saved records and retain the incomplete material for reconciliation; there is no automatic cleanup,
process killing or lock-file deletion. An incomplete output packet is not resumed or overwritten by
`prepare`.

This filesystem boundary protects ordinary operator mistakes and rejects routine substitution. It
cannot prevent its owner or a malicious root administrator from fabricating a history. Independent
review and trusted artifact/evidence custody remain necessary.
