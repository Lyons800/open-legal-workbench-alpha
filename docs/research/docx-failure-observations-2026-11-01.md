# DOCX failure observations: evidence and diagnostic design

Research checked **1 November 2026**. This is engineering failure localization using original owned
fixtures, not legal-quality or native Word acceptance. The implementation boundary is
[ADR 0055](../decisions/0055-bounded-docx-failure-observations.md).

## What the historical evidence establishes

The
[retained 65-case report](../../experiments/document-engines/acceptance-proof/results/acceptance-proof.json)
measures 12 prepared operations, 17 early source refusals and 36 clean failed processes: 14 in the
candidate process and 22 in the later fresh-read process. The classifier binds the exact bundle and
resource/lifecycle evidence. It does not expose the failing instruction or underlying cause.

The candidate process includes mapping, mutation, save and an internal reopen. Therefore a
candidate-process exit does not establish that mutation was attempted. Conversely, the later
fresh-read process runs after strict independent package validation and final-byte projection. It
may still fail a structural, manifest or refusal-policy check after successfully opening the file.
The public adapter withholds a result, so these failures do not reach the owner-side supplementary
audit and do not become accepted pairs.

## Two source-supported hypotheses

The independent Python OPC projection includes richer paragraph properties and table contexts than
the engine's deliberately narrow structural read. The same-session bridge requires complete exact
correspondence between eligible source anchors and engine rows. That makes an untouched richer
paragraph a plausible mapping failure even when the selected notice is plain text. The completed
65-case measurement localizes all 14 candidate-process failures to `source-structural-bind`,
including the styles, table, numbering, section and combined examples. It does not identify which
missing row or engine behavior caused the gap.

The bridge accepts three closed refusal categories, while the later read-only worker requires every
refusal to be `unsupported_part`. Independent read-only inspection found excluded main-story
paragraphs in every historical fresh-read failure. The completed 65-case measurement localizes all
22 later fresh-read failures to `fresh-refusal-policy`, including footnotes, simple fields and
inherited revisions. This establishes the failing check in those executions; feature preservation
still needs separate evidence. Neither finding authorizes deleting an assertion or narrowing a
projection to make a result pass.

The tracking-absent/on/off fixture family also contains inherited insertions and deletions in every
original. Its results cannot isolate revision-recording settings by themselves. A later independent
controlled derivative can isolate that variable without altering a historical fixture.

## Why closed observations instead of logs

OWASP recommends treating event data from another trust zone as potentially malicious, excluding
sensitive information and testing logging failures and injection. This supports a constrained
observation channel rather than forwarding arbitrary engine stderr or exception strings.
[OWASP Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html).

Our response is an engineering inference: fixed compile-time checkpoint/invariant codes, exact
request/input/runtime hashes, bounded canonical framing and independent supervisor/host validation.
No text, XML, file paths, private handles, stack traces or exception-derived strings enter that
envelope. A natural exit 1 with clean resource/lifecycle evidence remains a failed operation. An
unrecognized observation cannot become success, a semantic refusal or artifact approval.

The existing profile's memory/CPU/process/file/network restrictions and all preservation guards stay
unchanged. Source and staged-bundle hashes do change; a complete current inventory and reviewed
before/after transition make that change explicit. A separate immutable historical checkout still
runs the original acceptance runner and integrity comparator. Current outcome equality is not a
claim that the instrumented implementation has the old source hash.

## Next evidence

The full diagnostic measurement retained exact identities and all historical outcomes: 12 prepared,
17 required early refusals and 36 failed closed. Every prepared case also passed the independent
whole-text/untouched-part audit. The immutable historical runner and unchanged original comparator
separately passed. These checkpoints justify focused follow-up experiments, not a capability change.

For any later capability change, specify the mapping/refusal policy, prove untouched-part and exact
target preservation, rerun the full corpus and collect native Mac Word observations on the actual
new prepared bytes. A pilot firm is unnecessary for this owned synthetic experiment; general legal
usefulness and confidential operation remain separate acceptance gates.
