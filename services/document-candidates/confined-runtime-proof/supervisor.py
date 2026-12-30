"""Trusted host controller. No user-selected commands, policy, environment or mounts."""

import base64
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import selectors
import socket
import stat
import subprocess
import sys
import tempfile
import time

_spec = importlib.util.spec_from_file_location("docx_confined_policy", Path(__file__).with_name("policy.py"))
policy = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(policy)


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate_key")
        result[key] = value
    return result


def decode_json(data):
    return json.loads(data.decode("utf-8", "strict"), object_pairs_hook=strict_object)


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def failure_diagnostic(output, errors, bundle, program, input_bytes, observed, uninterrupted):
    """Untrusted child metadata, never raw logs or a successful candidate response."""
    expected_error = (policy.CANDIDATE_MARKER if program == 'candidate' else b'') + b'{"error":"DOCX_RUNTIME_UNAVAILABLE"}\n'
    if (not uninterrupted or program not in policy.FAILURE_CHECKPOINTS or errors != expected_error or
            not output or len(output) > policy.MAX_FAILURE_BYTES or
            observed.get('exitCode') != 1 or observed.get('signal') is not None or
            not all(observed.get(key) is True for key in ('started', 'empty', 'reaped')) or
            observed.get('timedOut') is not False or observed.get('outputLimit') is not False or
            observed.get('candidateStarted') != (program == 'candidate') or
            observed.get('probeStarted') is not False or
            not observed.get('memoryEvents') or not observed.get('pidsEvents') or
            any(value != 0 for value in (*observed['memoryEvents'].values(), *observed['pidsEvents'].values()))):
        return None
    try:
        value = decode_json(output)
        request = decode_json(input_bytes)
        if (not isinstance(value, dict) or set(value) != {'schemaVersion', 'kind', 'profileId',
                'program', 'runtimeManifestSha256', 'requestSha256', 'inputSha256', 'checkpoint', 'invariant'} or
                type(value['schemaVersion']) is not int or value['schemaVersion'] != 1 or
                value['kind'] != 'docx-runtime-failure-v1' or value['profileId'] != policy.PROFILE_ID or
                value['program'] != program or value['runtimeManifestSha256'] != bundle['manifestSha256'] or
                value['requestSha256'] != sha256(input_bytes) or
                not isinstance(request, dict) or request.get('runtimeManifestSha256') != bundle['manifestSha256'] or
                not isinstance(value['inputSha256'], str) or not re.fullmatch(r'[a-f0-9]{64}', value['inputSha256']) or
                value['inputSha256'] != request.get('inputSha256') or
                not isinstance(request.get('contentBase64'), str) or
                sha256(base64.b64decode(request['contentBase64'], validate=True)) != value['inputSha256'] or
                not isinstance(value['checkpoint'], str) or value['checkpoint'] not in policy.FAILURE_CHECKPOINTS[program] or
                value['invariant'] != policy.FAILURE_CHECKPOINTS[program][value['checkpoint']] or
                (json.dumps(value, separators=(',', ':')) + '\n').encode() != output):
            return None
        return value
    except (ValueError, TypeError, KeyError):
        return None


