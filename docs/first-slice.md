# First complete workflow

Status: local source/evidence, durable ingestion, protocol-tested identity and persisted human
review findings/decisions are implemented. This specification also defines the remaining
model-review, document-editing and complete artifact-acceptance work. Manual review is an
intermediate deliverable, not completion of the model-review operation below.

## User outcome

A lawyer opens a matter, uploads an owned synthetic NDA and amendment, reviews a small set of
findings against a supplied playbook, inspects each quoted source, accepts a targeted proposal and
exports a genuine tracked-change DOCX. The run survives worker termination. A colleague whose source
access is revoked cannot obtain the source or the resulting restricted work product.

Use separate UK and Irish fixture profiles with explicit governing-law metadata. This slice
evaluates document review against a supplied playbook; it does not claim comprehensive legal
research coverage in either jurisdiction. Do not add a web corpus, arbitrary code execution or
automatic email sending to this flow.

## Reviewable build order

| Change                        | Implementation                                                                                               | Evidence required before proceeding                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Persistence boundary       | PostgreSQL migrations, owned repositories, revision compare-and-swap, transaction/outbox and local blob port | Fresh isolated database; rollback; two competing claims; stale commit rejection; originals verified by digest                               |
| 2. Identity and matter access | Authenticated principal mapping and authorized application operations; authoritative lineage loading         | Two synthetic identities, restricted sources, cross-matter and cross-firm negative cases; application database role cannot bypass isolation |
| 3. Real ingestion             | Streaming upload, immutable original, bounded parser adapter and extraction-version storage                  | Actual owned DOCX and amendment; time/size/resource limits; malformed document; parser retry creates no duplicate version                   |
| 4. Evidence workspace         | Browser shell with source list, document inspection, exact evidence and run state                            | Real API and stored versions; keyboard navigation, accessible error/retry states; unauthorized metadata absent                              |
| 5. Review operation           | One model adapter, supplied playbook, structured findings and exact source references                        | Real model run; unsupported quotations rejected; missing evidence explicit; deterministic adapters confined to tests                        |
| 6. Document mutation          | Chosen engine behind versioned edit commands and an artifact repository                                      | Engine experiment passes; reject stale target; preserve numbering, comments and inherited tracked changes; exported DOCX reopened in Word   |
| 7. Approval and recovery      | Scope-bound approval, authorized artifact commit, cancellation and persisted restart                         | Crash at each transition; lease replacement; revoked access after approval; no duplicate committed artifact                                 |

Run document-engine and runtime experiments while the persistence work proceeds; they are adoption
decisions, not reasons to entangle those libraries with the domain. See
[editor selection](decisions/0007-document-engine-adoption.md) and
[execution](decisions/0005-execution-and-runtime.md).

## Command and data flow

Name public application operations around intent: create matter, ingest document, start review,
inspect evidence, propose edit, approve artifact and export artifact. Publish HTTP contracts when
these operations have real consumers. Transport DTOs must not expose repositories, database rows or
parser/editor internals.

The first transaction records a versioned review request and an outbox message. A worker claims the
persisted run with a fencing token and loads the initiating subject's current authority. It fetches
only authorized immutable inputs, invokes the parser or model outside the transaction, and records
the response as an unapproved result. On commit it rechecks authority, input identities and current
lease ownership. Artifact state, run state and the local receipt commit together.

Inspection resolves the stored historical evidence and authorizes disclosure again. An edit proposal
has a separate version-bound editing anchor; extraction byte offsets are not editing coordinates.
Approval binds the exact candidate, input set, operation parameters and policy context. Export
rechecks authority and returns an authorized new artifact; it never overwrites the original.

## Workspace experience

The first screen should make the matter, current artifact, sources and active work clear. Keep the
source passage adjacent to the finding and proposed change. Show extraction warnings, stale
versions, missing evidence and pending approvals as actionable states. Users must be able to stop
work, inspect what completed and continue without losing review decisions. A model transcript can
supplement this workspace; it cannot be its only navigation or source of truth.

Design the inspection flow before choosing the frontend shell. Evaluate actual rendering, keyboard
use and large-document behavior in the browser. Keep internal lease details out of ordinary product
copy while exposing useful run history.

## Acceptance record

Record code, model, prompt, parser, editor and fixture versions. Preserve the original, extraction,
findings, proposals and exported artifact for reproducible inspection. Have a legal reviewer assess
material omissions and correction time; automated evidence checks only establish mechanical
integrity.

The acceptance run must include a restart between computation and publication, an external edit
simulated by a new immutable version, permission removal after approval and restore onto a clean
test installation. Document any unproven step. Passing this workflow establishes a platform slice,
not parity with Harvey or Legora. The [roadmap](roadmap.md) expands it into the full workspace.
