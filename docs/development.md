# Development and verification

## Prerequisites

For the [Docker preview](../ops/preview/README.md), use a Linux arm64 or amd64 Docker host. Docker
Desktop on Apple Silicon works without installing developer tools on macOS.

For the source verification commands below, use **Linux x86-64** with Node 24, pnpm 10.20.0, Python
3.12 or 3.13 at `/usr/bin/python3`, PostgreSQL 16 or 17 and Bubblewrap. The native parser tests
check x86-64 library paths and syscall rules. On arm64 those tests stop with “The parser sandbox
platform is unavailable.” Use the Linux x86-64 environment to verify this boundary.

Container packaging tests also compile the owned parser launcher and check its ELF library and
hardening contract. Install GCC at `/usr/bin/gcc` and GNU `readelf` for source verification. These
are test/build prerequisites; the final image uses a separate pinned compiler stage and contains
neither compiler nor development packages. See
[ADR 0049](decisions/0049-procless-container-parser.md).

PostgreSQL discovery checks `LEGAL_POSTGRES_BIN`, `pg_config --bindir`, common Linux installation
paths and `PATH`. An invalid explicit override fails rather than silently selecting another cluster.
Set `LEGAL_POSTGRES_BIN` to a binary directory, not a connection string. No cloud services or model
credentials are needed.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:source
pnpm test:integration:source
pnpm dev
```

In a full Git checkout, run `bash scripts/prepare-recovery-store.sh` after installing the current
dependencies and before the first full integration or native recovery run. It installs schema 25's
frozen dependencies in a temporary directory with lifecycle scripts disabled. The historical build
runs offline against that store. The source-only commands above do not require Git history.

The separate [native release guide](../ops/self-host/bundle.md) documents the pinned Node runtime,
Linux isolation prerequisites and assembled artifact. Its manual profile requires Python 3.12 or
3.13; the local development profile retains the Python 3.11+ requirement above.

## Local application

Open `http://127.0.0.1:5178` and choose **Open local workspace**. Create a matter with one of the
four jurisdiction profiles. Upload a DOCX or strict UTF-8 text file up to 5 MiB. Read the
extraction, select text or locate an exact quotation, save the passage and resolve it again. Uploads
are durably queued and processed by the separate worker; status and cancellation remain available
after a page reload. Source details expose extraction warnings and original-file download.

Choose **Reviews** to create a case from one to eight sources and optional review instructions. Save
passages in Sources first, then use those exact passages to support a finding. Retain, dismiss or
mark findings unreviewed and record an optional decision note. Reloading preserves cases, findings
and attributed history. Concurrent changes ask you to check the latest revision while keeping your
draft. Switching sections preserves unsaved work; switching matters clears it.

Review inputs are fixed to their original and extraction versions. A later extraction does not
retarget saved evidence. Every contributing source controls access to the whole case, including
sources never cited in a finding. The current limits are eight inputs, 200 cases per matter, 200
findings per case and 1000 decision events per case; shared capacity is operational metadata as
described in [ADR 0012](decisions/0012-evidence-backed-reviews.md).

The display is extracted text, not a faithful DOCX page preview. DOCX tables are flattened, revision
handling is explicit, and omitted headers, notes and comments produce warnings. This does not edit a
Word document, validate a legal proposition or run model review. See the
[document service](../services/documents/README.md).

The development command prepares only `.local/development`. Its PostgreSQL server uses a private
Unix socket without a TCP listener. Initial setup is explicit and creates one developer only in a
newly initialized cluster. Subsequent starts keep all state. The HTTP entry point itself never
migrates or seeds. `pnpm db:migrate` applies migrations to this existing private development cluster
and stops it. Stop its owning dev command first; competing instances are rejected.

Local previews may use a changing `http://localhost:<port>` address. The local-only HTTP profile
accepts canonical literal loopback hosts (`localhost`, `127.0.0.1`, `[::1]`). A supplied Origin must
match that host or carry the browser-controlled `Sec-Fetch-Site: same-origin` value through a
loopback proxy that rewrites Host. Other local ports marked `same-site`, cross-site requests and
non-loopback authorities remain denied; POST still requires Origin. Forwarded headers never grant
trust. The HTTPS OIDC profile continues to require its exact configured public origin.

The API runs on loopback 4310, Vite on 5178. Compiler watch, API/worker restart and browser hot
reload support source changes. Interrupt the command to stop its services. Persisted opaque sessions
survive API restarts. Sign-out revokes the current session; a page reload never creates a session
implicitly. Sessions expire after eight hours absolute or thirty minutes idle. Current principal,
firm and external mapping are checked at use.

Local development is not a production identity configuration. The API requires its explicit local
flag and private application database. Do not publish that mode through a tunnel or reverse proxy.
The separate [identity and worker guide](identity-and-worker.md) documents the configurable HTTPS
OIDC profile and remaining real-tenant and installation gates.

## Tests and temporary browser verification

