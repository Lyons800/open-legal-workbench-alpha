"""Fixed, confined PDF candidate proof worker. Not a product parser or importable adapter."""
import hashlib
import importlib.util
import io
import inspect
import json
import logging
import os
from pathlib import Path
import re
import shutil
import socket
import sys

ROOT = "/usr/lib/python" + ".".join(map(str, sys.version_info[:2]))
sys.path[:] = [ROOT, ROOT + "/lib-dynload", "/candidate"]
INPUT_BYTES = 5 * 1024 * 1024
TEXT_BYTES = 2 * 1024 * 1024
PAGE_COUNT = 128
PROFILE_ID = "pypdf-7.4.2-strict-plain-structure-v2"
READER_SHA256 = "5eeba7171284b86a805132d86ce7e6605670b86301830052c51ae9d1bdbdede2"
TRIM = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
OPTIONAL = ("pip", "setuptools", "cryptography", "Crypto", "PIL", "fontTools", "arabic_reshaper", "bidi", "brotli")
HELPERS = ("jbig2dec", "pdftotext", "tesseract")
OPS = ("extract", "probe-runtime", "probe-encryption-constructor", "probe-delay", "probe-cpu", "probe-memory", "probe-stdout", "probe-stderr")
def digest(data):
    return hashlib.sha256(data).hexdigest()
