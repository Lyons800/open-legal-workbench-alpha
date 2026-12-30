# Independent operation

Status: the native runtime and recovery proof under
[ADR 0047](../decisions/0047-native-release-recovery.md) now has a container adapter and independent
fresh-runner acceptance workflow under [ADR 0048](../decisions/0048-container-clean-runner.md).
[Container guidance](../../ops/self-host/container/README.md) and
[delivery evidence](../container-release-delivery.md) distinguish actual image checks from the
supported installation target below. The
[Compose administrator package](../../ops/self-host/compose/README.md) under
[ADR 0050](../decisions/0050-compose-administration.md) adds an explicit local-root lifecycle and
same-schema artifact replacement. Its
[recorded synthetic checkpoint](../compose-administration-delivery.md) passed actual installation,
two-image replacement and fresh restore. It deliberately gives only the trusted API a noninternal
edge network for OIDC and loopback proxy publication; PostgreSQL/ingestion/operators and the parser
keep their separately described network boundaries. This is ordinary API egress, not destination
enforcement. Independent administrator signoff, actual firm identity/TLS, encrypted recovery/key
custody and support acceptance remain open.

The [administrator pilot kit](../administrator-acceptance-delivery.md) adds a private offline
collector, pinned encrypted recovery capsules and packaged use of existing local revocation
controls. It does not provision a tenant, configure TLS or turn self-attested observations into
verified independence. No real firm environment or independent observations are supplied yet; actual
acceptance and confidential use remain pending.

## Supported shape

The first supported installation should run on one Linux host with a reverse proxy, application API,
worker, PostgreSQL and a blob adapter. Add an isolated document process with the first parser. The
web application is a static build served by the installation. Container images and a Compose
installation are the initial packaging target; Kubernetes must not be required for a firm pilot.

Keep the API and worker as compositions of the same server code. Give the parser bounded memory,
CPU, input size and time, an isolated temporary directory and no ambient provider credentials. Scale
workers separately when queue age and measured throughput justify it. Do not install a workflow
cluster or separate vector store before demonstrating why PostgreSQL and the chosen runtime are
insufficient.

Store immutable originals, extraction objects and artifact versions through a blob port. A
local-directory adapter is useful for an initial installation; an S3-compatible adapter supports a
firm's infrastructure. Preserve content hashes and logical object identity independently of
storage-specific URLs. Database rows own authorization and retention state; possession of an object
key is not access.

## Processing profiles

| Profile                   | Document and model processing                                                      | What must be disclosed and tested                                                      |
| ------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Local processing          | Approved document engines and model endpoints in the installation's trust boundary | Model capability and hardware requirements; no default external inference or telemetry |
| Customer-controlled cloud | The firm's chosen external model and approved connector endpoints                  | Exact destinations, categories sent, retention terms and outbound policy               |
| Managed service           | Operator-hosted application under a separately defined service agreement           | Responsibility for keys, backups, incident response, access and deletion               |

Self-hosting the application does not make an external model local. A local profile does not imply
an air-gapped release: package, model and update provisioning need a separate offline installation
test before making that claim. Network-dependent connectors must state their requirements
explicitly.

## Configuration and extension boundary

Validate configuration at startup; document supported database, storage, identity and model
interfaces. Keep secrets out of tracked configuration, browser bundles, ordinary logs and
diagnostics. Select an OIDC provider adapter after testing the firm's identity flow; identity,
matter access, audit and recovery remain available in the open distribution. No mandatory hosted
account or licence service.

Start extensions with versioned, capability-limited application APIs and registered adapters. An
imported JavaScript package is trusted application code, not a secure plugin sandbox. Third-party
executable extensions require a separate process, explicit permissions, outbound restrictions and a
verifiable package identity. MCP tools use the same owned actions and source policy; the protocol is
not the authorization model.

## Operational acceptance

Before a supported pilot, an administrator unfamiliar with the project must be able to install,
connect identity and storage, ingest a synthetic matter, restart, upgrade and restore on a clean
supported host using published instructions. Back up database state, blobs, configuration and
required keys consistently; prove referenced versions remain resolvable after restore. Test
migrations against the previous supported release and document rollback or restore constraints.

Expose readiness, queue age, processing errors and version/configuration metadata. Keep client text
out of default logs and traces. Content-bearing diagnostic export requires explicit authorization.
Test worker cancellation, revoked access, bounded parser failure and pending external-write
reconciliation after restart.

Generate SBOMs from the actual release artifacts, preserve third-party notices, sign artifacts and
publish support/version policy. These are release tasks, not capabilities established by this
document. See the [roadmap](../roadmap.md).
