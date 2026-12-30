# Project guide

[Docker quickstart](../README.md) · [Developer prerequisites](development.md)

This development branch includes database migrations through **27**. The
[November consolidation record](releases/2026-11-05-consolidated-alpha.md) documents a historical
schema 15–23 checkpoint. Earlier delivery reports describe the revisions they tested.

## Project index

- [Product brief](../PRODUCT.md): users, scope and confirmed constraints.
- [Design system](../DESIGN.md) and [Ace workspace design plan](plans/ace-workspace-design.md):
  shared controls, responsive working surfaces and the selected Lightbound/Langdock direction.
  [Delivery evidence](ace-workspace-design-delivery.md) records the presentation scope and
  verification; the [earlier foundation](plans/workspace-design.md) retains its original scope.
- [Architecture](architecture/overview.md): deployment and dependency boundaries.
- [Domain and authorization](architecture/domain-and-authorization.md): data ownership and access
  invariants.
- [Decisions](decisions/README.md): accepted choices and unresolved adoption gates.
- [Legal operating-system plan](plans/legal-os-platform.md): workspace structure, platform objects
  and parallel delivery.
- [Self-host alpha plan](plans/self-host-alpha.md): isolation, preflight, packaging and restore
  gates.
- [Container runtime](../ops/self-host/container/README.md): pinned image staging, confined
  execution and independent clean-runner verification;
  [delivery evidence](container-release-delivery.md) distinguishes image proof from firm
  installation acceptance.
- [Compose administration](../ops/self-host/compose/README.md): verified package, explicit
  local-root install/identity/start/stop, same-schema artifact replacement and fresh-target restore.
  Actual [shipped-package acceptance](compose-administration-delivery.md) passed at its recorded
  immutable checkpoint; the API's declared outbound topology differs from the earlier container
  proof.
- [Administrator pilot kit](../ops/self-host/compose/acceptance.md): private exact-version
  observations, an [actual firm IdP/TLS profile](../ops/self-host/compose/firm-identity.md),
  packaged local revocation and [encrypted recovery custody](../ops/self-host/compose/custody.md).
  Actual independent firm acceptance remains pending; see the
  [delivery boundary](administrator-acceptance-delivery.md).
- [Native runtime bundle](../ops/self-host/bundle.md): allowlisted assembly, verification and
  explicit launchers; [recovery rehearsal](../ops/self-host/recovery.md) covers isolated restore and
  schema upgrades.
- [Roadmap](roadmap.md): dependency-ordered work with observable exit criteria.
- [Optional table assistance](table-assistance.md): durable exact-source suggestions, explicit
  selected-cell batches, browser inspection and version-bound human answers with saved provenance.
  [Batch delivery](selected-cell-assistance-delivery.md) separates source and artifact acceptance.
- [Matter conversations](matter-conversations.md): private multi-turn questions with exact
  ancestor/evidence binding, explicit previews and retained citation inspection.
- [Matter assistant and notes](matter-assistant.md): selected exact-source questions, inspectable
  citations, durable progress and explicit editable notes; manual notes work without a model.
- [Active delivery](plans/README.md): implementation evidence and the next complete workflows.
- [Matter knowledge](plans/matter-knowledge.md): implemented content search, exact evidence capture
  and human evidence-backed notes under the documented source restrictions.
- [Workspace guide](workspace.md): matter navigation, exact links and saved-work continuation.
- [Personal tasks](tasks.md): My work, matter tasks, review binding and safe save recovery.
- [Review tables](review-tables.md): reusable criteria, exact-source answers and cell review.
- [Library](library.md): publish independently authored firm criteria, inspect exact versions, adopt
  into authorized matters and retain immutable origins; create a manual review table from an exact
  publication and selected document versions in one transaction; discover existing matter criteria
  under their original source restrictions.
- [Edit proposals](edit-proposals.md): exact source targets, replacement versions and human
  decisions.
