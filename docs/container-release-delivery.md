# Container packaging and clean-runner delivery

This continuation starts exactly from draft #38 at `4eecfff30e584630e4a9503655a58ee437c90176`, on
`feat/container-clean-host`. Initial implementation commit
`75120a9605080d4304dbdecb03e0d89333a3b204` and the subsequent parser correction at
`57b35f9fc5e46cb05cafbf1d0fcde2f925772ee7` remain distinct verification checkpoints. The PR's
exact-head checks and bounded reports record actual image acceptance; earlier native or focused
checks must not be substituted for it. No merge, public registry publication, deployment or real
firm data is part of this work.

## Implemented boundary

[ADR 0048](decisions/0048-container-clean-runner.md) and
[primary research](research/container-release-2026-10-31.md) define a minimal Linux amd64 image
built from two narrow contexts: the verified native bundle and fixed container assets. Immutable
official Node/Debian/PostgreSQL references, frozen signed Debian suites, preserved OS notices and
installed package/source coordinates identify the tested inputs. Source/bundle labels and image
metadata bind the runtime and policy. Dependency links remain relative and the copied native
inventory is checked again. No repository checkout, credentials, tests, probes or optional worker
executables enter the image.

The launcher runs as UID/GID 10001 and selects only the six existing compositions. API/ingestion use
an explicit container release/parser pair. Under
[ADR 0049](decisions/0049-procless-container-parser.md), the container parser has an empty read-only
`/proc` and an image-owned C launcher that checks `close_range(3, UINT_MAX, 0)` before fixed Python
execution. It retains all seven namespaces, the inner seccomp filter, fixed read-only mounts and
resource bounds; namespace creation remains denied by the inner filter. The native profile and its
proc-based bootstrap remain unchanged. The identified Moby baseline and narrow outer delta plus a
named enforcing AppArmor profile allow only the required trusted setup; no privileged mode, outer
`SYS_ADMIN`, unconfined profile or host proc mount is used.

The new CI workflow builds on one VM and imports the bound image archive on another fresh VM,
checking source, archive bytes and loaded immutable ID before execution. The acceptance controller
uses owned random labelled resources, records successful creations and reinspects identities before
cleanup. It never adopts another database, network or volume. Native PostgreSQL guards remain
unchanged. Private per-composition files satisfy the actual secret reader's ownership/mode rules;
API and ingestion continue to share the constrained application SQL role.

The loopback HTTPS workspace proxy uses the verified owned API IPv4 address on the internal bridge
at port 4310, refreshed for each restart or restore. Application ports are not published; the
internal network's egress restrictions remain unchanged.

The actual-image proof requires explicit migration, identity, parser verification and preflight, a
separate stdin-delivered adversarial probe, and the API and worker commands. The shared browser
workflow checks synthetic HTTPS OIDC, built CSP, real DOCX ingestion, exact originals/evidence,
review, personal tasks, criteria and table decisions. It repeats saved-state/session/history checks
after application/PostgreSQL restart and restoration to another fresh owned volume. Only matching
pinned PostgreSQL tools are used; non-API compositions disable the API-specific healthcheck, while
API must become Docker `healthy`. Passing reports require successful owned cleanup.

## Measured clean-runner checkpoint

Source `3b5a7f2ae296caf95cb05347bc1506a49bf8b934` completed the actual two-VM image proof in run
41263956028: the image builder (historical run 41263956028) and fresh consumer (historical
run 41263956028) both passed. The verified report records all 13 installation checks and all 10
parser checks, including the real built-browser workflow, application/PostgreSQL restart,
restoration into a different fresh volume and successful owned cleanup.

- Image ID: `sha256:ed7cca5c95ada7b447531c54e1a74d3c9d4897c64fc1048d814492cf72582361`.
- Report SHA-256: `532d9b8b863bb57bf548d97e1c176c56dfc83c28fb07d0b510559accba4a0b48`.

The report also binds the exact native manifest, parser probe, synthetic DOCX and archive
identities. This is immutable evidence for that source/image under the bounded rootful
Ubuntu/AppArmor target, not acceptance of later changes or arbitrary firm installations.

A subsequent controller correction explicitly recreates the application role with `NOINHERIT` and
the other constrained attributes, then checks original and restored role attributes and membership.
The earlier passing fixture relied on PostgreSQL's default `INHERIT` when recreating that role; its
report does not establish this added parity assertion. The correction and the final source head must
pass fresh image/browser/restart/restore CI before handoff.

## Container parser correction

Actual transferred-image execution at `8985a66c3afc2eb3e6d744eaa2fb3a6ecd1bfcae` passed migration
and identity provisioning/linking but refused `extraction/proc-mount/permission-denied`.
[ADR 0049](decisions/0049-procless-container-parser.md) addresses this measured Docker boundary with
an empty parser `/proc` and an owned C launcher using checked full-range descriptor closure. All
seven namespaces, the inner filter, read-only payload and resource bounds remain required; Docker's
protected system paths and empty outer capabilities are preserved. Compiler dependencies belong only
to the separate pinned build stage. Source/binary/provenance identities are verified as container
assets, without modifying the copied native bundle inventory.

