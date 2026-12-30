# ADR 0078 · A local Docker preview

Accepted for fictional data only.

A first-time contributor should be able to compare an agreement and an amendment without a hosted
account. The [administrator package](0050-compose-administration.md) requires Linux host controls
outside a portable Docker Desktop setup. Its operating assumptions still apply to that package.

## Startup and recovery

Compose publishes one [loopback port](https://docs.docker.com/engine/network/port-publishing/). The
HTTP listener binds inside its container only in the explicit developer profile with the dedicated
database socket. [Local accounts](0079-preview-accounts.md) replace the shared sign-in. This preview
still requires a trusted machine.

PostgreSQL and ingestion have no network connection. The app role can connect to the private socket
without a password. The owner requires
[peer authentication](https://www.postgresql.org/docs/17/auth-peer.html). Compose
[waits for database readiness and setup completion](https://docs.docker.com/compose/how-tos/startup-order/).
Setup seeds an identity only if the workspace schema is absent. Database backups include sessions,
questions and excerpts. Restore uses a new project and a transactional
[PostgreSQL dump restore](https://www.postgresql.org/docs/17/backup-dump.html).

## Documents and model traffic

The portable converter has a private socket, no network and no database mount. Only an explicit user
choice converts a PDF. The resulting TXT file has its own citation offsets. A failed configured
native reader cannot silently fall back to conversion.

Manual mode starts without a provider. The optional OpenAI worker alone receives a
[Compose secret](https://docs.docker.com/compose/how-tos/use-secrets/). Consent binds the provider
and applies to one send. Previous local turns remain readable, but a worker switch requires a new
thread. The [provider guide](../unified-local-workspace.md) documents the payload, limitations and
compatibility decision.

## Distribution

Each native runner tests the generated Compose configurations using its built images. Trivy
[scans saved images](https://trivy.dev/docs/latest/target/container_image/) and records component
inventories. Actions are
[pinned to full commits](https://docs.github.com/en/actions/reference/security/secure-use). The
private alpha uses offline image archives. The verification job has no registry write access, and
creating a tag cannot publish an image. A future registry release needs a separate review of
component redistribution terms and a manifest index built from verified platform digests.
