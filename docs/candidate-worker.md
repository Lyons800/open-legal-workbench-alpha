# Experimental document candidate worker

This worker is an opt-in local document processor. It is separate from ingestion and model
assessment workers and creates private, unapproved candidates only. See
[ADR 0041](decisions/0041-durable-unapproved-candidate-preparation.md) for authority and recovery.
The [proposal workspace](workspace.md#preparing-a-document-candidate) exposes preparation, progress,
cancellation and private metadata inspection. Approval and download remain unavailable.

## Operator prerequisites

Use a dedicated, reviewed Linux host with the measured unprivileged namespace, bubblewrap, seccomp,
user systemd and delegated cgroup controls from
[ADR 0039](decisions/0039-confined-docx-runtime-proof.md). A supported release/installer and a
merged self-host isolation stack remain outstanding. Do not disable host security controls as an
installation shortcut; the disposable CI host setup is not a deployment recipe.

Build the pinned experimental engine with the existing locked source/toolchain receipt and run the
confinement/candidate proofs. Stage fixed candidate and read-only bundles using the explicit
operator export `stageCandidateRuntime(outputDirectory)` from
`services/document-candidates/index.mjs`. This administrative function never runs in an API request
or queue execution. Store the returned descriptor outside Git in an owner-only file and private
parent directory. Do not hand-edit hashes or reuse a descriptor after changing runtime/enforcement
sources. The JSON descriptor has exactly these fields:

```json
{
  "id": "experimental-confined-literal-v1",
  "candidateBundleDirectory": "/absolute/operator-owned/candidate",
  "candidateManifestSha256": "<64 lowercase hexadecimal characters>",
  "readonlyBundleDirectory": "/absolute/operator-owned/readonly",
  "readonlyManifestSha256": "<64 lowercase hexadecimal characters>",
  "validatorSourceSha256": "<64 lowercase hexadecimal characters>"
}
```

Run explicit schema migration/role preparation through the existing operator commands, under the
normal backup/change procedure. Migrations 0010 (preparation) and 0011 (comparison/observations) are
never applied implicitly by API/worker startup. Set `LEGAL_EXPERIMENTAL_CANDIDATES=1` and
`LEGAL_CANDIDATE_CONFIG_FILE` to the private descriptor for both the API and candidate worker.
Profile identity includes the absolute paths and every pin. Absent or `0` enablement disables
preparation; inconsistent or malformed settings refuse startup. The API loads only configuration and
repository operations, never the engine. Profiles are captured at process startup. Stop old
candidate workers and restart the relevant processes when changing or disabling a profile; changing
a descriptor file does not retarget a running process or existing run.

Run the worker with `LEGAL_CANDIDATE_WORKER_MODE=1`, the restricted application database identity
and `pnpm start:candidates` after the normal build. Its environment must contain no development
identity or model/provider credentials. Keep database and private configuration outside Git; do not
print these environment values. The worker attests the existing constrained application role before
polling. There is no provider call or network-enabled document engine.

## Recovery and inspection

Submit the exact saved proposal/source/review identities to the authenticated candidate-preparation
API, with a new operation UUID. Retrying that same intent returns the existing run. Changed inputs
under the same UUID conflict; a later intended preparation needs a new UUID and current identities.
Do not retry by inventing a new operation merely because an acknowledgement is uncertain.

One worker processes one claim at a time. Leases default to 30 seconds with serialized heartbeats. A
lost heartbeat or shutdown aborts the owned adapter and waits for cleanup. Current principal, full
review-source access and exact frozen inputs are checked throughout execution and publication.
Cancellation and publication serialize; completion cannot be undone by cancellation. An active
worker observes API cancellation on its next heartbeat (up to the default 10-second interval); the
cancel response records durable state rather than claiming immediate process termination.

A crash before journal persistence can repeat computation after lease expiry. A persisted produced
journal is recovered without repeating the engine. There are three total claimed attempts, including
recovery claims: a crash on the last attempt can leave retained private bytes on a failed run rather
than publishing them. Profile changes leave old-profile jobs pinned until their exact profile is
restored or an authorized user cancels them. This version has no retarget operation, automated
retention collector or operator force-publish mechanism.

Status, cancellation and completed metadata inspection remain usable with preparation disabled. An
already-saved exact operation can also be replayed under current full-source authorization,
including terminal/stale history; disabled execution still refuses every new preparation. The
browser workspace availability flag describes configured execution, not worker health. Inspection
returns hashes, lengths and `approval: unapproved`; private bytes/full receipts have no HTTP
download endpoint. Original DOCX and proposal decisions remain unchanged. Broader editing, tracked
final delivery, approval, Word acceptance and distribution rights have separate gates.

## Verification

`pnpm check`, `pnpm test:integration` and `pnpm test:browser` exercise the standard product
boundaries with owned fixtures and disposable clusters. The journal suite uses synthetic producer
receipts to isolate storage semantics; those are not document-fidelity evidence.

After verified engine staging prerequisites are available, run the separate actual adapter gate:

```sh
LEGAL_CANDIDATE_REAL_PROOF=1 node scripts/isolated-postgres.mjs -- \
  node --test apps/server/dist/infrastructure/postgres/candidate-runtime.integration.test.js
```

The document CI job builds the pinned engine, reruns the existing proofs, then runs this real worker
and restricted-repository test. It does not contact development/production databases or providers.

## Candidate text comparison

The API can independently extract a completed candidate's final DOCX text through the existing
bounded Python parser; it does not import the mutating engine for this read. No new runtime profile
or provider credential is needed. A parser failure returns a generic unavailable comparison rather
than invented replacement text. An unreadable parser source permits API startup but refuses new
extraction; repairing/changing it requires restart to establish a new source pin.

The first human observation freezes a normalized-text comparison and its extractor provenance.
Subsequent reads and observations reauthorize and verify that saved comparison against the immutable
candidate/source material, even if the parser is unavailable. A changed parser does not silently
replace reviewed text. See
[the workspace guide](workspace.md#comparing-and-reviewing-a-prepared-candidate) and
[ADR 0043](decisions/0043-candidate-comparison-observations.md). These observations do not approve
an artifact or establish Word fidelity. Supported OS isolation for the separate parser stack remains
an independent assembly gate.