def emit(value):
    sys.stdout.buffer.write((json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
def runtime():
    if sys.version_info[:2] not in ((3, 12), (3, 13)):
        raise RuntimeError("runtime")
    absent = {name: importlib.util.find_spec(name) is None for name in OPTIONAL}
    helpers = {name: shutil.which(name) is None for name in HELPERS}
    if not all(absent.values()) or not all(helpers.values()):
        raise RuntimeError("ambient")
    import pypdf
    from pypdf._crypt_providers import crypt_provider
    if digest(Path("/candidate/pypdf/_reader.py").read_bytes()) != READER_SHA256 or tuple(inspect.signature(pypdf.PdfReader._handle_encryption).parameters) != ("self", "password"):
        raise RuntimeError("reader-constructor-identity")
    if pypdf.__version__ != "7.4.2" or tuple(crypt_provider) != ("local_crypt_fallback", "0.0.0"):
        raise RuntimeError("identity")
    for name, module in tuple(sys.modules.items()):
        origin = getattr(module, "__file__", None)
        if name.startswith("pypdf") and (not isinstance(origin, str) or not origin.startswith("/candidate/pypdf/")):
            raise RuntimeError("origin")
        if isinstance(origin, str) and origin != "/worker.py" and not origin.startswith((ROOT + "/", "/candidate/pypdf/")):
            raise RuntimeError("origin")
        if name.split(".")[0] in OPTIONAL:
            raise RuntimeError("ambient")
    return {"python": sys.version.split()[0], "pythonBinarySha256": digest(Path(sys.executable).read_bytes()), "pypdf": pypdf.__version__, "cryptProvider": list(crypt_provider), "optionalAbsent": absent, "helpersAbsent": helpers, "pypdfModules": sorted(n for n in sys.modules if n.startswith("pypdf")), "loadedModuleOrigins": {name: getattr(module, "__file__", None) for name, module in sorted(sys.modules.items()) if isinstance(getattr(module, "__file__", None), str)}}
class DeclaredEncrypted(Exception):
    """The exact pinned constructor positively identified an /Encrypt declaration."""
class ConstructorPolicyViolation(Exception):
    pass
class UnsupportedStructure(Exception):
    def __init__(self, code):
        self.code = code
def bound_reader_type():
    from pypdf import PdfReader
    class BoundReader(PdfReader):
        # Private hook intentionally coupled to exact7.4.2 source hash and constructor controls.
        def _handle_encryption(self, password):
            if password is not None or not self.is_encrypted:
                raise ConstructorPolicyViolation()
            raise DeclaredEncrypted()
    return BoundReader
def structural_policy(reader):
    from pypdf.generic import ArrayObject, DictionaryObject, IndirectObject, NullObject
    def resolve(value):
        return value.get_object() if isinstance(value, IndirectObject) else value
    def mapping(value):
        value = resolve(value)
        if value is None or isinstance(value, NullObject):
            return {}
        if not isinstance(value, DictionaryObject):
            raise UnsupportedStructure("unsupported-structure")
        return value
    def action_is_js(value):
        pending, seen = [value], set()
        while pending:
            value = resolve(pending.pop())
            if id(value) in seen:
                continue
            seen.add(id(value))
            if isinstance(value, ArrayObject):
                pending.extend(value)
            elif isinstance(value, DictionaryObject):
                if value.get("/S") == "/JavaScript" or "/JS" in value:
                    return True
                if "/Next" in value:
                    pending.append(value.get("/Next"))
        return False
    def actions(mapping_value):
        if action_is_js(mapping_value.get("/OpenAction")) or action_is_js(mapping_value.get("/A")):
            raise UnsupportedStructure("unsupported-javascript")
        extra = mapping(mapping_value.get("/AA"))
        if any(action_is_js(value) for value in extra.values()):
            raise UnsupportedStructure("unsupported-javascript")
    catalog = mapping(reader.trailer.get("/Root"))
    if "/AcroForm" in catalog and not isinstance(resolve(catalog.get("/AcroForm")), NullObject):
        raise UnsupportedStructure("unsupported-form-or-xfa")
    names = mapping(catalog.get("/Names"))
    if "/JavaScript" in names:
        raise UnsupportedStructure("unsupported-javascript")
    actions(catalog)
    page_notes = []
    for page in reader.pages:
        actions(page)
        notes = set()
        annotations = resolve(page.get("/Annots"))
        if annotations is None or isinstance(annotations, NullObject):
            annotations = []
        if not isinstance(annotations, (list, ArrayObject)):
            raise UnsupportedStructure("unsupported-structure")
        for reference in annotations:
            annotation = mapping(reference)
            kind = annotation.get("/Subtype")
            if kind == "/Widget":
                raise UnsupportedStructure("unsupported-form-or-xfa")
            if kind == "/Redact":
                raise UnsupportedStructure("unsupported-unapplied-redaction")
            actions(annotation)
            notes.add("ANNOTATION_CONTENT_NOT_IN_TEXT")
            if "/AP" in annotation:
                notes.add("STATIC_ANNOTATION_APPEARANCE_NOT_IN_TEXT")
            if mapping(annotation.get("/A")).get("/S") == "/URI":
                notes.add("EXTERNAL_LINK_NOT_FOLLOWED")
        page_notes.append(notes)
    return page_notes
class WarningCount(logging.Handler):
    def __init__(self):
        super().__init__()
        self.count = 0
    def emit(self, record):
        if record.levelno >= logging.WARNING:
            self.count = min(1000000, self.count + 1)
def controls(operation):
    if operation == "probe-delay":
        import time
        time.sleep(60)
    elif operation == "probe-cpu":
        while True:
            pass
    elif operation == "probe-memory":
        arrays = []
        while True:
            arrays.append(bytearray(16 * 1024 * 1024))
    elif operation in ("probe-stdout", "probe-stderr"):
        descriptor = 1 if operation == "probe-stdout" else 2
        while True:
            os.write(descriptor, b"x" * 8192)
    else:
        checks = {}
        for label, call in (("writeDenied", lambda: Path("/owned-write-probe").write_bytes(b"owned")), ("socketDenied", lambda: socket.socket(socket.AF_INET, socket.SOCK_STREAM)), ("forkDenied", os.fork)):
            try:
                result = call()
                if label == "socketDenied":
                    result.close()
                if label == "forkDenied":
                    if result == 0:
                        os._exit(3)
                    os.waitpid(result, 0)
                checks[label] = False
            except OSError:
                checks[label] = True
        try:
            os.fstat(128)
            checks["inheritedHighFdClosed"] = False
        except OSError:
            checks["inheritedHighFdClosed"] = True
        checks["hostHomeAbsent"] = not Path("/home").exists() or not any(Path("/home").iterdir())
        if not all(checks.values()):
            raise RuntimeError("confinement")
        return checks
def main():
    if len(sys.argv) != 2 or sys.argv[1] not in OPS or sys.argv[0] != "/worker.py":
        return 1
    counter = WarningCount()
    log = logging.getLogger()
    log.handlers[:] = [counter]
    log.setLevel(logging.WARNING)
    try:
        before = runtime()
        operation = sys.argv[1]
        if operation not in ("extract", "probe-encryption-constructor"):
            emit({"schemaVersion": 1, "status": "probe", "checks": controls(operation), "runtime": runtime()})
            return 0
        raw = sys.stdin.buffer.read(INPUT_BYTES + 1)
        if len(raw) > INPUT_BYTES:
            emit({"schemaVersion": 1, "status": "input-limit", "runtime": before})
            return 0
        if not raw:
            emit({"schemaVersion": 1, "status": "invalid-pdf", "runtime": before})
            return 0
        from pypdf.errors import DependencyError
        verification = {"calls": 0}
        if operation == "probe-encryption-constructor":
            from pypdf._encryption import Encryption
            def forbidden_verification(*args, **kwargs):
                verification["calls"] += 1
                raise ConstructorPolicyViolation()
            Encryption.verify = forbidden_verification
        try:
            reader = bound_reader_type()(io.BytesIO(raw), strict=True)
            if reader.is_encrypted:
                raise ConstructorPolicyViolation()
            if operation == "probe-encryption-constructor":
                emit({"schemaVersion": 1, "status": "constructor-probe", "classification": "unencrypted", "verificationCalls": verification["calls"], "profileId": PROFILE_ID, "runtime": runtime()})
                return 0
            if len(reader.pages) > PAGE_COUNT:
                emit({"schemaVersion": 1, "status": "page-limit", "runtime": runtime()})
                return 0
            if len(reader.pages) == 0:
                emit({"schemaVersion": 1, "status": "invalid-pdf", "runtime": runtime()})
                return 0
            page_notes = structural_policy(reader)
            texts, pages, cursor = [], [], 0
            for ordinal, page in enumerate(reader.pages, 1):
                before_warnings = counter.count
                text = page.extract_text(extraction_mode="plain")
                if counter.count > before_warnings:
                    page_notes[ordinal - 1].add("PARSER_WARNING_PRESENT")
                encoded = text.encode("utf-8", errors="strict")
                if re.search(r"[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]", text):
                    emit({"schemaVersion": 1, "status": "unsupported-control", "runtime": runtime()})
                    return 0
                if cursor + len(encoded) > TEXT_BYTES:
                    emit({"schemaVersion": 1, "status": "text-limit", "runtime": runtime()})
                    return 0
                pages.append({"page": ordinal, "startByte": cursor, "endByte": cursor + len(encoded), "textSha256": digest(encoded), "state": "text-present" if text.strip(TRIM) else "no-extractable-text", "warnings": sorted(page_notes[ordinal - 1])})
                texts.append(text)
                cursor += len(encoded) + 1
            text = "\n".join(texts)
            encoded = text.encode("utf-8", errors="strict")
            profile = Path("/proof-profile.json").read_bytes()
            identity = {"profileSha256": digest(profile), "pythonBinarySha256": before["pythonBinarySha256"], "python": before["python"], "workerSha256": digest(Path("/worker.py").read_bytes())}
            emit({"schemaVersion": 1, "status": "extracted", "extractorId": "open-legal-workbench-pypdf-native-text", "extractorVersion": "7.4.2", "profileId": PROFILE_ID, "configurationSha256": digest(json.dumps(identity, sort_keys=True, separators=(",", ":")).encode()), "inputSha256": digest(raw), "text": text, "textSha256": digest(encoded), "pages": pages, "warnings": sorted(set().union(*page_notes, {"PARSER_WARNING_PRESENT"} if counter.count else set())), "runtime": runtime()})
        except DeclaredEncrypted:
            emit({"schemaVersion": 1, "status": "encrypted", "declaredBeforeVerification": True, "verificationCalls": verification["calls"], "profileId": PROFILE_ID, "runtime": runtime()})
        except ConstructorPolicyViolation:
            emit({"schemaVersion": 1, "status": "constructor-policy-violation", "verificationCalls": verification["calls"], "runtime": runtime()})
        except UnsupportedStructure as error:
            emit({"schemaVersion": 1, "status": error.code, "profileId": PROFILE_ID, "runtime": runtime()})
        except DependencyError:
            emit({"schemaVersion": 1, "status": "crypto-or-optional-feature-unavailable", "runtime": runtime()})
        except UnicodeError:
            emit({"schemaVersion": 1, "status": "unsupported-unicode", "runtime": runtime()})
        except MemoryError:
            emit({"schemaVersion": 1, "status": "resource-limit"})
        except Exception:
            emit({"schemaVersion": 1, "status": "invalid-pdf", "runtime": runtime()})
    except MemoryError:
        emit({"schemaVersion": 1, "status": "resource-limit"})
    except BaseException:
        os.write(2, b"pdf-proof-worker: refused\n")
        return 1
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