def verify_bundle(directory, expected_manifest_sha256, program=None):
    directory = Path(directory)
    if not directory.is_absolute() or str(directory) != os.path.realpath(directory):
        raise ValueError("bundle_path")
    directory_stat = directory.lstat()
    if not stat.S_ISDIR(directory_stat.st_mode) or directory_stat.st_mode & 0o022:
        raise ValueError("bundle_directory")
    manifest_path = directory / "manifest.json"
    manifest_stat = manifest_path.lstat()
    if not stat.S_ISREG(manifest_stat.st_mode) or manifest_stat.st_size > 1024 * 1024 or manifest_stat.st_mode & 0o022 or manifest_stat.st_nlink != 1:
        raise ValueError("manifest")
    manifest_bytes = manifest_path.read_bytes()
    if not isinstance(expected_manifest_sha256, str) or not re.fullmatch(r"[a-f0-9]{64}", expected_manifest_sha256) or sha256(manifest_bytes) != expected_manifest_sha256:
        raise ValueError("manifest_pin")
    manifest = decode_json(manifest_bytes)
    candidate = isinstance(manifest, dict) and type(manifest.get("schemaVersion")) is int and manifest.get("schemaVersion") == 2 and manifest.get("capability") == policy.CANDIDATE_CAPABILITY
    if (
        not isinstance(manifest, dict)
        or set(manifest) != {"schemaVersion", "profileId", "engineIdentity", "node", "build", "entries", *(["capability"] if candidate else [])}
        or type(manifest["schemaVersion"]) is not int
        or (not candidate and manifest["schemaVersion"] != 1)
        or manifest["profileId"] != policy.PROFILE_ID
        or not isinstance(manifest["engineIdentity"], dict)
        or not isinstance(manifest["node"], dict)
        or set(manifest["node"]) != {"version", "sha256"}
        or manifest["node"]["version"] != "v24.22.1"
        or not isinstance(manifest["build"], dict)
        or set(manifest["build"]) != {"compiler", "bootstrapSourceSha256"}
        or not isinstance(manifest["build"]["compiler"], str)
        or not isinstance(manifest["build"]["bootstrapSourceSha256"], str)
        or not re.fullmatch(r"[a-f0-9]{64}", manifest["build"]["bootstrapSourceSha256"])
        or not isinstance(manifest["entries"], list)
        or len(manifest["entries"]) != (246 if candidate else 241)
    ):
        raise ValueError("manifest")
    if program is not None and (program not in ("project", "probe", "candidate") or ((program == "candidate") != candidate)):
        raise ValueError("program_capability")
    identity = manifest["engineIdentity"]
    if (
        set(identity) != {*policy.ENGINE_IDENTITY, "artifactManifestSha256"}
        or type(identity["artifactCount"]) is not int
        or any(identity.get(key) != value for key, value in policy.ENGINE_IDENTITY.items())
        or not isinstance(identity["artifactManifestSha256"], str)
        or not re.fullmatch(r"[a-f0-9]{64}", identity["artifactManifestSha256"])
    ):
        raise ValueError("engine_identity")
    paths = {}
    required = {"node/bin/node", "bootstrap", "project.mjs", "probe.mjs", "protocol.mjs", "bindings.mjs", "package.json"}
    if candidate:
        required |= policy.CANDIDATE_ASSETS
    library = re.compile(r"(?:lib/x86_64-linux-gnu/(?:libc\.so\.6|libdl\.so\.2|libm\.so\.6|libstdc\+\+\.so\.6|libgcc_s\.so\.1|libpthread\.so\.0)|lib64/ld-linux-x86-64\.so\.2)")
    for entry in manifest["entries"]:
        if not isinstance(entry, dict) or set(entry) != {"path", "sha256"}:
            raise ValueError("entry")
        name, digest = entry["path"], entry["sha256"]
        if (
            not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_+./-]{1,512}", name)
            or name.startswith("/") or any(part in ("", ".", "..") for part in name.split("/"))
            or not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest)
            or name in paths
            or not (name in required or name.startswith("runtime/") or library.fullmatch(name))
        ):
            raise ValueError("entry")
        paths[name] = digest
    if not required <= paths.keys() or sum(name.startswith("runtime/") for name in paths) != 227:
        raise ValueError("required_asset")
    if {name for name in paths if name.startswith(("lib/", "lib64/"))} != policy.LIBRARIES:
        raise ValueError("required_library")
    if paths["node/bin/node"] != manifest["node"]["sha256"]:
        raise ValueError("node_identity")
    actual = set()
    total = 0
    for root, directories, files in os.walk(directory, followlinks=False):
        for name in directories:
            info = (Path(root) / name).lstat()
            if not stat.S_ISDIR(info.st_mode) or info.st_mode & 0o022:
                raise ValueError("directory")
        for name in files:
            path = Path(root) / name
            relative = path.relative_to(directory).as_posix()
            info = path.lstat()
            if not stat.S_ISREG(info.st_mode) or info.st_mode & 0o022 or info.st_nlink != 1:
                raise ValueError("file")
            if relative == "manifest.json":
                continue
            total += info.st_size
            if relative not in paths or total > 1024 * 1024 * 1024:
                raise ValueError("inventory")
            with path.open("rb") as stream:
                digest = hashlib.file_digest(stream, "sha256").hexdigest()
            if digest != paths[relative]:
                raise ValueError("asset_digest")
            actual.add(relative)
    if actual != set(paths):
        raise ValueError("inventory")
    return {"directory": directory, "paths": paths, "manifestSha256": sha256(manifest_bytes), "schemaVersion": manifest["schemaVersion"], "capability": policy.CANDIDATE_CAPABILITY if candidate else None}


