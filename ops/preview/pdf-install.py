"""Install the preview-only wheel without importing it or resolving optional dependencies."""
import base64
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import urllib.request
import zipfile


def install(raw, lock, target):
    if len(raw) != lock["bytes"] or hashlib.sha256(raw).hexdigest() != lock["sha256"]:
        raise ValueError("Unexpected PDF wheel")
    metadata = f"pypdf-{lock['version']}.dist-info/"
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        record = metadata + "RECORD"
        rows = list(csv.reader(io.StringIO(archive.read(record).decode())))
        names = archive.namelist()
        if len(set(names)) != len(names) or len(rows) != len(names) or set(names) != {r[0] for r in rows}:
            raise ValueError("Invalid wheel inventory")
        for name, checksum, size in rows:
            if (not name.startswith(("pypdf/", metadata)) or "\\" in name
                    or any(part in ("", ".", "..") for part in name.split("/"))):
                raise ValueError("Invalid wheel path")
            data = archive.read(name)
            digest = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
            if name != record and (size != str(len(data)) or checksum != "sha256=" + digest):
                raise ValueError("Unexpected wheel member")
            path = target / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)

        # Keep the complete unmodified package above, including the original licence.
        # Also collect its embedded notices in one readable file.
        notices = [archive.read(metadata + "licenses/LICENSE").decode()]
        for name in sorted(names):
            if not name.endswith(".py"):
                continue
            source = archive.read(name).decode()
            blocks = re.findall(r"(?m)(?:^[ \t]*#[^\n]*\n)+", source)
            if name == "pypdf/pagerange.py":
                blocks.append(source.split('"""')[1])
            for block in blocks:
                if re.search("copyright|licen[cs]e|redistribution|permission notice", block, re.I):
                    notices.append(f"===== {name} =====\n{block}")
        inventory = "\n".join(notices).encode()
        if hashlib.sha256(inventory).hexdigest() != lock["noticesSha256"]:
            raise ValueError("Unexpected PDF notice inventory")
        (target / "NOTICES.txt").write_bytes(inventory)


if __name__ == "__main__":
    package = json.loads(Path(__file__).with_name("pdf-wheel.json").read_bytes())
    with urllib.request.urlopen(package["url"], timeout=30) as response:
        install(response.read(package["bytes"] + 1), package, Path("/pdf-package"))
