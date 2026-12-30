# ADR 0051: Private independent administrator acceptance evidence

Status: accepted for bounded implementation, 1 November 2026. Actual firm identity/TLS, independent
administrator observations and off-host/key recovery remain pending. No target firm or real tenant
is supplied for this milestone.

## Context

[ADR 0050](0050-compose-administration.md) implements the shipped administrator package, owned
resources, explicit identity operations, same-schema artifact replacement and fresh-target restore.
Its synthetic fresh-runner report demonstrates those commands against synthetic HTTPS identity; it
cannot establish acceptance by another administrator against a firm's actual IdP, proxy and recovery
custody.

The existing [qualified review collection](0019-qualified-review-collection.md) and
[native Word packets](0044-docx-word-acceptance.md) separate exact mechanical bindings from
unverified human qualifications, observations and independence. Administrator acceptance needs the
same distinction. A questionnaire alone would lose artifact/version/resource identities; an
automatic end-to-end CI pass cannot supply independent firm observations.

## Decision

### Shipped offline collector

Ship Python-standard-library `acceptance.py` and `acceptance_protocol.py` beside the existing
administrator and custody interfaces. Keep the closed version-one offline artifacts out of product
HTTP, application domain and shared wire contracts. Add no database changes, hosted service, Node
requirement, network call, provider integration or new cryptography implementation.

`prepare` verifies the complete actual package and a separately supplied expected manifest identity
before creating a new private packet. Bind runtime and assembler commits separately, the actual
image/archive, PostgreSQL image, complete schema ledger and exact trusted collector implementation.
Generate a random UUID/challenge and not-run stage sheets. The challenge correlates records; it does
not authenticate an operator or prevent a malicious owner from fabricating evidence.

The private frozen plan declares `pilot-preparation`, `synthetic-rehearsal` or
`actual-firm-staging`, permission/scope, excluded confidential data, exact nonsecret configuration,
distinct operator and reviewer, prior involvement and conflicts. Only the actual-firm declaration
permits a positive firm identity stage or complete collection. It remains an unverified declaration.
Changes to environment, configuration or artifact require a new packet, not a rewritten plan or
transferred observation.

### Ordered observations and exact bindings

Collect preparation, fresh install, actual firm IdP/TLS, application continuity, encrypted custody,
recovery and independent review in order. Positive observations require every exact check,
substantive notes, supporting private evidence and the applicable observer's independence
attestation with no declared prior involvement. The final reviewer is a distinct planned observer.
Record permission, qualification, role and conflict details privately; the collector does not verify
them or certify independence.

Read private installation checkpoints and backup/custody inputs without invoking their operational
commands. Bind state raw/canonical identities, exact package/configuration/installation and captured
resource identities. Read actual archive bytes and validate metadata/image/ledger/role-fingerprint
bindings. Preserve raw backup metadata and canonical descriptor hashes distinctly; successful
restoration's `restoredFrom` binds the canonical descriptor.

The initial recovery path requires the same exact package. Match recovered archive/metadata and
ciphertext bindings, require a different installation and different networks/volume, and separately
bind stopped and explicitly started restore checkpoints. An archived state snapshot is not a live
Docker observation. Browser execution, TLS behavior, actual retrieval, separate key custody,
off-host durability and operational independence remain human observations requiring supporting
evidence and review.

The separate custody adapter checks ciphertext bytes but cannot infer which plaintext was encrypted,
who encrypted it or whether keys are separately recoverable. Neither a ciphertext checksum nor its
adjacent receipt establishes trusted PostgreSQL archive authorship. Validate recovered plaintext and
its independently trusted expectations before a separate explicit restore. No collector action opens
traffic or changes a real tenant.

### Private retention and conservative outcome

Reuse the administrator's canonical path, trusted ancestor, no-symlink/no-hardlink, owner/mode,
bounded regular-file, strict duplicate-key JSON and durable private-write helpers. Retain evidence
copies and derived exact bindings under private directories, with a serialized append-only record
chain, a 1,000-record cap and atomic publication. Closed fields, fixed stage/check identities and
matching implementation prevent silent reinterpretation. Fixed CLI diagnostics and summaries never
serialize private notes, names, endpoints, subjects, paths, logs or evidence contents.

Same UUID with identical intent can replay after revalidating original inputs and retained evidence;
changed intent conflicts. Summaries revalidate retained records/evidence rather than requiring extra
plaintext backup copies or continuously inspecting a live host. Failed writes can leave private
staging material; preserve and explicitly reconcile it. No collector automatically clears locks,
kills another process, removes plaintext or resumes an incomplete packet.

A failed stage may retain an observation-only attention record without inventing successful machine
inputs. That record explicitly says mechanical verification is not established; its evidence and
notes remain required, and it cannot advance a positive gate.

Attention history remains blocking. Version one has no automatic reconciliation/waiver operation.
Preserve the blocked packet and reference the resolved issue in a new private scoped plan; do not
erase records or transfer old positive observations.

A complete collection reports `complete-unverified-attestations`, with independence
`self-attested-not-verified`, `productionApproved: false` and `confidentialUseApproved: false`.
Partial work remains pending; retained attention remains needs-attention. None of these artifacts is
a signed certificate, legal-quality finding, verified independence, artifact approval or
authorization for confidential operation. The owner/root administrator remains trusted; ordinary
filesystem integrity is not an anti-forgery boundary against that owner.

## Alternatives and consequences

- A hosted acceptance dashboard would add identity, disclosure and service dependencies without
  establishing the missing independent human observations. Private offline collection fits the
  existing independently operated release boundary.
- Reusing the synthetic CI report as administrator acceptance would conflate environment and
  authorship. Keep it as separate exact-source mechanical evidence.
- Copying complete backups/keys into every observation packet would multiply sensitive material.
  Retain minimized evidence and derived bindings; separate encrypted custody and operational
  recovery remain explicit workflows.
- Allowing later positive observations to clear attention would silently discard a failed exercise.
  Version one keeps attention visible and requires a new explicitly scoped collection.

## Verification

Behavioral tests cover not-run refusal; expected package identity; duplicate keys/unknown fields;
sequence and challenge mismatch; observer independence and involvement; partial checks; exact replay
and conflicting intent; configuration/package/installation drift; raw/canonical metadata
distinction; archive/ciphertext/restoredFrom substitution; fresh resource requirements; retained
evidence and implementation tampering; private I/O, bounds, concurrency; safe diagnostics; and the
inability of a pilot or synthetic environment to complete actual firm acceptance. Tests use
explicitly synthetic observations and cannot write a retained real acceptance result.

Actual pinned-tool seal/unseal, shipped-package install/restore and browser identity behavior retain
their separate mechanical CI checks. Actual firm acceptance remains pending until an authorized
independent administrator and separate reviewer perform and record the real scoped exercise. See the
[operator workflow](../../ops/self-host/compose/acceptance.md),
[identity/TLS research](../research/administrator-identity-tls-2026-11-01.md) and
[Compose primary research](../research/compose-administration-2026-11-01.md).
