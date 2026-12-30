# Engineering instructions

Read `README.md`, `PRODUCT.md`, `docs/architecture/overview.md` and the relevant decision before
changing a boundary. Preserve other contributors' changes.

## Scope and dependencies

- Keep domain behavior free of HTTP, database, model and connector SDK imports.
- HTTP handlers and workers call the same authorized application operations.
- Use explicit module public interfaces; avoid imports into another module's internals.
- Extract a package only for a real second consumer or runtime isolation requirement.
- Add dependencies deliberately, pin direct versions, keep the lockfile, inspect applicable rights
  and approve lifecycle scripts individually. Do not globally install project dependencies;
  ephemeral CI may install the pinned package manager.
- Cloud frameworks must remain optional adapters to platform-owned contracts. A skill's default must
  not introduce a mandatory hosted service.

## Correctness and data

- Originals, extraction versions and artifact versions are distinct immutable records.
- Evidence offsets are half-open UTF-8 byte offsets; adapters translate other units.
- Reject stale or ambiguous edits. Do not fuzzy-retarget them to another clause.
- Matter membership does not erase source restrictions. Reauthorize actions, disclosures and commits
  against authoritative current policy.
- Treat model outputs, uploaded files and connector results as untrusted inputs.
- At-least-once delivery requires fencing, idempotency and reconciliation. Never claim exactly-once
  external effects from a local state machine.
- Use synthetic or explicitly permissioned fixtures with provenance. Client data, credentials,
  private environment files and model responses are not fixtures.
- Keep real secrets outside Git. Do not print secrets, authorization headers, confidential document
  text or raw provider payloads in logs.

## Verification

Run `pnpm check:source` before reporting the foundation ready. Add behavioral tests for new
invariants, especially cross-matter access, revocation, Unicode anchors, concurrent edits and
recovery. Do not count test providers as model-quality proof. Generated schemas come from
`packages/contracts/src`; update with `pnpm contracts:generate` and review the diff. A wire change
needs a compatibility decision, not merely a type-check fix.

Run `pnpm test:integration:source` for persistence, HTTP, identity or authorization changes; it owns
a fresh disposable PostgreSQL cluster. Verify the built browser application under the server's CSP
as well as the Vite development flow. A dev-server success does not establish the built path works.

For browser state, identity or disclosure changes, run `pnpm test:browser` through its isolated
controller. Never substitute an existing development server or database. The suite exercises the
built CSP, Vite and forwarded localhost paths; keep retries disabled and synthetic diagnostics out
of Git. Keep test-only controls outside production transports and configuration.

Keep implementation status explicit. Do not add buttons, deployment instructions or integrations
that imply an unimplemented capability works. No publishing, deployment, provider sending or
production access without task authorization.

## Branches, commits and review

- Keep one intent per topic branch and commit at coherent, reviewable milestones. Keep coupled
  contracts, migrations, generated files and their consumers together.
- Inspect the staged diff and file list before each commit. Run the applicable checks and request an
  independent review of the actual diff from a separate agent before handoff.
- Use draft pull requests when a target remote and publication are authorized. Keep their scope and
  validation current. Never auto-merge or force-push.
- When no remote is authorized, finish the work and make authorized local commits; report what is
  ready without publishing it. Preserve other chats' uncommitted changes throughout.
