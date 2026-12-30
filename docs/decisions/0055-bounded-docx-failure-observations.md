# ADR 0055: Bounded DOCX failure observations

Date: 1 November 2026. Status: accepted and locally verified; exact-head CI pending. Extends
[ADR 0044](0044-docx-word-acceptance.md) without changing its acceptance requirements.

## Decision

Localize clean confined DOCX failures with a closed private observation, while preserving generic
application errors, exact source/byte validation and the existing confinement boundary. A failed
operation stays failed; a checkpoint cannot approve a candidate, establish Word compatibility or
turn a resource/identity/protocol failure into an accepted semantic refusal.

Workers emit metadata only after validating the exact request. Engine output remains discarded;
exception messages, stacks, XML/text, paths, author names and private handles are never copied into
the observation. Compile-time checkpoint and invariant enums describe the last explicitly marked
operation, not an inferred diagnosis obtained by parsing an exception. Successful cleanup does not
replace the checkpoint of an earlier failing operation.

The version-one `docx-runtime-failure-v1` envelope is at most 1,024 bytes. Its only fields are
`schemaVersion`, `kind`, `profileId`, `program`, `runtimeManifestSha256`, `requestSha256`,
`inputSha256`, `checkpoint` and `invariant`. Program-specific vocabularies and checkpoint/invariant
pairs are fixed. Digests bind the complete actual child request, actual original input for that
child and owner-pinned runtime manifest. The fresh-read child binds the final candidate bytes as its
input, rather than pretending those bytes are the source original.

The supervisor accepts an envelope only from a matching failed program with exact fixed stderr,
natural exit 1, clean resource counters, no timeout/overflow/cancellation and empty/reaped children.
It independently rehashes the input/request and checks the manifest. Failed stdout remains absent
from its response; only the validated closed observation can be retained. The host validates the
observation again against its captured, fully parsed invocation and completed scope cleanup. Unknown
fields, wrong identities, unsupported enum values, arbitrary messages and success claims fail
closed. Ordinary `ConfinedRuntimeError` messages remain `DOCX_RUNTIME_UNAVAILABLE`; diagnostic
metadata is a non-enumerable private property, not a product transport field.

Keep helpers in existing fixed assets. Add no mounts, network access, executable policy, dependency,
service, database migration or source-data export. CPU, memory, process, file and wall-clock limits
are unchanged. The profile ID and mutation/validation semantics remain unchanged; current source and
staged-bundle hashes change, so existing staged profiles require explicit restaging. Exact
profile/bundle identity checks are not waived.

## Independent measurement and historical integrity

An opt-in consumer under `experiments/document-engines/diagnostics-proof` uses the actual public
candidate adapter. Eleven fixed reference/control selections run by default; `--all` measures the
same complete 65-case owned corpus. The runner supports no baseline-recording action. It binds all
current enforcement assets and its own tooling, verifies immutable historical fixtures and harness
sources, and retains current request/source/engine/profile identities in a fresh private run.

A reviewed seven-file before/after transition supplements the complete enforcement inventory. All
other enforcement hashes must equal the historical measurement. Unknown, omitted or subsequently
changed assets refuse measurement rather than being silently excluded from the fingerprint. This
transition is evidence of an explicit source change, not a waiver for preservation validators.

Compare complete case/source/selection/replacement identities, expectations and measured outcomes
against the retained historical matrix. Prepared cases still require the unchanged strict adapter
validation, fresh confined reopen and separate owner-side whole-text/untouched-part audit. Failed
cases require the independently validated diagnostic and retain `cause: unclassified` in the
historical outcome comparison. A checkpoint localizes a failing operation; it does not establish the
underlying engine root cause.

CI keeps a distinct historical gate: execute the unchanged original runner and original comparator
from immutable commit `703bceaf12c10305cd859faedbad2134df88f376` in a disposable detached checkout,
using only the already verified pinned engine payloads and build receipt. No previous application
data, configuration or credentials are copied. Retain its bounded report, remove the owned temporary
checkout and run the new diagnostic consumer separately. The old comparator's source-integrity
checks and tracked baseline remain unchanged.

## Verification and limits

Behavioral tests cover framing, duplicate/unknown fields, forged request/input/manifest identities,
cross-program checkpoints, arbitrary messages, forged success, resource/lifecycle/cancellation
events, non-enumerable errors, vocabulary parity, reviewed source transitions and historical case
regressions. Actual confined reference and full-matrix results belong to the exact topic head.

Local full-matrix verification preserved all 65 outcomes: 12 prepared operations, 17 required early
source refusals and 36 clean failed operations. Every prepared operation passed strict validation,
fresh confined reopen and the independent whole-text/untouched-part audit. All 14 candidate-process
failures reached `source-structural-bind`; all 22 fresh-read failures reached
`fresh-refusal-policy`. The immutable historical runner and unchanged original comparator separately
passed. Both measurements used the pinned engine and owned fixtures on the supported Linux host.

`pnpm check`, 265 disposable-cluster integration tests, eight Node/four Python diagnostic controls,
and the existing acceptance/protocol/policy controls passed locally. Two independent agents reviewed
the production boundary; the root also reviewed the new consumer and source transition. No raw
candidate bytes or private run artifacts are committed. Exact-head CI is assessed separately after
publication.

Broader acceptance remains blocked. Do not remove a guard on the strength of this observation; any
functional/profile change needs a separately reviewed preservation argument and full corpus
evidence. Native macOS Word and artifact approval/export remain separate gates. See the
[experiment guide](../../experiments/document-engines/diagnostics-proof/README.md).
