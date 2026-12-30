"""Offline recipient custody for the existing quiesced Compose backup.

Envelope v1, all inside age authentication: MAGIC; unsigned big-endian uint32
canonical JSON index length; index bytes; then concatenated payload bytes in
FILES order. Index is exactly {schemaVersion:1, files:[{path,bytes,sha256},...]}.
No padding, optional members, filesystem paths or archive extraction semantics.
The exact three original files survive unchanged. Full decryption, final age
chunk authentication and envelope/backup validation precede output creation.

age protects confidentiality and integrity, not sender authentication. Expected
ciphertext identity must arrive through separately trusted custody. Decryption
never authorizes PostgreSQL restore. Root and the local host remain trusted.
"""

import hashlib
import os
from pathlib import Path
import re
import selectors
import signal
import stat
import struct
import subprocess
import sys
import tempfile
import time

sys.dont_write_bytecode = True
from admin import (ARCHIVE_LIMIT, OUTPUT_LIMIT, Refused, SafeArgumentParser,
                   canonical, exclusive_write, parse_json, private_directory,
                   read_leaf, require, sha, sync_directory, trusted_ancestors,
                   verify_backup)

VERSION = "1.3.2"
BINARY_SHA256 = "eb7dd1b518f0a307c99cd97782623c5321da049154b04acd2d98d21aa7bc9b2c"
MAGIC = b"OLW-COMPOSE-CUSTODY\x00\x01"
FILES = ("archive.dump", "backup.json", "backup.sha256")
LIMITS = (ARCHIVE_LIMIT, OUTPUT_LIMIT, 65)
ENVELOPE_LIMIT = ARCHIVE_LIMIT + OUTPUT_LIMIT + 8192
CIPHERTEXT_LIMIT = ENVELOPE_LIMIT + 65536
INDEX_LIMIT = 4096
KEY_LIMIT = 16384
ERROR_LIMIT = 65536
KEY_CHARS = "023456789acdefghjklmnpqrstuvwxyz"


def digest(value):
    require(type(value) is str and re.fullmatch(r"[0-9a-f]{64}", value) is not None)
    return value


def new_output(path):
    value = Path(path)
    require(value.is_absolute() and str(value) == str(value.resolve(strict=False)))
    trusted_ancestors(value)
    private_directory(value.parent)
    require(not value.exists() and not value.is_symlink())
    return value


def verify_tool(path):
    value = Path(path)
    require(value.is_absolute() and value == value.resolve(strict=True))
    for parent in value.parents:
        info = parent.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid == 0)
        require(not info.st_mode & 0o022)
    binary = read_leaf(value, owner=0, limit=16 * 1024 * 1024, modes=(0o555, 0o755))
    require(sha(binary) == BINARY_SHA256)
    metadata = parse_json((Path(__file__).parent / "custody-tools.json").read_bytes())
    require(metadata["schemaVersion"] == 1 and metadata["platform"] == "linux/amd64")
    require(metadata["age"]["version"] == VERSION and metadata["age"]["sha256"] == BINARY_SHA256)
    require(metadata["age"]["recipientType"] == "MLKEM768-X25519")
    return str(value)


def key_lines(path, *, identity=False):
    data = read_leaf(path, limit=KEY_LIMIT, modes=(0o400, 0o600))
    lines = data.decode("ascii", errors="strict").splitlines()
    require(all(len(line) <= 4096 and (line.startswith("#") or line.strip() == line) for line in lines))
    values = [line for line in lines if line and not line.startswith("#")]
    require(1 <= len(values) <= (1 if identity else 3) and len(set(values)) == len(values))
    prefix = "AGE-SECRET-KEY-PQ-1" if identity else "age1pq1"
    alphabet = KEY_CHARS.upper() if identity else KEY_CHARS
    require(all(value.startswith(prefix) and 30 <= len(value) <= 4096 and
                all(char in alphabet for char in value[len(prefix):]) for value in values))
    return ("\n".join(values) + "\n").encode(), len(values)


