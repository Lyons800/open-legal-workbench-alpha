"""Explicit, local-root administrator operations for the confined Compose package.

There is deliberately no discovery/adoption, automatic migration, resume, destroy,
shell command, external database URL, or automatic traffic switch operation.
"""

import argparse
import fcntl
from functools import wraps
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import selectors
import signal
import stat
import subprocess
import sys
import tempfile
import time
import uuid

sys.dont_write_bytecode = True
from package import IDENTITY_OPERATIONS, render_compose, validate_config, verify_package  # noqa: E402


ARCHIVE_LIMIT = 256 * 1024 * 1024
OUTPUT_LIMIT = 4 * 1024 * 1024
COMPOSE_VERSION = "5.6.1"
APPARMOR_PROFILES = Path("/sys/kernel/security/apparmor/profiles")
LABEL = "org.openlegalworkbench.installation"
PURPOSE = "org.openlegalworkbench.purpose"
RUNTIME = ("api", "ingestion")
ROLE_CHECK = """SELECT json_build_object('safe',
 EXISTS (SELECT 1 FROM pg_roles WHERE rolname='legal_workbench_app'
 AND rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolinherit OR rolreplication OR rolbypassrls))
 AND NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname='legal_workbench_app')));"""
# Fixed JSON keys from Moby v28.5.1 api/types/container/hostconfig.go:
# HostConfig and its embedded Resources. Never project daemon-provided keys directly.
HOST_CONFIG_FIELD_REASONS = {
    "Binds": "owned-host-binds", "ContainerIDFile": "owned-host-container-id-file",
    "LogConfig": "owned-host-log", "NetworkMode": "owned-host-network-mode",
    "PortBindings": "owned-host-ports", "RestartPolicy": "owned-host-restart-policy",
    "AutoRemove": "owned-host-auto-remove", "VolumeDriver": "owned-host-volume-driver",
    "VolumesFrom": "owned-host-volumes-from", "ConsoleSize": "owned-host-console",
    "Annotations": "owned-host-annotations", "CapAdd": "owned-host-cap-add",
    "CapDrop": "owned-host-cap-drop", "CgroupnsMode": "owned-host-cgroupns-mode",
    "Dns": "owned-host-dns", "DnsOptions": "owned-host-dns-options", "DnsSearch": "owned-host-dns-search",
    "ExtraHosts": "owned-host-extra-hosts", "GroupAdd": "owned-host-group-add",
    "IpcMode": "owned-host-ipc-mode", "Cgroup": "owned-host-cgroup", "Links": "owned-host-links",
    "OomScoreAdj": "owned-host-oom-score-adj", "PidMode": "owned-host-pid-mode",
    "Privileged": "owned-host-privileged", "PublishAllPorts": "owned-host-publish-all-ports",
    "ReadonlyRootfs": "owned-host-readonly-rootfs", "SecurityOpt": "owned-host-security-opt",
    "StorageOpt": "owned-host-storage-opt", "Tmpfs": "owned-host-tmpfs", "UTSMode": "owned-host-uts-mode",
    "UsernsMode": "owned-host-userns-mode", "ShmSize": "owned-host-shm-size", "Sysctls": "owned-host-sysctls",
    "Runtime": "owned-host-runtime", "Isolation": "owned-host-isolation", "Mounts": "owned-host-mounts",
    "MaskedPaths": "owned-host-masked-paths", "ReadonlyPaths": "owned-host-readonly-paths", "Init": "owned-host-init",
    "CpuShares": "owned-host-cpu-shares", "Memory": "owned-host-memory", "NanoCpus": "owned-host-nano-cpus",
    "CgroupParent": "owned-host-cgroup-parent", "BlkioWeight": "owned-host-blkio-weight",
    "BlkioWeightDevice": "owned-host-blkio-weight-device", "BlkioDeviceReadBps": "owned-host-blkio-device-read-bps",
    "BlkioDeviceWriteBps": "owned-host-blkio-device-write-bps", "BlkioDeviceReadIOps": "owned-host-blkio-device-read-iops",
    "BlkioDeviceWriteIOps": "owned-host-blkio-device-write-iops", "CpuPeriod": "owned-host-cpu-period",
    "CpuQuota": "owned-host-cpu-quota", "CpuRealtimePeriod": "owned-host-cpu-realtime-period",
    "CpuRealtimeRuntime": "owned-host-cpu-realtime-runtime", "CpusetCpus": "owned-host-cpuset-cpus",
    "CpusetMems": "owned-host-cpuset-mems", "Devices": "owned-host-devices",
    "DeviceCgroupRules": "owned-host-device-cgroup-rules", "DeviceRequests": "owned-host-device-requests",
    "KernelMemory": "owned-host-kernel-memory", "KernelMemoryTCP": "owned-host-kernel-memory-tcp",
    "MemoryReservation": "owned-host-memory-reservation", "MemorySwap": "owned-host-memory-swap",
    "MemorySwappiness": "owned-host-memory-swappiness", "OomKillDisable": "owned-host-oom-kill-disable",
    "PidsLimit": "owned-host-pids-limit", "Ulimits": "owned-host-ulimits", "CpuCount": "owned-host-cpu-count",
    "CpuPercent": "owned-host-cpu-percent", "IOMaximumIOps": "owned-host-io-maximum-iops",
    "IOMaximumBandwidth": "owned-host-io-maximum-bandwidth",
}
REFUSAL_REASONS = frozenset((
    "refused", "unavailable", "host-tools-metadata", "plugin-selection", "plugin-shadowed",
    "plugin-path", "plugin-ownership", "plugin-hash", "plugin-version-lock", "plugin-version",
    "daemon-platform", "daemon-confinement", "apparmor-enforcement", "image-import",
    "image-identity", "postgres-image-import", "postgres-image-identity", "compose-normalization",
    "service-image", "service-policy",
    "owned-container-id", "owned-container-created", "owned-container-name", "owned-container-image",
    "owned-config-mac-address", "owned-config-hostname", "owned-config-labels", "owned-config-env",
    "owned-config-command", "owned-config-entrypoint", "owned-config-other",
    "owned-host-network-mode", "owned-host-runtime", "owned-host-init", "owned-host-console",
    "owned-host-log", "owned-host-ports", "owned-host-other", "owned-mount-shape", "owned-mount-mode",
    "owned-mount-propagation", "owned-mount-source", "owned-mount-destination", "owned-mount-rw",
    "owned-mount-name", "owned-mount-driver", "owned-mount-type", "owned-mount-other",
    "owned-resource-snapshot", "postgres-readiness", "postgres-sql", "new-database-target", "new-database-schema",
    "postgres-oom", "postgres-start-permission", "postgres-start-readonly", "postgres-start-missing",
    "postgres-start-error", "postgres-exit-clean", "postgres-exit-1", "postgres-exit-126",
    "postgres-exit-127", "postgres-exit-137", "postgres-exit-other", "postgres-start-unavailable",
    "postgres-readiness-timeout",
)).union(HOST_CONFIG_FIELD_REASONS.values(), ("owned-host-ulimits-null-to-list",))


