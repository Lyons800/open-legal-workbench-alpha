"""Trusted fixed PDF launcher; no legacy protocol or operation is widened."""
import errno
import os
import sys
def main():
    try:
        args=sys.argv[1:]
        if sys.argv[0]!="/bootstrap.py" or len(args)!=1 or len(args[0])!=64 or any(c not in "0123456789abcdef" for c in args[0]) or sys.executable not in ("/usr/bin/python3.12","/usr/bin/python3.13"):
            return 1
        for entry in os.listdir("/proc/self/fd"):
            descriptor=int(entry)
            if descriptor>=3:
                try:
                    os.close(descriptor)
                except OSError as error:
                    if error.errno!=errno.EBADF:
                        raise
        for entry in os.listdir("/proc/self/fd"):
            descriptor=int(entry)
            if descriptor>=3:
                try:
                    os.fstat(descriptor)
                except OSError as error:
                    if error.errno!=errno.EBADF:
                        raise
                else:
                    raise RuntimeError("descriptor")
        os.execv(sys.executable,[sys.executable,"-I","-S","-B","/pdf-parser.py",args[0]])
    except BaseException:
        try:
            os.write(2,b"legal-pdf-bootstrap: unavailable\n")
        except BaseException:
            pass
        return 1
    return 1
if __name__=="__main__":
    raise SystemExit(main())