The actual-image probe observes final Python namespace/filter/capability state from the trusted
parent's kernel view and independently tests absence of proc access and inherited descriptor
capabilities. The final-head report, complete regressions and owned cleanup must pass before image
acceptance; the earlier failing image is not accepted by this design change.

Actual image execution at `57b35f9fc5e46cb05cafbf1d0fcde2f925772ee7` completed migration, identity
provisioning/linking, parser verification and preflight. That attempt then failed during the
adversarial nested-parser check. At that checkpoint, probe and full browser/restart/restore
acceptance remained open; passing operators alone did not establish an accepted image. The later
measured checkpoint above records the completed proof.

Later actual-browser verification exposed a separate OIDC return-navigation defect: the final public
shell GET retained cross-site Fetch Metadata and returned 403. The narrow correction in
[ADR 0010](decisions/0010-identity.md) permits only secure OIDC public-shell document navigation
with exact Host and metadata checks. Session cookies remain Strict, and protected API/source checks
are unchanged. The measured checkpoint above includes that browser correction; final-head
verification remains required for later changes.

Actual verification at `4256da96c10e44fcdf1e7e3eeff1905ac7ebe505` reached restoration but failed to
copy the archive out of PostgreSQL's private tmpfs. The corrected transport captures the fixed owned
file through `docker exec cat` as bounded binary bytes, checks the `PGDMP` header and size, and
creates a private host archive exclusively before digest-bound restoration. No mount or privilege is
relaxed. The measured checkpoint above includes the successful corrected restore; later changes
still require final-head acceptance.

## Local verification checkpoint

The development host has no container daemon. Local checks establish source/native behavior and
staging, not Docker/AppArmor execution:

- Local source verification for the `3b5a7f2ae296caf95cb05347bc1506a49bf8b934` checkpoint passed 457
  quality results: 243 Node, 139 scripts, 47 browser-unit and 28 document-service Python tests, plus
  the seven nested OS-inventory Python checks and the full formatting/build/lint/boundary/schema
  gate. The latest complete PostgreSQL integration recheck passed all 254 results with zero
  failures, cancellations or skips. These results do not substitute for the exact-head CI after the
  role assertion continuation.
- At `57b35f9fc5e46cb05cafbf1d0fcde2f925772ee7`, the complete quality gate passed 444 test results:
  242 Node, 127 scripts, 47 browser-unit and 28 document-service Python tests, plus formatting,
  lint, strict builds, dependency boundaries and 120 schema checks. The package tests additionally
  execute seven OS-inventory Python checks, including actual owned-launcher compilation and its ELF
  library/hardening contract.
- Real PostgreSQL integration at that checkpoint passed all 254 results, with zero failures,
  cancellations or skips.
- The earlier native artifact checkpoint passed all 11 public startup/restart smoke checks through
  the extracted shared browser workflow; populated native recovery passed all four results including
  cleanup. These are native proofs, not execution of the later container image.
- Historical pre-commit container context staging preserved the native inventory. Its native
  manifest was `bbed3253eee0140d37d058a090697ddd2c4134ccde5fa783d238bdf8dd71763b`; it is explicitly
  dirty at the base commit and is not a clean image identity.
- Focused controller tests cover ownership substitution, fixed runtime policy and refusal behavior;
  actual database readiness/health/restore are exercised by CI rather than mocked tests.
- The existing browser controller exercises 175 manual, 15 assessment and 44 candidate cases.
  Completed execution results and exact-head remote checks are recorded with the PR.

The initial independently reviewed implementation diff contained 37 files with SHA-256
`e2feae9f6f5745c1241d207cf0fec744328a35046d7edbb843b34eaeba1de146`. Separate agents reviewed the
parser/policy, image/inventory, acceptance/cleanup and CI transfer boundaries. Review found and
resolved an explicit pinned PostgreSQL pull, a temporary-init-server readiness race, composition
healthcheck inheritance and a dependency-link transport error. No actionable findings remained at
that checkpoint. Review alone does not prove the image runs.

## Acceptance scope and remaining gates

The [container guide](../ops/self-host/container/README.md) documents reproduction and the bounded
rootful Ubuntu 24.04/AppArmor 4 target. The second VM may use Node/Chromium and compiled fixture
helpers for its controller; these are never application runtime mounts. This is a separate image
consumer, not an arbitrary-host installer or independent firm operator signoff.

The container fixture is the actual manual browser workflow. It does not inherit the native recovery
harness's fuller candidate/assessment/history fixtures or its exact schema-12 → 13 failure/success
transition. Those remain separate [native evidence](native-release-delivery.md). No
previous-supported-image upgrade, database-major upgrade, encrypted-key recovery or operational
RPO/RTO is asserted. Preserve unknown external outcomes and reconcile post-snapshot authority before
enabling external dispatch; this profile leaves dispatch disabled.

Compose/operator installation, additional engines/architectures/distributions, approved firm IdP,
TLS/proxy administration, credential rotation, workload/retention policy, encrypted backup/key
custody, complete public-distribution source obligations, formal SBOM/signing and support ownership
remain gates. The existing DOCX/native Word, artifact approval/export and legal-quality gates remain
unchanged. Synthetic container acceptance does not authorize confidential firm use.
