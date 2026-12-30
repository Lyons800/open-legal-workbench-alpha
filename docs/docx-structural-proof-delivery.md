# Structural DOCX first-gate delivery

28 October 2026. Private draft PR #23, implementation `8d29c2ff8239874554d5e78065cd34e6036ad8f9`,
stacked directly on `feat/source-bound-proposals` at `544a65833caed2c566cf8b45a865b47a5763f526`
(draft #21). Implementation and this delivery record use separate commits. The parallel file-secret
prerequisite is draft #22 above parser isolation #20; these stacks remain unmerged and are not
transitively included in each other.

## Outcome

The first structural editing gate is **no-go for pinned Docxodus 14.2.0**. The independently
verified source projection yields 15 distinct version-bound anchors across four owned synthetic
controls. The engine provides no verified source-path-to-live-session-handle bridge: zero bindings
resolve, all 15 remain unresolved, and no engine mutation, save or candidate is attempted. A passing
evidence harness reproduces this blocked capability; it is not an editing success or a releasable
artifact.

[ADR 0029](decisions/0029-structural-docx-proof.md), the
[pinned-source research](research/docx-structural-targeting-2026-10.md),
[reproduction guide](../experiments/document-engines/structural-proof/README.md) and
[retained machine report](../experiments/document-engines/structural-proof/results/bridge-proof.json)
define the measured boundary. The source proposal remains usable for review, with its extraction
coordinates separate from an OOXML edit target. No application route, worker, table, public wire
contract, approval/download action or editor is added.

## Verification and review

Local pinned Node 24.22.1/pnpm 10.20.0 gates completed with exit 0:

| Gate                           | Evidence                                                                                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                   | Formatting, lint, TypeScript, boundaries, contracts and builds; 162 compiled Node, 83 script, 20 web and 12 Python tests; 76 schemas unchanged |
| `pnpm document:proof --record` | 16 independent Python controls and six actual pinned-engine cases; four fixture probes and 15 unresolved anchors, zero candidates              |
| Legacy preservation            | All 40 original fixture hashes verified; original fixtures, legacy checker and both historical report sets absent from the change list         |
| Bundled document rendering     | Four original controls and one handcrafted validator control rendered; all five single-page PNGs opened and inspected                          |

The independent validator distinguishes the selected second repeated paragraph from its identical
neighbour and rejects a change to both. Other controls cover stale bindings, UTF-8 boundaries,
changed settings/relationships/content types, forged orphan targets, unsupported ancestor/property
revisions, malformed text leaves, XML entity/DTD and complexity limits, meaningful custom-XML
whitespace, namespace meaning and document-level comments/instructions. It compares complete package
inventories and everything outside precisely one paragraph, with explicit
`intraTargetFormattingVerified: false` and `wordCompatibilityVerified: false`. It is not complete
ECMA-376 validation or authority to apply edits.

The engine author independently reviewed the OPC boundary, and a fresh separate reviewer inspected
the actual staged 17-file implementation, experiment, workflow and documentation diff. Findings led
to ancestor/scope checks, counting comments/instructions, reachable-story verification, strict text
leaves, preserved meaningful whitespace and document-level XML metadata. The reviewer replayed its
original adversarial probes: the legitimate second-occurrence control passes; collateral custom-XML
whitespace and trailing PI changes refuse. Both findings were resolved before commit. The reviewer
did not claim to run the full foundation suite.

The document skill supplied the bundled renderer workflow. Its workspace-dependency discovery tool
was not exposed; the exact bundled runtime path was recovered from the repository's existing
LibreOffice control and verified on disk. No system desktop LibreOffice was substituted. The four
source controls and handcrafted validator control each produced one page, all opened with the image
viewer. Visible body/cell/header placement and the second-occurrence text control are bounded
observations. The Unicode receipt emoji uses a font fallback; no font-resolution or visual-fidelity
certificate is claimed. None of these files is an engine-generated candidate. Render intermediates
remain ignored under `.artifacts/docx-structural-proof/visual/` and are not product assets.

## Next gate and outstanding evidence

The smallest next dependency is a reviewed read-only structural mapping from the same live engine
session, carrying exact part/QName path, handle, session revision and text/hash. It must be built
and tested consistently through C#, WASM and TypeScript before repeating this proof. The current
host has no .NET SDK; no unbuilt source fork or SDK download is included in this result. The first
gate failed, so the proposed 50-input tracked-edit matrix and candidate publication were not
attempted.

Complete engine supply-chain rights, inside-target preservation, tracking-setting correction,
receipted revision decisions, fenced/idempotent candidate persistence, Word Windows/Mac/web, browser
integration and supported self-host installation retain separate acceptance gates. No real client
source, existing database or real provider is used. This offline harness is not a sandbox for
untrusted uploads.

The new CI workflow reproduces the same first-gate evidence using only the existing isolated pinned
runtime, with lifecycle scripts disabled. CI remains pending because the account billing/spending
restriction prevents job startup, as previously reported and accepted by the user. No CI pass,
Ubuntu proof, PR merge or deployment is claimed. There are no product persistence, HTTP, identity or
browser behavior changes in this branch, so those integration/browser suites were not repeated; the
separate self-host branch ran its applicable full suites.
