# Administrator pilot acceptance kit

This continuation starts from draft #40 at `30b6a25c7c42c220d0c01b86155dd04c44e17e88`. It prepares
an independent administrator exercise; no actual firm environment, approved real tenant/TLS origin
or independent observations have been supplied. **Actual firm acceptance remains pending.**
Source-bound synthetic checks and unsigned observations cannot complete that gate.

## Implemented boundary

- [ADR 0051](decisions/0051-independent-administrator-acceptance.md) defines a shipped, offline
  Python collector with exact package/implementation/configuration/installation/backup/ciphertext
  and restored-target bindings, pending stage sheets, retained private evidence and append-only
  observations. Summary output excludes private identities, endpoints, notes and evidence.
- [ADR 0052](decisions/0052-encrypted-recovery-custody.md) delegates encryption to the exact pinned
  age 1.3.2 executable with native hybrid recipients. Complete authenticated decryption and fixed
  envelope/backup validation precede publication into a fresh private directory. Sealing does not
  remove existing plaintext, and unsealing never invokes SQL or opens traffic.
- The package exposes existing `principal-active`, `firm-active` and `identity-active` operations
  alongside provision/link. Operations retain stopped-state, scoped private-input and captured
  resource guards; the application authentication/schema contracts are unchanged.
- The [firm profile](../ops/self-host/compose/firm-identity.md) specifies one approved Entra
  workforce tenant, the exact confidential Web client/callback/issuer, externally administered TLS
  and operator-driven revocation. Verified same-client subject acquisition and approval of the
  current secret-based credential profile remain prerequisites. A directory object ID or email is
  not a substitute for the validated pairwise subject.

The current package inventory includes these fixed tools and guides. Its two provenance identities
remain separate; the historical runtime can be wrapped only after the existing fixed-asset/ledger
checks. This is not a promise of previous administrator-package compatibility or a new supported
release.

## Executable verification and evidence scope

Exact-head PR checks own current results. Required source checks cover closed schemas, private
paths, replay/conflict, challenge/version drift, retained evidence, honest failed-stage observations
and conservative summary output. Normal `pnpm check` stays offline. An explicit additional suite
uses the actual pinned age/keygen binaries, requires both executable inputs and never skips when
they are missing. Root CI exercises the production executable ownership verifier.

The fresh Compose consumer must use the shipped capsule commands for two recipient recoveries,
wrong-key/damaged-ciphertext refusal and actual restoration of recovered bytes. It exercises all
three packaged deactivation operations collectively, verifies old sessions remain denied after
explicit reactivation and requires fresh synthetic OIDC sign-in before comparing retained browser
work. Individual revocation semantics remain covered by the existing identity integration tests.

Synthetic keys, plaintext backups, encrypted capsules, private journals and acceptance sheets stay
outside Git and uploaded CI artifacts. The only retained operational output is the bounded
source/image/archive/ciphertext report. Local ciphertext transfer within one runner is not an
off-host durability test, and colocated synthetic identities are not independent custodians.

## Real acceptance remains external

Use the [administrator workflow](../ops/self-host/compose/acceptance.md) and
[custody guide](../ops/self-host/compose/custody.md) when an approved staging environment exists. An
administrator uninvolved in development must perform the actual supported-host installation, real
TLS/login and off-host recovery exercise, with a separate reviewer and retained private
observations. Obtain expected package/ciphertext identities through approved trusted channels and
reconcile current authority before reopening restored state.

Only an `actual-firm-staging` plan can collect every positive stage; even then its outcome is
`complete-unverified-attestations`, with independence self-attested and production/confidential
approval false. Pilot preparation and synthetic exercises remain pending. Attention history blocks
completion and is never erased by a later positive record.

Capacity/monitoring, operational support, signing/source-distribution obligations and the existing
Word/legal-quality/artifact-approval/export gates remain separate. No real tenant configuration,
provider send, production access, public image publication, deployment or merge is part of this
continuation.
