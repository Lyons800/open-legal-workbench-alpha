"""Strict, dependency-free administrator package verification and Compose rendering.

This module never invokes Docker, reads secret content, repairs permissions, or
creates resources. The administrator controller owns those deliberate operations.
"""

import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
from urllib.parse import urlsplit
import uuid

sys.dont_write_bytecode = True

PROFILE = "compose-linux-x64-manual-v1"
IDENTITY_OPERATIONS = ("provision", "link", "principal-active", "firm-active", "identity-active", "library-publisher", "library-publisher-status")
MAX_ARCHIVE_BYTES = 2_147_483_648
PACKAGE_FILES = (
    "LICENSE", "NOTICE", "README.md", "acceptance.md", "acceptance.py", "acceptance_protocol.py",
    "admin.py", "custody-tools.json", "custody.md", "custody.py", "firm-identity.md", "host-tools.json", "image.tar",
    "package.py", "runtime-lock.json", "security/LICENSE", "security/NOTICE",
    "security/apparmor.profile", "security/policy.json", "security/seccomp-baseline.json",
    "security/seccomp.json", "transfer.json", "upgrade.md",
)
# The original schema-13 distribution had this exact closed inventory. No other
# omission is optional, and schemas 14–25 always require the current full closure.
LEGACY_SCHEMA13_PACKAGE_FILES = tuple(path for path in PACKAGE_FILES if path != "upgrade.md")
_HEX = re.compile(r"[a-f0-9]{64}\Z")
_COMMIT = re.compile(r"[a-f0-9]{40}\Z")
_IMAGE = re.compile(r"sha256:[a-f0-9]{64}\Z")
_RESOURCE = re.compile(r"[a-z0-9][a-z0-9_-]{0,79}\Z")


class PackageRefused(ValueError):
    """A fixed diagnostic safe to present without exposing private input."""

    def __init__(self):
        super().__init__("Administrator package or configuration refused.")


def _require(condition):
    if not condition:
        raise PackageRefused()


def _keys(value, keys):
    _require(isinstance(value, dict) and set(value) == set(keys))


def _string(value, maximum=4096):
    _require(isinstance(value, str) and 0 < len(value) <= maximum)
    _require(all(32 <= ord(char) < 127 for char in value) and "$" not in value)
    return value


def canonical_path(value):
    """Canonical absolute host path; no symlink traversal or Compose interpolation."""
    _string(str(value))
    path = Path(value)
    _require(path.is_absolute() and str(path) == str(value))
    _require(str(path.resolve()) == str(path))
    return path


def _read(path, limit, digest_only=False):
    canonical_path(path)
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        before = os.fstat(descriptor)
        _require(stat.S_ISREG(before.st_mode) and before.st_uid == os.geteuid())
        _require(before.st_nlink == 1 and not before.st_mode & 0o022)
        _require(0 < before.st_size <= limit)
        total, chunks, hasher = 0, [], hashlib.sha256()
        while True:
            chunk = os.read(descriptor, 65536)
            if not chunk:
                break
            total += len(chunk)
            _require(total <= limit)
            hasher.update(chunk)
            if not digest_only:
                chunks.append(chunk)
        after = os.fstat(descriptor)
        _require(total == before.st_size and (before.st_dev, before.st_ino, before.st_size,
                 before.st_mtime_ns, before.st_ctime_ns) == (after.st_dev, after.st_ino,
                 after.st_size, after.st_mtime_ns, after.st_ctime_ns))
        return total, hasher.hexdigest(), b"".join(chunks)
    finally:
        os.close(descriptor)


def _unique(pairs):
    value = {}
    for key, item in pairs:
        _require(key not in value)
        value[key] = item
    return value


def read_json(path, limit=65536):
    try:
        raw = _read(path, limit)[2]
        return json.loads(raw.decode("utf-8"), object_pairs_hook=_unique,
                          parse_constant=lambda _: (_ for _ in ()).throw(PackageRefused()))
    except (ValueError, UnicodeError, OSError, TypeError):
        raise PackageRefused() from None