- [Candidate preparation](workspace.md#preparing-a-document-candidate): saved proposal progress,
  cancellation, independent text comparison and saved reviewer observations on private, unapproved
  candidates; execution is opt-in.
- [Broader DOCX and Word acceptance](../experiments/document-engines/acceptance-proof/README.md):
  measured owned corpus, explicit runtime gaps and exact-bound Mac Word review packets; broader
  acceptance remains blocked and native observations pending.
- [Complete first workflow](first-slice.md): the reviewed-DOCX acceptance specification.
- [Independent operation](architecture/deployment.md): installation shape and acceptance gates.
- [Research](research/README.md): findings, limitations and the 70-source register.
- [Contributing](../CONTRIBUTING.md): development and review conventions.

## Development

Use Node 24 LTS, pnpm 10.20.0, Python 3.11+ on Linux, and PostgreSQL 16 or 17 server binaries for
the current verification matrix. `.node-version` pins the CI runtime. The current local verification
uses PostgreSQL 17 and Python 3.13. Check the [Linux prerequisites](development.md#prerequisites),
including GCC, GNU readelf and Bubblewrap for verification. Run as an unprivileged user. No cloud
account, model key or client document is required.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:source
pnpm test:integration:source
pnpm dev
```

Open **http://127.0.0.1:5178** on the development machine. `pnpm dev` creates a private PostgreSQL
cluster in `.local/development` on first use, applies explicit development migrations and creates a
local developer identity only for that fresh cluster. Later starts retain matters and files and
never reseed the database. The API binds loopback port 4310; the browser dev server uses 5178.
Ctrl+C stops the owned services and preserves development data.

Click **Open local workspace**, create a matter and add a fictional TXT file containing "The tenant
must give 30 days of written notice." Search for "notice" and select the match to inspect the
passage. **Overview** shows recent files and counts in the mixed workspace. Open **Reviews** to
resume cases or capture an evidence-backed finding. See the [workspace guide](workspace.md) for mode
differences. Sessions survive API restarts. Signing out revokes the current session.

Keep both local servers on loopback. The development identity is for a trusted machine.
[Mixed-file questions](unified-local-workspace.md) send the question, preceding question for a
follow-up, file labels and selected passages to the configured worker. The shared developer identity
can reopen saved questions and source excerpts. Separate durable model workflows can store response
receipts in PostgreSQL. Revoking access does not delete retained data.

The [processing-permission operator](processing-permissions.md) can configure and audit explicit
processor approvals separately from source reading. The
[durable review-execution boundary](durable-review-execution.md) now records manifests, invocations
and raw response receipts with fenced recovery. The optional [assessment backend](assessments.md)
adds a versioned API, verified HTTPS adapter, separate credential-bearing worker, immutable
validated results and atomic human promotion. It is disabled by default and has not been accepted
against a live model account. No processor configuration or model account is needed for manual work.
See the [browser review guide](assessment-review.md) for the working experience and recovery
behavior.

The [offline acceptance experiment](../experiments/model-review/README.md) adds owned synthetic
development fixtures, reproducible request bindings and private receipt inspection. It makes no
provider call and does not establish legal quality or real-account controls. Its
[research protocol](research/assessment-evaluation.md) keeps those later acceptance gates explicit.

The [private review collection guide](../experiments/model-review/review-scorecards.md) adds frozen
references, individual reviewer sheets, preserved originals, third-person adjudication and
descriptive scorecards. It records qualification and independence as unverified attestations; it
does not certify reviewers or establish legal acceptance.

The [private case guide](../experiments/model-review/private-cases.md) adds bounded normalized-text
imports, declared provenance and evaluation use, complete inventory identities and explicit private
review bindings. It makes no extraction, verified-rights or certified-holdout claim.

The [DOCX evaluation guide](../experiments/model-review/docx-cases.md) adds retained original bytes,
separate extraction identities and real parser reproduction before private preparation. Mechanical
verification preserves warnings and does not establish human extraction fidelity or legal
completeness.

The [human fidelity guide](../experiments/model-review/extraction-fidelity.md) adds private
DOCX/text comparison folders, scoped reviewer observations and separate scorecard summaries. Reviews
retain sampled coverage, exclusions and discrepancies as unverified human attestations.

The [web fidelity workspace](extraction-fidelity-review.md) brings an isolated original DOCX preview
and exact extracted text into one source workspace, with authenticated, append-only scoped
observations. The preview is approximate and does not establish Word fidelity or legal acceptance.

The [web fidelity admission guide](../experiments/model-review/web-admission.md) connects complete
web review-history exports to exact private DOCX case versions. An explicit offline decision and
fresh original/extraction reproduction gate the new admitted review-packet path. Exporting a
comparison does not itself admit a case or authorize model processing.

This is an explicit **local development profile**, without remote exposure. The database uses a
private Unix socket and the API uses a constrained nonowner application role. Do not put
confidential client data into this development installation. See
[development and verification](development.md) for prerequisites, lifecycle and limitations.

For an archive or new Git history, use the `:source` commands above. They list the excluded
historical test files. See [the release checklist](source-release.md#rehearsal) for the additional
checks required from the original history.

`pnpm check:source` checks formatting, lint, import boundaries, schema drift, strict compilation,
the web build, Node tests and real Python extraction tests. `pnpm test:integration:source` creates
and removes its own disposable PostgreSQL cluster; it never uses the development cluster. Tests use
synthetic inputs.

The committed browser regressions use the real application, worker and their own fresh database.
They can run alongside the development workspace:

```sh
PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install --only-shell chromium
pnpm test:browser
```

See [browser verification](development.md#browser-regression-suite) for prerequisites, focused runs,
scenario coverage and synthetic-only failure diagnostics. Browser installation is explicit;
`pnpm check:source` type-checks the tests without needing browser binaries.

```sh
pnpm contracts:generate  # intentionally update versioned JSON schemas
pnpm test              # compile and run the domain tests
```

## Native release proof

The native Linux x86-64 bundle combines the current product with complete schema/role preflight,
private composition secrets, API/database readiness and isolated ingestion plus API document
parsing. Its launcher verifies the exact inventory before starting API, ingestion or explicit
operators. The [bundle guide](../ops/self-host/bundle.md) and
[recovery runbook](../ops/self-host/recovery.md) explain reproduction and limits. It needs no hosted
control plane or model account.

The [container continuation](../ops/self-host/container/README.md) adds a pinned minimal image and
separate fresh-runner startup/restart/restore verification under ADR 0048. Exact-commit image
results belong to its draft PR. The
[Compose administrator continuation](../ops/self-host/compose/README.md) adds a Python-operated
package and persistent owned lifecycle. Actual installation, two-artifact replacement and fresh
restore passed the [recorded synthetic checkpoint](compose-administration-delivery.md); later heads
require their own CI. Independent administrator signoff, real firm identity/TLS, encrypted
recovery-key custody and supported confidential operation remain gates. Broader DOCX/native Word
acceptance still gates artifact approval and export.

## Repository shape

```text
apps/web/                  browser source and evidence workspace
apps/server/src/           application operations, domain modules, HTTP and PostgreSQL adapters
packages/contracts/       shared wire schemas and generated JSON Schema
services/documents/       bounded, versioned text/DOCX extraction process
scripts/                  repository checks and schema generation
tests/browser/            real browser regressions and scoped synthetic fixture controls
experiments/model-review/ offline assessment preparation and acceptance evidence
docs/architecture/        domain boundaries, trust model and integration contracts
docs/decisions/           architecture decision records
```

API and worker have separate executable compositions and share owned application/domain contracts.
Keep business modules inside the server until another consumer justifies extraction. Document
editing and supported installation remain gated by their experiments.

The [identity and worker guide](identity-and-worker.md) documents the configurable OIDC profile,
explicit operator provisioning, restricted SQL role and worker commands. No real firm identity
provider or production installation has been connected or validated.

## Product commitments

- One matter, document and evidence model across human and agent actions.
- Immutable originals and version-bound citations and edits.
- Authorization at action execution, disclosure and commit, including inherited source restrictions
  and revocation.
- Full browser workflows with Word and existing firm systems as compatible surfaces.
- A supported, independent installation and explicit local or cloud processing profiles.
- Public interfaces, exportable data and institution controls in the open distribution.

Original code is licensed under [Apache 2.0](../LICENSE). Third-party code, models, fonts and source
data retain their own terms. Editor and runtime dependencies remain subject to the documented
adoption gates.
