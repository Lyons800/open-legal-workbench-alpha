# Container release research — 31 October 2026

Scope: a real Linux amd64 runtime image and independent fresh-runner acceptance, continuing native
release draft #38 at `4eecfff30e584630e4a9503655a58ee437c90176`. Research informs the design;
successful execution of the actual image must establish acceptance. No local Docker daemon,
deployment, firm identity or provider account is used by this research.

## Findings used by ADR 0048

1. Docker's default seccomp policy denies the namespace/mount operations needed by Bubblewrap. Use
   an explicitly reviewed policy rather than disabling seccomp or granting outer administrative
   capabilities. AppArmor is a separate enforcing layer; its default mount denial needs a scoped
   application policy. Do not replace the host's global Docker or AppArmor defaults.
2. Pinned Bubblewrap source opens its original proc descriptor before namespace setup and uses it
   for the native namespace-count write. Docker's read-only proc protections make that native
   mechanism incompatible. A separately named container parser profile can retain the existing inner
   syscall filter's namespace denial without weakening the native profile or host proc mounts. The
   `--dev` setup also needs a tightly bounded additional user-namespace remapping operation.
3. Exact official base-image digests and signed frozen Debian repositories identify the tested
   inputs. Runtime dependencies and installed notices still need inventory. Repository source
   coordinates alone do not establish every binary redistribution obligation; public distribution
   and security-update support remain separate gates.
4. Compose secrets are file mounts scoped to services. Do not rely on descriptor ownership fields to
   make an existing host file private/readable. Keep actual leaf ownership/modes compatible with the
   application's existing secret reader, and avoid putting credentials into image layers.
5. CI jobs use separate VMs. Transferring an exported single-platform image to another job permits a
   genuinely separate image-consumer check without publishing to a registry. Verify archive bytes,
   expected source and loaded immutable image identity before running it.
6. PostgreSQL custom archives preserve a database, not every cluster role or external configuration.
   Restore into a fresh owned volume, provision the known role deliberately, preserve ownership and
   ACLs, match dump/restore tools and verify saved behavior. This does not prove database-major
   upgrade or recovery-key custody.
7. An internal Docker bridge is incompatible with relying on published-port discovery in this
   controller. Moby's endpoint setup skips `ProgramExternalConnectivity` for internal networks; the
   bridge driver's implementation programs published port mappings there. Keep the owned network
   internal. The host's existing loopback HTTPS proxy can instead address the API through its
   inspected endpoint on that exact bridge at the fixed application port. That routing choice is an
   inference from the engine behavior and still requires actual fresh-runner verification. Recheck
   network ownership and endpoint membership and refresh the address after every runtime
   replacement; do not accept an arbitrary private address or grant container egress.
8. A child process's `exit` event does not prove its output streams have closed. Collect Docker
   command output through `close`, inspect the owned container's stopped state and exit code, and
   validate its complete recorded report. Keep failure phases current: a successful parser probe
   must not leave later application-startup failures labelled as parser failures.
9. Later real-Chromium verification exposed an OIDC return-navigation defect in the built HTTP
   application: the issuer/callback redirect chain reached `GET /` with cross-site Fetch Metadata
   and was rejected with 403. The newly stored Strict cookie was absent on the issuer-initiated
   return but present on the full application-initiated login's final navigation. Both measured
   flows sent the stored cookie on subsequent same-origin fetches. Public-shell admission must not
   depend on cookie presence. Preserve Strict sessions and protected request checks; permit only the
   public HTML shell in secure OIDC mode when canonical Host, missing Origin, exact `/` or
   `/index.html` pathname, GET and `cross-site` / `navigate` / `document` metadata all match. Query
   parameters retain normal workspace navigation semantics. This is a measured browser correction,
   not completed firm-IdP or final container acceptance.
10. Actual restore verification at `4256da96c10e44fcdf1e7e3eeff1905ac7ebe505` exposed an archive
    transport error: the PostgreSQL dump lives in its private `/tmp` tmpfs, which `docker cp` cannot
    copy. Keep that mount private. Read the fixed owned archive with `docker exec cat`, capture a
    bounded binary Buffer without text decoding, validate its `PGDMP` header and byte bounds, and
    create the host archive exclusively with mode 0600. Bind its digest and restore the exact
    recorded bytes. This correction changes no mounts, capabilities or container privileges; final
    restore and complete acceptance still require actual image execution.