def validate_release(release):
    _keys(release, ("schemaVersion", "profile", "sourceCommit", "packageSourceCommit", "imageId", "imageArchive",
                    "postgresImage", "schemaVersionExpected", "migrationManifest", "files"))
    _require(type(release["schemaVersion"]) is int and release["schemaVersion"] == 1)
    _require(release["profile"] == PROFILE)
    _require(isinstance(release["sourceCommit"], str) and _COMMIT.fullmatch(release["sourceCommit"]))
    _require(isinstance(release["packageSourceCommit"], str) and _COMMIT.fullmatch(release["packageSourceCommit"]))
    _require(isinstance(release["imageId"], str) and _IMAGE.fullmatch(release["imageId"]))
    _keys(release["imageArchive"], ("bytes", "sha256"))
    _require(type(release["imageArchive"]["bytes"]) is int and
             0 < release["imageArchive"]["bytes"] <= MAX_ARCHIVE_BYTES)
    _require(isinstance(release["imageArchive"]["sha256"], str) and
             _HEX.fullmatch(release["imageArchive"]["sha256"]))
    _require(type(release["schemaVersionExpected"]) is int and release["schemaVersionExpected"] in (13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27))
    migrations = release["migrationManifest"]
    _require(isinstance(migrations, list) and len(migrations) == release["schemaVersionExpected"])
    for index, migration in enumerate(migrations):
        _keys(migration, ("version", "name", "sha256"))
        _require(type(migration["version"]) is int and migration["version"] == index + 1)
        _require(isinstance(migration["name"], str) and
                 re.fullmatch(r"[a-z][a-z-]{0,63}", migration["name"]))
        _require(isinstance(migration["sha256"], str) and _HEX.fullmatch(migration["sha256"]))
    files = release["files"]
    _require(isinstance(files, list))
    paths = [item.get("path") for item in files if isinstance(item, dict)]
    legacy = (release["schemaVersionExpected"] == 13 and
              paths == list(LEGACY_SCHEMA13_PACKAGE_FILES))
    expected_files = LEGACY_SCHEMA13_PACKAGE_FILES if legacy else PACKAGE_FILES
    _require(len(files) == len(expected_files) and paths == list(expected_files))
    for item in files:
        _keys(item, ("path", "bytes", "sha256"))
        _require(type(item["bytes"]) is int and 0 < item["bytes"] <= MAX_ARCHIVE_BYTES)
        _require(isinstance(item["sha256"], str) and _HEX.fullmatch(item["sha256"]))
    return release


def verify_package(package_root):
    """Verify the complete fixed distribution, including the archive before load."""
    try:
        root = canonical_path(package_root)
        info = root.lstat()
        _require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid() and not info.st_mode & 0o022)
        manifest = root / "release-manifest.json"
        release = validate_release(read_json(manifest))
        checksum = _read(root / "release-manifest.sha256", 65)[2]
        _require(checksum == (hashlib.sha256(_read(manifest, 65536)[2]).hexdigest() + "\n").encode())
        actual = []
        for current, dirs, names in os.walk(root, followlinks=False):
            for name in dirs:
                directory = Path(current) / name
                item = directory.lstat()
                _require(stat.S_ISDIR(item.st_mode) and item.st_uid == os.geteuid() and
                         not item.st_mode & 0o022)
                _require(directory == root / "security")
            actual.extend(str((Path(current) / name).relative_to(root)) for name in names)
        _require(set(actual) == {record["path"] for record in release["files"]} |
                 {"release-manifest.json", "release-manifest.sha256"})
        for record in release["files"]:
            length, sha, _ = _read(root / record["path"],
                                  MAX_ARCHIVE_BYTES if record["path"] == "image.tar" else 2_097_152,
                                  digest_only=True)
            _require(length == record["bytes"] and sha == record["sha256"])
        archive = next(item for item in release["files"] if item["path"] == "image.tar")
        _require(release["imageArchive"] == {"bytes": archive["bytes"], "sha256": archive["sha256"]})
        transfer = read_json(root / "transfer.json", 4096)
        _require(transfer == {"schemaVersion": 1, "sourceCommit": release["sourceCommit"],
                 "imageId": release["imageId"], "archiveBytes": archive["bytes"],
                 "archiveSha256": archive["sha256"]})
        lock = read_json(root / "runtime-lock.json")
        _require(release["postgresImage"] == lock["images"]["postgres"])
        return release
    except (ValueError, OSError, KeyError, TypeError, StopIteration):
        raise PackageRefused() from None


