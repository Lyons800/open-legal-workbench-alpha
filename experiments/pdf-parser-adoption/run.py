"""Bounded proof controller; consumes an inventoried artifact, no source/dependency mounts."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import selectors
import signal
import subprocess
import time
import weakref

OPERATIONS = ("extract", "probe-runtime", "probe-encryption-constructor", "probe-delay", "probe-cpu", "probe-memory", "probe-stdout", "probe-stderr")
STDOUT_LIMIT = 5 * 1024 * 1024
STDERR_LIMIT = 4096
def digest(data):
    return hashlib.sha256(data).hexdigest()
def verify(bundle):
    manifest = json.loads((bundle / "proof-manifest.json").read_bytes())
    paths = list(bundle.rglob("*"))
    if any(path.is_symlink() for path in paths):
        raise ValueError("Proof symlink refused")
    actual = [{"path": str(path.relative_to(bundle)), "bytes": path.stat().st_size, "sha256": digest(path.read_bytes())} for path in sorted(bundle.rglob("*")) if path.is_file() and path.relative_to(bundle).as_posix() != "proof-manifest.json"]
    if manifest["schemaVersion"] != 1 or manifest["kind"] != "pdf-candidate-proof-only" or actual != manifest["files"] or any(path.is_symlink() for path in bundle.rglob("*")):
        raise ValueError("Proof inventory refused")
    return manifest
def invocation(bundle, profile, operation, descriptor):
    if platform.system() != "Linux" or platform.machine() != "x86_64" or operation not in OPERATIONS:
        raise ValueError("Platform/operation refused")
    python = Path("/usr/bin/python3").resolve()
    if python.name not in ("python3.12", "python3.13"):
        raise ValueError("Python runtime refused")
    stdlib = "/usr/lib/" + python.name
    mounts = [str(python), stdlib, "/lib/x86_64-linux-gnu/libc.so.6", "/lib/x86_64-linux-gnu/libm.so.6", "/lib/x86_64-linux-gnu/libz.so.1", "/lib/x86_64-linux-gnu/libexpat.so.1", "/lib64/ld-linux-x86-64.so.2"]
    command = ["/usr/bin/prlimit", "--cpu=3:3", "--as=268435456:268435456", "--core=0:0", "--fsize=0:0", "--nofile=32:32", "--", "/usr/bin/bwrap", "--unshare-all", "--unshare-user", "--unshare-cgroup", "--die-with-parent", "--new-session"]
    if profile == "native":
        command += ["--disable-userns", "--assert-userns-disabled"]
    command += ["--cap-drop", "ALL", "--clearenv", "--setenv", "LANG", "C.UTF-8", "--setenv", "LC_ALL", "C.UTF-8", "--hostname", "pdf-candidate-proof"]
    for name in mounts:
        command += ["--ro-bind", name, name]
    for source, target in ((bundle / "candidate", "/candidate"), (bundle / "worker.py", "/worker.py"), (bundle / "candidate-profile.json", "/proof-profile.json")):
        command += ["--ro-bind", str(source), target]
    if profile == "native":
        command += ["--ro-bind", str(bundle / "native-bootstrap.py"), "/bootstrap.py", "--proc", "/proc", "--remount-ro", "/proc"]
    else:
        executable = Path("/opt/pdf-proof-bootstrap/bootstrap")
        record = json.loads(Path("/opt/pdf-proof-bootstrap/build.json").read_bytes())
        if digest(executable.read_bytes()) != record["binarySha256"] or digest((bundle / "container-bootstrap.c").read_bytes()) != record["sourceSha256"]:
            raise ValueError("Container bootstrap identity refused")
        command += ["--ro-bind", str(executable), "/bootstrap", "--dir", "/proc"]
    command += ["--dev", "/dev", "--remount-ro", "/", "--chdir", "/", "--seccomp", str(descriptor)]
    command += [str(python), "-I", "-S", "-B", "/bootstrap.py"] if profile == "native" else ["/bootstrap", str(python)]
    return command + [operation]
# Private spawn capability: callers cannot substitute a numeric PID or fabricated record.
# This mirrors the existing browser controller's detached-group, replacement-leader and zombie rules.
_owned = weakref.WeakKeyDictionary()
def _proc_stat(pid):
    try:
        text = Path("/proc").joinpath(str(pid), "stat").read_text(encoding="utf-8", errors="replace")
    except (FileNotFoundError, ProcessLookupError):
        return None
    if not text:
        return None
    fields = text[text.rfind(")") + 2:].split()
    return {"state": fields[0], "group": int(fields[2]), "session": int(fields[3]), "start": fields[19]}
def spawn_owned(command, **options):
    process = subprocess.Popen(command, start_new_session=True, **options)
    state = {"group": process.pid, "leaderStart": None, "stopped": False}
    _owned[process] = state
    try:
        identity = _proc_stat(process.pid)
        state["leaderStart"] = identity["start"] if identity else None
    except BaseException:
        # This direct child has not been polled/reaped, so its numeric identity is still reserved.
        try:
            os.killpg(state["group"], signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait(timeout=2)
        state["stopped"] = True
        raise
    return process
def _owned_state(process):
    try:
        state = _owned.get(process)
    except TypeError:
        state = None
    if state is None:
        raise ValueError("Refusing an unowned proof process")
    return state
def _owned_group_alive(process):
    state = _owned_state(process)
    if state["stopped"]:
        return False
    group = state["group"]
    exited = process.poll() is not None
    leader = _proc_stat(group)
    # poll reaped the original leader; any new leader at its number is unowned.
    if exited and leader is not None:
        state["stopped"] = True
        return False
    if leader is not None and (leader["group"] != group or leader["session"] != group or (state["leaderStart"] is not None and leader["start"] != state["leaderStart"])):
        raise ValueError("Proof process identity changed")
    for item in Path("/proc").iterdir():
        if not item.name.isdecimal():
            continue
        entry = _proc_stat(int(item.name))
        if entry and entry["group"] == group and entry["session"] == group and entry["state"] not in ("Z", "X"):
            return True
    state["stopped"] = True
    return False
def stop_owned(process, grace_seconds=0.1, kill_seconds=1.5):
    state = _owned_state(process)
    if not (0 <= grace_seconds <= 2 and 0 < kill_seconds <= 2):
        raise ValueError("Invalid owned cleanup deadline")
    for sig, timeout in ((signal.SIGTERM, grace_seconds), (signal.SIGKILL, kill_seconds)):
        if not _owned_group_alive(process):
            break
        try:
            os.killpg(state["group"], sig)
        except ProcessLookupError:
            state["stopped"] = True
            break
        deadline = time.monotonic() + timeout
        while _owned_group_alive(process):
            if time.monotonic() >= deadline:
                break
            time.sleep(0.01)
    if _owned_group_alive(process):
        raise RuntimeError("Owned proof group remained running")
    process.wait(timeout=2)
def run(bundle, profile, operation, raw=b""):
    descriptor = low = high = None
    start = time.monotonic()
    try:
        descriptor = os.memfd_create("owned-pdf-proof-seccomp", 0)
        os.write(descriptor, (bundle / "parser-seccomp.bpf").read_bytes())
        os.lseek(descriptor, 0, os.SEEK_SET)
        low = os.open("/dev/null", os.O_RDONLY)
        high = fcntl.fcntl(low, fcntl.F_DUPFD_CLOEXEC, 128)
        os.close(low)
        low = None
        command = invocation(bundle, profile, operation, descriptor)
        process = spawn_owned(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env={"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"}, cwd="/", close_fds=True, pass_fds=(descriptor, high))
    finally:
        for descriptor_to_close in (descriptor, low, high):
            if descriptor_to_close is not None:
                os.close(descriptor_to_close)
    result = consume_owned(process, raw, start=start)
    return {"operation": operation, "inheritedFdProbe": 128, "childNoFile": 32, **result}
def consume_owned(process, raw=b"", *, start=None, wall_seconds=5):
    _owned_state(process)
    if not 0 < wall_seconds <= 5:
        raise ValueError("Invalid owned execution deadline")
    start = time.monotonic() if start is None else start
    selector = selectors.DefaultSelector()
    output, errors = bytearray(), bytearray()
    offset, status = 0, None
    if raw:
        os.set_blocking(process.stdin.fileno(), False)
        selector.register(process.stdin, selectors.EVENT_WRITE, "stdin")
    else:
        process.stdin.close()
    selector.register(process.stdout, selectors.EVENT_READ, "stdout")
    selector.register(process.stderr, selectors.EVENT_READ, "stderr")
    try:
        while selector.get_map():
            if time.monotonic() - start > wall_seconds:
                status = "wall-limit"
                break
            for key, _ in selector.select(timeout=0.02):
                if key.data == "stdin":
                    try:
                        offset += os.write(key.fileobj.fileno(), raw[offset:offset + 65536])
                    except BrokenPipeError:
                        offset = len(raw)
                    if offset == len(raw):
                        selector.unregister(key.fileobj)
                        key.fileobj.close()
                else:
                    data = os.read(key.fileobj.fileno(), 8192)
                    if not data:
                        selector.unregister(key.fileobj)
                        key.fileobj.close()
                        continue
                    target = output if key.data == "stdout" else errors
                    target.extend(data)
                    if len(target) > (STDOUT_LIMIT if key.data == "stdout" else STDERR_LIMIT):
                        status = key.data + "-limit"
                        break
            if status:
                break
    finally:
        # A dead/reaped leader does not imply descendants stopped or released their pipes.
        try:
            stop_owned(process)
        finally:
            for key in list(selector.get_map().values()):
                key.fileobj.close()
            selector.close()
    result = {"parentStatus": status or "closed", "returncode": process.returncode, "elapsedMs": round((time.monotonic() - start) * 1000, 2), "stdoutBytes": len(output), "stderrBytes": len(errors), "stderrSha256": digest(errors)}
    if not status and process.returncode == 0:
        result["value"] = json.loads(output)
    return result
def validate(result, raw):
    value = result.get("value", {})
    if value.get("status") != "extracted":
        return
    runtime = value["runtime"]
    expected_optional = {"pip", "setuptools", "cryptography", "Crypto", "PIL", "fontTools", "arabic_reshaper", "bidi", "brotli"}
    if runtime["pypdf"] != "7.4.2" or runtime["cryptProvider"] != ["local_crypt_fallback", "0.0.0"] or set(runtime["optionalAbsent"]) != expected_optional or not all(runtime["optionalAbsent"].values()) or not all(runtime["helpersAbsent"].values()):
        raise ValueError("Runtime identity refused")
    if value["extractorId"] != "open-legal-workbench-pypdf-native-text" or value["extractorVersion"] != "7.4.2" or value["profileId"] != "pypdf-7.4.2-strict-plain-structure-v2" or not 1 <= len(value["pages"]) <= 128:
        raise ValueError("Extraction profile refused")
    text = value["text"].encode("utf-8")
    if len(text) > 2 * 1024 * 1024:
        raise ValueError("Canonical bound refused")
    if value["inputSha256"] != digest(raw) or value["textSha256"] != digest(text):
        raise ValueError("Canonical identity refused")
    warnings = {"ANNOTATION_CONTENT_NOT_IN_TEXT", "STATIC_ANNOTATION_APPEARANCE_NOT_IN_TEXT", "EXTERNAL_LINK_NOT_FOLLOWED", "PARSER_WARNING_PRESENT"}
    if not isinstance(value["warnings"], list) or value["warnings"] != sorted(set(value["warnings"])) or not set(value["warnings"]) <= warnings:
        raise ValueError("Global disclosure refused")
    start = 0
    for index, page in enumerate(value["pages"]):
        a, b = page["startByte"], page["endByte"]
        if page["page"] != index + 1 or a != start or b < a or b > len(text):
            raise ValueError("Page location refused")
        text[a:b].decode("utf-8", errors="strict")
        if page["warnings"] != sorted(set(page["warnings"])) or not set(page["warnings"]) <= set(value["warnings"]):
            raise ValueError("Page disclosure refused")
        if page["state"] not in ("text-present", "no-extractable-text"):
            raise ValueError("Page state refused")
        if page["textSha256"] != digest(text[a:b]):
            raise ValueError("Page digest refused")
        if index + 1 < len(value["pages"]):
            if text[b:b + 1] != b"\n":
                raise ValueError("Page separator refused")
            start = b + 1
        elif b != len(text):
            raise ValueError("Final page refused")
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--profile", choices=("native", "container"), required=True)
    parser.add_argument("--bundle", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    bundle = args.bundle.resolve()
    manifest = verify(bundle)
    corpus = json.loads((bundle / "corpus/fixture-manifest.json").read_bytes())
    shared = json.loads((bundle / "shared-corpus/manifest.json").read_bytes())
    cases = [{**case, "group": "original", "path": bundle / "corpus/fixtures" / (case["id"] + ".pdf")} for case in corpus["cases"]]
    cases += [{**case, "id": Path(case["filename"]).stem, "group": "shared", "path": bundle / "shared-corpus/pdfs" / case["filename"]} for case in shared["files"]]
    expected = {
        "password": "encrypted", "page_bound": "page-limit", "input_bound": "input-limit",
        "malformed": "invalid-pdf", "truncated": "invalid-pdf",
        "aes256-password": "encrypted", "aes256-empty-password": "encrypted",
        "pages-129": "page-limit", "input-over-5mib": "input-limit",
        "acroform": "unsupported-form-or-xfa", "unapplied-redaction": "unsupported-unapplied-redaction",
        "inert-actions": "unsupported-javascript",
    }
    results, failures = [], []
    for case in cases:
        raw = case["path"].read_bytes()
        if len(raw) != case["bytes"] or digest(raw) != case["sha256"]:
            raise ValueError("Original fixture drift refused")
        result = run(bundle, args.profile, "extract", raw)
        validate(result, raw)
        result["case"], result["corpus"] = case["id"], case["group"]
        result["originalSha256"] = digest(raw)
        value = result.get("value", {})
        result["expectedStatus"] = expected.get(case["id"], "extracted")
        accepted = value.get("status") == result["expectedStatus"] and result["returncode"] == 0 and result["stderrBytes"] == 0
        if value.get("status") == "encrypted":
            accepted = accepted and value.get("declaredBeforeVerification") is True and value.get("verificationCalls") == 0
        if value.get("status") == "extracted":
            text = value["text"].encode("utf-8")
            # Exact byte slices resolved from this original/extraction; no quote text is printed.
            value["resolvedPageSpans"] = []
            for page in value["pages"]:
                a, b = page["startByte"], page["endByte"]
                end = min(a + 48, b)
                while end > a:
                    try:
                        text[a:end].decode("utf-8", errors="strict")
                        break
                    except UnicodeDecodeError:
                        end -= 1
                value["resolvedPageSpans"].append({"page": page["page"], "startByte": a, "endByte": end, "textSha256": digest(text[a:end])})
            value["textBytes"] = len(text)
            if case["group"] == "shared":
                accepted = accepted and len(value["pages"]) == case["expected"]["pages"]
            if case["id"] == "text-exact-2mib":
                accepted = accepted and len(text) == 2 * 1024 * 1024 - 1
            if case["id"] == "text-over-2mib":
                accepted = accepted and len(text) == 2 * 1024 * 1024
            if case["id"] == "blank-interleaved":
                blank = value["pages"][1]
                accepted = accepted and blank["startByte"] == blank["endByte"] and blank["state"] == "no-extractable-text" and blank["textSha256"] == digest(b"")
            if case["id"] == "static-appearance":
                disclosure = {"ANNOTATION_CONTENT_NOT_IN_TEXT", "STATIC_ANNOTATION_APPEARANCE_NOT_IN_TEXT"}
                accepted = accepted and disclosure <= set(value["warnings"]) and disclosure <= set(value["pages"][0]["warnings"])
            value.pop("text")
        if not accepted:
            failures.append(case["id"])
        results.append(result)
    # The frozen over-limit fixture is exactly 2 MiB without the older reader's
    # final LF. Move a padding byte into the text without changing stream length.
    boundary = (bundle / "shared-corpus/pdfs/text-over-2mib.pdf").read_bytes()
    suffix = b"A) Tj T* ET\n \nendstream"
    if boundary.count(suffix) != 1:
        raise ValueError("Text limit control fixture drift")
    control = boundary.replace(suffix, b"AA) Tj T* ET\n\nendstream")
    result = run(bundle, args.profile, "extract", control)
    if result["returncode"] != 0 or result["stderrBytes"] != 0 or result.get("value", {}).get("status") != "text-limit":
        failures.append("text-limit-2097153")
    results.append({"textLimitControl": "2097153-bytes", "status": result.get("value", {}).get("status")})
    for case in cases:
        if case["id"] not in ("plain", "password", "aes256-password", "aes256-empty-password"):
            continue
        result = run(bundle, args.profile, "probe-encryption-constructor", case["path"].read_bytes())
        result["controlCase"] = case["id"]
        value = result.get("value", {})
        encrypted = case["id"] != "plain"
        accepted = result["returncode"] == 0 and result["stderrBytes"] == 0 and value.get("verificationCalls") == 0 and value.get("status") == ("encrypted" if encrypted else "constructor-probe")
        if encrypted:
            accepted = accepted and value.get("declaredBeforeVerification") is True
        else:
            accepted = accepted and value.get("classification") == "unencrypted"
        if not accepted:
            failures.append("constructor:" + case["id"])
        results.append(result)
    for operation in (value for value in OPERATIONS[1:] if value != "probe-encryption-constructor"):
        result = run(bundle, args.profile, operation)
        if operation == "probe-runtime":
            accepted = result.get("value", {}).get("status") == "probe" and all(result["value"]["checks"].values())
        elif operation == "probe-delay":
            accepted = result["parentStatus"] == "wall-limit"
        elif operation == "probe-cpu":
            accepted = result["returncode"] in (-9, -24, 137, 152) and result["parentStatus"] == "closed" and 2500 <= result["elapsedMs"] <= 5500
        elif operation == "probe-memory":
            accepted = result.get("value", {}).get("status") == "resource-limit"
        else:
            accepted = result["parentStatus"] == ("stdout-limit" if operation == "probe-stdout" else "stderr-limit")
        if not accepted:
            failures.append(operation)
        results.append(result)
    report = {"schemaVersion": 1, "scope": "candidate confinement/identity proof only; no product adoption or general PDF fidelity", "profile": args.profile, "bundleManifestSha256": digest((bundle / "proof-manifest.json").read_bytes()), "sourceBaseCommit": manifest["sourceBaseCommit"], "sourceWorktreeClean": manifest["sourceWorktreeClean"], "proofSourceSha256": manifest["proofSourceSha256"], "results": results, "failures": failures, "unexecutedGates": ["dedicated XFA-only/each chained-action-path adversarial fixtures", "broader hostile corpus/fidelity", "complete runtime/distribution rights", "product configuration binds full verified closure"]}
    python = Path("/usr/bin/python3").resolve()
    stdlib = Path("/usr/lib") / python.name
    stdlib_items = []
    for item in sorted(stdlib.rglob("*")):
        if item.is_symlink():
            stdlib_items.append([str(item.relative_to(stdlib)), "symlink", os.readlink(item)])
        elif item.is_file():
            stdlib_items.append([str(item.relative_to(stdlib)), item.stat().st_size, digest(item.read_bytes())])
    report["mountedRuntime"] = {"python": str(python), "pythonBinarySha256": digest(python.read_bytes()), "stdlibRoot": str(stdlib), "stdlibFiles": len(stdlib_items), "stdlibInventorySha256": digest(json.dumps(stdlib_items, separators=(",", ":")).encode()), "libraries": [{"path": name, "sha256": digest(Path(name).read_bytes())} for name in ("/lib/x86_64-linux-gnu/libc.so.6", "/lib/x86_64-linux-gnu/libm.so.6", "/lib/x86_64-linux-gnu/libz.so.1", "/lib/x86_64-linux-gnu/libexpat.so.1", "/lib64/ld-linux-x86-64.so.2")]}
    if args.profile == "container":
        report["containerBootstrap"] = json.loads(Path("/opt/pdf-proof-bootstrap/build.json").read_bytes())
        report["containerOSInventory"] = json.loads(Path("/opt/pdf-proof-bootstrap/os-inventory.json").read_bytes())
    serialized = (json.dumps(report, indent=2) + "\n").encode()
    if str(args.report) == "-":
        print(serialized.decode(), end="")
    else:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_bytes(serialized)
        print(json.dumps({"status": "passed" if not failures else "failed", "profile": args.profile, "cases": len(results), "failures": failures, "reportSha256": digest(serialized)}))
    return bool(failures)
if __name__ == "__main__":
    raise SystemExit(main())