def read_values(path, allowed):
    values = {}
    for line in path.read_text().splitlines():
        key, value = line.split()
        if key not in allowed or not value.isdecimal():
            raise ValueError("resource_counter")
        values[key] = int(value)
    return values


def cpu_usage(path):
    values = read_values(path, {"usage_usec", "user_usec", "system_usec", "nice_usec", "core_sched.force_idle_usec", "nr_periods", "nr_throttled", "throttled_usec", "nr_bursts", "burst_usec"})
    return values["usage_usec"]


def prepare_cgroup():
    if os.getuid() == 0 or sys.platform != "linux" or os.uname().machine != "x86_64":
        raise ValueError("platform")
    relative = Path("/proc/self/cgroup").read_text().strip()
    if not re.fullmatch(r"0::/[A-Za-z0-9_@./-]+/legal-docx-proof-[a-f0-9]{32}\.scope", relative):
        raise ValueError("owned_scope")
    base = Path("/sys/fs/cgroup" + relative[3:])
    if (
        (base / "memory.max").read_text().strip() != str(policy.SCOPE_MEMORY)
        or (base / "pids.max").read_text().strip() != str(policy.SCOPE_TASKS)
        or (base / "cpu.max").read_text().strip() != policy.CPU_MAX
        or not {"cpu", "memory", "pids"} <= set((base / "cgroup.controllers").read_text().split())
        or not os.access(base / "cgroup.procs", os.W_OK)
    ):
        raise ValueError("scope_limits")
    supervisor = base / "supervisor"
    supervisor.mkdir()
    (supervisor / "cgroup.procs").write_text(str(os.getpid()))
    (base / "cgroup.subtree_control").write_text("+cpu +memory +pids")
    job = base / "job"
    job.mkdir()
    for key, value in {
        "memory.max": str(policy.JOB_MEMORY), "memory.oom.group": "1",
        "memory.swap.max": "0", "pids.max": str(policy.JOB_TASKS), "cpu.max": policy.CPU_MAX,
    }.items():
        (job / key).write_text(value)
        if (job / key).read_text().strip() != value:
            raise ValueError("job_limits")
    if not (job / "cgroup.kill").exists():
        raise ValueError("kill_unavailable")
    return base, job


def inherited_capabilities(requested, directory):
    if not isinstance(requested, list) or len(requested) > 2:
        raise ValueError("descriptor_request")
    descriptors, receipts, keep = [], [], []
    for row in requested:
        if (
            not isinstance(row, dict) or set(row) != {"kind", "descriptor"}
            or row["kind"] not in ("file", "directory", "pipe", "socket")
            or type(row["descriptor"]) is not int or row["descriptor"] not in (31, 511)
            or row["descriptor"] in descriptors
        ):
            raise ValueError("descriptor_request")
        kind, target = row["kind"], row["descriptor"]
        if kind == "file":
            path = directory / ("owned-" + str(target))
            path.write_bytes(b"OWNED_SYNTHETIC_CAPABILITY_ONLY")
            source = os.open(path, os.O_RDONLY)
            keep.append(source)
        elif kind == "directory":
            source = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
            keep.append(source)
        elif kind == "pipe":
            source, writer = os.pipe()
            keep.extend((source, writer))
        else:
            first, second = socket.socketpair()
            source = first.fileno()
            keep.extend((first, second))
        os.dup2(source, target, inheritable=True)
        info = os.fstat(target)
        expected = {"file": stat.S_ISREG, "directory": stat.S_ISDIR, "pipe": stat.S_ISFIFO, "socket": stat.S_ISSOCK}[kind]
        if not expected(info.st_mode) or not os.get_inheritable(target):
            raise ValueError("descriptor_identity")
        descriptors.append(target)
        receipts.append({"kind": kind, "descriptor": target, "dev": str(info.st_dev), "ino": str(info.st_ino)})
    return descriptors, receipts, keep


def kill_and_empty(job, child):
    (job / "cgroup.kill").write_text("1")
    if child is not None:
        child.wait(timeout=3)
    until = time.monotonic() + 3
    while (
        (job / "cgroup.procs").read_text().strip()
        or (job / "cgroup.threads").read_text().strip()
        or dict(line.split() for line in (job / "cgroup.events").read_text().splitlines()).get("populated") != "0"
    ):
        if time.monotonic() >= until:
            raise ValueError("job_not_empty")
        time.sleep(0.01)


