"""Checked owned C bootstrap build; pinned packages/flags and narrow ELF dependencies."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
root = Path("/build")
lock = json.loads((root / "runtime-lock.json").read_bytes())["bootstrapBuild"]
fmt = "-f=" + chr(36) + "{Package}\t" + chr(36) + "{Version}\n"
data = subprocess.check_output(["dpkg-query", "-W", fmt], text=True)
packages = dict(line.split("\t", 1) for line in data.splitlines())
if any(packages.get(name) != version for name, version in lock["packages"].items()):
    raise ValueError("Compiler package drift")
output = root / "output"
output.mkdir()
binary = output / "bootstrap"
source = root / "container-bootstrap.c"
subprocess.run([lock["compiler"], *lock["flags"], str(source), "-o", str(binary)], check=True)
dynamic = subprocess.check_output(["readelf", "-d", str(binary)], text=True)
program = subprocess.check_output(["readelf", "-l", str(binary)], text=True)
needed = sorted(re.findall(r"Shared library: \[(.*?)\]", dynamic))
interpreter = re.search(r"Requesting program interpreter: (.*?)\]", program).group(1)
if needed != sorted(lock["neededLibraries"]) or interpreter != lock["interpreter"]:
    raise ValueError("Bootstrap ELF closure refused")
h = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
record = {"schemaVersion": 1, "sourceSha256": h(source), "binarySha256": h(binary), "buildConfiguration": lock, "neededLibraries": needed, "interpreter": interpreter, "compilerPackages": {name: packages[name] for name in lock["packages"]}}
(output / "build.json").write_text(json.dumps(record, indent=2) + "\n")
