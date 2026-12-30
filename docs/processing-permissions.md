# Processor configuration and permissions

This is the first implementation of the [assisted-review plan](plans/assisted-review.md): explicit
processor configuration, processing permission and audited operator administration. It does not
itself implement inference, generated assessments or an AI review button. The subsequent
[durable execution boundary](durable-review-execution.md) implements the application worker and
journals. The optional [assessment backend](assessments.md) adds a real protocol adapter, separate
executable, exact validation and atomic human promotion, disabled by default. Its browser experience
remains planned. Manual review continues without processor configuration or processing grants.

## Configuration is separate from permission

The operator catalog describes a processor, while persisted policy authorizes its use. Both are
required by the processing preflight. Source reading alone never authorizes inference. A profile's
canonical SHA-256 covers its ID, protocol, exact destination, model, account binding, credential
reference, declared processing location/data-policy reference and limits. A changed descriptor
requires fresh profile, matter and source approvals for its new fingerprint.

The first descriptor supports only the planned `openai-responses-v1` customer-controlled cloud
profile. Parsing it performs no network discovery, model call or credential lookup. The descriptor
does not establish endpoint compatibility, actual account ownership, retention or regional
processing. Local inference remains a separately tested future adapter; no local mode falls back to
this profile. No model credential is required by the API or extraction worker.

Keep the catalog in a private UTF-8 JSON file outside Git and set `LEGAL_PROCESSOR_CONFIG_FILE` in
the operator process. An unset path or an explicit empty profile list disables processing. A
supplied invalid file fails; it does not select a default. Files must be absolute, regular and at
most 64 KiB.

Example structure, containing synthetic metadata rather than a usable service/account:

```json
{
  "schemaVersion": 1,
  "profiles": [
    {
      "id": "synthetic-review",
      "protocol": "openai-responses-v1",
      "processingMode": "customer-controlled-cloud",
      "endpoint": "https://processor.example.invalid/v1/responses",
      "model": "synthetic-model-v1",
      "credentialEnvironmentVariable": "LEGAL_MODEL_SYNTHETIC_KEY",
      "accountBinding": "synthetic-account-project",
      "processingLocation": "synthetic-declared-location",
      "dataPolicyReference": "synthetic-policy-v1",
      "storeResponses": false,
      "limits": {
        "maxInputBytes": 131072,
        "maxOutputTokens": 4096,
        "maxResponseBytes": 262144,
        "requestTimeoutMs": 30000
      }
    }
  ]
}
```

Only exact known fields are accepted, with at most 16 profiles. Profile IDs are lower-case slugs, at
most 64 characters. Endpoints are canonical HTTPS URLs without credentials, query or fragment; the
operator chooses the exact destination. Credential references must name `LEGAL_MODEL_*` variables,
not contain their values. The command never resolves those variables. Limits are safe integers:
input bytes 1–131072, output tokens 1–32768, response bytes 1–262144 and request timeout 1000–120000
ms. These are configuration/admission bounds; no invocation or spend control is implemented yet.

`accountBinding` identifies the intended account/project without embedding credentials. A change of
account, region or data-policy arrangement must update the descriptor and obtain new approvals.
Secret bytes are excluded from the fingerprint so rotating a key for the same account does not
require reading/hashing it. The platform cannot verify that a swapped secret still belongs to the
declared account; actual provider/account acceptance remains required before inference is enabled.

## Operator workflow

Build with `pnpm build:server`. Use the existing explicit migration/operator workflow to apply the
new additive migration and prepare the constrained application role. Application startup does not
migrate, grant permission or initialize processor approvals. Do not run tests or operator commands
against a firm's production database as an incidental development step.

The processing CLI uses the separate privileged `LEGAL_ADMIN_DATABASE_URL`; API/worker credentials
must not administer policy. Keep it and input files outside Git. The `operator` label is asserted by
the OS/database operator, not independently authenticated by this command. There is no public
administration endpoint or implied firm-admin UI.

