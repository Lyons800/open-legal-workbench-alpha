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
        arguments = sys.argv[1:]
        extraction = len(arguments) == 1 and arguments[0] in (
            "text/plain",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        )
        binding = (
            len(arguments) == 3
            and arguments[0] == "inspect-binding"
            and all(value.isascii() and value.isdecimal() and str(int(value)) == value for value in arguments[1:])
            and 0 <= int(arguments[1]) < int(arguments[2]) <= 2 * 1024 * 1024
        )
        if (
            sys.argv[0] != "/bootstrap.py"
            or not (extraction or binding)
            or sys.executable not in ("/usr/bin/python3.12", "/usr/bin/python3.13")
        ):
            return 1
        close_nonstandard_descriptors()
        # Same PID, fixed mounted interpreter and parser. No user-controlled executable,
        # environment input, optional bypass or parser globals survive the fresh interpreter.
        os.execv(sys.executable, [sys.executable, "-I", "-B", "/parser.py", *(arguments[1:] if binding else arguments)])
    except BaseException:
        # Only a fixed stage marker crosses this boundary; never a descriptor, path,
        # exception or inherited capability. A broken diagnostic pipe still fails closed.
        try:
            os.write(2, b"legal-parser-bootstrap: unavailable\n")
        except BaseException:
            pass
        return 1
    return 1  # execv must never return normally.


if __name__ == "__main__":
    raise SystemExit(main())
