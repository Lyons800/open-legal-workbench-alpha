# 0013 Browser regression tests against an owned runtime

Status: accepted testing boundary; executable acceptance recorded in the development guide.

## Context

Manual Chrome checks found real failures in stale mutation responses, source permission eviction and
preserved drafts. Domain and HTTP tests protect their own boundaries, but cannot establish what the
browser retains or displays after an interrupted request. These scenarios need a committed suite
that runs on a clean CI machine.

## Decision

Use pinned Playwright as development tooling in `tests/browser/`, with a strict separate TypeScript
configuration. Keep the harness outside the application. It composes the real HTTP operations,
restricted PostgreSQL application role and extraction worker; fixture controls remain Node-side and
do not introduce production HTTP routes or change production identity/network settings.

`pnpm test:browser` builds the actual application, starts the existing isolated PostgreSQL runner
and launches a test controller. The controller verifies the runner-owned cluster, creates a fresh
generated database and binds the API, Vite and a Host-rewriting preview proxy to dynamic loopback
ports. It owns the Chromium server and worker/runner processes and shuts them down before removing
its database. It never discovers, reuses or reseeds the development workspace.

Run the review and authorization scenarios in both the built application under its actual CSP and
Vite. A separate forwarded-origin smoke test exercises browser-controlled request metadata through
the proxy. Keep one test worker, independent contexts and unique synthetic matters. Use no retries
initially; intermittent failures remain failures.

Response barriers fetch the real upstream response and hold its delivery after the transaction
commits. Real concurrent writes and scoped source/session revocation establish stale-response and
authorization outcomes. Assertions cover drafts, immutable evidence, persisted record counts and
transient state, including retained hidden DOM. Network failure injection is limited to the scenario
being tested; it does not replace successful application work with fabricated responses.

## Tooling and diagnostics

The exact Playwright package version selects the browser revision. Install the matching Chromium
headless shell explicitly; do not substitute a system browser or share a mutable CI browser cache.
Package installation continues to use the lockfile and disabled lifecycle scripts. Existing `pg`,
Vite and contract versions are explicit root tooling dependencies for their real harness consumers.

Keep browser tests in separate CI jobs. Formatting, lint and strict test-code type checking also run
in `pnpm check`, which does not need downloaded browser binaries. Failed browser tests retain
traces/screenshots and a report under `test-results/` and `playwright-report/`; both are ignored by
Git, formatting and lint. CI uploads only these paths, with a seven-day retention period.

Traces contain synthetic document content and ephemeral test-session material. This harness and its
diagnostic upload policy are for owned synthetic fixtures only. They do not authorize capturing a
firm's actual workspace, uploading private database directories or exposing a fixture-control
endpoint.

## Alternatives and scope

A mocked frontend suite would be faster but would omit current source policy, worker ingestion, wire
validation and CSP behavior. Reusing the developer launcher would risk its fixed ports and
persistent state. A separate workspace package is not needed for this repository-owned test runner.

Chromium is the initial automated browser target. Firefox/WebKit, real firm OIDC, Word fidelity,
model quality, production installation and visual screenshot baselines remain separate evidence
gates. This suite does not establish those capabilities.

Primary tooling references:
[Playwright configuration](https://playwright.dev/docs/test-configuration),
[browser installation](https://playwright.dev/docs/browsers),
[CI guidance](https://playwright.dev/docs/ci) and
[test practices](https://playwright.dev/docs/best-practices).

## CI partitioning checkpoint: 2 November 2026

Governed Library coverage expanded the manual cohort to 235 scenarios. The first topic CI run passed
221 scenarios before its unchanged 720-second global deadline expired; 14 did not run. This is
incomplete coverage, not a passing run or a scenario failure to retry away.

Partition CI into five explicit disjoint jobs: manual built, manual Vite, manual forwarded,
assessments and candidates. Each builds the application, invokes the existing isolated PostgreSQL
controller and owns its browser, runtime, database and cleanup. The three manual jobs select their
existing exact Playwright project; assessment and candidate jobs retain their complete original
fixture cohorts and projects. No scenario, project or assertion is removed. Keep per-case,
expectation, global and outer controller deadlines, one worker per job, disabled retries and failure
on flaky tests unchanged. `fail-fast: false` lets independent jobs finish their evidence after a
sibling fails; the failed job still fails the workflow. Failure artifacts include the fixed cohort
name to avoid upload collisions. Local `pnpm test:browser` retains its full sequential controller
path.

This uses Playwright's documented [project selection](https://playwright.dev/docs/test-cli) and
[independent CI execution](https://playwright.dev/docs/test-sharding). Choosing these existing
boundaries instead of automatic file shards keeps fixture ownership and environment coverage
explicit. More parallel VMs trade runner capacity for bounded complete coverage; they do not relax
application or document safety limits.

## Local partitioning checkpoint: published-table workflow

The expanded local manual run reached its unchanged 720-second deadline after 264 scenarios passed;
one of its 265 scenarios did not run. That invocation failed and does not count as complete
coverage. The same existing surface boundaries now partition an empty/default local manual request
into sequential built, Vite and forwarded runs. Each has its own complete controller lifecycle,
generated database, worker, listeners and browser inside the manual command's isolated cluster. A
failed run stops the remaining sequence. Explicit project/filter requests and assessment/candidate
profiles retain their original selection semantics.

Keep all scenario and controller deadlines, one-worker execution, zero retries and assertions
unchanged. Exact single-project manual runs have separate report names; each declared manual project
sets its own result directory independently of CLI arguments, including when workers reload the
configuration. The sequential default command retains all three diagnostics. This follows
Playwright's documented [project selection](https://playwright.dev/docs/test-cli) and
[reporter output configuration](https://playwright.dev/docs/test-reporters). CI already uses these
five independent cohorts and needs no topology change. Final acceptance belongs to the new topic
head, including a complete default local invocation.
