"""Offline package/fixture verification and explicit proof bundle assembly. No candidate import."""
import argparse
import base64
import csv
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
def digest(data):
    return hashlib.sha256(data).hexdigest()
def safe(name):
    path = PurePosixPath(name)
    return bool(name) and not path.is_absolute() and all(part not in ("", ".", "..") for part in name.split("/")) and "\\" not in name
def notice_bytes(archive):
    names = archive.namelist()
    metadata = "pypdf-7.4.2.dist-info/"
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
    return inventory
def inventory(root):
    return [{"path": str(path.relative_to(root)), "bytes": path.stat().st_size, "sha256": digest(path.read_bytes())} for path in sorted(root.rglob("*")) if path.is_file() and path.relative_to(root).as_posix() != "proof-manifest.json"]
def unpack_inventory(source, target):
    inventory_data = json.loads((source / "inventory.json").read_bytes())
    archive_path = source / inventory_data["archive"]["path"]
    archive_bytes = archive_path.read_bytes()
    if len(archive_bytes) != inventory_data["archive"]["bytes"] or digest(archive_bytes) != inventory_data["archive"]["sha256"]:
        raise ValueError("Fixture archive refused")
    records = inventory_data["members"]
    expected = {item["path"]: item for item in records}
    if len(records) != len(expected) or sum(item["bytes"] for item in records) > 32 * 1024 * 1024:
        raise ValueError("Fixture inventory refused")
    with tarfile.open(archive_path, "r:gz") as archive:
        members = archive.getmembers()
        if len(members) != len(expected) or {member.name for member in members} != set(expected):
            raise ValueError("Fixture membership refused")
        for member in members:
            item = expected[member.name]
            if not member.isfile() or not safe(member.name) or member.size != item["bytes"]:
                raise ValueError("Fixture member refused")
            with archive.extractfile(member) as stream:
                data = stream.read(item["bytes"] + 1)
            if len(data) != item["bytes"] or digest(data) != item["sha256"]:
                raise ValueError("Fixture bytes refused")
            destination = target / member.name
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(data)
    return inventory_data
def prepare(wheel, output):
    lock = json.loads((HERE / "candidate-lock.json").read_bytes())
    profile = json.loads((HERE / "candidate-profile.json").read_bytes())
    expected = lock["wheel"]["sha256"]
    if digest(wheel.read_bytes()) != expected:
        raise ValueError("Wheel identity refused")
    allowed_root = (ROOT / ".artifacts/pdf-parser-adoption").resolve()
    output = output.resolve()
    if not output.is_relative_to(allowed_root) or output == allowed_root or output.exists():
        raise ValueError("Fresh owned output required")
    with zipfile.ZipFile(wheel) as archive:
        names = archive.namelist()
        rows = list(csv.reader(io.StringIO(archive.read("pypdf-7.4.2.dist-info/RECORD").decode())))
        if len(names) != len(set(names)) or set(names) != {row[0] for row in rows}:
            raise ValueError("Record membership refused")
        for name in names:
            if not safe(name) or not name.startswith(("pypdf/", "pypdf-7.4.2.dist-info/")) or name.endswith((".so", ".pyd", ".dll", ".dylib")):
                raise ValueError("Package member refused")
            info = archive.getinfo(name)
            if info.file_size > 2 * 1024 * 1024 or (info.external_attr >> 16) & 0o170000 == 0o120000:
                raise ValueError("Package member refused")
        for name, value, size in rows:
            if value:
                algorithm, expected_hash = value.split("=", 1)
                data = archive.read(name)
                if algorithm != "sha256" or base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode() != expected_hash or len(data) != int(size):
                    raise ValueError("Record hash refused")
        notices = notice_bytes(archive)
        if digest(notices) != lock["noticeInventory"]["sha256"]:
            raise ValueError("Embedded notices refused")
        # No wheel code is imported or run by assembly.
        output.mkdir(parents=True)
        for name in names:
            target = output / "candidate" / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(archive.read(name))
    fixtures = unpack_inventory(HERE / "fixtures", output / "corpus")
    shared_root = ROOT / "experiments/pdf-acceptance-fixtures"
    shared = unpack_inventory(shared_root, output / "shared-corpus")
    for name in ("worker.py", "native-bootstrap.py", "container-bootstrap.c", "run.py", "candidate-profile.json", "candidate-lock.json"):
        shutil.copyfile(HERE / name, output / name)
    (output / "notices").mkdir()
    (output / "notices/PYPDF_COMPLETE_EMBEDDED_NOTICES.txt").write_bytes(notices)
    filter_source = ROOT / profile["isolation"]["seccompSource"]
    if digest(filter_source.read_bytes()) != profile["isolation"]["seccompSourceSha256"]:
        raise ValueError("Seccomp source drift refused")
    js = "const m=await import(process.argv[1]);process.stdout.write(m.parserSeccompFilter());"
    result = subprocess.run(["node", "--input-type=module", "-e", js, filter_source.as_uri()], check=True, capture_output=True)
    (output / "parser-seccomp.bpf").write_bytes(result.stdout)
    runtime_lock = ROOT / "ops/self-host/container/runtime-lock.json"
    shutil.copyfile(runtime_lock, output / "runtime-lock.json")
    security = output / "security"
    shutil.copytree(ROOT / "ops/self-host/container/security", security)
    proof_paths = sorted([path for path in HERE.rglob("*") if path.is_file() and "__pycache__" not in path.parts] + [path for path in shared_root.rglob("*") if path.is_file()] + [ROOT / ".github/workflows/pdf-parser-adoption-proof.yml"])
    proof_source = [{"path": path.relative_to(ROOT).as_posix(), "bytes": path.stat().st_size, "sha256": digest(path.read_bytes())} for path in proof_paths]
    clean = not subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=all"], cwd=ROOT).strip()
    manifest = {"schemaVersion": 1, "kind": "pdf-candidate-proof-only", "sourceBaseCommit": subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip(), "sourceWorktreeClean": clean, "sourceScope": "clean committed proof" if clean else "precommit proof: base commit does not contain these uncommitted files", "proofSourceSha256": digest(json.dumps(proof_source, separators=(",", ":")).encode()), "proofSourceFiles": proof_source, "wheelSha256": expected, "fixtureArchiveSha256": fixtures["archive"]["sha256"], "sharedFixtureArchiveSha256": shared["archive"]["sha256"], "filterSha256": digest(result.stdout), "files": inventory(output)}
    (output / "proof-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    for path in output.rglob("*"):
        path.chmod(0o555 if path.is_dir() else 0o444)
    output.chmod(0o555)
    print(json.dumps({"status": "assembled", "bundle": str(output), "manifestSha256": digest((output / "proof-manifest.json").read_bytes()), "candidateImported": False, "candidateExecuted": False}))
if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--wheel", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    prepare(args.wheel, args.output)
