"""Fresh closed staging only. No package install, renderer import, font build or PDF authoring."""
import argparse
import hashlib
import json
from pathlib import Path
import tarfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
def digest(data):
    return hashlib.sha256(data).hexdigest()
def checked(path, expected):
    data = path.read_bytes()
    if len(data) != expected["bytes"] or digest(data) != expected["sha256"]:
        raise ValueError("Locked input refused")
    return data
def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pdfjs-audit", type=Path, required=True)
    parser.add_argument("--font-source", type=Path, required=True)
    args = parser.parse_args()
    target = REPO / ".artifacts/pdf-renderer-proof/public"
    if target.exists() or target.is_symlink():
        raise ValueError("Fresh owned staging target required; no previous payload reuse")
    lock = json.loads((HERE / "asset-lock.json").read_bytes())
    fixture_index = json.loads((HERE / "fixture-index.json").read_bytes())
    font_lock = json.loads((HERE / "font-source-lock.json").read_bytes())
    archive = args.pdfjs_audit / "pdfjs-dist-6.5.438.tgz"
    if digest(archive.read_bytes()) != lock["archiveSha256"]:
        raise ValueError("Candidate archive refused")
    research_inventory = json.loads((HERE / "fixtures/inventory.json").read_bytes())
    research_archive = HERE / "fixtures" / research_inventory["archive"]["path"]
    checked(research_archive, research_inventory["archive"])
    shared = REPO / "experiments/pdf-acceptance-fixtures"
    if digest((shared / "manifest.json").read_bytes()) != fixture_index["acceptanceManifestSha256"]:
        raise ValueError("Acceptance manifest refused")
    inventory = json.loads((shared / "inventory.json").read_bytes())
    capsule = shared / inventory["archive"]["path"]
    if digest(capsule.read_bytes()) != fixture_index["acceptanceArchiveSha256"]:
        raise ValueError("Acceptance archive refused")
    expected = {}
    def store(name, data):
        if name in expected or name.startswith("/") or ".." in name.split("/"):
            raise ValueError("Duplicate/invalid staged path")
        expected[name] = {"path": name, "bytes": len(data), "sha256": digest(data)}
        path = target / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    with tarfile.open(archive) as tar:
        members = tar.getmembers()
        if len(members) != len({m.name for m in members}):
            raise ValueError("Duplicate candidate member")
        members = {m.name: m for m in members}
        for item in lock["files"]:
            name = item["path"]
            member = members[name]
            if not member.isfile() or not name.startswith("package/") or ".." in name.split("/"):
                raise ValueError("Candidate member refused")
            data = tar.extractfile(member).read(item["bytes"] + 1)
            if len(data) != item["bytes"] or digest(data) != item["sha256"]:
                raise ValueError("Candidate bytes refused")
            store("pdfjs/" + name.removeprefix("package/"), data)
    with tarfile.open(capsule) as tar:
        members = tar.getmembers()
        known = {item["path"]: item for item in inventory["members"]}
        if len(members) != len(known) or {m.name for m in members} != set(known):
            raise ValueError("Acceptance member set refused")
        for member in members:
            if not member.isfile():
                raise ValueError("Acceptance non-file refused")
            item = known[member.name]
            data = tar.extractfile(member).read(item["bytes"] + 1)
            if len(data) != item["bytes"] or digest(data) != item["sha256"]:
                raise ValueError("Acceptance member bytes refused")
        for case in fixture_index["cases"]:
            if case["source"] != "acceptance":
                continue
            member = tar.getmember("pdfs/" + case["id"] + ".pdf")
            data = tar.extractfile(member).read(case["bytes"] + 1)
            if len(data) != case["bytes"] or digest(data) != case["sha256"]:
                raise ValueError("Acceptance original refused")
            store("fixtures/" + case["id"] + ".pdf", data)
    with tarfile.open(research_archive) as tar:
        members = tar.getmembers()
        known = {item["path"]: item for item in research_inventory["members"]}
        if len(members) != len(known) or {m.name for m in members} != set(known):
            raise ValueError("Research member set refused")
        original = {}
        for member in members:
            if not member.isfile() or member.name.startswith("/") or ".." in member.name.split("/"):
                raise ValueError("Research non-file/path refused")
            item = known[member.name]
            data = tar.extractfile(member).read(item["bytes"] + 1)
            if len(data) != item["bytes"] or digest(data) != item["sha256"]:
                raise ValueError("Research member bytes refused")
            original[member.name] = data
        if digest(original["fixture-manifest.json"]) != fixture_index["researchManifestSha256"]:
            raise ValueError("Research manifest refused")
        for item in fixture_index["notices"]:
            if original["notices/" + item["path"]] != checked(HERE / "fixture-notices" / item["path"], item):
                raise ValueError("Research notice identity refused")
        for case in fixture_index["cases"]:
            if case["source"] != "research":
                continue
            data = original["fixtures/" + case["id"] + ".pdf"]
            if len(data) != case["bytes"] or digest(data) != case["sha256"]:
                raise ValueError("Research original identity refused")
            store("fixtures/" + case["id"] + ".pdf", data)
    store("fixtures/manifest.json", (HERE / "fixture-index.json").read_bytes())
    for item in fixture_index["notices"]:
        store("fixture-notices/" + item["path"], checked(HERE / "fixture-notices" / item["path"], item))
    for item in font_lock["files"]:
        store("sources/liberation/" + item["path"], checked(args.font_source / item["path"], item))
    notice_names = sorted(name for name in expected if
                          ("LICENSE" in name and name.startswith("pdfjs/")) or name.startswith("fixture-notices/"))
    notices = ("PDF.js candidate proof; component terms are not Apache-only.\n"
               "Unmodified complete Liberation preferred source/build/license archives are in sources/liberation/.\n"
               "No rebuild/signature/general legal-clearance claim.\n")
    for name in notice_names:
        notices += "\n--- " + name + " ---\n\n" + (target / name).read_bytes().decode()
    store("THIRD_PARTY_NOTICES.txt", notices.encode())
    (target / "stage-manifest.json").write_text(json.dumps({
        "schemaVersion": 1, "kind": "closed-pdf-renderer-proof-only",
        "files": [expected[name] for name in sorted(expected)],
    }, indent=2) + "\n")
    print(json.dumps({"status": "staged-not-executed", "files": len(expected),
                      "pdfjsAssets": len(lock["files"]), "fixtures": len(fixture_index["cases"])}))
if __name__ == "__main__":
    main()
