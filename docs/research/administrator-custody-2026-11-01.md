# Administrator recovery custody research — 1 November 2026

This continuation starts from the verified Compose head `30b6a25c7c42c220d0c01b86155dd04c44e17e88`.
No target firm, approved tenant, public TLS host or independent administrator is supplied. The
current work prepares a pilot test kit and verifies synthetic mechanics; it does not record a real
firm acceptance or authorize confidential operation.

## Narrow encrypted recovery boundary

The existing PostgreSQL recovery point comprises an archive and two metadata/checksum files. Protect
the entire trio rather than encrypting only document bytes and leaving attributed recovery metadata
exposed. The adapter should not become another backup scheduler, repository manager or
retention/pruning service.

| Candidate | Fit for this slice                                                 | Additional responsibility                                                                |
| --------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| age       | Explicit recipient encryption of a bounded existing recovery point | Separate approved transfer, durable storage and key custody                              |
| restic    | Independently managed encrypted repository and snapshot retention  | Repository credentials, keys, locks, consistency checks and destructive retention policy |
| Borg      | Independently managed backup repository                            | Repository lifecycle, key state and retention/compaction administration                  |

The chosen [age 1.3.2 release](https://github.com/FiloSottile/age/releases/tag/v1.3.2) supplies a
standalone Linux amd64 executable. Pin its actual bytes and archive rather than relying on PATH or a
moving distribution package. The release contains age and Go BSD notices; retain its license when
installing or redistributing the executable. The application package references the host tool and
does not embed its binary. Restic's
[repository design](https://restic.readthedocs.io/en/stable/100_references.html) and
[retention operations](https://restic.readthedocs.io/en/stable/060_forget.html) explain why it is
better left behind an independently administered custody process here.

Verified official release identities:

| Material              | SHA-256                                                            |
| --------------------- | ------------------------------------------------------------------ |
| Release archive       | `cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10` |
| age executable        | `eb7dd1b518f0a307c99cd97782623c5321da049154b04acd2d98d21aa7bc9b2c` |
| age-keygen executable | `0a0009db842259d6717f7eeb30acb6b90d2a2eb924c6acd0a0db0ca1f1537899` |
| Distributed license   | `afbdb4e07a359499db587ae632815809b1fc1670a92d5449af112ce9a67833a2` |

The supported native recipient profile uses hybrid X25519/ML-KEM-768, generated with
`age-keygen -pq`. It requires no executable plugin. Restricting the input type avoids
unintentionally invoking SSH, password or plugin workflows. See the pinned
[age manual](https://raw.githubusercontent.com/FiloSottile/age/v1.3.2/doc/age.1) and
[key generator manual](https://raw.githubusercontent.com/FiloSottile/age/v1.3.2/doc/age-keygen.1).
Multiple recipients are alternatives: each can decrypt alone. They do not establish two-person
authorization.

## Authenticate all bytes before publication

The [age format specification](https://age-encryption.org/v1) authenticates a chunked payload and
its final chunk. Streamed earlier plaintext may exist before a damaged final chunk is rejected. Do
not pipe provisional decryption into SQL or publish a recovery directory before successful process
completion. The adapter stages output privately, verifies the complete fixed envelope and original
backup digests, then publishes a new target. Wrong-key, final-byte, truncation, trailing bytes and
authenticated malformed-envelope tests must prove target absence.

Recipient encryption does not authenticate the person who created an archive. Anyone possessing the
public recipients can encrypt another payload. Keep the expected ciphertext digest through a
separately trusted channel and retain the existing trusted-package/trusted-SQL restoration rules.
Unsealing never grants restore authority. Sealing also does not erase previously retained plaintext
or promise secure deletion on the underlying storage.

## Human and operational boundaries

The application host needs public recipients only. Identities, historical recovery keys and
emergency copies belong in separately approved custody. Prove retrieval of a durable off-host
ciphertext copy and a separately held identity on a clean supported recovery host. A local synthetic
copy can test the file mechanics but cannot establish off-host durability or independent people.

Current database archives include opaque sessions and authority records. Post-snapshot deactivation
can be reversed by restoring older state. Keep the target stopped, use the existing explicit native
identity controls through the package to invalidate recovered sessions, reconcile current authority,
then deliberately reactivate/start only the approved scope. Fresh authentication must not revive the
restored old cookies. The [identity/TLS research](administrator-identity-tls-2026-11-01.md) records
exact Entra client/subject, credential-policy and proxy limitations; no provider migration or
automated tenant setup is introduced.

[ADR 0051](../decisions/0051-independent-administrator-acceptance.md) separates mechanical exact
bindings from unverified observations. Actual firm staging, independent review, real TLS/login,
off-host retrieval and recoverable key custody remain pending until recorded by actual authorized
operators. An unsigned packet and a passing synthetic CI report cannot certify those claims.