class Refused(Exception):
    """Only this fixed, content-free diagnostic crosses the command boundary."""

    def __init__(self, reason="refused"):
        self.reason = reason if type(reason) is str and reason in REFUSAL_REASONS else "unavailable"
        super().__init__(self.reason)


class refusal_stage:
    """Classify a fixed owned stage without serializing exceptions or local values."""

    def __init__(self, reason):
        require(reason in REFUSAL_REASONS)
        self.reason = reason

    def __enter__(self):
        return self

    def __exit__(self, kind, error, traceback):
        if error is not None and (not isinstance(error, Refused) or error.reason in ("refused", "unavailable")):
            raise Refused(self.reason) from None
        return False


def classified(reason):
    def decorate(operation):
        @wraps(operation)
        def call(*args, **kwargs):
            with refusal_stage(reason):
                return operation(*args, **kwargs)
        return call
    return decorate


def refusal_diagnostic(error):
    candidate = error.reason if type(error) is Refused else None
    reason = candidate if type(candidate) is str and candidate in REFUSAL_REASONS else "unavailable"
    return "Administrator operation refused or unavailable; reason=" + reason + "; services are not automatically resumed."


class SafeArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        # argparse's default error includes unknown user arguments and private paths.
        raise Refused()


def require(value, reason="refused"):
    if not value:
        raise Refused(reason)


def canonical(value):
    return (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def trusted_ancestors(path):
    """Root installation custody cannot depend on another account's writable parent."""
    for parent in Path(path).parents:
        info = parent.lstat()
        require(stat.S_ISDIR(info.st_mode) and info.st_uid in (0, os.geteuid()))
        require(not info.st_mode & 0o022 or
                (info.st_uid == 0 and bool(info.st_mode & stat.S_ISVTX)))


def private_directory(path, *, create=False):
    path = Path(path)
    require(path.is_absolute() and str(path) == str(path.resolve(strict=False)))
    trusted_ancestors(path)
    if create:
        path.mkdir(mode=0o700)
    info = path.lstat()
    require(stat.S_ISDIR(info.st_mode) and info.st_uid == os.geteuid())
    require(stat.S_IMODE(info.st_mode) == 0o700)
    return path


def read_leaf(path, *, owner=None, limit=OUTPUT_LIMIT, modes=(0o600,)):
    path = Path(path)
    require(path.is_absolute() and str(path) == str(path.resolve(strict=False)))
    trusted_ancestors(path)
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == (os.geteuid() if owner is None else owner))
        require(stat.S_IMODE(info.st_mode) in modes and 0 < info.st_size <= limit)
        with os.fdopen(os.dup(fd), "rb") as stream:
            data = stream.read(limit + 1)
        require(0 < len(data) <= limit and len(data) == info.st_size)
        after = os.fstat(fd)
        require((after.st_dev, after.st_ino, after.st_size, after.st_mtime_ns, after.st_ctime_ns) ==
                (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns))
        return data
    finally:
        os.close(fd)


def sync_directory(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def exclusive_write(path, value, *, owner=None, mode=0o600):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, mode)
    try:
        if owner is not None:
            os.fchown(fd, owner, owner)
        os.fchmod(fd, mode)
        with os.fdopen(os.dup(fd), "wb") as stream:
            stream.write(value)
            stream.flush()
            os.fsync(stream.fileno())
    finally:
        os.close(fd)
    sync_directory(Path(path).parent)


def replace_json(path, value):
    path = Path(path)
    temporary = path.parent / (".journal-" + uuid.uuid4().hex)
    exclusive_write(temporary, canonical(value))
    os.replace(temporary, path)
    sync_directory(path.parent)


def parse_json(data):
    def unique(items):
        result = {}
        for key, value in items:
            require(key not in result)
            result[key] = value
        return result

    return json.loads(data.decode("utf-8", errors="strict"), object_pairs_hook=unique,
                      parse_constant=lambda _: require(False))


def external_secret(path, *, certificate=False):
    value = read_leaf(path, limit=65536 if certificate else 16384, modes=(0o400, 0o600))
    if certificate:
        require(value.startswith(b"-----BEGIN CERTIFICATE-----\n"))
        require(b"PRIVATE KEY" not in value)
    else:
        value = value.removesuffix(b"\r\n").removesuffix(b"\n")
        text = value.decode("utf-8", errors="strict")
        require(text.strip() and not any(char in text for char in "\r\n\x00"))
    return value


