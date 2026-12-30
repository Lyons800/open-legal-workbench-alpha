# Proposal DOCX target inspection: delivery evidence

Date: 28 October 2026. Implementation: `0503eab12b1c31e87f548aabbe95fcf97215e786`. Draft PR #29 is
based on unmerged PR #28 at `5a3821a5fa2cf5305e28a0036e93e73157b564ba`. This evidence is a separate
documentation checkpoint. Neither stack is merged; the separate self-host drafts are not included or
tested as a union.

## Delivered boundary

A current saved proposal version can inspect its exact original DOCX target. The authorized GET
reproduces the unchanged extraction, maps traversal provenance, verifies the declared main part and
reports a narrow resolved paragraph or a scoped unsupported result. Full-review source authority is
checked before parsing and again before disclosure, including parser failure. The parser runs
outside the database transaction, with per-process limits and a two-active-inspection owner cap.
There are no persistence writes, migrations, new dependencies or new engine runtime imports.

The browser shows loading, retry, resolved/unsupported and historical-version states. Source,
account, review revision and selected-version changes fence observations. An inspection result is
not preparation or editing authority. See
[ADR 0037](decisions/0037-proposal-docx-target-inspection.md) for the exact supported profile and
additive wire compatibility decision.

## Local verification

All final runs below exited zero. Heavy suites ran sequentially with the pinned Node 24.22.1 and
pnpm 10.20.0 toolchain. Tests used owned synthetic sources and repository-controlled disposable
PostgreSQL/browser runtimes, with no development database, client data or provider account.

| Command                                                    | Result                                                                                                                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                                               | Formatting, TypeScript, ESLint, dependency boundaries, production build and 80 generated schemas; 179 server/contracts, 83 script, 20 web and 22 Python tests pass, none skipped |
| `pnpm test:integration`                                    | 153 results pass, none skipped; actual PostgreSQL, sessions, HTTP and DOCX parsing                                                                                               |
| `LEGAL_BROWSER_SOURCE_BINDING_CAPTURE=1 pnpm test:browser` | 105 manual plus 15 assessment scenarios pass with zero retries; built CSP, Vite and forwarded localhost                                                                          |

The real endpoint resolves an owned DOCX without changing original bytes, proposal history, review
revision or outbox records. An uncited-source revocation during a parked parser failure returns
unavailable; a concurrent proposal revision conflicts. Domain and parser controls cover repeated
Unicode paragraphs, exact byte boundaries, generated separators, source/projection hash drift,
warning reproduction, unsupported structures, protection and malformed/unsafe packages. Actual Node
adapter tests cover defensive input copy, safe failures, concurrent refusal and capacity reuse.

Five new browser scenarios run under both built and Vite: second identical Unicode paragraph with
historical-version fencing; unsupported text with delivery retry; revoked lineage with a late
result; an equally authorized account switch with a late result; and alternate OPC main-part refusal
with unchanged original/extraction versions. Existing assessment and forwarded cohorts remain
enabled.

## Independent and visual review

Separate agents authored the application/HTTP boundary and browser workspace while the root agent
implemented contracts, pure mapping and parser integration. Independent actual-diff reviews covered
the application and repository, contracts, parser/adapter, provenance mapping and browser lifecycle.
Review caught an unsupported-configuration classification issue and an alternate-main-part decoy;
both were fixed before the final runs and gained controls. Test fixture and lint errors encountered
earlier were corrected; no retry or timeout budget was relaxed to obtain the final passes.

The impeccable context was loaded once and the manual detector run once. Its two font-size
advisories were on unchanged existing CSS lines; no new finding required a design change. Actual
built-browser screenshots at 1440, 768 and 390 pixels were opened and visually inspected: paragraph
status, action and expanded technical details remain readable without horizontal overflow. Captures
stay in ignored `.artifacts/proposal-source-binding/`, not committed fixture or client evidence.

Remote checks are reported by the draft PR for its current head; these local results do not assert a
remote CI result or certify a supported installation.

## Next acceptance boundary

Prove a distinct confined Node/WASM adapter without weakening the Python parser isolation profile,
then implement durable unapproved-candidate preparation with exact request/source manifests, fenced
attempts, idempotency, current authorization at commit, validation and crash/cancellation recovery.
The [candidate plan](plans/durable-document-candidates.md) owns that sequence. No candidate
creation, Apply, artifact approval/download, general editing, Microsoft Word acceptance or engine
adoption is claimed by this read-only slice.
