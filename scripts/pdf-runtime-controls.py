"""Fixed test-only confined composition; never included in the product parser protocol."""
import io
import json
import os
from pathlib import Path
import runpy
import socket
import sys
import types

OPS = ("constructor","runtime","delay","cpu","memory","stdout","stderr")
def emit(value):
    sys.stdout.write(json.dumps(value,separators=(",",":"))+"\n")
def main():
    if len(sys.argv) != 3 or sys.argv[1] not in OPS:
        return 1
    operation, configuration = sys.argv[1:]
    # This test composition replaces only the launcher entrypoint. The actual product worker
    # remains /pdf-parser.py and its bytes are checked by its own full configuration verifier.
    os.closerange(3,32)
    product = runpy.run_path("/pdf-parser.py",run_name="owned_pdf_product_test")
    module = types.ModuleType("owned_pdf_product_test")
    module.__dict__.update(product)
    sys.modules["__main__"] = module
    product["verify_configuration"](configuration)
    product["verify_runtime"]()
    if operation == "constructor":
        from pypdf._encryption import Encryption
        calls = {"verify":0}
        def forbidden(*args,**kwargs):
            calls["verify"] += 1
            raise product["ConstructorPolicyViolation"]()
        Encryption.verify = forbidden
        try:
            reader = product["bound_reader_type"]()(io.BytesIO(sys.stdin.buffer.read(5242881)),strict=True)
            if reader.is_encrypted:
                raise product["ConstructorPolicyViolation"]()
            emit({"classification":"unencrypted","verificationCalls":calls["verify"]})
        except product["DeclaredEncrypted"]:
            emit({"classification":"declared-encrypted-before-verification","verificationCalls":calls["verify"]})
    elif operation == "runtime":
        checks = {}
        for name, call in (("writeDenied",lambda:Path("/owned-write-control").write_bytes(b"owned")),
                           ("socketDenied",lambda:socket.socket(socket.AF_INET,socket.SOCK_STREAM)),
                           ("forkDenied",os.fork)):
            try:
                result=call()
                if name=="socketDenied":
                    result.close()
                if name=="forkDenied":
                    if result==0:
                        os._exit(3)
                    os.waitpid(result,0)
                checks[name]=False
            except OSError:
                checks[name]=True
        checks["hostHomeAbsent"]=not Path("/home").exists() or not any(Path("/home").iterdir())
        checks["procPolicy"]=Path("/proc/self").exists() if product["verify_configuration"](configuration)["isolationProfile"]=="linux-bubblewrap-v1" else not any(Path("/proc").iterdir())
        emit({"checks":checks})
    elif operation == "delay":
        import time
        time.sleep(60)
    elif operation == "cpu":
        while True:
            pass
    elif operation == "memory":
        try:
            arrays=[]
            while True:
                arrays.append(bytearray(16*1024*1024))
        except MemoryError:
            emit({"resource":"memory-limit"})
    else:
        while True:
            os.write(1 if operation=="stdout" else 2,b"x"*8192)
    return 0
if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception:
        os.write(2,b"Owned PDF runtime control refused.\n")
        raise SystemExit(1)
