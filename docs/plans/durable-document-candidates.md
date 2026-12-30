# Durable unapproved document candidates

Status: durable private unapproved-candidate preparation is implemented on the topic branch by
[ADR 0041](../decisions/0041-durable-unapproved-candidate-preparation.md). Authenticated enqueue,
status, cancellation and metadata inspection use exact source/proposal identities and fenced
execution. The browser now connects current saved proposals to preparation, observed progress,
cancellation and private validation inspection under
[ADR 0042](../decisions/0042-browser-candidate-preparation.md). The optional confined adapter is
disabled by default. Apply, approval/download and tracked final delivery remain outstanding.

The separate
[confined read-only Node/WASM adapter](../decisions/0039-confined-docx-runtime-proof.md) now proves
actual compiled structural projections and owned hostile controls under a distinct OS profile. It is
not wired to web inspection or uploads. The separate
[confined literal candidate proof](../decisions/0040-confined-literal-candidate-proof.md) now passes
the bounded mutation/save, independent final-byte validation and fresh confined reopen matrix. The
optional durable worker now consumes the same promoted implementation under
`services/document-candidates`; the experiments remain independent acceptance consumers. See the
[operator boundary](../candidate-worker.md).

A reviewer starts from an exact saved proposal version, confirms its editable source binding and
requests a candidate. The platform prepares an immutable unapproved artifact without changing the
original, with progress, profile limits, exact before/after evidence and validation inspection.
Changed proposals, sources or permissions cannot silently retarget the request. Artifact approval
and download remain separate capabilities under applicable Word/browser gates.

## Authority and immutable identities

Bind proposal revision, review input-set identity, original binary version/hash, extraction
version/hash, evidence span and edit projection/profile/hash. Extraction offsets are not OOXML paths
or paragraph offsets. Establish exact cross-projection correspondence against the same original
bytes, with complete paragraph text/fingerprint and UTF-8 range. Ambiguous/unsupported mapping
returns an unresolved state; never choose the first matching quote. Human confirmation does not
bypass mechanical source reproduction.

Keep original, raw engine output, every derived output and final artifact distinct. A manifest binds
engine/build/profile identity, exact request hash, ordered transform receipts, independent
validation, original/final byte hashes and native revision inventory. Engine checkpoint hashes are
not file hashes. Observed author/date metadata is not verified attribution. Private engine handles
are never executable business keys.

The offline proof resolves revisions on exact raw bytes. Product decisions on final derived bytes
need separately verified final-byte receipts and native inventory; do not transplant raw receipts or
authorize actions from persisted native IDs alone.

## Parallel workstreams and sequence

1. **Binding and protocol.** Read-only current-version inspection now reproduces the exact source
   extraction, maps actual paragraph provenance and reauthorizes before disclosure. It supports a
   deliberately narrow main-body single-run profile; its response is not preparation authority.
   Next, own versioned domain/application commands for preparation, status, cancellation and
   inspection. API/worker share authorized operations. Distinguish proposal review, preparation and
   artifact approval; add wire schemas with actual consumers.
2. **Confined adapter.** Run mutation/validation in a bounded isolated process with no network,
   application/model credentials or inherited descriptors. Allow only explicit read-only assets and
   owned input/output. Prove the compiled runtime in this boundary. Parser isolation is a precedent,
   not automatic confinement of a different runtime. The first read-only Node/WASM profile now has
   an implemented experimental runner, hard cgroups, private mounts, descriptor closure and
   adversarial evidence. Its fixed literal mutation/save consumer now adds a separate capability
   manifest without changing the OS limits. A distinct single-process Python profile performs
   explicit derivation and unchanged strict validation before a fresh confined final-byte reopen.
   All eleven owned cases pass; general upload adoption and supported deployment remain open. The
   existing product parser and independent self-host isolation stack are unchanged.
3. **Persistence and execution.** Allocate immutable manifests and operation IDs, atomically enqueue
   via the outbox, fence attempts, and recheck authorization/input versions before committing an
   unapproved candidate. Idempotent replay returns the committed receipt or conflict. Reconcile
   timeouts and crashes; keep temporary outputs inaccessible and recoverable/collectable.
4. **Browser completion.** Expose actual progress, cancellation/recovery, validation inspection and
   unsupported states inside proposals after authorized operations exist. Enforce source
   restrictions on filenames, rationale, replacement, receipts and bytes. Add approval/download only
   with their separately accepted capability.

Binding/protocol and confinement can run in parallel against one small owned adapter contract.
Persistence consumes it; the browser consumes implemented authorized operations. Keep topic PRs and
evidence independently reviewable without assuming an untested union with the self-host stack.

## Acceptance

Use owned fixtures and isolated database/browser controllers. Cover cross-matter disclosure,
revocation after preparation, changed proposal/source/input set, duplicate requests, competing
attempts, stale fences, crash after output creation before commit, restart/reconciliation,
cancel/commit races and validation refusal. Originals remain exact in every case; failed binding,
receipt, preservation or current authorization cannot publish an applicable artifact.

The offline saved/tracked proofs are technical inputs, not production adapters or upload isolation.
Multiple/split/inherited tracked targets, ambiguous native groups, broader stories, the full editing
matrix, Word Windows/Mac/web, CSP/distribution rights and supported installation remain separate
gates. An inspectable bounded candidate must not imply general editor acceptance.

## Implemented durable checkpoint

The first backend slice freezes the full request and configured capability, atomically enqueues with
the outbox, rechecks all review-source access and freshness on worker operations, and uses DB-clock
leases with monotonic fences. Immutable produced bytes permit recovery without rerunning the
mutation. Publication atomically creates an unapproved artifact and completes the run; cancelled,
stale, revoked or invalid attempts cannot publish. The restricted application role cannot mutate
request, produced or artifact identities. There are three total claims, including recovery.

The browser completion path now consumes those authorized operations inside saved proposals,
including exact lost-acknowledgement replay, actual phase progress, cancellation races and bounded
validation inspection. Newest history selection and explicit old-run selection remain version-bound.
Execution availability is authorized and does not assert worker health.

The next text-review boundary is now implemented under
[ADR 0043](../decisions/0043-candidate-comparison-observations.md): independent final-text
extraction, whole expected-text comparison and exact-bound append-only human observations. The first
observation freezes the comparison, preventing parser changes from silently reinterpreting history.
It grants no artifact approval or download.

The broader owned acceptance tooling is now implemented under
[ADR 0044](../decisions/0044-docx-word-acceptance.md). Actual measurements cover 52 originals and 65
selections: 12 prepare/validate/reopen, 17 exact source guards refuse, and 36 broader contexts fail
closed (14 mutation, 22 reopen). Broader acceptance stays blocked. Native Word on macOS is the first
operator target; exact prepared-pair packets and append-only observation tools exist, but no native
outcome has been run or inferred from Linux checks.

Next investigate those bounded engine failures without weakening validation, collect the exact Mac
Word observations and explicitly specify any safe normalization/field-update evidence policy.
Broader Word acceptance must precede the artifact approval/export specification and its exact
final-artifact authority/refusal states. Keep supported self-host assembly independent. Explicit
re-extraction of an already reviewed candidate would need versioned comparison selection; there is
no silent replacement of a frozen snapshot. The experimental profile remains a bounded candidate
workflow rather than a supported general document editor.
