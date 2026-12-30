# ADR 0073: Exact-profile PDF intake on the existing fenced queue

Date: 5 November 2026. Status: **proposed; isolated implementation, admission disabled**. Baseline:
composed native parser and schema-24 storage `f7099bf39aca167303f912a6ac799b8cebe4cc55`. Migration
25 is reserved for this intake continuation. The deployed preview remains schema 23.

## Complete workflow and admission

ADR 0070's complete daily PDF workflow remains the milestone, including original-page inspection,
mixed search, selected and retrieved assistance, conversations, page-cited saved/revised notes and
populated restore. A queue/storage bridge alone does not satisfy it. No PDF upload, negotiated
capability or product route is enabled by this decision or the initial internal helpers.

Admission requires the actual adopted runtime and capability probe, closed v2 upload/ingestion and
source read consumers, truthful committed-plus-creator-only-retained original coverage, and the
complete legacy collection/direct-source guard matrix. Strict whole-collection and explicit
selected-source recovery policies remain unchanged. A legacy client must never receive a filtered
complete-looking collection after an accessible PDF is retained or committed.

## Immutable queue profile

Reuse `ingestion_jobs`, execution runs, fencing, receipts, heartbeat, cancellation and outbox. Do
not create another extraction service or independent lease state machine. Extend the queue using a
new forward migration; preserve every old migration byte and legacy schema-1 input digest.

The planned immutable discriminant has two alternatives:

- `docx-txt-intake-v1`: the existing two MIME types and no PDF map/configuration binding.
- `native-pdf-intake-v1`: `application/pdf`, a reserved immutable page-map UUID, and the exact full
  parser-configuration digest, referencing its already-validated immutable configuration row.

Original, extraction and map identities are reserved once when staging the original. The version-2
input digest binds the intake profile, creating principal, matter, exact filename, media type,
reserved three identities, original digest/size and configuration digest in a fixed canonical field
order. Canonical lower-case UUID/hash input is required; reconstructing database input never changes
its identity. Do not trim/normalize filenames or source bytes. The original remains bounded to 5
MiB. IDs, configuration, creation time and original input cannot be edited by later retries.

Keep legacy error meaning intact. PDF-specific safe refusal codes belong to the new versioned
outcome, with closed bounded codes and no parser stderr, original text, credentials or host paths.
They do not fabricate an extraction/map. Retry only classified transient runtime failures; retained
deterministic refusals remain visible to their authorized creator. No implicit user retry, deletion,
archive/exclusion policy or password handling follows this decision.

## Exact runtime and application ownership

Only an explicitly composed worker with a successfully probed exact configuration may claim a PDF
input bound to that digest. Before claim, unavailable or mismatched configuration must skip the
input without incrementing its attempt, exhausting it or changing its outcome. Legacy-only workers
skip PDF input. No fallback or re-extraction with another profile is authorized. A runtime may fail
after a valid claim has already incremented the attempt: retain that counted attempt and fence,
classify the safe transient failure, and use the existing bounded failure/retry receipt transition.
Do not refund or erase an admitted attempt. New profile availability/status is explicit, rather than
a claim that every queued input can currently run. Explicit stop/migrate/restart is required; no
mixed-version rollout.

The application owns the PDF extraction port. The infrastructure adapter supplies bounded actual
extraction data, not IDs or timestamps. Snapshot pages, warnings and configuration before yielding:
closed own-data objects and bounded dense index copies, without invoking caller array iterators or
overridden methods. This protects ownership; it is not proof a declared parser actually ran.

The pure artifact builder takes reserved identities, original bytes/hash and explicitly retained
creation times. It preserves DocumentVersion, ExtractionVersion and SourceSpan v1, validates the
exact full configuration and all map/page/UTF-8/LF bindings, and returns deeply frozen metadata with
no mutable original byte buffer. Do not manufacture a page map for a failed parser result.

## Completion and replay

Within one caller transaction, reauthorize the current actor/matter/original, lock and validate the
current fenced lease, and independently validate original/input/configuration/result bindings.
Commit original, extraction, creator grant, outbox, configuration, page map, job transition and run
receipt atomically. Lease expiry, stale fences or revoked authority grant no publication right.

Completion arguments bind the stable input and complete validated result, including profile,
configuration, text, exact page ranges/digests/states and all warnings. The receipt uses the
reserved document identity. First completion retains its actual document/extraction/map timestamps.
Exact completed replay reads those existing immutable records and validates the same result and
receipt; it must not rebuild a different map digest from a new clock. A different result is a
conflict.

Creator-only retained intake authority remains separate from committed document grants. Matter
membership never shares another creator's unfinished or failed original. After completion, current
document authorization is required; a creator's old upload receipt cannot override revocation.

## Coupled acceptance

Before release handoff, couple migration registration, immutable trigger/constraints,
least-privilege role/preflight, package ledger and supported adjacent upgrade/restore
administration. Preserve the genuine earlier schema baselines. Never infer accepted 23-to-25 or
another skipped transition.

Required evidence includes queued-original/profile/config immutability, canonical input replay,
actual parser-to-application-to-database completion, held-await mutation, current authority, creator
isolation, missing runtime/config, stale fence, exact replay versus conflicting result,
all-or-nothing rollback and populated assembled-runtime restore. The v2 HTTP/frontend and full
collection/direct-owner guard matrix must pass before admission. Parser confinement, actual
extraction, rendered fidelity, approved real-model/legal quality and independent firm operation
remain separate acceptance claims.
