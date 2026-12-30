# Contributing

Open Legal Workbench is a local developer alpha for fictional matters. See
[source checks](docs/source-release.md) for the scope of a fresh checkout. Contributions should
preserve a coherent matter, document, evidence and permission model as the application grows.

## Set up and check a change

Follow the [Linux x86-64 prerequisites](docs/development.md#prerequisites) for source checks. Use
Node 24.21 or newer within the Node 24 release line. `.node-version` pins the CI/reference version;
`package.json` pins pnpm 10.20.0. Install dependencies with scripts disabled:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:source
```

`pnpm check:source` runs formatting, lint, dependency boundaries, generated-contract consistency and
the compiled tests. `pnpm format` formats supported source files; review its diff before committing.
Use `pnpm contracts:generate` when intentionally changing the contract schema output, then review
and commit both the source and generated changes. CI checks these files rather than regenerating
them silently.

Do not edit the lockfile by hand. Dependency changes should explain the need, relevant license terms
and any install/build scripts. The workspace currently allows no dependency build scripts. Do not
weaken that policy to make an unexplained dependency install succeed.

### Version-specific updates

Keep `@types/node` on the same major as the runtime in `.node-version`. Review the two together when
moving to a new Node release line.

Review `openid-client` manually before each release and immediately on a security advisory.
Dependabot cannot move the exact patch in `pnpm-workspace.yaml` to a new version. Update the server
dependency and patch together, regenerate the lockfile with pnpm, and verify the strict build and
identity tests. Remove the patch and its Dependabot exception once the unpatched declarations
compile. Keep the [patch attribution](scripts/licenses/openid-client-6.8.8/PROVENANCE.md) current.

## Keep boundaries concrete

- `packages/contracts` owns public wire contracts, not ORM entities or server implementation
  details. Production contract code must remain usable without Node runtime APIs. Tests may import
  `node:test`.
- `apps/server` owns domain decisions and application behavior. Pure domain files (`domain.ts`,
  `assessment.ts`, `kernel.ts`, `policy*.ts` and `domain/` directories) must not import
  infrastructure, transport, adapters, Node built-ins or external runtime/framework packages. Their
  public contract imports are allowed. Production contracts and pure domain code also reject Node
  globals; tests are exempt.
- The browser application consumes contracts and public APIs; it must not import server code.
- API and worker processes may share application operations. Do not create independent authorization
  or document-version rules for each entry point.
- Extract a new package when a real second consumer or runtime boundary requires it. Avoid empty
  packages and speculative extension frameworks.

The bounded Python document service uses only the standard library; actual subprocess and parser
tests run in `pnpm check:source`. PostgreSQL/HTTP integration tests run in
`pnpm test:integration:source` with a fresh private cluster. A possible .NET document engine remains
planned. Introduce locked external dependencies and meaningful checks with any additional runtime
integration.

## Prove the behavior that matters

Test observable invariants: authorization, version checks, stable evidence references, state
transitions and safe retries. Include failure cases that would corrupt a document, disclose a source
or duplicate a committed action. Prefer a focused regression over assertions that reproduce the
implementation. Do not introduce a coverage target as a substitute for meaningful scenarios.

Use synthetic or explicitly licensed fixtures with provenance. Keep real client files, credentials,
provider responses containing confidential material and private configuration out of Git and public
issues. Local test data must be separate from development and production data. Never reseed an
existing database as an incidental test step.

Run `pnpm test:browser` for changes to browser state, navigation, authentication or source/review
disclosure. It owns a fresh database and dynamic loopback runtime; it must not attach to an existing
workspace. Keep response barriers tied to real upstream transactions, assertions on observable
behavior, and failure diagnostics synthetic-only. See the
[browser guide](docs/development.md#browser-regression-suite). Do not hide intermittent failures
behind retries or weaken the suite to make a build pass.

## Submit reviewable changes

Use one topic branch for one intent. Commit at reviewable milestones with messages that name the
behavior or decision being changed. Keep coupled runtime, contract, migration and generated-file
changes together; keep unrelated changes separate. The initial import can be one validated baseline
rather than a reconstruction of development history.

Before committing, inspect the staged diff and file list for unintended changes, local state and
secrets. Run `pnpm check:source` and the relevant integration checks described above. Get an
independent review of the actual diff; when agents collaborate, use a separate agent for that
review. Preserve other contributors' uncommitted work.

Confirm the target remote before pushing. Open a draft pull request with the concrete problem,
resulting behavior, validation and remaining limitations. Call out changes to contracts,
authorization, persistence, external access, migrations or dependencies. Keep the description
current as scope changes. Do not enable automatic merging or force-push; local commits and a passing
check do not authorize publication or deployment.

Architecture decisions with lasting consequences belong in a small decision record alongside the
code. Record alternatives and evidence, not merely the chosen framework. Claims about parsing,
editing, self-hosting or legal accuracy require results from the actual implementation.

Original contributions are accepted under the repository's Apache-2.0 license. Contributors retain
their copyright. Identify third-party code and preserve its applicable notices; the root license
does not replace component, dataset, model-weight or font terms. No contributor license agreement is
currently required.

For vulnerability reports, follow [SECURITY.md](SECURITY.md) before opening a public issue.
