# Compose administrator delivery

This continuation starts from draft #39 at `2b47cdd06412c4309084a9ea9468db33af005862`.
[ADR 0050](decisions/0050-compose-administration.md), the
[administrator guide](../ops/self-host/compose/README.md) and
[primary research](research/compose-administration-2026-11-01.md) define its bounded rootful Ubuntu
24.04/Linux amd64/AppArmor target. Draft #40 remains unmerged. No deployment, public image
publication or real firm data is included.

## Measured administrator checkpoint

Source `c773b1897dabf2a84e72d6d06adb5a7de201dd60` passed the shipped administrator interface in run
41301252434, including the separate current-image and baseline-image builders and the fresh
administrator consumer (historical run 41301252434). The bounded `compose-administrator-1` report
records all 11 checks:

- Portable package verification, separate adapter/runtime provenance and the pinned local Compose
  executable with actual runtime confinement.
- Explicit installation and identity operators; API edge/internal data separation; synthetic HTTPS
  OIDC and built-browser DOCX, evidence, review, tasks and table work.
- Refusal of a foreign endpoint without changing the unrelated container.
- A two-image switch with the same complete schema-13 ledger and a stopped recovery point.
- API/worker/PostgreSQL restart preserving the session and saved history.
- Quiesced binary backup, corruption refusal before target resources, and restoration into a
  different fresh installation and volume with data/authority fingerprint parity.
- Successful cleanup of owned resources before writing the passing report.

The immutable identities are:

| Evidence                                   | Identity                                                                  |
| ------------------------------------------ | ------------------------------------------------------------------------- |
| Administrator tools and new runtime source | `c773b1897dabf2a84e72d6d06adb5a7de201dd60`                                |
| Baseline runtime source                    | `2b47cdd06412c4309084a9ea9468db33af005862`                                |
| New image                                  | `sha256:40fd35bd1ef6ec88c042130f60095a460bdbf3d94958eb787ab4fecaba5bad75` |
| Baseline image                             | `sha256:d107d150f3e7e0276457bbd9f779af3fa0d152e79c480414e6fd5b3c839459ba` |
| Administrator report SHA-256               | `0f0e7e32c6e163b229594f54b616c14d93ee5c04b709ef08fdc95493888770f0`        |

Both runtime images use administrator tools built from the current tool source. The older runtime is
admitted only after verifying its historical fixed assets and complete schema ledger against the
adapter. This demonstrates a same-schema artifact replacement, not an older supported Compose
release, a schema migration or a PostgreSQL-major upgrade.

The same run's independent confined-image consumer (historical run 41301252434) also passed its 13
image checks and 10 parser checks. Its report SHA-256 is
`e18327355925c6a759c0e362c3ed5a56a90d47a4d95cbf2f6d3c9a9e84733e8b`; its source and current image
match the administrator report. Both reports bind the owned DOCX fixture and recovery archive; the
image report additionally binds the exact parser probe. Earlier failures and the resulting narrow
corrections are recorded in the research. These reports establish this immutable checkpoint, not
acceptance of later commits; the PR's final head requires its own complete CI.

At this checkpoint, Workbench and native release/recovery jobs in Checks run 41301252550 have
passed; browser regression execution remains pending. This record does not claim all seven jobs
passed at this source. The PR records subsequent exact-head verification separately.

## Remaining installation gates

This is a synthetic administrator rehearsal. Independent administrator signoff, actual firm IdP and
externally administered TLS, encrypted/off-host recovery and key custody, operational support and
confidential-pilot acceptance remain open. Backups are private plaintext recovery material.

The trusted API deliberately has ordinary edge egress and host-loopback publication; PostgreSQL,
ingestion and operators remain internal, and the nested parser retains its no-network boundary.
There is no destination allowlist claim. Optional external dispatch remains disabled. Native Word
acceptance, document artifact approval and export retain their separate product gates.