def run_job(bundle, program, input_bytes, descriptor_requests, base, job, cancelled=False):
    observation = {
        "profileId": policy.PROFILE_ID, "manifestSha256": bundle["manifestSha256"],
        "scopeMemoryMax": policy.SCOPE_MEMORY, "scopeTasksMax": policy.SCOPE_TASKS,
        "jobMemoryMax": policy.JOB_MEMORY, "jobTasksMax": policy.JOB_TASKS,
        "cpuMax": policy.CPU_MAX, "memorySwapMax": 0, "wallSeconds": policy.WALL_SECONDS,
        "started": False, "probeStarted": False, "candidateStarted": False, "timedOut": False, "outputLimit": False,
        "empty": False, "reaped": False,
    }
    child = None
    output, errors = bytearray(), bytearray()
    ambient = []
    receipts = []
    filter_fd = None
    failed = cancelled
    uninterrupted = False
    announced = False
    cancellation = bytearray()
    with tempfile.TemporaryDirectory(prefix="legal-docx-owned-capabilities-") as temporary:
        try:
            if cancelled:
                raise ValueError("cancelled_before_start")
            ambient, receipts, keep_alive = inherited_capabilities(descriptor_requests, Path(temporary))
            if program == "probe":
                value = decode_json(input_bytes)
                if not isinstance(value, dict) or "trustedInheritedDescriptors" in value:
                    raise ValueError("probe_input")
                value["trustedInheritedDescriptors"] = receipts
                input_bytes = json.dumps(value, separators=(",", ":"), ensure_ascii=True).encode()
                if len(input_bytes) > policy.MAX_INPUT:
                    raise ValueError("probe_input")
            filter_fd = os.memfd_create("owned-docx-seccomp", os.MFD_CLOEXEC)
            os.write(filter_fd, policy.seccomp_filter())
            os.lseek(filter_fd, 0, os.SEEK_SET)

            def enter_job():
                with (job / "cgroup.procs").open("w") as stream:
                    stream.write(str(os.getpid()))

            child = subprocess.Popen(
                policy.invocation(bundle, program, filter_fd), stdin=subprocess.PIPE,
                stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                pass_fds=(filter_fd, *ambient), preexec_fn=enter_job,
                env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"},
                cwd="/", start_new_session=True,
            )
            observation["started"] = True
            with selectors.DefaultSelector() as selector:
                selector.register(0, selectors.EVENT_READ)
                for stream, mode in ((child.stdin, selectors.EVENT_WRITE), (child.stdout, selectors.EVENT_READ), (child.stderr, selectors.EVENT_READ)):
                    os.set_blocking(stream.fileno(), False)
                    selector.register(stream, mode)
                offset = 0
                deadline = time.monotonic() + policy.WALL_SECONDS
                while selector.get_map():
                    if time.monotonic() >= deadline:
                        observation["timedOut"] = True
                        failed = True
                        break
                    for key, _ in selector.select(min(0.1, max(0, deadline - time.monotonic()))):
                        stream = key.fileobj
                        if stream == 0:
                            chunk = os.read(0, 16)
                            if not chunk:
                                selector.unregister(0)
                                continue
                            cancellation.extend(chunk)
                            if b'\n' in cancellation or len(cancellation) > 8:
                                failed = True
                                break
                            continue
                        if stream is child.stdin:
                            try:
                                offset += os.write(stream.fileno(), input_bytes[offset:offset + 65536])
                            except BrokenPipeError:
                                offset = len(input_bytes)
                            if offset == len(input_bytes):
                                selector.unregister(stream)
                                stream.close()
                        else:
                            chunk = os.read(stream.fileno(), 65536)
                            if not chunk:
                                selector.unregister(stream)
                                stream.close()
                                continue
                            target = output if stream is child.stdout else errors
                            limit = policy.MAX_OUTPUT if stream is child.stdout else policy.MAX_ERROR
                            if len(target) + len(chunk) > limit:
                                target.extend(chunk[:limit - len(target)])
                                observation["outputLimit"] = True
                                failed = True
                                break
                            target.extend(chunk)
                            if program == "probe" and not announced and errors.startswith(policy.PROBE_MARKER):
                                sys.stderr.write("DOCX_CONFINED_PROBE_STARTED\n")
                                sys.stderr.flush()
                                announced = True
                    if failed:
                        break
                    if len(selector.get_map()) == 1 and 0 in selector.get_map():
                        selector.unregister(0)
            if not failed:
                child.wait(timeout=max(0.1, deadline - time.monotonic()))
                uninterrupted = True
                failed = child.returncode != 0
        except subprocess.TimeoutExpired:
            observation["timedOut"] = True
            failed = True
        except BaseException:
            failed = True
        finally:
            observation["probeStarted"] = program == "probe" and errors.startswith(policy.PROBE_MARKER)
            observation["candidateStarted"] = program == "candidate" and errors.startswith(policy.CANDIDATE_MARKER)
            try:
                kill_and_empty(job, child)
                observation["empty"] = True
                observation["reaped"] = child is None or child.returncode is not None
            except BaseException:
                failed = True
            if child is not None:
                observation["exitCode"] = child.returncode if child.returncode is not None and child.returncode >= 0 else None
                observation["signal"] = -child.returncode if child.returncode is not None and child.returncode < 0 else None
                for stream in (child.stdin, child.stdout, child.stderr):
                    if stream is not None and not stream.closed:
                        stream.close()
            if filter_fd is not None:
                os.close(filter_fd)
            for descriptor in ambient:
                os.close(descriptor)
            observation["memoryEvents"] = read_values(job / "memory.events", {"low", "high", "max", "oom", "oom_kill", "oom_group_kill", "sock_throttled"})
            observation["pidsEvents"] = read_values(job / "pids.events", {"max"})
            observation["cpuUsageUsec"] = cpu_usage(job / "cpu.stat")
    valid_error = policy.PROBE_MARKER if program == "probe" else policy.CANDIDATE_MARKER if program == "candidate" else b""
    if errors != valid_error:
        failed = True
    completed = not failed and observation["empty"] and observation["reaped"]
    result = {
        "schemaVersion": 1, "status": "completed" if completed else "unavailable",
        "stdoutBase64": base64.b64encode(output).decode() if completed else "",
        "resourceObservation": observation, "inheritedDescriptorReceipts": receipts,
    }
    if not completed:
        diagnostic = failure_diagnostic(bytes(output), bytes(errors), bundle, program, input_bytes, observation, uninterrupted)
        if diagnostic is not None:
            result['failureDiagnostic'] = diagnostic
    return result


