# Compose administrator package

This package adds persistent, explicit administration to the confined manual workspace image. Read
[ADR 0050](../../../docs/decisions/0050-compose-administration.md) and the
[dated research](../../../docs/research/compose-administration-2026-11-01.md) for its boundaries.
Actual installation, upgrade and restore acceptance belongs to exact-source CI and its bounded
report. A generated Compose file alone does not establish a working or supported installation.

The [pilot acceptance kit](acceptance.md) collects exact-bound private observations without
certifying independent people or real firm operation. The [identity/TLS profile](firm-identity.md)
describes an approved Entra staging setup and explicit local revocation; the
[encrypted custody guide](custody.md) protects a complete recovery point before a separate restore.
No actual firm target or external acceptance observations have been supplied for this continuation.

The initial target is rootful Docker on Ubuntu 24.04, Linux amd64, enforcing AppArmor 4 and the
required unprivileged namespaces. Rootless engines, Docker Desktop, ARM, SELinux and other hosts are
outside this target. The root administrator and local Docker daemon are trusted. No application
receives the daemon socket or the database administrator credential.

## Build and receive the package

The reviewed builder produces a native bundle and the actual image as described in the
[container guide](../container/README.md), then exports its image archive and digest-bound
`transfer.json`. Assemble the administrator package from those verified inputs:

```sh
node scripts/compose-package.mjs assemble \
  --bundle /absolute/private-parent/native \
  --transfer /absolute/private-parent/container-transfer \
  --output /absolute/private-parent/administrator-package
```

The output path must be absent. The builder requires the repository's pinned Node and locked
dependencies; the administrator host operates the resulting package with Python and local Docker,
without a source checkout, Node, pnpm or a hosted account. Keep the complete package and its
expected manifest identity in authorized custody. The image is loaded by immutable ID; no mutable
tag, runtime build or automatic image update selects the application.

The package contains `admin.py`, `package.py`, the offline `custody.py` and acceptance collector,
their pinned-tool metadata and guides, runtime/security metadata, fixed scoped policies, retained
licences/notices, `image.tar`, `transfer.json`, and `release-manifest.json` with its checksum. The
manifest binds the source, actual image, archive, complete migration identities and package file
closure. Verification refuses changed, missing or extra package material. A checksum stored beside
the package detects accidental change against trusted expectations; it is not an artifact signature
or a source-to-build attestation.

The manifest distinguishes `packageSourceCommit` for the administrator programs from `sourceCommit`
for the native runtime/image. Current tools may wrap a separately verified older schema-13,
schema-14, schema-15, schema-16, schema-17, schema-18, schema-19, schema-20, schema-21 or schema-22
image when the builder can inspect its historical Git objects, prove its complete ledger is the
unchanged prefix of the current schema-23 ledger, and match fixed container
assets/security/runtime-lock bytes. The current upgrade proof initially installs the original
twenty-three-file schema-22 package with its historical administrator, then invokes the current
administrator against that unchanged installation/package to upgrade to schema 23. Historical and
current administrator/runtime/image identities stay explicit; the baseline is not a previously
supported release. The [schema transition guide](upgrade.md) records the exact supported forward
path.

Keep the package separate from mutable installation state, source checkout and private backups. Only
the synthetic CI acceptance controller removes resources it created. The administrator tool has no
destroy, prune, reseed or volume deletion command.

Before root execution, receive the package into a root-owned directory with trusted root-owned
ancestors; do not run its administrator program from a checkout or parent directory writable by
another user. Protect installation state, imported private inputs and backup paths the same way. A
mode-0700 leaf under a replaceable parent does not protect the pathname. Root-owned sticky shared
roots such as `/tmp` may contain an independently created root-owned private parent; ordinary
user-writable ancestors are not accepted custody.

## Prepare the host and identity