11. A per-database archive does not recreate cluster roles. PostgreSQL defaults a newly created role
    to `INHERIT`; the application's prepared role uses `NOINHERIT`. Recreate that known role with
    explicit constrained flags and verify original/restored attributes and absence of memberships,
    rather than assuming matching grants alone establish role parity. This assertion continues the
    historical passing image proof and requires fresh final-head execution.

## Primary sources

- [Docker seccomp](https://docs.docker.com/engine/security/seccomp/): default syscall denial and
  explicit profile selection.
- [Docker AppArmor](https://docs.docker.com/engine/security/apparmor/): independently loaded, named
  enforcing profiles and review of policy changes.
- [Docker runtime controls](https://docs.docker.com/engine/containers/run/): capabilities, read-only
  filesystem, resources and namespace settings.
- [Moby endpoint connectivity](https://github.com/moby/moby/blob/v28.5.1/libnetwork/endpoint.go) and
  [bridge port mapping](https://github.com/moby/moby/blob/v28.5.1/libnetwork/drivers/bridge/bridge_linux.go):
  internal-network exclusion from external-connectivity setup and the resulting published-port
  limitation. These identified engine sources explain the controller correction; they do not pin the
  fresh runner's Docker version or replace actual execution.
- [Pinned Node child-process events](https://github.com/nodejs/node/blob/v24.22.1/doc/api/child_process.md#event-close):
  stream closure after process exit and complete child-output collection.
- [Docker copy corner cases](https://docs.docker.com/reference/cli/docker/container/cp/#corner-cases):
  exclusions for tmpfs and other runtime mounts, and execution inside the container as an
  alternative transfer mechanism. The controller uses a fixed archive path and command with binary
  output.
- [Fetch Metadata redirects](https://www.w3.org/TR/fetch-metadata/#redirects) and
  [public-navigation resource-isolation guidance](https://web.dev/articles/fetch-metadata):
  redirect-chain site context and the distinction between a public top-level document and protected
  resource requests. The browser measurement above establishes this application's failure; these
  sources inform the narrow correction.
- [Bubblewrap 0.12.0 source](https://github.com/containers/bubblewrap/blob/2a76602a8c71f36c1527cf9fc3417d9149822e0c/bubblewrap.c):
  actual clone flags, proc descriptor, devpts remapping and namespace-count behavior.
- [Pinned Moby seccomp baseline](https://github.com/moby/profiles/blob/4b8214fc4971e06172938a1f1554ccff6647ee80/seccomp/default.json)
  and
  [AppArmor template](https://github.com/moby/profiles/blob/4b8214fc4971e06172938a1f1554ccff6647ee80/apparmor/template.go):
  identified upstream policy and applicable notices.
- [Docker build contexts](https://docs.docker.com/build/concepts/context/) and
  [build practices](https://docs.docker.com/build/building/best-practices/): narrow named contexts
  and immutable base inputs.
- [Docker image transfer between CI jobs](https://docs.docker.com/build/ci/github-actions/share-image-jobs/):
  separate runners and exported single-platform images.
- [Docker Compose secret delivery](https://docs.docker.com/compose/how-tos/use-secrets/) and
  [secret attributes](https://docs.docker.com/reference/compose-file/services/#secrets): file
  mounts, service scope and file ownership limitations.
- [Docker rootless prerequisites](https://docs.docker.com/engine/security/rootless/): a distinct
  host/engine profile rather than implied support from rootful CI.
- [Debian snapshot](https://snapshot.debian.org/) and
  [Debian copyright policy](https://www.debian.org/doc/debian-policy/ch-docs.html#copyright-information):
  fixed repository history and installed notice material.
- [PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html),
  [pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html) and
  [dump recovery](https://www.postgresql.org/docs/17/backup-dump.html): archive, ownership, role and
  fresh-target semantics.
- [PostgreSQL 17 CREATE ROLE](https://www.postgresql.org/docs/17/sql-createrole.html): explicit role
  attributes and the default `INHERIT` behavior; database archives do not replace deliberate
  cluster-role provisioning.

The official Docker Registry API resolved the exact amd64 Node, Debian and PostgreSQL references
recorded in `ops/self-host/container/runtime-lock.json`. Signed main, updates and security snapshot
indexes were checked for the pinned versions. Registry/snapshot existence is input research, not a
substitute for image build, execution or public-release rights review.
