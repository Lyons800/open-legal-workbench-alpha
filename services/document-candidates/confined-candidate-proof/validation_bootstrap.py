"""Trusted fixed Linux launcher: remove ambient descriptors before the parser can execute."""

import errno
import os
import sys


def close_nonstandard_descriptors():
    # Existing descriptors can exceed a subsequently lowered RLIMIT_NOFILE. Enumerate the
    # complete table instead of trusting that limit or an arbitrary maximum descriptor number.
    for entry in os.listdir("/proc/self/fd"):
        descriptor = int(entry)
        if descriptor < 3:
            continue
        try:
            os.close(descriptor)
        except OSError as error:
            # listdir's own directory descriptor can already have closed before this snapshot.
            if error.errno != errno.EBADF:
                raise
    for entry in os.listdir("/proc/self/fd"):
        descriptor = int(entry)
        if descriptor < 3:
            continue
        try:
            os.fstat(descriptor)
        except OSError as error:
            if error.errno != errno.EBADF:
                raise
        else:
            raise RuntimeError("Nonstandard descriptor remains open")


def main():
    try:
        if (
            len(sys.argv) != 2
            or sys.argv[1] not in ("validate", "prepare", "probe")
            or sys.argv[0] != "/bootstrap.py"
            or sys.executable not in ("/usr/bin/python3.12", "/usr/bin/python3.13")
        ):
            return 1
        close_nonstandard_descriptors()
        # Same PID, fixed mounted interpreter and parser. No user-controlled executable,
        # environment input, optional bypass or parser globals survive the fresh interpreter.
        entry = {"validate": "validation_worker.py", "prepare": "source_worker.py", "probe": "validation_probe.py"}[sys.argv[1]]
        os.execv(sys.executable, [sys.executable, "-I", "-B", "/proof/document-candidates/confined-candidate-proof/" + entry])
    except BaseException:
        # The owning adapter returns its existing fixed sandbox-unavailable category.
        # Never print a descriptor, path, exception or inherited capability here.
        return 1
    return 1  # execv must never return normally.


if __name__ == "__main__":
    raise SystemExit(main())
