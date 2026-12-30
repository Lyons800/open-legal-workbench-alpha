"""Fixed product PDF text extraction; raw pages only, no application identity or persistence."""
import hashlib
import importlib.util
import inspect
import io
import json
import logging
import os
from pathlib import Path
import re
import resource
import shutil
import stat
import sys
import sysconfig

ROOT = "/usr/lib/python" + ".".join(map(str, sys.version_info[:2]))
sys.path[:] = [ROOT, ROOT + "/lib-dynload", "/pdf-package"]
INPUT_BYTES = 5 * 1024 * 1024
TEXT_BYTES = 2 * 1024 * 1024
PAGE_COUNT = 128
PROFILE_ID = "pypdf-7.4.2-strict-plain-structure-v2"
EXTRACTOR_ID = "open-legal-workbench-pypdf-native-text"
REPRESENTATION = "pdf-exact-page-text-lf-v1"
READER_SHA256 = "5eeba7171284b86a805132d86ce7e6605670b86301830052c51ae9d1bdbdede2"
TRIM = '\t\n\x0b\x0c\r \xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
OPTIONAL = ("pip","setuptools","cryptography","Crypto","PIL","fontTools","arabic_reshaper","bidi","brotli")
HELPERS = ("jbig2dec","pdftotext","tesseract")
NATIVE = {
 "native/libc.so.6":"/lib/x86_64-linux-gnu/libc.so.6",
 "native/libm.so.6":"/lib/x86_64-linux-gnu/libm.so.6",
 "native/libz.so.1":"/lib/x86_64-linux-gnu/libz.so.1",
 "native/libexpat.so.1":"/lib/x86_64-linux-gnu/libexpat.so.1",
 "native/ld-linux-x86-64.so.2":"/lib64/ld-linux-x86-64.so.2",
}
class RuntimeIdentityViolation(Exception):
    pass
def digest(data):
    return hashlib.sha256(data).hexdigest()
def emit(value):
    sys.stdout.buffer.write((json.dumps(value,ensure_ascii=False,separators=(",",":"))+"\n").encode("utf-8"))
def refuse(code):
    emit({"error":code})
    return 0
def target(item, configuration):
    path, role = item["path"], item["role"]
    if role == "package" and path.startswith("package/"):
        return "/pdf-package/" + path[len("package/"):]
    if role == "python-stdlib" and path.startswith("python/stdlib/"):
        relative = path[len("python/stdlib/"):]
        if re.match(r"^config-3\.(?:12|13)-x86_64-linux-gnu(?:/|$)", relative):
            raise RuntimeIdentityViolation("build-configuration")
        return ROOT + "/" + relative
    if role == "python-executable":
        return sys.executable
    if role == "native-library":
        return NATIVE[path]
    if role == "worker":
        return "/pdf-parser.py"
    if role == "bootstrap":
        return "/bootstrap.py" if configuration["isolationProfile"] == "linux-bubblewrap-v1" else "/bootstrap"
    if role == "profile":
        return "/pdf-profile.json"
    if role == "seccomp":
        return "/pdf-seccomp.bpf"
    if role == "notice" and path.startswith("notices/"):
        return "/pdf-notices/" + path[len("notices/"):]
    raise RuntimeIdentityViolation("closure")
def verify_configuration(expected):
    raw = Path("/runtime-configuration.json").read_bytes()
    if len(raw) > 2 * 1024 * 1024 or digest(raw) != expected:
        raise RuntimeIdentityViolation("configuration")
    value = json.loads(raw)
    if value["profileId"] != PROFILE_ID or value["extractorId"] != EXTRACTOR_ID or value["extractorVersion"] != "7.4.2" or value["representationProfile"] != REPRESENTATION:
        raise RuntimeIdentityViolation("profile")
    if sys.version_info[:2] not in ((3,12),(3,13)) or value["python"] != {"implementation":"cpython","version":sys.version.split()[0],"abi":sysconfig.get_config_var("SOABI")}:
        raise RuntimeIdentityViolation("python")
    for which, expected_limit in [
      (resource.RLIMIT_CPU,(3,3)),(resource.RLIMIT_AS,(268435456,268435456)),
      (resource.RLIMIT_CORE,(0,0)),(resource.RLIMIT_FSIZE,(0,0)),(resource.RLIMIT_NOFILE,(32,32))]:
        if resource.getrlimit(which) != expected_limit:
            raise RuntimeIdentityViolation("limits")
    paths = set()
    for item in value["closure"]:
        mounted = Path(target(item,value))
        if mounted.is_symlink() or not mounted.is_file() or mounted.stat().st_size != item["bytes"] or stat.S_IMODE(mounted.stat().st_mode) != item["mode"] or digest(mounted.read_bytes()) != item["sha256"]:
            raise RuntimeIdentityViolation("closure")
        paths.add(str(mounted))
    allowed_directories={str(parent) for mounted in paths for parent in Path(mounted).parents}
    for directory in (Path("/pdf-package"),Path(ROOT)):
        for path in directory.rglob("*"):
            if path.is_symlink() or (path.is_file() and str(path) not in paths) or (path.is_dir() and str(path) not in allowed_directories) or (not path.is_file() and not path.is_dir()):
                raise RuntimeIdentityViolation("extra")
    profile = json.loads(Path("/pdf-profile.json").read_bytes())
    if profile["stdlibCopyPolicy"] != "cpython-runtime-without-site-hooks-bytecode-or-build-config-contained-file-aliases-v2" or profile["profileId"] != PROFILE_ID or profile["policy"] != value["policy"] or tuple(profile["optionalAbsent"]) != OPTIONAL or tuple(profile["helpersAbsent"]) != HELPERS or profile["readerSha256"] != READER_SHA256:
        raise RuntimeIdentityViolation("profile")
    return value
