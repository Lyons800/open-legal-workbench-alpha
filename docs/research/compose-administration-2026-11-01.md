# Compose administration research — 1 November 2026

Scope: an administrator-operated package continuing the confined image and independent runner proof
in draft #39 at `2b47cdd06412c4309084a9ea9468db33af005862`. The supported test target remains
rootful Docker on Ubuntu 24.04, Linux amd64 and enforcing AppArmor 4. This research informs
[ADR 0050](../decisions/0050-compose-administration.md); it does not establish that a package has
installed, upgraded or restored successfully.

## Findings and decisions

1. Compose is a model interpreter, not an ownership or authorization boundary. Its default volume
   behavior reuses existing names. Keep resource creation in the administrator controller, record
   successful creation identities, then declare those resources external to Compose. Reinspect
   captured identities before use. A project label or matching name does not authorize adoption,
   cleanup or repair. [Volume semantics](https://docs.docker.com/reference/compose-file/volumes/)
   and [network semantics](https://docs.docker.com/reference/compose-file/networks/) describe those
   distinct lifecycle choices.
2. Compose applies interpolation to values, including a document encoded as JSON. Its CLI can also
   discover configuration and environment files. Generate one complete document from validated
   nonsecret inputs; reject interpolation syntax and pass explicit project, directory, file and
   empty environment-file arguments under a restricted environment. Capture the canonical model
   privately and check it before resource execution. See
   [interpolation](https://docs.docker.com/reference/compose-file/interpolation/),
   [CLI selection](https://docs.docker.com/reference/cli/docker/compose/) and
   [canonical rendering](https://docs.docker.com/reference/cli/docker/compose/config/).
3. File-backed secrets do not acquire the declared UID/GID/mode: Compose silently ignores those
   attributes for file sources. Long bind syntax can reject absent source paths instead of creating
   directories. Validate the actual private file leaves, use read-only individual mounts and retain
   distinct runtime/operator inputs. Service-level CPU, memory, PID, private namespace and security
   controls need verification against the created container; optional deployment settings alone are
   insufficient. API healthchecks must be disabled for non-API commands. See the
   [service specification](https://docs.docker.com/reference/compose-file/services/).
4. Profiles select services, but explicitly targeting a service runs it even when its profile is
   inactive. Dependencies may start too. Operators therefore need explicit sequencing and captured
   resource checks. They must not be hidden startup hooks. See
   [profiles](https://docs.docker.com/compose/how-tos/profiles/) and
   [create](https://docs.docker.com/reference/cli/docker/compose/create/).
5. `compose up` can recreate containers when configuration or image changes and preserves mounted
   volumes. An interrupt can return success without a completed installation. Observe actual
   container state, image identity and API health rather than relying on command exit alone. See
   [up semantics](https://docs.docker.com/reference/cli/docker/compose/up/).
6. Clearing environment overrides does not remove the Docker CLI's saved active context. Client
   configuration can also inject container proxy variables, potentially containing credentials. Bind
   administration to the fixed local Unix socket with a private empty Docker configuration
   directory. Never mount that socket into application containers. See
   [contexts](https://docs.docker.com/engine/manage-resources/contexts/),
   [CLI configuration and proxy injection](https://docs.docker.com/reference/cli/docker/) and
   [socket access](https://docs.docker.com/engine/security/protect-access/).
7. The preceding proof's internal-only API could reach its synthetic bridge-local issuer, but cannot
   establish arbitrary external firm identity. This package deliberately gives only the trusted API
   a separate noninternal bridge and a loopback-published HTTP endpoint behind operator-owned TLS.
   PostgreSQL, ingestion and explicit operators stay on the internal data network. The API now has
   ordinary outbound connectivity; this is not destination enforcement. The document parser's
   separate no-network sandbox remains unchanged. This topology is an explicit design inference from
   [bridge networking](https://docs.docker.com/engine/network/drivers/bridge/), and requires its own
   actual-image browser acceptance.
8. A custom PostgreSQL dump is a consistent per-database snapshot, not cluster-role or external
   identity/key recovery. Restore executes SQL chosen by the source owner: a checksum detects byte
   change but cannot establish trusted custody. Recreate only known constrained roles, preserve
   ownership/ACLs, verify exact archive bytes and restore into a fresh target using matching tools
   and transactional error-stop semantics. See
   [pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html),
   [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) and
   [SQL recovery](https://www.postgresql.org/docs/17/backup-dump.html).

## Versioned inputs and acceptance limits

The selected Compose executable is the official Linux x86-64
[v5.6.1 release](https://github.com/docker/compose/releases/tag/v5.6.1), with independently checked
SHA-256 `47737f4236e6d3ccea7291995203f8f018058783b4c3a9469119811a0b5db8c0`. The package must bind
and verify the exact executable bytes rather than accepting any program that prints that version.
The confined image retains its separately identified inputs, notices, scoped seccomp and named
AppArmor policy. Administrators load the named policy explicitly; package work does not change
global host defaults. [Docker AppArmor guidance](https://docs.docker.com/engine/security/apparmor/)
describes host-side policy loading.

### Measured host-tool refusal

The diagnostic head `10784c75498c3e39ba012472610993c11ffb8764` failed its actual Compose
administrator job (historical run 41298497547) with fixed reason `plugin-shadowed`. The installation
journal remained `initialized`, with no pending operation and zero container, network or volume
receipts. The refusal therefore preceded installation resource creation; passing image/native checks
did not establish Compose acceptance.

The fresh runner already had a system Compose plugin. Installing a second copy in a higher-priority
directory conflicted with the administrator's deliberate no-shadow rule. The identified
[Docker CLI Unix discovery source](https://github.com/docker/cli/blob/v28.5.1/cli-plugins/manager/manager_unix.go)
orders four system locations: `/usr/local/lib/docker/cli-plugins`,
`/usr/local/libexec/docker/cli-plugins`, `/usr/lib/docker/cli-plugins` and
`/usr/libexec/docker/cli-plugins`. That source explains the selection mechanism; it is not a pin of
the runner's Docker version.

Correct only disposable CI provisioning: validate the selected plugin and its reported shadowed
paths against those four fixed system locations, including canonical root-owned nonwritable files
and ancestry. Preserve every original in private root custody before replacing the selected copy and
removing only the validated shadows from discovery. Install the default only when none exists. Then
require one selected plugin, zero shadows and the exact pinned bytes and version. Do not remove
unknown host files or relax the shipped administrator's rule. A real host administrator must
deliberately resolve competing installations. The corrected setup still requires fresh exact-head
package acceptance.

### Mount and limit snapshot presentation

The identified
[Moby Linux mount inspection source](https://github.com/moby/moby/blob/v28.5.1/container/container_unix.go#L421-L436)
constructs the inspect `Mounts` array by iterating a Go map and returns it without sorting. Array
presentation order therefore cannot serve as a stable resource identity. Canonicalize only that
array by validated unique absolute `Destination`, rejecting duplicate or malformed destinations and
retaining each complete mount dictionary with every known/unknown field and value. Source,
read/write authority, mode, propagation and the separate effective-policy checks remain strict;
Mount normalization leaves Config/MAC and HostConfig unchanged. This is a source-backed independent
correction, not an established cause of the actual install refusal. Actual container execution must
still establish the remaining failure category and complete package acceptance.

Likewise,
[inspect merges daemon limits](https://github.com/moby/moby/blob/v28.5.1/daemon/inspect.go#L110-L112),
and
[the merge iterates a map](https://github.com/moby/moby/blob/v28.5.1/daemon/oci_linux.go#L1071-L1085)
before returning `HostConfig.Ulimits`. Canonicalize a present array only by validated unique `Name`,
retaining each complete entry, soft/hard limits and unknown fields. Keep `None` distinct from an
empty array, reject malformed/duplicate names and preserve every other HostConfig field unchanged.
This addresses another source-backed order instability without identifying it as the measured CI
failure or permitting changed resource limits.

### Measured OOM metadata transition

At `ebe924845a2dedbf8a9a4ed26c329bbe8835dbfa`, the actual administrator job (historical
run 41300732268) identified `owned-host-oom-kill-disable`, with the installation still initialized
and only its owned PostgreSQL container, two networks and volume captured. Diagnostics identify the
changed field; they do not expose its raw before/after values.

The identified Moby
[create path](https://github.com/moby/moby/blob/v28.5.1/daemon/create.go#L92-L127) validates
settings before adaptation, while
[start validates them again](https://github.com/moby/moby/blob/v28.5.1/daemon/start.go#L63-L69).
[Adaptation supplies a false default](https://github.com/moby/moby/blob/v28.5.1/daemon/daemon_unix.go#L377-L379),
and
[validation clears unsupported OOM-disable settings to nil](https://github.com/moby/moby/blob/v28.5.1/daemon/daemon_unix.go#L470-L476).
This source-backed sequence explains a false-to-`None` metadata transition on a host without that
control: both represent an enabled OOM killer. Accept only `None` or literal `False`, bind their
canonical snapshot to `False` and independently enforce the same safe states in effective policy.
Refuse `True`, numeric lookalikes and malformed values; preserve memory/swap limits and every other
field. This narrow representation correction is not permission to disable OOM killing. Corrected
actual installation and full package acceptance still require a new exact-head run.

This milestone measures an explicit schema-13 artifact switch, not a new migration or compatibility
window. The previous native schema-12 → 13 failure/success rehearsal remains separate evidence.
Upgrade rollback requires a retained complete recovery point and a fresh restored installation;
restarting an older executable against an undeclared schema is not a recovery plan.

Package-adapter provenance and runtime provenance are distinct. `packageSourceCommit` identifies the
current administrator programs, while `sourceCommit` identifies the native bundle and image. The
same current tools can administer the historical `2b47cdd` image and the new image only after
verification of both runtime identities, the full schema-13 ledger, available historical Git objects
and equal fixed container assets/policies/runtime lock. This is a two-runtime artifact-switch proof,
not evidence that the historical image shipped a supported Compose installer.

Fresh-runner installation, full browser work, stop/start, exact artifact replacement and
fresh-target restoration must run through the shipped administrator interface before acceptance.
Plaintext recovery archives and private configuration remain sensitive material under administrator
custody. Encryption/key rotation, off-host durability, actual firm IdP/TLS, independent
administrator signoff, resource sizing, other operating systems/architectures, public artifact
signing and support policy remain separate gates. No model/connector dispatch, legal quality, native
Word compatibility or artifact approval/export claim follows from this workflow.