An administrator must provision the supported Docker engine, host Python, the exact pinned Compose
executable and the host's reviewed AppArmor policy. The package checks the selected Compose
executable's bytes against its recorded identity. Loading the scoped named policy is a separate
explicit host action; do not replace global Docker/AppArmor defaults or disable protections to make
startup succeed. See the [container policy guidance](../container/README.md#runtime-contract).

Keep one selected, unshadowed Compose plugin with the exact pinned bytes. The fixed refusal
`plugin-shadowed` means Docker found competing plugin installations; a second higher-priority copy
does not satisfy this requirement. Have the host administrator deliberately resolve the conflicting
installation or update its existing selected plugin in place. The administrator tool does not delete
host packages or relax selection checks. Historical CI at `10784c7` exposed this host-tool conflict
before creating any installation resource; later measured acceptance is recorded in the
[delivery evidence](../../../docs/compose-administration-delivery.md).

The administrator interface binds the local `/var/run/docker.sock` explicitly and uses a private
empty Docker client configuration. Ambient remote contexts, registry credentials, Docker proxy
configuration, Compose overrides and `.env` discovery do not select the installation. The package
does not install a daemon, change kernel settings, connect a remote daemon or obtain a certificate.

Register an OIDC confidential client with authorization-code flow, PKCE and the exact redirect URI
`https://YOUR_PUBLIC_HOST/api/auth/callback`. Obtain the exact issuer and client ID, its private
client-secret file and, only if required, its private certificate-authority file. Real firm provider
compatibility remains subject to a separate protocol/browser acceptance. Login never provisions a
firm or principal from email, a domain or provider groups. See the
[identity contract](../../../docs/identity-and-worker.md).

Configure an externally administered HTTPS reverse proxy for the selected public origin. Forward
static and API requests to `127.0.0.1:API_PORT`, preserve the canonical public Host and do not cache
authenticated responses. This tool does not configure DNS, certificates, a reverse proxy or public
traffic. `LEGAL_PUBLIC_ORIGIN` is fixed configuration; forwarded headers never select it.

The trusted API joins a noninternal edge network and the internal data network. It has ordinary
outbound connectivity for configured HTTPS OIDC operations; there is no destination allowlist.
PostgreSQL, ingestion and explicit operators remain on the internal data network without published
ports. The nested parser retains its own no-network sandbox. This API topology intentionally differs
from the previous internal-only image proof. Optional model, candidate and connector execution
remain unavailable in this manual profile.

## Initialize and install

Run the following administrator commands as root. Choose a new absolute installation path and keep
the configuration and private inputs outside Git. The operator configuration contains no secret
values:

```json
{
  "schemaVersion": 1,
  "publicOrigin": "https://legal.example.invalid",
  "oidcIssuer": "https://identity.example.invalid",
  "oidcClientId": "registered-confidential-client",
  "apiPort": 4310
}
```

The example domains are placeholders, not a bundled identity provider. Replace them with the
approved actual values and register the matching callback before connecting users. The API port must
be an unprivileged port in the accepted range and available on host loopback. Unsupported fields,
unsafe paths, interpolation syntax and noncanonical origins refuse.

The supported administrator environment uses Ubuntu 24.04's Python 3.12 and `/usr/bin/docker`.
Prepare imported OIDC inputs as root-owned regular files without symlinks and with mode 0400
or 0600. The client secret is bounded to 16 KiB and an optional CA file to 64 KiB. Initialization
copies these into private service-scoped leaves readable by UID 10001; it does not change ownership
of the original input files.

```sh
python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation init \
  --package /absolute/administrator-package \
  --config /absolute/private/operator-config.json \
  --oidc-secret /absolute/private/oidc-client-secret

python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation install
```

For a private issuer trust root, add `--oidc-ca /absolute/private/issuer-ca.pem` to `init`. Do not
put the client secret into the JSON configuration, shell arguments, environment variables or a
Compose override. Initialization creates the private installation identity, separate runtime and
operator secret files and owned administration state. Actual host leaf ownership and permissions
matter: Compose file-secret ownership fields cannot repair them.

Installation verifies the package and host, creates fresh captured resources, starts the pinned
PostgreSQL instance, explicitly applies the actual image's migrations/role policy and checks
compatibility. It never adopts an existing volume, guesses a lost creation receipt, migrates an
unrecognized ledger or resets existing grants. Preserve a refused or interrupted installation for
inspection instead of deleting its state and rerunning against the same names.

## Provision identity, then start

Prepare private JSON inputs using the documented
[identity operator fields](../../../docs/identity-and-worker.md#explicit-operator-operations).
Provision a chosen firm/principal and link the exact verified issuer/subject separately:

| Operation   | Required JSON fields                                                          |
| ----------- | ----------------------------------------------------------------------------- |
| `provision` | `operator`, `principalId`, `firmId`, `displayName`, `createFirm` boolean      |
| `link`      | `operator`, exact `issuer`, exact verified `subject`, `principalId`, `firmId` |

Choose valid UUIDs for principal and firm identities. `createFirm: true` explicitly requests
creation of that firm during provisioning; no domain lookup or implicit registration chooses it. The
`operator` value is the administrator's attribution label, not independent CLI authentication.
Obtain `subject` from the approved IdP identity rather than substituting an email address. Do not
put these private attributed inputs into the package or commit them as examples with real
identities.

```sh
python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation identity \
  --operation provision --input /absolute/private/provision.json

python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation identity \
  --operation link --input /absolute/private/link.json

python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation start

python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation status
```

Keep identity inputs private; they contain attributed operator and principal information. Runtime
startup uses constrained application connections. It does not provision identity or apply schema
changes. The API's startup exercises both isolated parser operations, and readiness checks bounded
database/schema/role compatibility. Readiness is not proof of issuer availability, queue freshness,
legal quality or the complete installation.

Use `stop` to stop captured owned runtime containers while preserving PostgreSQL and the volume:

```sh
python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation stop
```

Service and resource identities are checked against the private installation receipt before use. Do
not operate the generated project directly through a different Compose configuration or use global
cleanup commands. Changed image, security policy, configuration, container, network or volume
identity must be investigated rather than silently adopted.

## Take a recovery point

Quiesce public traffic through the independently administered proxy, then request a new absolute
backup directory:

```sh
python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation backup \
  --output /absolute/private/recovery-point
```

Backup stops application runtime and leaves it stopped. The new private directory contains
`archive.dump`, `backup.json` and `backup.sha256`. The custom archive is captured as binary bytes
with a strict size bound; the metadata binds archive, release, migration, PostgreSQL and exact
application-role identities. The current bound is 256 MiB and is an acceptance limit, not an
installation sizing promise. Restore uses the same pinned PostgreSQL toolchain and preserves
ownership/ACLs.

The archive contains confidential documents, user/session state and histories. It is plaintext
recovery material, even though PostgreSQL compresses its custom format. Store it under restricted
authorized custody. The separate [custody adapter](custody.md) seals the complete recovery point
using public recipients and unseals it only after full authentication. It does not delete the
original plaintext. Independently recoverable keys, rotation, off-host durability and retention
still require administrator acceptance. This command supplies no managed backup service or recovery
objective.

Originals currently live in PostgreSQL. The archive omits private configuration, OIDC secret/CA,
proxy certificates, external IdP state and future external blob storage. Preserve those through a
separately controlled recovery inventory. Never assume a database-only backup is a complete firm
recovery plan. Restart only after any required checks and a separate explicit `start` operation.

## Restore into a fresh installation

Verify the backup's expected identity and trusted custody before restoration. PostgreSQL restoration
executes source-selected SQL; matching an adjacent checksum does not make an untrusted backup safe.
Choose a different new absolute installation root, prepare the intended identity configuration and
private credentials, and use the trusted matching package:

```sh
python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/restored-installation restore \
  --backup /absolute/private/recovery-point \
  --package /absolute/administrator-package \
  --config /absolute/private/operator-config.json \
  --oidc-secret /absolute/private/oidc-client-secret
```

Add the matching `--oidc-ca` input when the issuer requires it. Restore creates different owned
resources and a fresh database target. It deliberately recreates the constrained application role,
including `NOINHERIT` and no memberships, then restores the digest-bound archive transactionally
with error-stop semantics. It does not overwrite an installation, use `--clean`, import unrelated
cluster roles or automatically reopen traffic.

The restored installation remains stopped for inspection. Check status and the recorded source,
image/schema and authority before explicit startup. Reconcile post-snapshot deactivations,
revocations, sessions and incident records before allowing access. Restoring older records cannot
discover subsequent external changes or prove an unknown external effect did not occur. The manual
profile keeps external dispatch disabled. Public proxy switching is a separate administrator action.

## Upgrade or replace the application artifact

The administrator supports replacement between verified artifacts with the same complete migration
ledger and the explicit unchanged schema-13 to 14, schema-14 to 15 and schema-15 to 16 transitions.
Changed prior migrations, skipped versions, downgrades and changed PostgreSQL images refuse before
quiescing. Read the [schema upgrade guide](upgrade.md) before operating that transition. Retain the
current trusted package and obtain the candidate through the reviewed build/transfer path. Quiesce
traffic, then choose a new recovery directory and use the current adapter:

```sh
python3 /absolute/administrator-package/admin.py \
  --installation /absolute/private/installation upgrade \
  --package /absolute/candidate-administrator-package \
  --backup /absolute/private/pre-upgrade-recovery-point
```

The operation verifies both artifacts and the current installation, stops runtime, takes the
old-schema recovery point and applies the candidate's explicit migrator/role policy. It leaves
runtime stopped. Inspect the result and explicitly `start` with the selected package when ready.
There is no automatic old-image restart or traffic restoration on failure. An incompatible ledger or
role policy refuses; the operator must not bypass preflight to force startup.

If recovery is required, use the retained trusted recovery point and matching package to restore
into a fresh installation, verify it and separately switch traffic. Do not point an old executable
at an undeclared newer schema. The retained [native schema-12 → 13 rehearsal](../recovery.md) is
separate from the historical native schema-13 → 14/schema-14 → 15 and current schema-15 → 16 proofs.
None is a previous supported image upgrade. Database-major changes require their own migration and
restoration plan.

## Acceptance and limitations

Fresh-runner acceptance must use the actual shipped Python interface and two distinct clean artifact
identities. It exercises installation, explicit identity, built-browser
DOCX/evidence/review/task/table work, stop/start, the exact schema-15 → 16 upgrade, publication and
adoption through actual authorized HTTP, and recipient-encrypted recovery into a fresh volume.
Retained originals, sessions, old tables, assessment receipts, Library origins and new assistance
journals/results/citations must remain exact. Runtime confinement and network membership require
actual Docker inspection. Failure tests must establish refusal without destructive cleanup. Results
belong to the exact source/image report and PR checks; earlier container or native reports do not
establish this package's acceptance.

No public image publication, deployment, real firm database, hosted control plane or model account
is part of the package proof. Firm IdP/TLS administration, encrypted backup/key recovery, off-host
availability, resource sizing, monitoring, credential rotation, signing/source-distribution review,
security support and independent administrator signoff remain open. The existing DOCX/native Word,
artifact approval/export and legal-quality gates are unchanged. A synthetic pass does not authorize
confidential firm use.
