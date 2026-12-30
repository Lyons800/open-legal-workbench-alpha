"""Actual proof-image package and copyright inventory, not distribution clearance."""
import hashlib
import json
from pathlib import Path
import subprocess
root = Path("/proof")
lock = json.loads((root / "runtime-lock.json").read_bytes())
fmt = "-f=" + chr(36) + "{Package}\t" + chr(36) + "{Version}\t" + chr(36) + "{Architecture}\n"
raw = subprocess.check_output(["dpkg-query", "-W", fmt], text=True)
items = []
for line in raw.splitlines():
    name, version, architecture = line.split("\t")
    notice = Path("/usr/share/doc") / name / "copyright"
    items.append({"package": name, "version": version, "architecture": architecture, "copyrightSha256": hashlib.sha256(notice.read_bytes()).hexdigest() if notice.is_file() else None})
versions = {item["package"]: item["version"] for item in items}
if any(versions.get(name) != version for name, version in lock["packages"].items()) or any(name in versions for name in lock["bootstrapBuild"]["packages"]):
    raise ValueError("Runtime package closure refused")
result = {"schemaVersion": 1, "scope": "Actual package/notice identities; no full rights clearance", "baseImage": lock["images"]["runtime"], "packages": items, "pythonBinarySha256": hashlib.sha256(Path("/usr/bin/python3").resolve().read_bytes()).hexdigest()}
Path("/opt/pdf-proof-bootstrap/os-inventory.json").write_text(json.dumps(result, indent=2) + "\n")