class Engine:
    """Bounded binary transport, fixed local engine, no shell or ambient Docker settings."""

    def __init__(self, root):
        self.root = Path(root)
        self.config = self.root / "docker-config"
        self._tools_verified = None
        if not self.config.exists():
            private_directory(self.config, create=True)
        private_directory(self.config)
        require(not list(self.config.iterdir()))

    def run(self, arguments, *, input_data=None, input_file=None, output_file=None, timeout=90):
        require(input_data is None or input_file is None)
        argv = ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock", "--config", str(self.config), *arguments]
        environment = {"PATH": "/usr/bin:/bin", "HOME": str(self.root), "LANG": "C.UTF-8"}
        source = None
        if input_data is not None:
            require(isinstance(input_data, bytes) and len(input_data) <= 65536)
            source = tempfile.TemporaryFile(dir=self.root)
            source.write(input_data)
            source.seek(0)
        elif input_file is not None:
            source = input_file
        process = subprocess.Popen(argv, stdin=source or subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=environment, cwd=self.root, start_new_session=True)
        selected = selectors.DefaultSelector()
        selected.register(process.stdout, selectors.EVENT_READ, "out")
        selected.register(process.stderr, selectors.EVENT_READ, "err")
        outputs = {"out": bytearray(), "err": bytearray()}
        total = {"out": 0, "err": 0}
        deadline = time.monotonic() + timeout
        try:
            while selected.get_map():
                require(time.monotonic() < deadline)
                for key, _ in selected.select(min(0.2, max(0, deadline - time.monotonic()))):
                    chunk = os.read(key.fileobj.fileno(), 65536)
                    if not chunk:
                        selected.unregister(key.fileobj)
                        continue
                    channel = key.data
                    total[channel] += len(chunk)
                    require(total[channel] <= (ARCHIVE_LIMIT if channel == "out" and output_file else OUTPUT_LIMIT))
                    if channel == "out" and output_file:
                        output_file.write(chunk)
                    else:
                        outputs[channel].extend(chunk)
            while True:
                # Keep the owned session leader unreaped until its whole group is stopped.
                # This reserves its PID/group identity, including when the leader exits first.
                completed = os.waitid(os.P_PID, process.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
                if completed is not None:
                    require(completed.si_code == os.CLD_EXITED and completed.si_status == 0)
                    break
                require(time.monotonic() < deadline)
                time.sleep(0.02)
            # Progress belongs to Docker stderr; it is bounded and deliberately withheld.
            return bytes(outputs["out"])
        finally:
            selected.close()
            # Only the new session created by this exact Popen is signalled. The leader
            # has never been reaped, so neither its PID nor its process-group identity
            # can have been reused for an unrelated process.
            require(os.getpgid(process.pid) == process.pid)
            os.killpg(process.pid, signal.SIGKILL)
            process.wait(timeout=5)
            process.stdout.close()
            process.stderr.close()
            if input_data is not None and source:
                source.close()

    def inspect(self, kind, identifier):
        result = parse_json(self.run([kind, "inspect", identifier]))
        require(isinstance(result, list) and len(result) == 1)
        return result[0]

    @classified("host-tools-metadata")
    def prerequisites(self, package_root):
        tools_bytes = (Path(package_root) / "host-tools.json").read_bytes()
        if self._tools_verified == sha(tools_bytes):
            return
        info = parse_json(self.run(["info", "--format", "{{json .}}"] ))
        plugins = [value for value in info.get("ClientInfo", {}).get("Plugins", []) if value.get("Name") == "compose"]
        require(len(plugins) == 1, "plugin-selection")
        require(not plugins[0].get("ShadowedPaths"), "plugin-shadowed")
        with refusal_stage("plugin-path"):
            path = Path(plugins[0]["Path"])
            require(path.is_absolute() and path == path.resolve(strict=True))
        with refusal_stage("plugin-ownership"):
            for parent in path.parents:
                item = parent.lstat()
                require(stat.S_ISDIR(item.st_mode) and item.st_uid == 0 and not item.st_mode & 0o022)
            binary = read_leaf(path, owner=0, modes=(0o755, 0o555), limit=ARCHIVE_LIMIT)
        tools = parse_json(tools_bytes)
        require(tools["compose"]["version"] == COMPOSE_VERSION, "plugin-version-lock")
        require(sha(binary) == tools["compose"]["sha256"], "plugin-hash")
        with refusal_stage("plugin-version"):
            require(self.run(["compose", "version", "--short"]).decode().strip().removeprefix("v") == COMPOSE_VERSION)
        require(info.get("OSType") == "linux" and info.get("Architecture") == "x86_64", "daemon-platform")
        options = info.get("SecurityOptions", [])
        require(any("apparmor" in value for value in options) and not any("rootless" in value for value in options), "daemon-confinement")
        with refusal_stage("apparmor-enforcement"):
            require(APPARMOR_PROFILES.read_text(encoding="ascii").splitlines().count("legal-workbench-container-v1 (enforce)") == 1)
        self._tools_verified = sha(tools_bytes)


def resource_snapshot(kind, item):
    if kind == "network":
        return {key: item.get(key) for key in ("Id", "Name", "Created", "Driver", "Scope", "Internal", "EnableIPv6", "IPAM", "Options", "Labels")}
    if kind == "volume":
        return {key: item.get(key) for key in ("Name", "CreatedAt", "Driver", "Scope", "Options", "Labels")}
    require(kind == "container")
    mounts = item.get("Mounts")
    require(isinstance(mounts, list), "owned-mount-shape")
    destinations = set()
    for mount in mounts:
        require(isinstance(mount, dict), "owned-mount-shape")
        destination = mount.get("Destination")
        require(type(destination) is str and 0 < len(destination) <= 4096 and
                destination.startswith("/") and not destination.startswith("//") and
                not any(ord(char) < 32 or ord(char) == 127 for char in destination) and
                str(PurePosixPath(destination)) == destination and
                ".." not in PurePosixPath(destination).parts, "owned-mount-shape")
        require(destination not in destinations, "owned-mount-shape")
        destinations.add(destination)
    result = {key: item.get(key) for key in ("Id", "Created", "Name", "Image", "Config", "HostConfig")}
    # Moby builds inspect Mounts by ranging over a Go map. Its presentation order
    # is not an identity; retain every mount field and compare unique destinations.
    result["Mounts"] = sorted(mounts, key=lambda mount: mount["Destination"])
    host = item.get("HostConfig")
    require(isinstance(host, dict), "owned-host-other")
    oom_kill_disable = host.get("OomKillDisable")
    require(oom_kill_disable is None or oom_kill_disable is False, "owned-host-oom-kill-disable")
    # Moby defaults nil to false during creation and can clear this unsupported
    # pointer again at start. Both safe forms leave OOM killing enabled; true or
    # another type is refused rather than discarded from the identity contract.
    result["HostConfig"] = {**host, "OomKillDisable": False}
    limits = host.get("Ulimits")
    if limits is not None:
        require(isinstance(limits, list) and len(limits) <= 64, "owned-host-ulimits")
        names = set()
        for limit in limits:
            require(isinstance(limit, dict), "owned-host-ulimits")
            name = limit.get("Name")
            require(type(name) is str and re.fullmatch(r"[a-z][a-z0-9_-]{0,63}", name), "owned-host-ulimits")
            require(all(type(limit.get(field)) is int and -1 <= limit[field] <= 9223372036854775807
                        for field in ("Soft", "Hard")), "owned-host-ulimits")
            require(name not in names, "owned-host-ulimits")
            names.add(name)
        # Inspect merges daemon-default limits from a Go map. Only their order
        # is incidental; None, membership, all limits and extra fields remain bound.
        result["HostConfig"]["Ulimits"] = sorted(limits, key=lambda limit: limit["Name"])
    return result


def snapshot_mismatch_reason(kind, before, after):
    """Project only fixed schema field names; values never enter a diagnostic."""
    if kind != "container":
        return "owned-resource-snapshot"
    for field, reason in (("Id", "owned-container-id"), ("Created", "owned-container-created"),
                          ("Name", "owned-container-name"), ("Image", "owned-container-image")):
        if before.get(field) != after.get(field):
            return reason
    for section, fields, fallback in (
        ("Config", (("MacAddress", "owned-config-mac-address"), ("Hostname", "owned-config-hostname"),
                    ("Labels", "owned-config-labels"), ("Env", "owned-config-env"),
                    ("Cmd", "owned-config-command"), ("Entrypoint", "owned-config-entrypoint")), "owned-config-other"),
        ("HostConfig", tuple(HOST_CONFIG_FIELD_REASONS.items()), "owned-host-other"),
    ):
        previous, current = before.get(section), after.get(section)
        if previous != current:
            if isinstance(previous, dict) and isinstance(current, dict):
                for field, reason in fields:
                    if previous.get(field) != current.get(field):
                        if (section == "HostConfig" and field == "Ulimits" and previous.get(field) is None
                                and isinstance(current.get(field), list) and len(current[field]) > 0):
                            return "owned-host-ulimits-null-to-list"
                        return reason
            return fallback
    previous, current = before.get("Mounts"), after.get("Mounts")
    if previous != current:
        if not isinstance(previous, list) or not isinstance(current, list) or len(previous) != len(current):
            return "owned-mount-shape"
        for old, new in zip(previous, current):
            if not isinstance(old, dict) or not isinstance(new, dict):
                return "owned-mount-shape"
            for field, reason in (("Mode", "owned-mount-mode"), ("Propagation", "owned-mount-propagation"),
                                  ("Source", "owned-mount-source"), ("Destination", "owned-mount-destination"),
                                  ("RW", "owned-mount-rw"), ("Name", "owned-mount-name"),
                                  ("Driver", "owned-mount-driver"), ("Type", "owned-mount-type")):
                if old.get(field) != new.get(field):
                    return reason
        return "owned-mount-other"
    return "owned-resource-snapshot"


def postgres_state_reason(state):
    """Classify the owned container's state, never its error text or command output."""
    if state.get("OOMKilled") is True:
        return "postgres-oom"
    if state.get("Running") is True:
        return None
    error = state.get("Error")
    if isinstance(error, str) and error:
        normalized = error.lower()
        for marker, reason in (("permission denied", "postgres-start-permission"),
                               ("operation not permitted", "postgres-start-permission"),
                               ("read-only file system", "postgres-start-readonly"),
                               ("no such file or directory", "postgres-start-missing")):
            if marker in normalized:
                return reason
        return "postgres-start-error"
    return {0: "postgres-exit-clean", 1: "postgres-exit-1", 126: "postgres-exit-126",
            127: "postgres-exit-127", 137: "postgres-exit-137"}.get(state.get("ExitCode"), "postgres-exit-other")


class Administrator:
    def __init__(self, root, engine=None):
        self.root = private_directory(root)
        self.state_path = self.root / "state.json"
        self.state = parse_json(read_leaf(self.state_path))
        require(self.state.get("schemaVersion") == 1)
        self.engine = engine or Engine(self.root)
        self.lock = None
        self._release_cache = None

    def __enter__(self):
        self.lock = os.open(self.root / "lock", os.O_RDWR | os.O_NOFOLLOW)
        info = os.fstat(self.lock)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.geteuid() and stat.S_IMODE(info.st_mode) == 0o600)
        try:
            fcntl.flock(self.lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Refused() from None
        # Read after the lock, so a concurrent finished command cannot leave a stale state.
        self.state = parse_json(read_leaf(self.state_path))
        return self

    def __exit__(self, *_):
        if self.lock is not None:
            os.close(self.lock)

    def save(self):
        self.state["revision"] += 1
        replace_json(self.state_path, self.state)

    def begin(self, operation):
        require(self.state["pending"] is None and self.state["phase"] != "recovery-required")
        self.state["pending"] = {"operation": operation, "id": str(uuid.uuid4())}
        self.save()

    def complete(self, phase=None):
        if phase:
            self.state["phase"] = phase
        self.state["pending"] = None
        self.save()

    def release(self):
        if self._release_cache is not None:
            return self._release_cache
        root = Path(self.state["package"])
        trusted_ancestors(root)
        release = verify_package(root)
        require(sha((root / "release-manifest.json").read_bytes()) == self.state["packageSha256"])
        require(release["sourceCommit"] == self.state["sourceCommit"])
        self._release_cache = (root, release)
        return self._release_cache

    def compose(self):
        package_root, release = self.release()
        self.engine.prerequisites(package_root)
        document = render_compose(release, self.state["config"], self.state["resources"], package_root, self.root,
                                  identity_operation=self.state.get("identityOperation", "provision"))
        encoded = canonical(document)
        path = self.root / "compose.json"
        if not path.exists():
            exclusive_write(path, encoded)
        require(read_leaf(path) == encoded)
        return document, ["compose", "--project-name", self.state["resources"]["projectName"], "--project-directory", str(self.root), "--env-file", "/dev/null", "--file", str(path)]

    def owned(self, key):
        record = self.state["receipts"][key]
        item = self.engine.inspect(record["kind"], record["identifier"])
        snapshot = resource_snapshot(record["kind"], item)
        require(snapshot == record["snapshot"],
                snapshot_mismatch_reason(record["kind"], record["snapshot"], snapshot))
        require(item.get("Labels", item.get("Config", {}).get("Labels", {})).get(LABEL) == self.state["config"]["installationId"])
        if record["kind"] == "container":
            self.assert_container_policy(key, item)
        return item

    def capture(self, key, kind, identifier):
        item = self.engine.inspect(kind, identifier)
        labels = item.get("Labels", item.get("Config", {}).get("Labels", {}))
        require(labels.get(LABEL) == self.state["config"]["installationId"])
        require(labels.get(PURPOSE) == "administrator-compose-v1")
        if kind != "volume":
            require(re.fullmatch(r"[a-f0-9]{64}", item["Id"]))
        else:
            require(isinstance(item.get("CreatedAt"), str) and item["CreatedAt"])
            require(item["Driver"] == "local" and item["Scope"] == "local" and not item.get("Options"))
        if kind == "network":
            require(item["Driver"] == "bridge" and item["Scope"] == "local")
            require(item["Internal"] is (key == "data") and not item.get("EnableIPv6"))
        if kind == "container":
            self.assert_container_policy(key, item)
        self.state["receipts"][key] = {"kind": kind, "identifier": item["Name"] if kind == "volume" else item["Id"], "snapshot": resource_snapshot(kind, item)}
        self.save()
        return item

    def no_name(self, kind, name):
        values = self.engine.run([kind, "ls", *(["--all"] if kind == "container" else []), "--format", "{{.Names}}" if kind == "container" else "{{.Name}}"])
        require(name not in values.decode().splitlines())

    def guard_resources(self):
        allowed = {record["identifier"] for record in self.state["receipts"].values() if record["kind"] == "container"}
        for key, record in self.state["receipts"].items():
            item = self.owned(key)
            if record["kind"] == "network":
                require(set((item.get("Containers") or {}).keys()).issubset(allowed))
        if "volume" in self.state["receipts"]:
            name = self.state["resources"]["postgresVolumeName"]
            ids = self.engine.run(["container", "ls", "--all", "--filter", "volume=" + name, "--no-trunc", "--format", "{{.ID}}"])
            require(set(ids.decode().splitlines()).issubset(allowed))

    def validate_secrets(self):
        private_directory(self.root / "secrets")
        for name, owner in (("postgres-password", 999), ("app-password", 10001),
                            ("admin-database", 10001), ("api-database", 10001),
                            ("ingestion-database", 10001), ("oidc-secret", 10001)):
            read_leaf(self.root / "secrets" / name, owner=owner, modes=(0o400,), limit=16384)
        if self.state["config"]["oidcCa"]:
            read_leaf(self.root / "secrets" / "oidc-ca", owner=10001, modes=(0o400,), limit=65536)

    def idle_operators(self):
        for service, receipt in self.state["receipts"].items():
            if receipt["kind"] == "container" and service not in (*RUNTIME, "postgres"):
                require(not self.owned(service)["State"]["Running"])

    def create_resources(self):
        label = LABEL + "=" + self.state["config"]["installationId"]
        for key, name_key, kind, extra in (("data", "dataNetworkName", "network", ["--internal"]), ("edge", "edgeNetworkName", "network", []), ("volume", "postgresVolumeName", "volume", [])):
            name = self.state["resources"][name_key]
            self.no_name(kind, name)
            self.begin("create-" + key)
            identifier = self.engine.run([kind, "create", "--label", label, "--label", PURPOSE + "=administrator-compose-v1", *extra, name]).decode().strip()
            require(identifier and "\n" not in identifier)
            self.capture(key, kind, identifier)
            self.complete()

    def create_service(self, service):
        self.validate_secrets()
        document, prefix = self.compose()
        require(service in document["services"] and service not in self.state["receipts"])
        name = document["services"][service]["container_name"]
        self.no_name("container", name)
        self.guard_resources()
        with refusal_stage("compose-normalization"):
            normalized = parse_json(self.engine.run(["compose", "--profile", "*", *prefix[1:], "config", "--format", "json"]))
            require(set(normalized["services"]) == set(document["services"]))
            for key, config in document["services"].items():
                resolved = normalized["services"][key]
                require(resolved["image"] == config["image"] and resolved["container_name"] == config["container_name"])
                require(resolved.get("command") == config.get("command") and not resolved.get("build"))
        self.begin("create-" + service)
        self.engine.run([*prefix, "create", "--no-build", "--pull", "never", "--no-recreate", service])
        item = self.capture(service, "container", name)
        expected = document["services"][service]
        require(item["Image"] == expected["image"] or (service == "postgres" and item["Config"]["Image"] == expected["image"]), "service-image")
        self.complete()
        return item

    @classified("service-policy")
    def assert_container_policy(self, service, item):
        package_root, release = self.release()
        document = render_compose(release, self.state["config"], self.state["resources"], package_root, self.root,
                                  identity_operation=self.state.get("identityOperation", "provision"))
        expected = document["services"][service]
        host, config = item["HostConfig"], item["Config"]
        require(host.get("OomKillDisable") is None or host.get("OomKillDisable") is False,
                "owned-host-oom-kill-disable")
        require(item["Image"] == (self.state["postgresImageId"] if service == "postgres" else release["imageId"]))
        require(config["User"] == expected["user"] and not host["Privileged"])
        require(host["ReadonlyRootfs"] is True and host["CapDrop"] == ["ALL"] and not host.get("CapAdd"))
        require(host["IpcMode"] == "private" and host["CgroupnsMode"] == "private" and host["PidMode"] == "")
        require(host["Memory"] == host["MemorySwap"] == 536870912 and host["NanoCpus"] == 1000000000 and host["PidsLimit"] == 128)
        require(host.get("RestartPolicy", {}).get("Name") == "no")
        require(not host.get("Devices") and not host.get("DeviceRequests") and not host.get("VolumesFrom"))
        require(not host.get("ExtraHosts") and not host.get("Dns") and not host.get("Sysctls"))
        require(host.get("UsernsMode", "") == "" and host.get("UTSMode", "") == "")
        require({"/proc/kcore", "/proc/keys", "/proc/timer_list", "/sys/firmware"}.issubset(host.get("MaskedPaths") or []))
        require({"/proc/bus", "/proc/fs", "/proc/irq", "/proc/sys", "/proc/sysrq-trigger"}.issubset(host.get("ReadonlyPaths") or []))
        environment = dict(value.split("=", 1) for value in config["Env"])
        expected_legal = {"LEGAL_BIND_HOST": "0.0.0.0", "LEGAL_PORT": "4310"} if service != "postgres" else {}
        expected_legal.update({key: value for key, value in expected.get("environment", {}).items() if key.startswith("LEGAL_")})
        require({key: value for key, value in environment.items() if key.startswith("LEGAL_")} == expected_legal)
        for key, value in expected.get("environment", {}).items():
            require(environment.get(key) == value)
        if service != "postgres":
            require(item.get("AppArmorProfile") == "legal-workbench-container-v1")
            require(host.get("Init") is True and config["Cmd"] == expected["command"])
            require(config.get("Entrypoint") == ["/usr/local/bin/node", "/opt/container/run.mjs"])
            security = host["SecurityOpt"]
            require(len(security) == 3 and "no-new-privileges:true" in security and "apparmor=legal-workbench-container-v1" in security)
            seccomp = [value.removeprefix("seccomp=") for value in security if value.startswith("seccomp=")]
            require(len(seccomp) == 1 and parse_json(seccomp[0].encode()) == parse_json((package_root / "security" / "seccomp.json").read_bytes()))
            require(host["Tmpfs"] == {"/tmp": "rw,noexec,nosuid,nodev,size=16777216,mode=1777"})
            require(config["Healthcheck"]["Test"] == (["CMD", "/usr/local/bin/node", "/opt/container/healthcheck.mjs"] if service == "api" else ["NONE"]))
        else:
            require(host["SecurityOpt"] == ["no-new-privileges:true"])
            require(host["Tmpfs"] == {"/tmp": "rw,noexec,nosuid,nodev,size=67108864,mode=1777", "/var/run/postgresql": "rw,noexec,nosuid,nodev,size=1048576,mode=1777"})
        mounts = item["Mounts"]
        require(len(mounts) == len(expected.get("volumes", [])))
        for mount in mounts:
            selected = [value for value in expected["volumes"] if value["target"] == mount["Destination"]]
            require(len(selected) == 1 and mount["Type"] == selected[0]["type"])
            if mount["Type"] == "bind":
                require(mount["Source"] == selected[0]["source"] and mount["RW"] is False)
            else:
                require(service == "postgres" and mount["Name"] == self.state["resources"]["postgresVolumeName"] and mount["RW"] is True)
        bindings = host.get("PortBindings") or {}
        require(bindings == ({"4310/tcp": [{"HostIp": "127.0.0.1", "HostPort": str(self.state["config"]["apiPort"])}]} if service == "api" else {}))
        networks = item["NetworkSettings"]["Networks"]
        expected_networks = {self.state["resources"]["dataNetworkName"]}
        if service == "api":
            expected_networks.add(self.state["resources"]["edgeNetworkName"])
        require(set(networks) == expected_networks)
        if item["State"]["Running"]:
            for key in ("data", "edge"):
                name = self.state["resources"][key + "NetworkName"]
                if name in networks:
                    require(networks[name]["NetworkID"] == self.state["receipts"][key]["identifier"])

    def remove_service(self, service):
        if service not in self.state["receipts"]:
            return
        item = self.owned(service)
        require(not item["State"]["Running"])
        self.begin("remove-" + service)
        self.engine.run(["container", "rm", item["Id"]])
        del self.state["receipts"][service]
        self.complete()

    def start_service(self, service):
        item = self.owned(service)
        require(not item["State"]["Running"])
        self.begin("start-" + service)
        try:
            self.engine.run(["container", "start", item["Id"]])
        except Exception:
            if service == "postgres":
                current = self.owned(service)
                raise Refused(postgres_state_reason(current["State"]) or "postgres-start-unavailable") from None
            raise
        self.complete()

    def finite(self, service):
        self.remove_service(service)
        self.create_service(service)
        self.start_service(service)
        item = self.owned(service)
        result = self.engine.run(["container", "wait", item["Id"]], timeout=120).decode().strip()
        stopped = self.owned(service)
        require(result == "0" and not stopped["State"]["Running"] and stopped["State"]["ExitCode"] == 0)
        output = self.engine.run(["container", "logs", item["Id"]])
        if service == "preflight":
            result = parse_json(output)
            require(result.get("status") == "compatible" and result.get("expectedSchemaVersion") == self.release()[1]["schemaVersionExpected"])
        elif service == "parserVerify":
            require(parse_json(output) == {"profile": "linux-container-bubblewrap-v1", "status": "available"})
        elif service == "identity" and self.state.get("identityOperation") == "library-publisher-status":
            result = parse_json(output)
            require(type(result) is dict and set(result) == {"revision", "active"})
            require(type(result["revision"]) is int and 0 <= result["revision"] <= 2147483647 and type(result["active"]) is bool)
            require(result["revision"] != 0 or result["active"] is False)
            return result
        # No raw logs are returned to the administrator or copied into the journal.

    @classified("postgres-sql")
    def sql(self, statement, database="workbench"):
        require(database in ("workbench", "postgres"))
        postgres = self.owned("postgres")
        require(postgres["State"]["Running"])
        return self.engine.run(["container", "exec", "--interactive", postgres["Id"], "psql", "--username", "postgres", "--dbname", database, "--no-psqlrc", "--tuples-only", "--no-align", "--set", "ON_ERROR_STOP=1", "--quiet"], input_data=statement.encode())

    def assert_role(self):
        require(parse_json(self.sql(ROLE_CHECK)).get("safe") is True)

    def fingerprint(self):
        """Only digests/counts leave PostgreSQL; no source text is read into the journal."""
        self.assert_role()
        tables = parse_json(self.sql("SELECT COALESCE(json_agg(c.relname ORDER BY c.relname), '[]'::json) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='workbench' AND c.relkind IN ('r','p');"))
        require(isinstance(tables, list) and 0 < len(tables) <= 128)
        rows = {}
        for table in tables:
            require(isinstance(table, str) and re.fullmatch(r"[a-z][a-z_]{0,62}", table))
            value = parse_json(self.sql("SELECT json_build_object('rows', count(*), 'digest', md5(COALESCE(string_agg(md5(row_to_json(t)::text), '' ORDER BY md5(row_to_json(t)::text)), ''))) FROM workbench.\"" + table + "\" t;"))
            require(type(value.get("rows")) is int and value["rows"] >= 0 and re.fullmatch(r"[a-f0-9]{32}", value.get("digest", "")))
            rows[table] = value
        privileges = self.sql("SELECT json_build_object('relations', (SELECT json_agg(json_build_array(c.relname,c.relowner::regrole::text,c.relacl::text) ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='workbench'), 'columns', (SELECT json_agg(json_build_array(c.relname,a.attname,a.attacl::text) ORDER BY c.relname,a.attnum) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='workbench' AND a.attnum>0 AND NOT a.attisdropped), 'functions', (SELECT json_agg(json_build_array(p.proname,pg_get_function_identity_arguments(p.oid),p.proowner::regrole::text,p.proacl::text) ORDER BY p.proname,pg_get_function_identity_arguments(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='workbench'), 'schema', (SELECT json_build_array(nspowner::regrole::text,nspacl::text) FROM pg_namespace WHERE nspname='workbench'));" )
        ledger = parse_json(self.sql("SELECT json_agg(json_build_object('version',version,'name',name,'sha256',sha256) ORDER BY version) FROM workbench.schema_migrations;"))
        require(ledger == self.release()[1]["migrationManifest"])
        return {"rowsSha256": sha(canonical(rows)), "privilegesSha256": sha(canonical(parse_json(privileges))), "tableCount": len(tables)}

    @classified("postgres-readiness")
    def wait_database(self):
        item = self.owned("postgres")
        for _ in range(100):
            try:
                self.engine.run(["container", "exec", item["Id"], "pg_isready", "--host", "127.0.0.1", "--username", "postgres", "--dbname", "postgres"], timeout=3)
                return
            except Refused:
                current = self.owned("postgres")
                reason = postgres_state_reason(current["State"])
                if reason is not None:
                    raise Refused(reason) from None
                time.sleep(0.2)
        raise Refused("postgres-readiness-timeout")

    @classified("image-import")
    def load_images(self):
        package_root, release = self.release()
        self.engine.run(["image", "load", "--input", str(package_root / "image.tar")], timeout=240)
        with refusal_stage("image-identity"):
            item = self.engine.inspect("image", release["imageId"])
            require(item["Id"] == release["imageId"] and item.get("Os") == "linux" and item.get("Architecture") == "amd64")
            require(item.get("Config", {}).get("Labels", {}).get("org.opencontainers.image.revision") == release["sourceCommit"])
        # Explicitly fetching the fixed database digest is an administrator action, not runtime pull.
        with refusal_stage("postgres-image-import"):
            self.engine.run(["image", "pull", release["postgresImage"]], timeout=240)
        with refusal_stage("postgres-image-identity"):
            pg = self.engine.inspect("image", release["postgresImage"])
            require(pg.get("Os") == "linux" and pg.get("Architecture") == "amd64")
        self.state["postgresImageId"] = pg["Id"]
        self.save()

    def prepare_database(self):
        self.engine.prerequisites(self.release()[0])
        self.load_images()
        self.create_resources()
        self.create_service("postgres")
        self.start_service("postgres")
        self.wait_database()
        require(parse_json(self.sql("SELECT json_build_object('fresh', NOT EXISTS(SELECT 1 FROM pg_database WHERE datname='workbench'));", "postgres"))["fresh"], "new-database-target")
        self.begin("create-workbench-database")
        self.sql("CREATE DATABASE workbench TEMPLATE template0;", "postgres")
        self.complete()
        require(parse_json(self.sql("SELECT json_build_object('fresh', NOT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname='workbench') AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public'));"))["fresh"], "new-database-schema")
        self.finite("parserVerify")

    def install(self):
        require(self.state["phase"] == "initialized" and not self.state["receipts"] and self.state["pending"] is None)
        self.prepare_database()
        self.begin("install-migrate")
        # Clear only our successfully recorded intent to invoke finite's individually journaled creation.
        self.complete("installing")
        try:
            self.finite("migrate")
            password = read_leaf(self.root / "secrets" / "app-password", owner=10001, modes=(0o400,), limit=128).decode()
            require(re.fullmatch(r"[a-f0-9]{64}", password))
            self.sql("ALTER ROLE legal_workbench_app PASSWORD '" + password + "';")
            self.assert_role()
            self.finite("preflight")
            self.complete("stopped")
        except Exception:
            self.state["phase"] = "recovery-required"
            self.save()
            raise

    def quiesce(self):
        self.guard_resources()
        self.idle_operators()
        self.state["phase"] = "stopping"
        self.save()
        for service in RUNTIME:
            if service in self.state["receipts"]:
                item = self.owned(service)
                if item["State"]["Running"]:
                    self.begin("stop-" + service)
                    self.engine.run(["container", "stop", "--time", "30", item["Id"]], timeout=40)
                    self.complete()
                require(not self.owned(service)["State"]["Running"])
        self.state["phase"] = "stopped"
        self.save()
        require(parse_json(self.sql("SELECT json_build_object('quiet', NOT EXISTS(SELECT 1 FROM pg_stat_activity WHERE usename='legal_workbench_app'));"))["quiet"])

    def stop(self):
        require(self.state["pending"] is None and self.state["phase"] in ("running", "stopped"))
        self.quiesce()

    def start(self):
        require(self.state["pending"] is None and self.state["phase"] == "stopped")
        self.guard_resources()
        self.idle_operators()
        self.assert_role()
        self.finite("preflight")
        self.finite("parserVerify")
        self.state["phase"] = "starting"
        self.save()
        try:
            for service in RUNTIME:
                if service not in self.state["receipts"]:
                    self.create_service(service)
                self.start_service(service)
            for _ in range(100):
                api = self.owned("api")
                worker = self.owned("ingestion")
                require(api["State"]["Running"] and worker["State"]["Running"])
                if api["State"].get("Health", {}).get("Status") == "healthy":
                    self.complete("running")
                    return
                time.sleep(0.2)
            raise Refused()
        except Exception:
            for service in RUNTIME:
                if service in self.state["receipts"]:
                    item = self.owned(service)
                    if item["State"]["Running"]:
                        self.engine.run(["container", "stop", "--time", "30", item["Id"]], timeout=40)
            self.state["phase"] = "recovery-required"
            self.save()
            raise

    def identity(self, operation, input_path):
        require(operation in IDENTITY_OPERATIONS and self.state["pending"] is None and self.state["phase"] == "stopped")
        require(operation not in ("library-publisher", "library-publisher-status") or self.release()[1]["schemaVersionExpected"] >= 14)
        data = read_leaf(input_path, limit=16384, modes=(0o400, 0o600))
        require(isinstance(parse_json(data), dict))
        self.guard_resources()
        self.idle_operators()
        path = self.root / "secrets" / "identity-input"
        require(not path.exists())
        exclusive_write(path, data, owner=10001, mode=0o400)
        self.state["identityOperation"] = operation
        self.state["phase"] = "identity-operating"
        self.save()
        compose = self.root / "compose.json"
        if compose.exists():
            compose.unlink()
            sync_directory(self.root)
        try:
            # Renderer uses the journal-selected fixed operation through a derived config only.
            result = self.finite("identity")
            self.complete("stopped")
            return {"publisher": result} if operation == "library-publisher-status" else {}
        except Exception:
            self.state["phase"] = "recovery-required"
            self.save()
            raise
        finally:
            if "identity" in self.state["receipts"] and self.state["phase"] == "stopped":
                item = self.owned("identity")
                if not item["State"]["Running"] and self.state["pending"] is None:
                    self.remove_service("identity")
                path.unlink()
                sync_directory(path.parent)

    def backup(self, output):
        require(self.state["pending"] is None and self.state["phase"] in ("running", "stopped"))
        directory = private_directory(output, create=True)
        self.quiesce()
        self.assert_role()
        package_root, release = self.release()
        fingerprint = self.fingerprint()
        postgres = self.owned("postgres")
        version = self.engine.run(["container", "exec", postgres["Id"], "pg_dump", "--version"]).decode().strip()
        require(re.match(r"^pg_dump \(PostgreSQL\) 17\.11(?: |$)", version))
        restore_version = self.engine.run(["container", "exec", postgres["Id"], "pg_restore", "--version"]).decode().strip()
        require(restore_version.replace("pg_restore", "pg_dump", 1) == version)
        self.begin("backup")
        archive = directory / "archive.dump"
        fd = os.open(archive, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        try:
            with os.fdopen(fd, "wb") as stream:
                self.engine.run(["container", "exec", postgres["Id"], "pg_dump", "--username", "postgres", "--dbname", "workbench", "--format=custom"], output_file=stream, timeout=240)
                stream.flush()
                os.fsync(stream.fileno())
            data = read_leaf(archive, limit=ARCHIVE_LIMIT)
            require(data.startswith(b"PGDMP") and len(data) > 5)
            require(self.fingerprint() == fingerprint)
            descriptor = {"schemaVersion": 1, "kind": "quiesced-compose-backup-v1", "installationId": self.state["config"]["installationId"], "packageSha256": self.state["packageSha256"], "sourceCommit": release["sourceCommit"], "imageId": release["imageId"], "postgresImage": release["postgresImage"], "postgresVersion": version, "migrationManifest": release["migrationManifest"], "archiveSha256": sha(data), "archiveBytes": len(data), "quiesced": True, "exactApplicationRole": True, "fingerprint": fingerprint}
            encoded = canonical(descriptor)
            exclusive_write(directory / "backup.json", encoded)
            exclusive_write(directory / "backup.sha256", (sha(encoded) + "\n").encode())
            sync_directory(directory)
            self.complete("stopped")
            return {"backupSha256": sha(encoded), "archiveSha256": sha(data), "archiveBytes": len(data)}
        except Exception:
            # Incomplete backups are intentionally not resumable or accepted for restore.
            self.state["phase"] = "recovery-required"
            self.save()
            raise

    def restore(self, backup_directory):
        require(self.state["phase"] == "initialized" and not self.state["receipts"] and self.state["pending"] is None)
        descriptor, archive = verify_backup(backup_directory)
        _, release = self.release()
        require(descriptor["migrationManifest"] == release["migrationManifest"] and descriptor["postgresImage"] == release["postgresImage"])
        self.prepare_database()
        try:
            password = read_leaf(self.root / "secrets" / "app-password", owner=10001, modes=(0o400,), limit=128).decode()
            require(re.fullmatch(r"[a-f0-9]{64}", password))
            self.sql("CREATE ROLE legal_workbench_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS PASSWORD '" + password + "';")
            self.assert_role()
            self.begin("restore-archive")
            postgres = self.owned("postgres")
            with tempfile.TemporaryFile(dir=self.root) as stream:
                stream.write(archive)
                stream.seek(0)
                self.engine.run(["container", "exec", "--interactive", postgres["Id"], "pg_restore", "--username", "postgres", "--dbname", "workbench", "--single-transaction", "--exit-on-error"], input_file=stream, timeout=240)
            require(verify_backup(backup_directory)[0] == descriptor)
            self.complete("restoring")
            self.assert_role()
            require(self.fingerprint() == descriptor["fingerprint"])
            self.finite("preflight")
            self.state["restoredFrom"] = sha(canonical(descriptor))
            self.complete("stopped")
        except Exception:
            self.state["phase"] = "recovery-required"
            self.save()
            raise

    def upgrade(self, package, backup_directory):
        require(self.state["pending"] is None and self.state["phase"] in ("running", "stopped"))
        candidate_root = Path(package).resolve(strict=True)
        require(Path(package).is_absolute() and str(candidate_root) == str(package))
        trusted_ancestors(candidate_root)
        candidate = verify_package(candidate_root)
        _, previous = self.release()
        source_schema = previous["schemaVersionExpected"]
        target_schema = candidate["schemaVersionExpected"]
        same_schema = target_schema == source_schema and candidate["migrationManifest"] == previous["migrationManifest"]
        schema_transition = ((source_schema, target_schema) in ((13, 14), (14, 15), (15, 16), (16, 17), (17, 18), (18, 19), (19, 20), (20, 21), (21, 22), (22, 23), (23, 24), (24, 25), (25, 26), (26, 27))
                             and len(previous["migrationManifest"]) == source_schema
                             and len(candidate["migrationManifest"]) == target_schema
                             and candidate["migrationManifest"][:source_schema] == previous["migrationManifest"])
        require(same_schema or schema_transition)
        require(candidate["postgresImage"] == previous["postgresImage"] and candidate["imageId"] != previous["imageId"])
        recovery = self.backup(backup_directory)
        self.state["phase"] = "upgrading"
        self.save()
        for service in tuple(self.state["receipts"]):
            if self.state["receipts"][service]["kind"] == "container" and service != "postgres":
                self.remove_service(service)
        self.state["previousRelease"] = {"package": self.state["package"], "packageSha256": self.state["packageSha256"], "sourceCommit": self.state["sourceCommit"], "recoveryPoint": str(Path(backup_directory)), "fromSchema": source_schema, "toSchema": target_schema, **recovery}
        self.state["package"] = str(candidate_root)
        self.state["packageSha256"] = sha((candidate_root / "release-manifest.json").read_bytes())
        self.state["sourceCommit"] = candidate["sourceCommit"]
        self.save()
        self._release_cache = None
        try:
            (self.root / "compose.json").unlink()
            sync_directory(self.root)
            self.load_images()
            self.finite("migrate")
            self.assert_role()
            self.finite("preflight")
            self.finite("parserVerify")
            self.complete("stopped")
        except Exception:
            self.state["phase"] = "recovery-required"
            self.save()
            raise

    def status(self):
        self.guard_resources()
        containers = {}
        for key, record in self.state["receipts"].items():
            if record["kind"] == "container":
                item = self.owned(key)
                containers[key] = {"id": item["Id"], "running": item["State"]["Running"], "exitCode": item["State"]["ExitCode"]}
        result = {"projectName": self.state["resources"]["projectName"], "containers": containers, "networks": {}}
        for key in ("data", "edge"):
            if key in self.state["receipts"]:
                item = self.owned(key)
                result["networks"][key] = {"id": item["Id"], "name": item["Name"]}
        if "volume" in self.state["receipts"]:
            item = self.owned("volume")
            result["volume"] = {"name": item["Name"], "createdAt": item["CreatedAt"]}
        result["pending"] = self.state["pending"] is not None
        return result


def verify_backup(path):
    root = private_directory(path)
    require({item.name for item in root.iterdir()} == {"archive.dump", "backup.json", "backup.sha256"})
    encoded = read_leaf(root / "backup.json")
    require(read_leaf(root / "backup.sha256").decode() == sha(encoded) + "\n")
    value = parse_json(encoded)
    require(value["schemaVersion"] == 1 and value["kind"] == "quiesced-compose-backup-v1" and value["quiesced"] is True and value["exactApplicationRole"] is True)
    archive = read_leaf(root / "archive.dump", limit=ARCHIVE_LIMIT)
    require(archive.startswith(b"PGDMP") and len(archive) > 5)
    require(value["archiveBytes"] == len(archive) and value["archiveSha256"] == sha(archive))
    return value, archive


def initialize(root, package, config_path, oidc_secret, oidc_ca=None):
    package_root = Path(package).resolve(strict=True)
    require(Path(package).is_absolute() and str(package_root) == str(package))
    trusted_ancestors(package_root)
    release = verify_package(package_root)
    incoming = parse_json(read_leaf(config_path))
    require(set(incoming) == {"schemaVersion", "publicOrigin", "oidcIssuer", "oidcClientId", "apiPort"})
    config = {**incoming, "installationId": str(uuid.uuid4()), "oidcCa": oidc_ca is not None}
    validate_config(config)
    secret = external_secret(oidc_secret)
    certificate = external_secret(oidc_ca, certificate=True) if oidc_ca else None
    root = private_directory(root, create=True)
    secrets = private_directory(root / "secrets", create=True)
    token = config["installationId"].replace("-", "")
    resources = {"projectName": "legal-" + token, "dataNetworkName": "legal-" + token + "-data", "edgeNetworkName": "legal-" + token + "-edge", "postgresVolumeName": "legal-" + token + "-postgres"}
    admin_password = os.urandom(32).hex()
    app_password = os.urandom(32).hex()
    for name, value, owner in (("postgres-password", admin_password, 999), ("app-password", app_password, 10001), ("admin-database", "postgresql://postgres:" + admin_password + "@postgres:5432/workbench", 10001), ("api-database", "postgresql://legal_workbench_app:" + app_password + "@postgres:5432/workbench", 10001), ("ingestion-database", "postgresql://legal_workbench_app:" + app_password + "@postgres:5432/workbench", 10001)):
        exclusive_write(secrets / name, value.encode(), owner=owner, mode=0o400)
    exclusive_write(secrets / "oidc-secret", secret, owner=10001, mode=0o400)
    if certificate:
        exclusive_write(secrets / "oidc-ca", certificate, owner=10001, mode=0o400)
    state = {"schemaVersion": 1, "revision": 0, "phase": "initialized", "pending": None, "package": str(package_root), "packageSha256": sha((package_root / "release-manifest.json").read_bytes()), "sourceCommit": release["sourceCommit"], "config": config, "resources": resources, "receipts": {}}
    exclusive_write(root / "state.json", canonical(state))
    exclusive_write(root / "lock", b"lock\n")
    sync_directory(root)


def arguments(argv):
    parser = SafeArgumentParser(description="Explicit confined Compose administrator workflow")
    parser.add_argument("--installation", required=True)
    sub = parser.add_subparsers(dest="command", required=True)
    for command in ("init", "restore"):
        child = sub.add_parser(command)
        child.add_argument("--package", required=True)
        child.add_argument("--config", required=True)
        child.add_argument("--oidc-secret", required=True)
        child.add_argument("--oidc-ca")
        if command == "restore":
            child.add_argument("--backup", required=True)
    for command in ("install", "start", "stop", "status"):
        sub.add_parser(command)
    child = sub.add_parser("identity")
    child.add_argument("--operation", choices=IDENTITY_OPERATIONS, required=True)
    child.add_argument("--input", required=True)
    child = sub.add_parser("backup")
    child.add_argument("--output", required=True)
    child = sub.add_parser("upgrade")
    child.add_argument("--package", required=True)
    child.add_argument("--backup", required=True)
    return parser.parse_args(argv)


def main(argv=None):
    args = arguments(sys.argv[1:] if argv is None else argv)
    require(sys.platform == "linux" and os.geteuid() == 0 and sys.version_info >= (3, 12))
    require(not any(key.startswith(("DOCKER_", "COMPOSE_")) for key in os.environ))
    if args.command in ("init", "restore"):
        if args.command == "restore":
            verify_backup(args.backup)
        initialize(args.installation, args.package, args.config, args.oidc_secret, args.oidc_ca)
    with Administrator(args.installation) as admin:
        extra = {}
        if args.command == "install":
            admin.install()
        elif args.command == "start":
            admin.start()
        elif args.command == "stop":
            admin.stop()
        elif args.command == "identity":
            extra = admin.identity(args.operation, args.input)
        elif args.command == "backup":
            extra = admin.backup(args.output)
        elif args.command == "restore":
            admin.restore(args.backup)
        elif args.command == "upgrade":
            admin.upgrade(args.package, args.backup)
        elif args.command == "status":
            extra = admin.status()
        result = {"schemaVersion": 1, "status": "completed", "operation": args.command, "phase": admin.state["phase"], "installationId": admin.state["config"]["installationId"], **extra}
        print(json.dumps(result, separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(refusal_diagnostic(error), file=sys.stderr)
        sys.exit(1)