def main():
    response = {"schemaVersion": 1, "status": "unavailable"}
    job = None
    try:
        if len(sys.argv) != 4 or sys.argv[2] not in ("project", "probe", "candidate"):
            raise ValueError("invocation")
        wire = bytearray()
        while b'\n' not in wire:
            chunk = os.read(0, 65536)
            if not chunk:
                raise ValueError("input_frame")
            wire.extend(chunk)
            if len(wire) > 18 * 1024 * 1024:
                raise ValueError("input_limit")
        frame, trailing = bytes(wire).split(b'\n', 1)
        if trailing not in (b'', b'CANCEL\n'):
            raise ValueError("control_frame")
        request = decode_json(frame)
        if not isinstance(request, dict) or set(request) != {"inputBase64", "inheritedDescriptors"}:
            raise ValueError("request")
        input_bytes = base64.b64decode(request["inputBase64"], validate=True)
        if not input_bytes or len(input_bytes) > policy.MAX_INPUT:
            raise ValueError("input_limit")
        if sys.argv[2] != "probe" and request["inheritedDescriptors"]:
            raise ValueError("probe_only")
        bundle = verify_bundle(sys.argv[1], sys.argv[3], sys.argv[2])
        base, job = prepare_cgroup()
        response = run_job(bundle, sys.argv[2], input_bytes, request["inheritedDescriptors"], base, job, bool(trailing))
    except BaseException:
        pass
    finally:
        if job is not None:
            try:
                (job / "cgroup.kill").write_text("1")
            except BaseException:
                response = {"schemaVersion": 1, "status": "unavailable"}
    sys.stdout.write(json.dumps(response, separators=(",", ":")) + "\n")
    return 0 if response["status"] == "completed" else 1


if __name__ == "__main__":
    raise SystemExit(main())