def _https(value, origin=False):
    _string(value, 2048)
    parsed = urlsplit(value)
    _require(parsed.scheme == "https" and parsed.hostname and parsed.hostname == parsed.hostname.lower())
    _require(not parsed.username and not parsed.password and not parsed.query and not parsed.fragment)
    _require(parsed.hostname.isascii() and "\\" not in value and " " not in value)
    _require(parsed.port is None or 1 <= parsed.port <= 65535)
    _require(parsed.netloc == parsed.hostname + (f":{parsed.port}" if parsed.port else ""))
    _require(parsed.port != 443 and (not origin or parsed.path == ""))
    return value


def validate_config(config):
    try:
        _keys(config, ("schemaVersion", "installationId", "publicOrigin", "oidcIssuer",
                       "oidcClientId", "apiPort", "oidcCa"))
        _require(type(config["schemaVersion"]) is int and config["schemaVersion"] == 1)
        _require(str(uuid.UUID(config["installationId"])) == config["installationId"])
        _https(config["publicOrigin"], origin=True)
        _https(config["oidcIssuer"])
        _require(_string(config["oidcClientId"], 256).strip() == config["oidcClientId"])
        _require(type(config["apiPort"]) is int and 1024 <= config["apiPort"] <= 65535)
        _require(type(config["oidcCa"]) is bool)
        return config
    except (ValueError, TypeError, KeyError, AttributeError):
        raise PackageRefused() from None