def verify_runtime():
    if any(importlib.util.find_spec(name) is not None for name in ("sitecustomize","usercustomize")):
        raise RuntimeIdentityViolation("ambient")
    if not all(importlib.util.find_spec(name) is None for name in OPTIONAL) or not all(shutil.which(name) is None for name in HELPERS):
        raise RuntimeIdentityViolation("ambient")
    import pypdf
    from pypdf._crypt_providers import crypt_provider
    if pypdf.__version__ != "7.4.2" or tuple(crypt_provider) != ("local_crypt_fallback","0.0.0") or digest(Path("/pdf-package/pypdf/_reader.py").read_bytes()) != READER_SHA256 or tuple(inspect.signature(pypdf.PdfReader._handle_encryption).parameters) != ("self","password"):
        raise RuntimeIdentityViolation("identity")
    for name,module in tuple(sys.modules.items()):
        origin = getattr(module,"__file__",None)
        if name.startswith("pypdf") and (not isinstance(origin,str) or not origin.startswith("/pdf-package/pypdf/")):
            raise RuntimeIdentityViolation("origin")
        if isinstance(origin,str) and origin != "/pdf-parser.py" and not origin.startswith((ROOT+"/","/pdf-package/pypdf/")):
            raise RuntimeIdentityViolation("origin")
        if name.split(".")[0] in OPTIONAL:
            raise RuntimeIdentityViolation("ambient")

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


def main():
    if sys.argv[0] != "/pdf-parser.py" or len(sys.argv) != 2 or not re.fullmatch("[a-f0-9]{64}",sys.argv[1]):
        return 1
    counter = WarningCount()
    logging.getLogger().handlers[:] = [counter]
    logging.getLogger().setLevel(logging.WARNING)
    try:
        verify_configuration(sys.argv[1])
        verify_runtime()
        raw = sys.stdin.buffer.read(INPUT_BYTES+1)
        if len(raw)>INPUT_BYTES:
            return refuse("PDF_INPUT_TOO_LARGE")
        if not raw:
            return refuse("PDF_INVALID_DOCUMENT")
        from pypdf.errors import DependencyError
        try:
            reader = bound_reader_type()(io.BytesIO(raw),strict=True)
            if reader.is_encrypted:
                raise ConstructorPolicyViolation()
            if len(reader.pages)>PAGE_COUNT:
                return refuse("PDF_PAGE_LIMIT")
            if not reader.pages:
                return refuse("PDF_INVALID_DOCUMENT")
            page_notes=structural_policy(reader)
            texts,pages,cursor=[],[],0
            for ordinal,page in enumerate(reader.pages,1):
                before=counter.count
                text=page.extract_text(extraction_mode="plain")
                if counter.count>before:
                    page_notes[ordinal-1].add("PARSER_WARNING_PRESENT")
                encoded=text.encode("utf-8",errors="strict")
                if re.search(r"[\u0000-\u0008\u000b\u000e-\u001f\u007f-\u009f]",text):
                    return refuse("PDF_UNSUPPORTED_CONTROL")
                if cursor+len(encoded)>TEXT_BYTES:
                    return refuse("PDF_TEXT_LIMIT")
                pages.append({"page":ordinal,"startByte":cursor,"endByte":cursor+len(encoded),"textSha256":digest(encoded),"state":"text-present" if text.strip(TRIM) else "no-extractable-text","warnings":sorted(page_notes[ordinal-1])})
                texts.append(text)
                cursor+=len(encoded)+1
            text="\n".join(texts)
            verify_runtime()
            emit({"kind":"pdf","profileId":PROFILE_ID,"representationProfile":REPRESENTATION,"extractorId":EXTRACTOR_ID,"extractorVersion":"7.4.2","configurationSha256":sys.argv[1],"inputSha256":digest(raw),"normalizedText":text,"textSha256":digest(text.encode("utf-8")),"pages":pages,"warnings":sorted(set().union(*page_notes,{"PARSER_WARNING_PRESENT"} if counter.count else set()))})
        except DeclaredEncrypted:
            return refuse("PDF_ENCRYPTED")
        except ConstructorPolicyViolation:
            return refuse("PDF_PARSER_UNAVAILABLE")
        except UnsupportedStructure as error:
            return refuse({"unsupported-form-or-xfa":"PDF_UNSUPPORTED_FORM_OR_XFA","unsupported-unapplied-redaction":"PDF_UNAPPLIED_REDACTION","unsupported-javascript":"PDF_JAVASCRIPT_NOT_SUPPORTED","unsupported-structure":"PDF_UNSUPPORTED_STRUCTURE"}[error.code])
        except DependencyError:
            return refuse("PDF_OPTIONAL_FEATURE_UNAVAILABLE")
        except UnicodeError:
            return refuse("PDF_UNSUPPORTED_UNICODE")
        except MemoryError:
            return refuse("PDF_RESOURCE_LIMIT")
        except RuntimeIdentityViolation:
            raise
        except Exception:
            return refuse("PDF_INVALID_DOCUMENT")
    except MemoryError:
        return refuse("PDF_RESOURCE_LIMIT")
    except BaseException:
        try:
            os.write(2,b"legal-pdf-parser: unavailable\n")
        except BaseException:
            pass
        return 1
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
