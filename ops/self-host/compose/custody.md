# Encrypted recovery custody

The standalone `custody.py` tool seals the existing three-file Compose recovery point for
independent storage and opens it into a new private directory for a separate restore operation. It
does not connect storage accounts, transfer files, schedule backups, delete plaintext, restore SQL
or select public traffic. Read [Compose administration](README.md) before using these commands.

Encryption does not establish who created a PostgreSQL archive. Anyone with a recipient public key
can encrypt a file to it. Obtain the expected ciphertext identity through a separately trusted
custody channel; an adjacent checksum alone does not authorize restoration. Keep the trusted package
and independent operator review required by the restore workflow.

## Prepare the pinned encryption tool

The administrator host needs Linux amd64 and the exact age 1.3.2 executable. No host Node, hosted
service, plugin, passphrase service or cryptography implementation is added to Python. Installation
of the host executable is an explicit administrator action; the package never downloads it at
runtime. See the [official release](https://github.com/FiloSottile/age/releases/tag/v1.3.2).

Receive `age-v1.3.2-linux-amd64.tar.gz` from the approved release channel. Its expected SHA-256 is:

```text
cbe24006683f8eb669266162894b9a522a1af52f2665fbc63a4bb032ed26ac10
```

Verify the archive identity against the reviewed release expectation before extracting an
executable. The expected extracted `age/age` SHA-256 is:

```text
eb7dd1b518f0a307c99cd97782623c5321da049154b04acd2d98d21aa7bc9b2c
```

Install those exact bytes at an explicit absolute path, such as
`/usr/local/bin/legal-backup-age-1.3.2`, with root ownership and mode 0755 or 0555. Every ancestor
must be a root-owned real directory without group or other write permission. Symlinks, hardlinks,
writable executables, another version and a path beneath a replaceable parent refuse. A distribution
package with different executable bytes does not satisfy this profile even if its version matches.
The tool verifies the executable identity before each encryption or decryption invocation.

Do not install the release's optional plugins for this workflow. Recipient and identity inputs
accept only native hybrid post-quantum keys. Keep the release licence and applicable notices when
redistributing its executable. The application's licence does not replace dependency licences.

## Create independent recovery identities

Use the pinned release's `age-keygen` on the approved independent recovery administrator's machine.
Keep its private output outside the application host, Git, chat, build artifacts and normal service
logs. This example uses a private directory prepared by that administrator:

```sh
age-keygen -pq -o /absolute/private/recovery-identity.txt
age-keygen -y /absolute/private/recovery-identity.txt \
  > /absolute/private/recovery-recipient.txt
```

The first file contains the private `AGE-SECRET-KEY-PQ-1…` identity and must have mode 0400 or 0600.
The second contains its public `age1pq1…` recipient. The custody profile uses the native
ML-KEM-768 + X25519 hybrid implemented by age 1.3.2. Classic X25519, SSH, passphrase and plugin
identities are outside this profile. A key's checksum and successful encryption do not prove its
owner's identity: confirm the recipient independently before approving it.

Prepare one to three distinct approved recipients, one per line. Two independent recovery custodians
are recommended for the initial operating exercise. Each recipient can decrypt the complete backup
independently; this is redundancy, not a two-person threshold or dual-control cryptographic scheme.
Keep independently recoverable identity copies in approved separate locations, with documented
access, succession and emergency retrieval. Do not keep every usable identity only on the host or
storage account that a disaster could remove.

Copy only the approved public recipient list to a root-owned private input file on the application
host. Both public recipient and private recovery inputs use the same strict private-file boundary:
canonical absolute paths, trusted ancestry, regular single-link files and mode 0400 or 0600. Input
files may contain blank lines and bounded `#` comments; an identity file contains exactly one native
hybrid private identity. Private key values never belong in shell arguments or environment
variables.

## Seal an explicit recovery point

First use `admin.py backup` to create a quiesced recovery point. That operation leaves the
application stopped. It retains `archive.dump`, `backup.json` and `backup.sha256` in protected local
custody. Obtain the expected SHA-256 of the exact `backup.json` bytes from the authorized backup
operation and custody record. The placeholder below must be replaced with that lowercase
64-character digest.

```sh
python3 /absolute/administrator-package/custody.py seal \
  --backup /absolute/private/recovery-point \
  --expected-backup-sha256 EXPECTED_BACKUP_METADATA_SHA256 \
  --recipients /absolute/private/recovery-recipients.txt \
  --age-bin /usr/local/bin/legal-backup-age-1.3.2 \
  --output /absolute/private/sealed-recovery-point
```

The output must be a new absolute directory beneath an existing private mode-0700 parent with
trusted ancestry. Existing output directories and symlinks refuse. The tool verifies the original
backup, expected metadata identity, exact archive size/digest and private files before encrypting
them.

The sealed output contains exactly:

- `recovery.age`: authenticated encrypted envelope containing all three unchanged backup files.
- `custody.json`: bounded receipt containing ciphertext SHA-256/byte length, profile and pinned tool
  version, recipient type and count. It contains no source metadata, account identities, recipient
  keys, private paths or confidential document text.

The completion output contains those same bounded receipt fields. Record the ciphertext SHA-256
through the separately trusted channel used to select the recovery point. Receipt hashes can detect
accidental change; they do not authenticate an archive's sender.

Sealing does not remove or securely erase the original plaintext directory. Protect and retain or
dispose of plaintext through the firm's explicit storage policy. Encrypted output does not make
previous snapshots, swap, filesystems or copies disappear. The trusted host can observe plaintext
while backing up or encrypting; this profile does not protect against a malicious root
administrator.

## Establish off-host custody

Copy the complete sealed directory through separately approved storage tooling. No destination,
provider credential, remote command or retention policy is selected by the custody tool. Keep
storage permissions and deletion credentials separate where feasible, with reviewed immutability or
append-only controls appropriate to the firm's requirements.

Record the actual storage location privately, expected ciphertext SHA-256, retention requirement,
key custodians, last retrieval exercise and independently retained trusted package identities. A
local ciphertext copy is not off-host durability. A copy command or storage receipt is not proof
that a separately held identity can recover it.

The acceptance exercise must retrieve a retained ciphertext copy from the actual separate storage
location onto a fresh supported recovery host, using an independently held identity. Keep actual
credentials, locations, identity material and attributed operator observations in private acceptance
records. Synthetic CI cannot verify real firm custody arrangements, independent personnel or a
storage provider's durability.

## Open and inspect before restoring

On the recovery host, receive the trusted package and pinned age executable into protected custody.
Retrieve the ciphertext and its expected digest through the approved independent records. Prepare
the private recovery identity only for the authorized exercise. The output path must be new:

```sh
python3 /absolute/administrator-package/custody.py unseal \
  --sealed /absolute/private/retrieved-sealed-recovery-point \
  --expected-sha256 EXPECTED_CIPHERTEXT_SHA256 \
  --identity /absolute/private/recovery-identity.txt \
  --age-bin /usr/local/bin/legal-backup-age-1.3.2 \
  --output /absolute/private/opened-recovery-point
```

The tool first verifies the expected ciphertext identity and bounded receipt. It then decrypts into
private unlinked temporary files. No output directory is created until age exits successfully, its
complete authenticated stream is accepted, the fixed envelope validates, and the recovered metadata
and archive match their original digests. Wrong identities, tampering, truncation, trailing bytes,
unsupported envelopes and inconsistent backup content refuse. Provisional decrypted chunks must
never be piped directly into PostgreSQL.

Successful unsealing produces the original three-file private backup. It does not start Docker,
restore a database or authorize use of that backup. Independently inspect its exact trusted source,
package, image, schema and recovery identities, then use the existing explicit fresh-installation
`admin.py restore --backup /absolute/private/opened-recovery-point` workflow. Reconcile authority,
sessions, revocations and external state before separately reopening traffic.

## Rotation, loss and acceptance limits

Rotate by approving a new recipient set and creating new recovery points. Keep earlier private
identities until their required retained snapshots have expired or have been deliberately
re-encrypted and independently recovered under the replacement set. Keep explicit links between
retained snapshot identities and their approved custody policy. Changing future recipients does not
revoke access to old ciphertext or repair copies exposed before a compromise.

Loss of every matching identity makes the backup unrecoverable. The application has no recovery
backdoor, reset mechanism or replacement identity that can decrypt old ciphertext. A compromised
identity requires incident handling for every retained backup accessible through it, not merely a
new key for tomorrow's backup.

Record actual retrieval and restore results with the ciphertext/package/image identities, retained
originals and histories, authority/session reconciliation, measured recovery time and exclusions.
Configuration, OIDC secrets/CA, proxy certificates, external IdP state and future external blob
storage remain outside the database archive and require their separate recovery inventory. The 256
MiB archive bound remains an acceptance limit. These mechanics establish neither a firm recovery
objective nor supported confidential operation without independent administrator, actual IdP/TLS,
storage, monitoring and operational signoff.