def run_age(binary, arguments, source, target, root, *, secret=None, timeout=120, limit=CIPHERTEXT_LIMIT):
    """Own one bounded session; withhold stderr and all provisional output."""
    executable = verify_tool(binary)
    environment = {"PATH": "/usr/bin:/bin", "HOME": str(root), "LANG": "C.UTF-8"}
    # Descriptor-based input avoids reopening validated private key pathnames.
    key_file = None
    if secret is not None:
        key_file = tempfile.TemporaryFile(dir=root)
        key_file.write(secret)
        key_file.seek(0)
        arguments = [*arguments, "/proc/self/fd/" + str(key_file.fileno())]
    process = None
    selected = selectors.DefaultSelector()
    try:
        process = subprocess.Popen([executable, *arguments], stdin=source,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                   pass_fds=(key_file.fileno(),) if key_file else (),
                                   cwd=root, env=environment, start_new_session=True)
        selected.register(process.stdout, selectors.EVENT_READ, "out")
        selected.register(process.stderr, selectors.EVENT_READ, "err")
        sizes = {"out": 0, "err": 0}
        deadline = time.monotonic() + timeout
        while selected.get_map():
            require(time.monotonic() < deadline)
            for key, _ in selected.select(min(0.2, max(0, deadline - time.monotonic()))):
                chunk = os.read(key.fileobj.fileno(), 65536)
                if not chunk:
                    selected.unregister(key.fileobj)
                    continue
                sizes[key.data] += len(chunk)
                require(sizes[key.data] <= (limit if key.data == "out" else ERROR_LIMIT))
                if key.data == "out":
                    target.write(chunk)
        while True:
            completed = os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
            if completed is not None:
                require(completed.si_code == os.CLD_EXITED and completed.si_status == 0)
                break
            require(time.monotonic() < deadline)
            time.sleep(0.02)
        target.flush()
        require(0 < sizes["out"] <= limit)
        return sizes["out"]
    finally:
        selected.close()
        if process is not None:
            # Leave the exact owned leader unreaped until the process group is killed.
            require(os.getpgid(process.pid) == process.pid)
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
            process.stdout.close()
            process.stderr.close()
        if key_file is not None:
            key_file.close()


def backup_parts(path, expected):
    digest(expected)
    value, archive = verify_backup(path)
    root = Path(path)
    metadata = read_leaf(root / FILES[1])
    checksum = read_leaf(root / FILES[2], limit=65)
    require(sha(metadata) == expected and checksum == (expected + "\n").encode())
    require(parse_json(metadata) == value)
    return (archive, metadata, checksum)


def verify_parts(parts):
    require(len(parts) == 3 and all(0 < len(part) <= limit for part, limit in zip(parts, LIMITS)))
    archive, metadata, checksum = parts
    require(checksum == (sha(metadata) + "\n").encode())
    value = parse_json(metadata)
    require(type(value["schemaVersion"]) is int and value["schemaVersion"] == 1)
    require(value["kind"] == "quiesced-compose-backup-v1" and value["quiesced"] is True and value["exactApplicationRole"] is True)
    require(archive.startswith(b"PGDMP") and len(archive) > 5)
    require(type(value["archiveBytes"]) is int and value["archiveBytes"] == len(archive))
    require(value["archiveSha256"] == sha(archive))


def write_envelope(stream, parts):
    verify_parts(parts)
    index = canonical({"schemaVersion": 1, "files": [
        {"path": name, "bytes": len(data), "sha256": sha(data)} for name, data in zip(FILES, parts)]})
    require(len(index) <= INDEX_LIMIT)
    stream.write(MAGIC + struct.pack(">I", len(index)) + index)
    for part in parts:
        stream.write(part)
    require(stream.tell() <= ENVELOPE_LIMIT)
    stream.seek(0)


def read_envelope(stream):
    stream.seek(0)
    require(stream.read(len(MAGIC)) == MAGIC)
    length = stream.read(4)
    require(len(length) == 4)
    length = struct.unpack(">I", length)[0]
    require(0 < length <= INDEX_LIMIT)
    encoded = stream.read(length)
    require(len(encoded) == length)
    index = parse_json(encoded)
    require(type(index) is dict and set(index) == {"schemaVersion", "files"})
    require(type(index["schemaVersion"]) is int and index["schemaVersion"] == 1)
    require(canonical(index) == encoded and type(index["files"]) is list and len(index["files"]) == 3)
    parts = []
    for record, name, limit in zip(index["files"], FILES, LIMITS):
        require(type(record) is dict and set(record) == {"path", "bytes", "sha256"})
        require(record["path"] == name and type(record["bytes"]) is int and 0 < record["bytes"] <= limit)
        digest(record["sha256"])
        data = stream.read(record["bytes"])
        require(len(data) == record["bytes"] and sha(data) == record["sha256"])
        parts.append(data)
    require(stream.read(1) == b"")
    verify_parts(parts)
    return tuple(parts)


def copy_stream(source, target):
    source.seek(0)
    while True:
        chunk = source.read(65536)
        if not chunk:
            break
        target.write(chunk)


def stream_digest(stream):
    result = hashlib.sha256()
    length = 0
    stream.seek(0)
    while True:
        chunk = stream.read(65536)
        if not chunk:
            break
        result.update(chunk)
        length += len(chunk)
    stream.seek(0)
    return result.hexdigest(), length


