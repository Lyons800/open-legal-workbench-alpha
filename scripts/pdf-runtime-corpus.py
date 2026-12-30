"""Unpack exact owned synthetic fixtures only; no PDF execution or regeneration."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile

REPO = Path(__file__).resolve().parent.parent
ARCHIVES = (
    ("original", "experiments/pdf-parser-adoption/fixtures", "owned-pdf-fixtures.tar.gz",
     "cb2fab3dc8d19dfd00e484095ef5e363e20c5b923c04d79120ad1b54787a6e2a", 149863),
    ("shared", "experiments/pdf-acceptance-fixtures", "owned-acceptance-cases-v1.tar.gz",
     "53a8f7dd640696d7d61b74855cbb141d7fca13c37ba3ff27c33871770e118296", 190524),
)
def main():
    if len(sys.argv) != 2:
        raise ValueError("arguments")
    output = Path(sys.argv[1])
    if not output.is_absolute() or output.resolve() != output or not output.is_dir() or any(output.iterdir()):
        raise ValueError("output")
    for group, directory, filename, digest, size in ARCHIVES:
        base = REPO / directory
        raw = (base / filename).read_bytes()
        if len(raw) != size or hashlib.sha256(raw).hexdigest() != digest:
            raise ValueError("archive")
        inventory = json.loads((base / "inventory.json").read_bytes())
        expected = {item["path"]: item for item in inventory["members"]}
        with tarfile.open(fileobj=io.BytesIO(raw),mode="r:gz") as archive:
            members = archive.getmembers()
            if len(members) != len(expected) or len({m.name for m in members}) != len(expected):
                raise ValueError("inventory")
            for member in members:
                item = expected.get(member.name)
                if not member.isfile() or item is None or member.size != item["bytes"]:
                    raise ValueError("member")
                data = archive.extractfile(member).read()
                if hashlib.sha256(data).hexdigest() != item["sha256"]:
                    raise ValueError("hash")
                prefix = "fixtures/" if group == "original" else "pdfs/"
                if member.name.startswith(prefix) and member.name.endswith(".pdf"):
                    stem = member.name[len(prefix):-4]
                    if not stem or not all(c.isalnum() or c in "_-" for c in stem):
                        raise ValueError("name")
                    destination = output / (group + "--" + stem + ".pdf")
                    with destination.open("xb") as target:
                        target.write(data)
    print(json.dumps({"status":"verified-owned-fixtures","files":len(list(output.iterdir()))}))
if __name__ == "__main__":
    try:
        main()
    except Exception:
        print("Owned PDF corpus verification refused.",file=sys.stderr)
        sys.exit(1)
