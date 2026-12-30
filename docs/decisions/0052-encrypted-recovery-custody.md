# ADR 0052: Offline encrypted recovery capsules

Status: accepted for bounded implementation, 1 November 2026. Actual off-host durability, separate
key custody and independent firm acceptance require external observations under ADR 0051.

## Context

[ADR 0050](0050-compose-administration.md) supplies a quiesced PostgreSQL recovery point containing
originals, histories, identities and sessions. Its custom archive is compressed plaintext. The
administrator must be able to protect the complete recovery point without a hosted service or
private recovery identities on the application host. Database restoration remains a separate,
explicit privileged operation.

## Decision

Ship a Python-standard-library `custody.py` adapter and fixed `custody-tools.json` alongside the
administrator. Require the exact age 1.3.2 Linux amd64 executable, supplied independently as a host
tool, with canonical root-owned nonwritable ancestry and checked executable bytes at invocation. Use
native hybrid ML-KEM-768/X25519 recipients only, with one to three distinct recipients; do not
permit password, SSH or executable-plugin recipients. The private identities are held separately.
Every recipient can decrypt independently; this does not implement a quorum or dual control.

`seal` requires the independently expected backup-metadata digest, verifies the existing complete
backup, and encrypts all three exact files in a bounded, versioned binary envelope. The envelope has
a closed canonical index and fixed payload order, without general archive extraction or path
semantics. Only ciphertext and a minimized ciphertext/tool-policy receipt are published. Backup
metadata stays encrypted. Existing plaintext recovery points are never implicitly removed.

`unseal` requires an independently trusted ciphertext digest and a protected native identity file.
Pass validated key material through an unlinked private descriptor, under a restricted environment.
Bound process time, output and error capture; retain ownership of the child session until cleanup.
Withhold provisional plaintext in private unlinked storage until the entire age process succeeds,
including final authentication, and the complete envelope and original digests validate. Only then
create a new private backup directory. Never overwrite a target, invoke SQL, create Docker resources
or reopen traffic. A separate `admin.py restore` uses the recovered verified backup.

Encryption establishes recipient confidentiality and ciphertext integrity, not sender identity.
Anyone with a public recipient can encrypt malicious SQL. A neighboring receipt is not a trusted
channel or an artifact signature. Approved package provenance, expected digests and trusted backup
custody remain prerequisites to PostgreSQL restore.

## Alternatives and consequences

- Restic and Borg remain suitable independently administered storage/retention systems. Making
  either the application backup layer now adds repository credentials, locks, retention and prune
  authority beyond the existing explicit recovery interface.
- A home-grown encryption primitive or unauthenticated stream into `pg_restore` is inappropriate.
  The adapter delegates cryptography to the pinned tool and waits for complete authenticated output.
- The backup limit remains 256 MiB. Host-side verification and temporary staging have bounded but
  additional memory/disk costs; this is not a firm sizing promise or a zero-plaintext guarantee.
- Transport, off-host durability, retention, separately recoverable keys and emergency access remain
  operator responsibilities. Loss of all matching identities prevents recovery; future-key rotation
  cannot protect already compromised copies. Retain necessary historical identities until their
  archives expire or are deliberately re-encrypted and independently recovered.
- The package inventory expands to include these tools and guides. Current administrator tools can
  still wrap the separately verified same-policy historical runtime; this does not promise older
  administrator-package compatibility or alter application schemas/runtime image assets.

## Verification

Require independent actual-diff review, private-path/envelope/transport failure tests and explicit
tests with the actual pinned age/keygen binaries. Test wrong identities, changed/truncated/appended
ciphertext, authenticated malformed envelopes, unchanged existing targets, descriptor custody and
fixed diagnostics. The fresh-runner consumer must use the shipped seal/unseal commands and restore
their recovered bytes into a fresh installation. Exercise explicit local revocation and fresh login
before checking recovered work. Synthetic tests keep all keys/capsules private and retain only
bounded source-bound reports; they cannot establish actual independent custodians or off-host
durability.

See [custody instructions](../../ops/self-host/compose/custody.md),
[research](../research/administrator-custody-2026-11-01.md) and
[acceptance protocol](0051-independent-administrator-acceptance.md).
