# Self-host release assembly and recovery research

Checked 31 October 2026. Primary documentation informs the engineering contract; only this
repository's measured artifact and fixture results establish implementation evidence. No provider,
firm database or production deployment was used for this research.

## Recovery

PostgreSQL documents consistent per-database logical snapshots, custom-format archives, server/tool
compatibility and the omission of cluster-global roles. Restore archives execute SQL chosen by the
source owner. A matching checksum does not establish trustworthy custody. Restore deliberately into
a fresh target, retain ownership/ACLs and separately provision the intended roles. Use matching
server/dump/restore major versions for this proof; a database-major migration is separate.

- [PostgreSQL 17 pg_dump](https://www.postgresql.org/docs/17/app-pgdump.html)
- [PostgreSQL 17 pg_restore](https://www.postgresql.org/docs/17/app-pgrestore.html)
- [PostgreSQL 17 SQL dump recovery](https://www.postgresql.org/docs/17/backup-dump.html)
- [PostgreSQL 17 global objects](https://www.postgresql.org/docs/17/app-pg-dumpall.html)
- [PostgreSQL 16 pg_dump](https://www.postgresql.org/docs/16/app-pgdump.html)
- [PostgreSQL 16 pg_restore](https://www.postgresql.org/docs/16/app-pgrestore.html)
- [PostgreSQL 16 SQL dump recovery](https://www.postgresql.org/docs/16/backup-dump.html)

The selected contract is a whole current-store backup: originals currently live in PostgreSQL with
their metadata and histories, so there is no separate blob snapshot to coordinate yet. Private
configuration, external identity state and recovery keys remain outside that database snapshot.
Pending external outcomes remain uncertain after restore; neither dump consistency nor a fencing
token proves a provider effect did not happen. Keep dispatch disabled pending operator
reconciliation.

There is no previous supported release image. The exact preceding product's schema-12 source is a
valid reproducible transition baseline when clearly named as such. An actual failing migration plus
fresh recovery tests a different property from a successful current-to-current round trip.

## Assembly and container boundary

[Docker build guidance](https://docs.docker.com/build/building/best-practices/) describes selective
contexts, immutable base identities and measured builds. The
[Compose service specification](https://docs.docker.com/reference/compose-file/services/) and
[secrets guide](https://docs.docker.com/compose/how-tos/use-secrets/) distinguish service-scoped
file mounts from a secret vault. File-backed secrets do not implement configured UID/GID/mode
changes; host files must already meet the application's owned private-secret contract. `_FILE`
support is an application convention, not behavior automatically supplied to arbitrary Node
processes.

[Rootless Docker prerequisites](https://docs.docker.com/engine/security/rootless/) require
subordinate identity mappings and mapping utilities. This host has user namespaces but no
Docker/Podman runtime or mapping executables. A kernel setting alone cannot establish a working
rootless image. [Docker's default seccomp policy](https://docs.docker.com/engine/security/seccomp/)
constrains namespace creation. The existing nested Bubblewrap parser needs an actual narrow-policy
compatibility proof before container support; privileged mode or an unconfined engine policy would
change the boundary being tested.

The first artifact therefore uses an allowlisted native runtime closure, exact file inventory and
owned launcher. It is tested as an unprivileged process from its assembled path. This is an interim
release-proof format; it does not replace OCI, complete OS component rights/SBOM, signing,
clean-host administration or firm identity acceptance. No speculative Compose installation is
shipped.

## Distribution observations

Production dependency rights are checked against the actual installed closure and copied notices.
Two existing MIT packages place the complete licence in README rather than a standalone file:
`pg-types@2.2.0` and `pgpass@1.0.5`. The assembler binds these exceptions to exact version and
README hash, records immutable official upstream provenance, preserves the complete text and refuses
substitution. This avoids an incidental dependency upgrade or a general assumption that missing
licences are harmless. All other unreviewed/missing required notices still refuse assembly.

The existing `openid-client` patch, font/browser notices, lockfile and package identities remain
part of the artifact inventory. Apache-2.0 applies to original code; distributed dependencies retain
their own terms. Inventory hashes establish byte identity, not source-to-binary reproducibility,
trusted code, authenticity or legal/security certification.