```sh
pnpm processing:operator inspect-config
pnpm processing:operator revision /absolute/private/revision.json
pnpm processing:operator set-profile /absolute/private/profile-change.json
pnpm processing:operator set-matter /absolute/private/matter-change.json
pnpm processing:operator set-source /absolute/private/source-change.json
pnpm processing:operator check-review /absolute/private/review-check.json
```

`inspect-config` needs no input or database. It prints only profile IDs and fingerprints. Use that
fingerprint in a change input; an active grant is refused unless it matches the current validated
catalog exactly. Stale/changed configuration cannot be approved accidentally by a historical hash.

| Command        | Exact JSON fields                                                                      |
| -------------- | -------------------------------------------------------------------------------------- |
| `revision`     | `firmId`                                                                               |
| `set-profile`  | `operator`, `firmId`, `profileId`, `configurationSha256`, `active`, `expectedRevision` |
| `set-matter`   | The change fields above plus `matterId`, `principalId`                                 |
| `set-source`   | The change fields above plus `matterId`, `documentVersionId`                           |
| `check-review` | `principalId`, `matterId`, `reviewId`, `profileId`                                     |

The initial revision is zero. Every successful mutation returns the new revision; use it for the
next change. CAS rejects stale commands, and state, revision and audit commit together. Grant the
firm/profile first, then the principal's matter permission and each exact source version. A source
permission is shared by authorized matter members, but every principal also needs their own matter
processing permission and ordinary read grants. Approving one source never approves an uncited
amendment. Deactivating a layer denies future checks without deleting its audit history.

For revocation, `active: false` may identify an old fingerprint even if its catalog entry is absent
or broken; revocation must not depend on a working model configuration. Existing database scope and
expected revision are still required. Inactive firm/principal/profile state does not prevent an
operator from removing existing processing permission.

`check-review` selects only a profile ID from the current catalog and loads the review's complete
immutable inputs from PostgreSQL. It checks current principal/firm/matter/source read authority,
exact stored input bindings and all processing permissions under a coherent policy lock. Missing
state denies; a check never creates grants or an epoch. With no configured profile it returns
`{"allowed":false,"reason":"processor-unavailable"}` without needing a database connection. The
command's successful execution does not imply an allowed decision: inspect `allowed` in its JSON
result.

An allowed preflight is a point-in-time observation, not a dispatch token or a guarantee that a
later request may proceed. Future queue/disclosure/publication operations must recheck under their
own transaction/fencing boundaries. No source text, private catalog contents or credentials are
printed; database/input failures use generic diagnostics.

## Boundaries and verification

The application role can read the four policy tables and invoke a narrowly scoped policy lock
helper. It cannot mutate policy/revisions/audit or read the operator audit. Audit records resist
updates/deletes. This constrains the shared application credential; it is not per-user SQL isolation
or protection against a privileged database owner bypassing the operator workflow.

The pure policy and catalog tests cover default deny, complete input restrictions, exact descriptor
identity and malformed configuration. Fresh PostgreSQL tests cover policy layers, live read access,
scope substitution, CAS/locking, audit rollback and role restrictions. Operator tests exercise
strict/bounded input, redacted output, disabled configuration and actual audited mutations. All
fixtures are synthetic. No credentials, discovery or inference are part of these checks.

Verification on 27 October 2026: `pnpm check` passed, including 80 compiled Node tests;
`pnpm test:integration` passed all 90 results; `pnpm test:browser` passed all 21 built, Vite and
forwarded Chromium cases. The 25 new unit cases and 13 new integration results exercise this
permission boundary. Independent final-diff review found no remaining issues. Development data was
not migrated or reseeded.

Durable model-run journals, declared budget holds and unvalidated receipts are now implemented in
the [execution boundary](durable-review-execution.md). The optional
[assessment backend](assessments.md) adds validated publication on separately versioned runs, with
explicit availability and credentials separated from the API. Real-provider account controls, local
inference, supported installation and qualified legal usefulness retain their separate acceptance
gates.
