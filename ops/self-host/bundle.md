# Native release assembly proof

This profile assembles a versioned Linux x86-64 **runtime artifact**. It is not a supported firm
installation, an OCI image, a complete OS SBOM, a signed release or proof of compatibility with a
real firm identity provider. It uses the host's exact pinned Node version and separately installed
Python, Bubblewrap, util-linux and PostgreSQL. No hosted account or control plane is needed.

Build from the reviewed checkout with the pinned package manager and lockfile, then choose an absent
output directory whose existing parent belongs to the invoking user:

```sh
pnpm build
node scripts/release-assembly.mjs assemble --output /absolute/private-parent/new-release
node /absolute/private-parent/new-release/ops/self-host/verify-release.mjs /absolute/private-parent/new-release
```

Assembly refuses an existing output, unresolved executable import, unsupported dependency licence,
missing runtime or notice file, source symlink, external dependency-store location or unsupported
platform/runtime. A failed assembly can leave a private incomplete output; it is never a usable
release without a verified manifest. Inspect and remove that owned output explicitly before retrying
with a fresh path. Assembly does not install dependencies, initialize a database, provision an
identity, start a daemon or contact a model provider.

The bundle contains explicit API, ingestion-worker and operator import closures, production Node
dependencies, the contracts package, compiled browser assets and their notices, the owned Python
parser/inspector/bootstrap, the original-code licence, lockfile and applied-dependency patch
material. Development bootstrap, test issuers, tests, private evaluations, local state and
model/candidate worker executables are excluded. Runtime source files, type declarations and source
maps are not copied from the server build. Some dependencies retain their own implementation sources
required for runtime or licence compliance.

Two exact production dependencies place their complete MIT licence and copyright in README rather
than a standalone licence file:
[pg-types 2.2.0](https://github.com/brianc/node-pg-types/blob/d9d9dfb87eb50914043cbc178c301b7dd3b0c50d/README.md)
and
[pgpass 1.0.5](https://github.com/hoegaarden/pgpass/blob/4230ed5e417ba6044ea7eb80b7c33db9ec301398/README.md).
Assembly preserves those entire files and records the upstream sources. Their installed bytes must
match explicitly reviewed SHA-256 identities; this is not a general permission to infer a missing
licence from a package descriptor. Other missing or empty notice material refuses assembly. Browser
and server source maps are excluded.

`release-manifest.json` records the source commit and dirty-checkout state, tracked-diff digest,
exact migration identities 1–23, Node/package-manager requirements, dependency versions and notices,
lockfile/patch identities and all runtime files and internal links. The companion digest detects
accidental manifest replacement. Checksums are **not signatures**: keep the artifact and its
expected identity in authorized custody. A clean checkout still needs an independently verified
source build; the inventory does not prove that pre-existing compiled files came from that commit.
Dirty artifacts are explicitly labelled and are development evidence, not a clean release identity.

The dependency-free verifier rejects missing, modified or extra entries and escaping/broken links.
The launcher verifies the inventory and exact host Node version before selecting an allowlisted
composition:

```sh
node /absolute/private-parent/new-release/ops/self-host/run.mjs preflight
node /absolute/private-parent/new-release/ops/self-host/run.mjs parserVerify
node /absolute/private-parent/new-release/ops/self-host/run.mjs api
node /absolute/private-parent/new-release/ops/self-host/run.mjs ingestion
```

Supply the existing documented configuration explicitly, with private secret files outside the
bundle. The launcher sets `LEGAL_RELEASE_PROFILE=native-manual-v1` and
`LEGAL_PARSER_PROFILE=linux-bubblewrap-v1` for API/ingestion; conflicting settings are refused. This
manual profile disables development authentication and optional model/candidate execution. A firm
OIDC configuration, canonical HTTPS origin and constrained application-role database remain
required. Do not expose a development listener or put credentials into the artifact. Each process
receives only its own configuration; the launcher preserves supplied environment and does not
implement an OS secret vault or process supervisor.

Database and identity changes remain separate explicit operator actions, using distinct private
operator credentials. `run.mjs migrate` never runs automatically during API startup; `identity`
takes the existing operator's explicit arguments. Verify schema/privilege compatibility and the
actual parser boundary as the intended unprivileged process account. An available API database probe
does not establish OIDC, parser, worker freshness, storage capacity or whole-installation readiness.

This native proof needs no Docker daemon. The separate [container](container/README.md) and
[Compose administrator](compose/README.md) profiles now package actual pinned images and test
effective confinement and recovery on fresh CI hosts. Their runtime/security and operator limits
remain distinct from this host-native artifact. Never substitute privileged mode or an unconfined
engine profile for the existing parser boundary. The current native assembler requires schema 23;
the [recovery proof](recovery.md) keeps the historical twelve-to-thirteen exercise separate from the
historical thirteen-to-twenty adjacent transitions and the populated twenty-to-twenty-one transition
and the twenty-one-to-twenty-two transition plus the new twenty-two-to-twenty-three transition.
Historical compiled owners and complete source/asset closures retain their actual schema identities.

Backup/restore and schema-upgrade evidence use owned synthetic isolated targets described by the
release delivery record. They do not authorize a real database change. Confidential-pilot acceptance
still needs tested TLS/proxy setup, clean-host administration, resource/retention policy, credential
rotation, encrypted backup custody, actual IdP compatibility, security review and support ownership.

## Inactive PDF library inventory

Current assembly includes the reviewed internal PDF ingestion and native-factory libraries and their
trusted owned assets. API and worker entrypoints remain unchanged. Ordinary schema25 inventory
verification continues to accept earlier legacy/prototype bundles; it does not declare these PDF
owners available.

The separate PDF-owner inventory check requires the named regular readonly libraries/assets. The
explicit package proof additionally resolves business owners and the application PostgreSQL driver
from one verified bundle outside workspace dependency ancestors, checks their contained dependency
origins, and probes an independently assembled native capsule. Harness assertions and frozen corpus
archives stay outside the bundle. These checks do not enable upload routes, a default PDF worker,
model/provider configuration, or product admission. Root release composition and historical25
baseline selection remain separate reviewed steps.
