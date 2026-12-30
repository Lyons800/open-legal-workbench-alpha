"""Fixed native proof bootstrap; no user executable, module path or environment."""
import errno
import os
import sys
OPS = ("extract", "probe-runtime", "probe-encryption-constructor", "probe-delay", "probe-cpu", "probe-memory", "probe-stdout", "probe-stderr")
def main():
    try:
        if sys.argv[0] != "/bootstrap.py" or len(sys.argv) != 2 or sys.argv[1] not in OPS or sys.executable not in ("/usr/bin/python3.12", "/usr/bin/python3.13"):
            return 1
        for name in os.listdir("/proc/self/fd"):
            descriptor = int(name)
            if descriptor > 2:
                try:
                    os.close(descriptor)
                except OSError as error:
                    if error.errno != errno.EBADF:
                        raise
        for name in os.listdir("/proc/self/fd"):
            descriptor = int(name)
            if descriptor > 2:
                try:
                    os.fstat(descriptor)
                except OSError as error:
                    if error.errno != errno.EBADF:
                        raise
                else:
                    raise RuntimeError("descriptor")
        os.execve(sys.executable, [sys.executable, "-I", "-S", "-B", "/worker.py", sys.argv[1]], {"LANG": "C.UTF-8", "LC_ALL": "C.UTF-8", "PWD": "/"})
    except BaseException:
        os.write(2, b"pdf-proof-native-bootstrap: refused\n")
    return 1
if __name__ == "__main__":
    raise SystemExit(main())
