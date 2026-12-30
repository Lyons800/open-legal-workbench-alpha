"""Linux CI child ownership only: private capabilities, stable pidfds, process-local subreaping."""
import ctypes
import os
from pathlib import Path
import select
import signal
import subprocess
import time
import uuid
import weakref

_CONTEXTS = weakref.WeakKeyDictionary()
_MARKER = "OWNED_PDF_RENDERER_CI_INVOCATION"


class Invocation:
    pass


def _process(pid):
    try:
        root = Path("/proc") / str(pid)
        if root.stat().st_uid != os.getuid():
            return None
        fields = (root / "stat").read_text().rsplit(")", 1)[1].split()
        return {"pid": pid, "state": fields[0], "ppid": int(fields[1]),
                "group": int(fields[2]), "session": int(fields[3]), "start": fields[19]}
    except (OSError, ValueError, IndexError):
        return None


def _remember(context, info):
    pid = info["pid"]
    if pid in context["members"]:
        return
    try:
        fd = os.pidfd_open(pid)
    except ProcessLookupError:
        return
    current = _process(pid)
    if current is None or current["start"] != info["start"]:
        os.close(fd)
        return
    context["members"][pid] = {**info, "fd": fd}


def _discover(context):
    snapshot = {}
    for path in Path("/proc").iterdir():
        if path.name.isdecimal():
            info = _process(int(path.name))
            if info is not None:
                snapshot[info["pid"]] = info
    # Only this private invocation's adopted, marked roots may seed orphan discovery.
    marker = (_MARKER + "=" + context["token"]).encode()
    for info in snapshot.values():
        if info["ppid"] != os.getpid() or info["pid"] in context["members"]:
            continue
        try:
            with open("/proc/" + str(info["pid"]) + "/environ", "rb") as stream:
                data = stream.read(256 * 1024 + 1)
            if len(data) <= 256 * 1024 and marker in data.split(b"\0"):
                _remember(context, info)
        except OSError:
            pass
    changed = True
    while changed:
        changed = False
        for info in snapshot.values():
            if info["pid"] in context["members"]:
                continue
            parent = context["members"].get(info["ppid"])
            actual_parent = snapshot.get(info["ppid"])
            if parent is not None and actual_parent is not None and actual_parent["start"] == parent["start"]:
                _remember(context, info)
                changed = info["pid"] in context["members"] or changed


def _alive(member):
    return not select.select([member["fd"]], [], [], 0)[0]


def _context(invocation):
    if not isinstance(invocation, Invocation) or invocation not in _CONTEXTS:
        raise ValueError("Private live invocation capability required")
    return _CONTEXTS[invocation]


def spawn_owned(command, **kwargs):
    if not hasattr(os, "pidfd_open") or not hasattr(signal, "pidfd_send_signal"):
        raise ValueError("Linux pidfd ownership required")
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(36, 1, 0, 0, 0) != 0:  # PR_SET_CHILD_SUBREAPER, process-local only.
        raise OSError(ctypes.get_errno(), "Process-local subreaper refused")
    token = uuid.uuid4().hex
    environment = dict(os.environ)
    environment[_MARKER] = token
    process = subprocess.Popen(command, env=environment, start_new_session=True, **kwargs)
    invocation = Invocation()
    context = {"process": process, "members": {}, "token": token}
    _CONTEXTS[invocation] = context
    try:
        info = _process(process.pid)  # Capture before poll/wait can reap a fast leader.
        if info is None or info["session"] != process.pid or info["group"] != process.pid:
            raise ValueError("Owned detached leader identity refused")
        _remember(context, info)
        _discover(context)
        return invocation
    except BaseException:
        cleanup_owned(invocation)
        raise


def cleanup_owned(invocation):
    context = _context(invocation)
    reaped = 0
    kill_signals = 0
    try:
        # Chromium can create its own sessions; never rely on killpg or a leader PID alone.
        for sig, wait_seconds in [(signal.SIGTERM, 0.5), (signal.SIGKILL, 2.0)]:
            deadline = time.monotonic() + wait_seconds
            while True:
                _discover(context)
                live = [member for member in context["members"].values() if _alive(member)]
                for member in live:
                    try:
                        # A pidfd cannot retarget a replacement process after PID reuse.
                        signal.pidfd_send_signal(member["fd"], sig)
                        if sig == signal.SIGKILL:
                            kill_signals += 1
                    except ProcessLookupError:
                        pass
                for pid in context["members"]:
                    if pid == context["process"].pid:
                        continue
                    try:
                        waited, _ = os.waitpid(pid, os.WNOHANG)
                        if waited:
                            reaped += 1
                    except ChildProcessError:
                        pass  # Still parented to its owned ancestor, or already reaped.
                if not live or time.monotonic() >= deadline:
                    break
                time.sleep(0.02)
        _discover(context)
        remaining = sum(_alive(member) for member in context["members"].values())
        context["process"].wait(timeout=2)
        if remaining:
            raise RuntimeError("Owned descendants remained after bounded cleanup")
        return {"ownedProcesses": len(context["members"]), "reapedAdoptedChildren": reaped,
                "remaining": remaining, "killSignals": kill_signals, "scope": "stable private pidfd descendants; no unrelated PID/group signals"}
    finally:
        for member in context["members"].values():
            os.close(member["fd"])
        del _CONTEXTS[invocation]


def supervise(command, timeout, **kwargs):
    invocation = spawn_owned(command, **kwargs)
    context = _context(invocation)
    started = time.monotonic()
    exit_code = 124
    try:
        while True:
            _discover(context)
            result = context["process"].poll()
            if result is not None:
                exit_code = result
                break
            if time.monotonic() - started >= timeout:
                break
            time.sleep(0.05)
    finally:
        cleanup = cleanup_owned(invocation)
    return {"exitCode": exit_code, "cleanup": cleanup}