def render_compose(release, config, resources, package_root, installation_root, *, identity_operation="provision"):
    """Render only fixed services and private file leaves; no interpolation or hooks."""
    validate_release(release)
    validate_config(config)
    _require(identity_operation in IDENTITY_OPERATIONS)
    _require(identity_operation not in ("library-publisher", "library-publisher-status") or release["schemaVersionExpected"] >= 14)
    _keys(resources, ("projectName", "dataNetworkName", "edgeNetworkName", "postgresVolumeName"))
    _require(all(isinstance(value, str) and _RESOURCE.fullmatch(value) for value in resources.values()))
    _require(len(set(resources.values())) == 4)
    root, installation = canonical_path(package_root), canonical_path(installation_root)
    labels = {"org.openlegalworkbench.installation": config["installationId"],
              "org.openlegalworkbench.purpose": "administrator-compose-v1"}

    def bind(leaf, target):
        return {"type": "bind", "source": str(installation / "secrets" / leaf), "target": target,
                "read_only": True, "bind": {"create_host_path": False}}

    def application(name, command, mounts=(), environment=None):
        result = {"image": release["imageId"], "pull_policy": "never", "platform": "linux/amd64",
                  "container_name": resources["projectName"] + "-" + name,
                  "command": command, "user": "10001:10001", "init": True,
                  "read_only": True, "cap_drop": ["ALL"], "ipc": "private", "cgroup": "private",
                  "security_opt": ["no-new-privileges:true",
                                   "seccomp=" + str(root / "security/seccomp.json"),
                                   "apparmor=legal-workbench-container-v1"],
                  "pids_limit": 128, "mem_limit": 536870912, "memswap_limit": 536870912,
                  "cpus": 1.0, "tmpfs": ["/tmp:rw,noexec,nosuid,nodev,size=16777216,mode=1777"],
                  "networks": ["data"], "restart": "no", "labels": dict(labels)}
        if mounts:
            result["volumes"] = list(mounts)
        if environment:
            result["environment"] = dict(environment)
        if name != "api":
            result["healthcheck"] = {"disable": True}
        if name not in ("api", "ingestion"):
            result["profiles"] = [name]
        return result

    database_env = {"LEGAL_DATABASE_URL_FILE": "/run/secrets/database"}
    api = application("api", ["api"], [bind("api-database", "/run/secrets/database"),
                      bind("oidc-secret", "/run/secrets/oidc")], {
                          **database_env, "LEGAL_PUBLIC_ORIGIN": config["publicOrigin"],
                          "LEGAL_OIDC_ISSUER": config["oidcIssuer"],
                          "LEGAL_OIDC_CLIENT_ID": config["oidcClientId"],
                          "LEGAL_OIDC_CLIENT_SECRET_FILE": "/run/secrets/oidc",
                          "LEGAL_BIND_HOST": "0.0.0.0", "LEGAL_PORT": "4310"})
    if config["oidcCa"]:
        api["volumes"].append(bind("oidc-ca", "/run/secrets/ca"))
        api["environment"]["NODE_EXTRA_CA_CERTS"] = "/run/secrets/ca"
    api["networks"] = ["data", "edge"]
    api["ports"] = [{"target": 4310, "published": str(config["apiPort"]),
                     "host_ip": "127.0.0.1", "protocol": "tcp"}]
    ingestion = application("ingestion", ["ingestion"],
                            [bind("ingestion-database", "/run/secrets/database")],
                            {**database_env, "LEGAL_WORKER_MODE": "1"})
    operator_env = {"LEGAL_ADMIN_DATABASE_URL_FILE": "/run/secrets/database"}
    postgres = {"image": release["postgresImage"], "pull_policy": "never", "platform": "linux/amd64",
                "container_name": resources["projectName"] + "-postgres", "user": "999:999",
                "read_only": True, "cap_drop": ["ALL"], "security_opt": ["no-new-privileges:true"],
                "pids_limit": 128, "mem_limit": 536870912, "memswap_limit": 536870912,
                "cpus": 1.0, "ipc": "private", "cgroup": "private",
                "tmpfs": ["/tmp:rw,noexec,nosuid,nodev,size=67108864,mode=1777",
                          "/var/run/postgresql:rw,noexec,nosuid,nodev,size=1048576,mode=1777"],
                "networks": ["data"], "restart": "no", "labels": dict(labels),
                "volumes": [{"type": "volume", "source": "postgres", "target": "/var/lib/postgresql/data"},
                            bind("postgres-password", "/run/secrets/password")],
                "environment": {"POSTGRES_PASSWORD_FILE": "/run/secrets/password", "POSTGRES_DB": "postgres",
                                "POSTGRES_INITDB_ARGS": "--auth-host=scram-sha-256"}}
    return {"name": resources["projectName"], "services": {
        "postgres": postgres, "api": api, "ingestion": ingestion,
        "migrate": application("migrate", ["migrate"],
                               [bind("admin-database", "/run/secrets/database")], operator_env),
        "preflight": application("preflight", ["preflight"],
                                 [bind("api-database", "/run/secrets/database")], database_env),
        "parserVerify": application("parserVerify", ["parserVerify"]),
        "identity": application("identity", ["identity", identity_operation, "/run/secrets/identity"],
                                [bind("admin-database", "/run/secrets/database"),
                                 bind("identity-input", "/run/secrets/identity")], operator_env),
        }, "networks": {"data": {"name": resources["dataNetworkName"], "external": True},
                         "edge": {"name": resources["edgeNetworkName"], "external": True}},
        "volumes": {"postgres": {"name": resources["postgresVolumeName"], "external": True}}}
