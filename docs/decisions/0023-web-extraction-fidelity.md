# ADR 0023: Authorized browser extraction fidelity workspace

Status: implemented boundary; browser rendering is approximate, and legal acceptance remains
unassessed.

## Decision

Extend the source workspace with an original DOCX preview beside the exact stored extraction, and
append-only scoped reviewer observations. Preserve the offline E5 experiment and its artifact
formats. Production code does not import experiment modules, import private evaluation bundles,
admit cases or alter scorecards. The production module is a second consumer of the E5 review
vocabulary, with authenticated attribution and live source authorization as additional boundaries.

Use the existing modular monolith: pure review validation in an extraction-fidelity module,
authorized application operations, PostgreSQL repository and additive HTTP contracts. Existing
strict v1 contracts and endpoints retain their meanings. New named contracts describe fidelity
bindings, observations, workspace reads and submissions.

## What a review means

Bind each record separately to the original version, original SHA-256/length, extraction version,
exact text SHA-256, extractor/configuration and warning digest. Attribute principal and time on the
server. Preserve all observations rather than replacing a mutable approval flag. A new observation
does not reconcile disagreement or certify reviewer qualifications, source intent or legal meaning.

Record comparison scope, intended revision state, application/version, displayed revision view,
coverage, completion, attestations, eleven feature checks and discrepancy findings. Reasons
accompany assessed checks. Feature warnings prevent a reviewer from marking a known feature
inapplicable. Complete observations require explicit coverage, known revision conditions,
attestations and no unassessed checks. Findings must correspond to discrepancy checks; optional
extraction quotations resolve exact half-open UTF-8 byte ranges without Unicode normalization or
fuzzy matching. Original locators remain human descriptions rather than verified page or OOXML
mappings.

The authenticated user still self-attests that a comparison happened. The server cannot prove what
an external Word installation displayed, nor that a reviewer assessed every applicable feature.
Descriptive statuses preserve partial work, samples, exclusions and discrepancies. They never
establish legal acceptance or automatic case admission.

## Preview isolation

Adopt docx-preview only as an auxiliary read-only preview, subject to the
[renderer research](../research/browser-extraction-fidelity.md). It is not an editor adoption or
proof of Word fidelity. No document or rendering request leaves the self-hosted workspace.

Fetch the existing authorized original route, cap actual response bytes and verify the retained
length and SHA-256 before rendering. Validate the archive before passing it to the pinned renderer.
Keep untrusted document styles in a dedicated script-free iframe, sandboxed without script
permission. Its separate CSP forbids scripts, network connections, nested frames, objects, forms,
fonts and external images; only inline styles and data images are permitted. The parent adds only
same-origin frame permission and retains its existing script/style policies. Disable embedded fonts,
altChunks and active links. Sanitize the rendered DOM before attaching it. Never use external viewer
services or send the original to a model.

Approximate preview limitations remain adjacent to the comparison and require acknowledgment.
Reviewers can download the exact authorized original to inspect unsupported features in an approved
local application. Preview pagination is not a canonical original locator.

## Authorization and recovery

Both workspace reads and review appends check current firm, matter and source authority. Writes lock
authoritative records and persist review plus outbox event atomically. The application role can
select and insert review records; it cannot update or delete them. History is bounded to one hundred
records per source, without silent truncation.

Scope retry tokens to principal and document, and compare a canonical argument digest. An identical
retry returns its existing record; a changed submission with the same token conflicts. Reauthorize
before replay so revoked users cannot recover confidential receipts through idempotency.

The browser hides the preview, extraction, form and history while revalidating access on workspace
reentry, refresh or browser focus. Abort obsolete reads and invalidate late mutation callbacks.
Successful revalidation can preserve a draft; denial evicts its source and review content. A save
with an uncertain outcome freezes its submitted arguments and retries the same request identity.

## Verification

Use owned DOCX fixtures and fabricated observations. Cover exact binding, UTF-8 boundaries,
validation and descriptive outcomes; cross-firm/matter/source denial; changed and revoked retries;
immutable append/history and restricted-role grants. Verify real rendering, parser notes,
save/reload, uncertain-write recovery, revocation and late responses under built CSP, Vite and
forwarded localhost. Check external relationships remain inert and inspect desktop, tablet and phone
views. These checks establish implementation behavior, not document-engine or legal acceptance.