def publish(output, files):
    """Create no target until validation succeeds; never overwrite an existing leaf."""
    root = private_directory(output, create=True)
    for name, contents in files:
        if hasattr(contents, "read"):
            fd = os.open(root / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
            with os.fdopen(fd, "wb") as target:
                copy_stream(contents, target)
                target.flush()
                os.fsync(target.fileno())
        else:
            exclusive_write(root / name, contents)
    sync_directory(root)
    sync_directory(root.parent)


def seal(backup, expected_backup_sha256, recipients, age_bin, output):
    output = new_output(output)
    parts = backup_parts(backup, expected_backup_sha256)
    keys, count = key_lines(recipients)
    with tempfile.TemporaryFile(dir=output.parent) as envelope, tempfile.TemporaryFile(dir=output.parent) as ciphertext:
        write_envelope(envelope, parts)
        run_age(age_bin, ["--encrypt", "--recipients-file"], envelope, ciphertext, output.parent, secret=keys)
        ciphertext_hash, size = stream_digest(ciphertext)
        receipt = {"schemaVersion": 1, "kind": "age-compose-custody-v1",
                   "ciphertextSha256": ciphertext_hash, "ciphertextBytes": size,
                   "ageVersion": VERSION, "recipientType": "MLKEM768-X25519", "recipientCount": count}
        publish(output, (("recovery.age", ciphertext), ("custody.json", canonical(receipt))))
    return receipt


def sealed_input(path, expected_sha256):
    digest(expected_sha256)
    root = private_directory(path)
    require({item.name for item in root.iterdir()} == {"recovery.age", "custody.json"})
    encoded = read_leaf(root / "custody.json", limit=4096)
    receipt = parse_json(encoded)
    require(type(receipt) is dict and set(receipt) == {"schemaVersion", "kind", "ciphertextSha256", "ciphertextBytes", "ageVersion", "recipientType", "recipientCount"})
    require(canonical(receipt) == encoded and type(receipt["schemaVersion"]) is int and receipt["schemaVersion"] == 1)
    require(receipt["kind"] == "age-compose-custody-v1" and receipt["ageVersion"] == VERSION)
    require(receipt["recipientType"] == "MLKEM768-X25519")
    require(type(receipt["recipientCount"]) is int and 1 <= receipt["recipientCount"] <= 3)
    require(type(receipt["ciphertextBytes"]) is int and 0 < receipt["ciphertextBytes"] <= CIPHERTEXT_LIMIT)
    require(digest(receipt["ciphertextSha256"]) == expected_sha256)
    data = read_leaf(root / "recovery.age", limit=CIPHERTEXT_LIMIT)
    require(len(data) == receipt["ciphertextBytes"] and sha(data) == expected_sha256)
    require(data.startswith(b"age-encryption.org/v1\n"))
    return receipt, data


def verify_sealed(path, expected_sha256):
    """Mechanical ciphertext/receipt check, not decryption or sender authentication."""
    return sealed_input(path, expected_sha256)[0]


def unseal(sealed, expected_sha256, identity, age_bin, output):
    output = new_output(output)
    receipt, data = sealed_input(sealed, expected_sha256)
    keys, _ = key_lines(identity, identity=True)
    with tempfile.TemporaryFile(dir=output.parent) as ciphertext, tempfile.TemporaryFile(dir=output.parent) as plaintext:
        ciphertext.write(data)
        ciphertext.seek(0)
        run_age(age_bin, ["--decrypt", "--identity"], ciphertext, plaintext, output.parent, secret=keys, limit=ENVELOPE_LIMIT)
        parts = read_envelope(plaintext)
        publish(output, zip(FILES, parts))
    return receipt


def arguments(argv):
    parser = SafeArgumentParser(description="Offline encrypted backup custody; no restoration or transfer.")
    commands = parser.add_subparsers(dest="operation", required=True)
    sealing = commands.add_parser("seal")
    sealing.add_argument("--backup", required=True)
    sealing.add_argument("--expected-backup-sha256", required=True)
    sealing.add_argument("--recipients", required=True)
    opening = commands.add_parser("unseal")
    opening.add_argument("--sealed", required=True)
    opening.add_argument("--expected-sha256", required=True)
    opening.add_argument("--identity", required=True)
    for command in (sealing, opening):
        command.add_argument("--age-bin", required=True)
        command.add_argument("--output", required=True)
    return parser.parse_args(argv)


def main(argv=None):
    try:
        require(os.geteuid() == 0)
        options = arguments(argv)
        if options.operation == "seal":
            receipt = seal(options.backup, options.expected_backup_sha256, options.recipients, options.age_bin, options.output)
        else:
            receipt = unseal(options.sealed, options.expected_sha256, options.identity, options.age_bin, options.output)
        print(canonical({"status": "completed", "operation": options.operation, **receipt}).decode(), end="")
        return 0
    except (Exception, KeyboardInterrupt):
        print("Custody operation refused or unavailable; output is not accepted recovery material.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