For an archive or new Git history, use the `:source` commands above. They list the excluded
historical test files. See [the release checklist](source-release.md#rehearsal) for the additional
checks required from the original history.

`pnpm check:source` runs the browser build, domain/contract tests, actual Node-to-Python extraction
and Python parser tests. `pnpm test:integration:source` starts a new temporary PostgreSQL cluster,
runs actual repository/HTTP/parser tests and stops/removes only that cluster. It ignores existing
development or production database settings.

Integration tests cover concurrent claims, stale workers, transactional outbox rollback, immutable
bytes/hashes, multiple extractions, cross-matter/firm access, source revocation and restart
persistence. Database access is application-enforced; row-level security and real-tenant identity
validation are not claimed. Internal SQL credentials are trusted and do not constitute per-user
access credentials.

For manual browser verification without populating a persistent developer workspace:

```sh
pnpm build
node scripts/development.mjs --temporary
```

This starts a fresh temporary database and removes it after a verified stop. Use owned synthetic
fixtures; `scripts/create-synthetic-docx.py` creates a small test DOCX. Screenshots and browser QA
metadata are local ignored artifacts. Automated browser results do not replace Word fidelity or
lawyer review gates.

The manual-review slice has passed the full isolated PostgreSQL/HTTP suite (77 results), including
concurrent revision checks, immutable historical evidence, late outbox rollback, source revocation
and restart persistence. Actual browser acceptance covers case/finding creation, decision history,
stale-write recovery with preserved drafts, in-flight section switching and reload in both Vite and
the built application under its CSP. A forwarded localhost preview also passed authenticated review
reads and entry points. Held-response scenarios verify that old saves cannot replace newer reads or
repopulate a denied review; source revalidation hides cached content, preserves permitted drafts and
clears denied drafts. Desktop, tablet and narrow mobile layouts were inspected; browser checks use
synthetic sources. These results establish the manual workflow only.

The original acceptance above was run through local Chrome/CDP. The committed Playwright suite now
protects these browser boundaries as a separate check; its design is recorded in
[ADR 0013](decisions/0013-browser-regressions.md).

## Pull requests and releases

When Actions is enabled, [Pull request](../.github/workflows/pull-request.yml) runs three jobs in
parallel when a PR is ready for review. New commits cancel older runs. Changes limited to Markdown
under `docs/`, the README or the contributing guide skip this workflow. The separate PDF workflows
run manually in a private repository only.

- Build the app, check formatting, lint, types, module boundaries and contracts, then exercise
  sample intake, citation retrieval and cloud consent in built Chromium.
- Run `pnpm test:source` for unit tests.
- Run `pnpm test:integration:source` against disposable PostgreSQL.

The source suites omit fixtures that require earlier Git objects. The
[historical workflows](historical-workflows/) document the original full-history runs. They cannot
establish upgrade compatibility for a fresh checkout. The manual Docker preview builds and checks
both architectures. It does not publish images.

## Browser regression suite

Install the Chromium headless shell selected by the pinned Playwright dependency, then run the
suite. This does not require a cloud account or a model key. On a clean Linux machine, use
Playwright's `--with-deps` installation option if the browser's operating-system prerequisites are
missing. CI installs those prerequisites explicitly.

```sh
PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install --only-shell chromium
pnpm test:browser
```

`pnpm test:browser` builds the real application once, then runs manual built, manual Vite, manual
forwarded, assessment and candidate cohorts sequentially. The manual command uses one fresh private
PostgreSQL cluster and three independent controller/database runtimes. The assessment command uses
five fresh installations: incumbent built/Vite/forwarded and selected-cell batch built/Vite.
Assessment and candidate commands each receive their own fresh cluster. A controller creates only
its own generated test database, API, extraction worker, Vite server, forwarding proxy and Chromium
server. Every network listener uses a dynamic loopback port, so this can run alongside `pnpm dev`.
It never uses `.local/development`, an existing server or an arbitrary base URL. Direct
`playwright test` execution is refused without the controller's isolated context.

The archived Checks workflow ran six browser jobs. Built, forwarded, assessments and candidates each
run once. Vite runs in two shards. Each job owns a separate isolated controller and cluster. The
full suite retains one worker per job and zero retries. Failure artifacts include the cohort name.
See the
[partitioning decision](decisions/0013-browser-regressions.md#ci-partitioning-checkpoint-2-november-2026).

The manual cohort has no processor configuration. The explicitly selected assessment cohort adds a
private temporary catalog, owned loopback TLS peer and separate real assessment-worker process with
an owned synthetic credential. Its source text, Responses envelopes and response latches are test
infrastructure; there is no production fixture mode, provider send or account acceptance. The
restricted application role cannot access the test-control schema. Child processes must stop before
the fixture/catalog and database are removed; an unconfirmed shutdown preserves recovery state and
fails the run.

The built and Vite projects exercise actual sign-in, TXT/DOCX ingestion, Unicode evidence, review
findings and decisions, reload persistence, stale writes, section switches during saves and current
permission/session eviction. Held responses come from real committed upstream requests; the suite
does not invent successful application responses. One complete journey performs intake and review
through the UI; targeted race scenarios use authenticated HTTP for setup and concurrent writes. A
forwarded localhost project also checks the Host-rewriting preview path and narrow viewports. These
are Chromium regressions, not claims of cross-browser coverage, actual firm OIDC validation, model
quality or Word fidelity.

Workspace cases also exercise the firm directory, matter overview, exact native links, history,
within-matter drafts, authorized totals, late snapshots and identity changes with shared source
access. Gated session and committed-write responses verify that open matter forms hide during
revalidation and cannot follow a prior account. Denied explicit source targets stay unavailable
until a readable source is selected. Where several surfaces read the same endpoint, correlate an
assertion to its newly started request rather than a late response from earlier authorized work.

For a focused local run, build first and select a cohort explicitly. Ordinary Playwright
project/filter options pass through its owned runner:

```sh
pnpm build
pnpm test:browser:manual -- --project=built-chromium --grep="review"
pnpm test:browser:assessments -- --project=built-chromium --grep="criteria"
pnpm test:browser:assessments -- --project=batch-built-chromium
pnpm test:browser:assessments -- --project=batch-vite-chromium
pnpm test:browser:candidates -- --project=built-chromium --grep="persisted progress"
```

The assessment cohort covers real UI criteria/role selection, declared processor disclosure,
persisted progress and cancellation, exact result/evidence inspection, edited promotion and reload,
CAS conflicts, lost acknowledgements and uncited-source revocation. Held TLS responses originate
from an actual dispatched request; held HTTP responses follow actual committed operations. A browser
retry must retain its exact idempotency identity and cannot fabricate a completed assessment.

Selected-cell batch scenarios live in the separate `batch-built-chromium` and `batch-vite-chromium`
projects. Their post-dispatch cancellation correctly retains an unresolved reservation. Independent
controller/database lifecycles prevent those holds from exhausting the incumbent scenarios'
unchanged synthetic budget. No balance reset, automatic settlement, extra worker, retry or increased
limit is used. Explicit project/filter arguments retain their meaning; choose a batch project when
focusing on `assessment-table-assistance-batches.spec.ts`. Forwarded batch coverage stays in the
existing three-case assessment-forwarded cohort.

The candidate cohort composes the actual durable worker and restricted repository with a synthetic
producer and private control schema. Its final output uses real owned DOCX ZIPs for independent
comparison extraction, with difference, malformed and omitted-header controls; this is still not an
engine preservation proof. It covers persisted phases, exact uncertain-request retry,
cancel/publication races, failed/newest/history selection, bounded inspection, unsupported targets,
identity changes, uncited-source revocation, exact frozen text comparisons and attributed
append-only observations. Held observation responses exercise focus, hidden Activity and exact retry
locks. Output is deliberately synthetic; this cohort does not prove DOCX fidelity. Default-disabled
history is also exercised by the manual cohort. Fixture controls never enter production routes or
configuration, and the worker must stop before database cleanup. The separate real confined-adapter
integration remains required for document-byte evidence.

Tests use independent contexts and unique synthetic matters, one worker and zero retries. The
controller owns all runtime processes, closes them before database cleanup and preserves a failing
test exit status. Process-lifecycle regressions run in the ordinary Node suite without requiring a
downloaded browser. Test code has a strict TypeScript configuration, and `pnpm check:source`
includes its formatting, lint and type checks.

The earlier manual Chromium matrix passed all 21 cases: ten each against built and Vite plus the
forwarded-origin smoke test, with nine controller lifecycle cases and 77 PostgreSQL/HTTP results at
that checkpoint. Current expanded assessment verification is recorded in the
[delivery plan](plans/README.md); keep historical results distinct from the current acceptance run.

The archived [Checks workflow](historical-workflows/checks.yml) has separate **Workbench** and
**Browser regressions** jobs. The latter installs the pinned browser without a shared browser cache.
On failure it uploads only `playwright-report/` and `test-results/` for seven days. Those paths are
ignored by Git, formatting and lint. Cohort reports are kept separately under `manual-built/`,
`manual-vite/`, `manual-forwarded/`, `assessments-built/`, `assessments-vite/`,
`assessments-forwarded/`, `assessments-batches-built/`, `assessments-batches-vite/` and
`candidates/`. Focused manual requests that do not select one exact project retain `manual/` for
HTML and JSON summaries. Manual worker artifacts always use their declared project's result folder,
so worker configuration reloads preserve isolation. They can contain synthetic document text and
ephemeral test session material; never aim this harness or diagnostic policy at a real firm's
workspace. Private database directories and environment files are not diagnostic artifacts.

## Recovery and scope

Do not delete `.local/development` to repair a failed start. Check whether its owning process is
still running, preserve the log and stop that instance explicitly. A PID file may indicate a live
server; its presence is a reason to investigate. No command reseeds an existing database. This
profile has not established supported production backup, migration rollback, actual firm IdP
integration, remote hosting or container deployment.
