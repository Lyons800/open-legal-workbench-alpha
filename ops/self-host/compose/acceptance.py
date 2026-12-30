"""Private offline evidence collection; never Docker, network or secret/key access.

The owner controls this unsigned filesystem history. Observations are not authenticated
administrator actions, independent certification, production approval or legal acceptance.
"""

import argparse
import datetime
import fcntl
import os
import re
from pathlib import Path
import secrets
import sys
import uuid

sys.dont_write_bytecode = True
from admin import (SafeArgumentParser, canonical, exclusive_write, parse_json, private_directory,
                   read_leaf, require, sha, sync_directory, trusted_ancestors, verify_backup)
from acceptance_protocol import (INPUTS, STAGES, digest, keys, relative_path, summarize, template,
                                 text, uuid_value, validate_packet, validate_plan, validate_sheet)
from package import verify_package

MAX_RECORDS = 1000
MAX_EVIDENCE = 4 * 1024 * 1024
MAX_TOTAL_EVIDENCE = 16 * 1024 * 1024
IMPLEMENTATION_FILES = ("acceptance.py", "acceptance_protocol.py", "admin.py", "package.py", "custody.py", "custody-tools.json", "host-tools.json")


def implementation_sha():
    root = Path(__file__).parent
    # The shipped file closure binds this trusted implementation, not executable inputs.
    return sha(canonical([{ "path": name, "sha256": sha((root / name).read_bytes())} for name in IMPLEMENTATION_FILES]))


def json_file(path, limit=4 * 1024 * 1024):
    return parse_json(read_leaf(Path(path), limit=limit))


def child(root, relative):
    relative_path(relative)
    path = root / relative
    require(path != root and path.is_relative_to(root))
    trusted_ancestors(path)
    return path


def package_binding(root, expected):
    private_directory(root)
    release = verify_package(root)
    implementation = {item["path"]: item["sha256"] for item in release["files"]}
    for name in IMPLEMENTATION_FILES:
        require(implementation.get(name) == sha((Path(__file__).parent / name).read_bytes()))
    measured = sha((root / "release-manifest.json").read_bytes())
    require(measured == digest(expected))
    return {"manifestSha256": measured, "sourceCommit": release["sourceCommit"], "packageSourceCommit": release["packageSourceCommit"],
            "imageId": release["imageId"], "imageArchiveSha256": release["imageArchive"]["sha256"], "imageArchiveBytes": release["imageArchive"]["bytes"],
            "postgresImage": release["postgresImage"], "schemaVersionExpected": release["schemaVersionExpected"], "migrationManifestSha256": sha(canonical(release["migrationManifest"]))}


def prepare(package, plan_path, output):
    plan = validate_plan(json_file(plan_path, 65536))
    binding = package_binding(Path(package), plan["expectedPackageSha256"])
    packet = {"schemaVersion": 1, "kind": "administrator-acceptance-v1", "acceptanceId": str(uuid.uuid4()), "challenge": secrets.token_hex(32),
              "preparedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "implementationSha256": implementation_sha(), "package": binding, "plan": plan}
    validate_packet(packet, implementation_sha())
    root = private_directory(output, create=True)
    for name in ("sheets", "evidence", "records"):
        private_directory(root / name, create=True)
    exclusive_write(root / "packet.json", canonical(packet))
    exclusive_write(root / "packet.sha256", (sha(canonical(packet)) + "\n").encode())
    exclusive_write(root / "lock", b"lock\n")
    for stage in STAGES:
        exclusive_write(root / "sheets" / (stage + ".json"), canonical(template(packet, stage)))
    return summarize(packet, [])


def load_packet(root):
    raw = read_leaf(root / "packet.json", limit=131072)
    require(read_leaf(root / "packet.sha256", limit=65) == (sha(raw) + "\n").encode())
    return validate_packet(parse_json(raw), implementation_sha())


def install_binding(path, packet, *, phase="running"):
    raw = read_leaf(Path(path), limit=4 * 1024 * 1024)
    state = parse_json(raw)
    required = {"schemaVersion", "revision", "phase", "pending", "package", "packageSha256", "sourceCommit", "config", "resources", "receipts"}
    require(type(state) is dict and required <= set(state) <= required | {"postgresImageId", "identityOperation", "previousRelease", "restoredFrom"})
    require(type(state["schemaVersion"]) is int and state["schemaVersion"] == 1 and state["phase"] == phase and state["pending"] is None)
    require(type(state["revision"]) is int and state["revision"] >= 0)
    require(state["packageSha256"] == packet["package"]["manifestSha256"] and state["sourceCommit"] == packet["package"]["sourceCommit"])
    keys(state["config"], ("schemaVersion", "publicOrigin", "oidcIssuer", "oidcClientId", "apiPort", "installationId", "oidcCa"))
    uuid_value(state["config"]["installationId"])
    require(type(state["config"]["oidcCa"]) is bool)
    require({key: state["config"][key] for key in packet["plan"]["configuration"]} == packet["plan"]["configuration"])
    keys(state["resources"], ("projectName", "dataNetworkName", "edgeNetworkName", "postgresVolumeName"))
    for value in state["resources"].values():
        require(type(value) is str and 1 <= len(value) <= 128 and all(char.isascii() and (char.isalnum() or char in "_-") for char in value))
    require(type(state["receipts"]) is dict)
    resources = {}
    for name, kind in (("data", "network"), ("edge", "network"), ("volume", "volume")):
        receipt = state["receipts"].get(name)
        keys(receipt, ("kind", "identifier", "snapshot"))
        require(receipt["kind"] == kind and type(receipt["snapshot"]) is dict)
        text(receipt["identifier"], 128)
        resources[name] = {"kind": kind, "identifier": receipt["identifier"], "snapshotSha256": sha(canonical(receipt["snapshot"]))}
    return {"stateRawSha256": sha(raw), "stateCanonicalSha256": sha(canonical(state)), "installationId": state["config"]["installationId"],
            "packageSha256": state["packageSha256"], "configurationSha256": sha(canonical(state["config"])), "oidcCa": state["config"]["oidcCa"], "phase": phase,
            "resources": resources, "restoredFrom": state.get("restoredFrom")}


def backup_binding(path, packet):
    descriptor, archive = verify_backup(Path(path))
    keys(descriptor, ("schemaVersion", "kind", "installationId", "packageSha256", "sourceCommit", "imageId", "postgresImage", "postgresVersion", "migrationManifest", "archiveSha256", "archiveBytes", "quiesced", "exactApplicationRole", "fingerprint"))
    require(type(descriptor["schemaVersion"]) is int and descriptor["schemaVersion"] == 1)
    text(descriptor["postgresVersion"], 256)
    require(re.fullmatch(r"pg_dump \(PostgreSQL\) 17\.11(?: [ -~]+)?", descriptor["postgresVersion"]))
    uuid_value(descriptor["installationId"])
    require(descriptor["packageSha256"] == packet["package"]["manifestSha256"] and descriptor["sourceCommit"] == packet["package"]["sourceCommit"])
    require(descriptor["imageId"] == packet["package"]["imageId"] and descriptor["postgresImage"] == packet["package"]["postgresImage"])
    require(sha(canonical(descriptor["migrationManifest"])) == packet["package"]["migrationManifestSha256"])
    keys(descriptor["fingerprint"], ("rowsSha256", "privilegesSha256", "tableCount"))
    digest(descriptor["fingerprint"]["rowsSha256"])
    digest(descriptor["fingerprint"]["privilegesSha256"])
    require(type(descriptor["fingerprint"]["tableCount"]) is int and 0 < descriptor["fingerprint"]["tableCount"] <= 128)
    require(type(descriptor["archiveBytes"]) is int and descriptor["archiveBytes"] == len(archive))
    raw = read_leaf(Path(path) / "backup.json")
    require(parse_json(raw) == descriptor)
    return {"metadataRawSha256": sha(raw), "metadataCanonicalSha256": sha(canonical(descriptor)), "archiveSha256": sha(archive), "archiveBytes": len(archive),
            "installationId": descriptor["installationId"], "packageSha256": descriptor["packageSha256"], "fingerprint": descriptor["fingerprint"]}


def sealed_binding(path, expected):
    # Fixed trusted shipped adapter; never import an implementation from a supplied package.
    from custody import verify_sealed
    receipt = verify_sealed(Path(path), digest(expected))
    raw = read_leaf(Path(path) / "custody.json", limit=65536)
    require(parse_json(raw) == receipt)
    return {"receiptRawSha256": sha(raw), "receiptCanonicalSha256": sha(canonical(receipt)), "ciphertextSha256": receipt["ciphertextSha256"], "ciphertextBytes": receipt["ciphertextBytes"]}


def same_installation(left, right):
    require(all(left[field] == right[field] for field in ("installationId", "packageSha256", "configurationSha256", "resources")))


def first_binding(records, stage):
    matches = [record["binding"] for record in records if record["sheet"]["stage"] == stage and record["sheet"]["disposition"] == "observed-no-issue"]
    require(matches)
    return matches[0]


def collect_binding(sheet, packet, records):
    stage, inputs = sheet["stage"], sheet["inputs"]
    if sheet["disposition"] == "needs-attention":
        return {"mechanicalVerification": "not-established"}
    if stage in ("preparation", "independent-review"):
        return {}
    if stage in ("fresh-install", "firm-identity-tls", "continuity"):
        binding = install_binding(inputs["installationState"], packet)
        if stage != "fresh-install":
            same_installation(binding, first_binding(records, "fresh-install"))
        return binding
    if stage == "encrypted-custody":
        backup = backup_binding(inputs["backup"], packet)
        require(backup["installationId"] == first_binding(records, "fresh-install")["installationId"])
        return {"backup": backup, "sealed": sealed_binding(inputs["sealed"], sheet["expectedCiphertextSha256"])}
    require(stage == "recovery")
    previous = first_binding(records, "encrypted-custody")
    recovered = backup_binding(inputs["recoveredBackup"], packet)
    require(recovered == previous["backup"])
    sealed = sealed_binding(inputs["sealed"], sheet["expectedCiphertextSha256"])
    require(sealed == previous["sealed"])
    stopped = install_binding(inputs["restoredStoppedState"], packet, phase="stopped")
    running = install_binding(inputs["restoredRunningState"], packet)
    same_installation(stopped, running)
    source = first_binding(records, "fresh-install")
    require(stopped["installationId"] != source["installationId"])
    require(all(stopped["resources"][name]["identifier"] != source["resources"][name]["identifier"] for name in ("data", "edge", "volume")))
    require(stopped["restoredFrom"] == recovered["metadataCanonicalSha256"] and running["restoredFrom"] == stopped["restoredFrom"])
    return {"recoveredBackup": recovered, "sealed": sealed, "restoredStopped": stopped, "restoredRunning": running}


def validate_retained_binding(binding, stage, packet, records, *, observation_only=False):
    if observation_only:
        keys(binding, ("mechanicalVerification",))
        require(binding["mechanicalVerification"] == "not-established")
        return

    def installed(value, phase):
        keys(value, ("stateRawSha256", "stateCanonicalSha256", "installationId", "packageSha256", "configurationSha256", "oidcCa", "phase", "resources", "restoredFrom"))
        for field in ("stateRawSha256", "stateCanonicalSha256", "packageSha256", "configurationSha256"):
            digest(value[field])
        uuid_value(value["installationId"])
        require(value["packageSha256"] == packet["package"]["manifestSha256"] and value["phase"] == phase and type(value["oidcCa"]) is bool)
        require(value["configurationSha256"] == sha(canonical({**packet["plan"]["configuration"], "installationId": value["installationId"], "oidcCa": value["oidcCa"]})))
        require(value["restoredFrom"] is None or digest(value["restoredFrom"]))
        keys(value["resources"], ("data", "edge", "volume"))
        for name in ("data", "edge", "volume"):
            resource = value["resources"][name]
            keys(resource, ("kind", "identifier", "snapshotSha256"))
            require(resource["kind"] == ("volume" if name == "volume" else "network"))
            text(resource["identifier"], 128)
            digest(resource["snapshotSha256"])

    def backup(value):
        keys(value, ("metadataRawSha256", "metadataCanonicalSha256", "archiveSha256", "archiveBytes", "installationId", "packageSha256", "fingerprint"))
        for field in ("metadataRawSha256", "metadataCanonicalSha256", "archiveSha256", "packageSha256"):
            digest(value[field])
        uuid_value(value["installationId"])
        require(value["packageSha256"] == packet["package"]["manifestSha256"] and type(value["archiveBytes"]) is int and 5 < value["archiveBytes"] <= 256 * 1024 * 1024)
        keys(value["fingerprint"], ("rowsSha256", "privilegesSha256", "tableCount"))
        digest(value["fingerprint"]["rowsSha256"])
        digest(value["fingerprint"]["privilegesSha256"])
        require(type(value["fingerprint"]["tableCount"]) is int and 0 < value["fingerprint"]["tableCount"] <= 128)

    def sealed(value):
        keys(value, ("receiptRawSha256", "receiptCanonicalSha256", "ciphertextSha256", "ciphertextBytes"))
        for field in ("receiptRawSha256", "receiptCanonicalSha256", "ciphertextSha256"):
            digest(value[field])
        require(type(value["ciphertextBytes"]) is int and 0 < value["ciphertextBytes"] <= 300 * 1024 * 1024)

    if stage in ("preparation", "independent-review"):
        keys(binding, ())
    elif stage in ("fresh-install", "firm-identity-tls", "continuity"):
        installed(binding, "running")
        if stage != "fresh-install":
            same_installation(binding, first_binding(records, "fresh-install"))
    elif stage == "encrypted-custody":
        keys(binding, ("backup", "sealed"))
        backup(binding["backup"])
        sealed(binding["sealed"])
        require(binding["backup"]["installationId"] == first_binding(records, "fresh-install")["installationId"])
    else:
        require(stage == "recovery")
        keys(binding, ("recoveredBackup", "sealed", "restoredStopped", "restoredRunning"))
        backup(binding["recoveredBackup"])
        sealed(binding["sealed"])
        previous = first_binding(records, "encrypted-custody")
        require(binding["recoveredBackup"] == previous["backup"] and binding["sealed"] == previous["sealed"])
        installed(binding["restoredStopped"], "stopped")
        installed(binding["restoredRunning"], "running")
        same_installation(binding["restoredStopped"], binding["restoredRunning"])
        source = first_binding(records, "fresh-install")
        require(binding["restoredStopped"]["installationId"] != source["installationId"])
        require(all(binding["restoredStopped"]["resources"][name]["identifier"] != source["resources"][name]["identifier"] for name in ("data", "edge", "volume")))
        require(binding["restoredStopped"]["restoredFrom"] == binding["recoveredBackup"]["metadataCanonicalSha256"] == binding["restoredRunning"]["restoredFrom"])


def preceding_stages(sheet, records, packet):
    summary = summarize(packet, records)
    index = list(STAGES).index(sheet["stage"])
    require(all(summary["gates"][stage] == "observed-self-attested" for stage in list(STAGES)[:index]))
    # One positive version per stage: later conflicting state needs a new exact-bound packet.
    if sheet["disposition"] == "observed-no-issue":
        require(summary["gates"][sheet["stage"]] == "pending")


def load_records(root, packet):
    directory = private_directory(root / "records")
    names = sorted(item.name for item in directory.iterdir())
    require(len(names) <= MAX_RECORDS)
    records, previous = [], None
    for index, name in enumerate(names):
        require(name == format(index + 1, "04d") + "-" + name[5:] and name[4:5] == "-")
        uuid_value(name[5:])
        record_root = private_directory(directory / name)
        record = json_file(record_root / "record.json")
        keys(record, ("schemaVersion", "kind", "sheet", "previousRecordSha256", "binding", "evidence"))
        require(type(record["schemaVersion"]) is int and record["schemaVersion"] == 1 and record["kind"] == "administrator-observation-record-v1")
        validate_sheet(record["sheet"], packet)
        require(record["sheet"]["observationId"] == name[5:] and record["previousRecordSha256"] == previous)
        require(read_leaf(record_root / "record.sha256", limit=65) == (sha(canonical(record)) + "\n").encode())
        preceding_stages(record["sheet"], records, packet)
        validate_retained_binding(record["binding"], record["sheet"]["stage"], packet, records, observation_only=record["sheet"]["disposition"] == "needs-attention")
        require(type(record["evidence"]) is list and len(record["evidence"]) == len(record["sheet"]["evidenceFiles"]))
        expected_files = {"record.json", "record.sha256"}
        total = 0
        for position, evidence in enumerate(record["evidence"]):
            keys(evidence, ("file", "sourceFile", "sha256", "bytes"))
            require(evidence["file"] == "evidence-" + str(position) and evidence["sourceFile"] == record["sheet"]["evidenceFiles"][position])
            data = read_leaf(record_root / evidence["file"], limit=MAX_EVIDENCE)
            require(digest(evidence["sha256"]) == sha(data) and type(evidence["bytes"]) is int and evidence["bytes"] == len(data))
            total += len(data)
            expected_files.add(evidence["file"])
        require(total <= MAX_TOTAL_EVIDENCE and {item.name for item in record_root.iterdir()} == expected_files)
        previous = sha(canonical(record))
        records.append(record)
    return records


def locked(root):
    fd = os.open(root / "lock", os.O_RDWR | os.O_NOFOLLOW)
    try:
        # Reuse the same private leaf checks before acquiring the existing lock inode.
        read_leaf(root / "lock", limit=5)
        require(os.fstat(fd).st_ino == (root / "lock").lstat().st_ino)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return fd
    except Exception:
        os.close(fd)
        raise


def record(packet_path, sheet_path):
    root = private_directory(packet_path)
    lock = locked(root)
    try:
        packet = load_packet(root)
        records = load_records(root, packet)
        sheet = validate_sheet(json_file(child(root, sheet_path), 131072), packet)
        previous = next((item for item in records if item["sheet"]["observationId"] == sheet["observationId"]), None)
        if previous:
            require(previous["sheet"] == sheet)
            require(collect_binding(sheet, packet, records) == previous["binding"])
            for evidence in previous["evidence"]:
                require(sha(read_leaf(child(root, evidence["sourceFile"]), limit=MAX_EVIDENCE)) == evidence["sha256"])
            return summarize(packet, records)
        require(len(records) < MAX_RECORDS)
        preceding_stages(sheet, records, packet)
        binding = collect_binding(sheet, packet, records)
        validate_retained_binding(binding, sheet["stage"], packet, records, observation_only=sheet["disposition"] == "needs-attention")
        evidence_bytes = [read_leaf(child(root, path), limit=MAX_EVIDENCE) for path in sheet["evidenceFiles"]]
        require(sum(map(len, evidence_bytes)) <= MAX_TOTAL_EVIDENCE)
        evidence = [{"file": "evidence-" + str(index), "sourceFile": path, "sha256": sha(data), "bytes": len(data)} for index, (path, data) in enumerate(zip(sheet["evidenceFiles"], evidence_bytes))]
        result = {"schemaVersion": 1, "kind": "administrator-observation-record-v1", "sheet": sheet,
                  "previousRecordSha256": sha(canonical(records[-1])) if records else None, "binding": binding, "evidence": evidence}
        staging = private_directory(root / (".pending-" + sheet["observationId"]), create=True)
        for evidence_item, data in zip(evidence, evidence_bytes):
            exclusive_write(staging / evidence_item["file"], data)
        exclusive_write(staging / "record.json", canonical(result))
        exclusive_write(staging / "record.sha256", (sha(canonical(result)) + "\n").encode())
        target = root / "records" / (format(len(records) + 1, "04d") + "-" + sheet["observationId"])
        require(not target.exists())
        os.rename(staging, target)
        sync_directory(root / "records")
        sync_directory(root)
        return summarize(packet, [*records, result])
    finally:
        os.close(lock)


def summary(packet_path):
    root = private_directory(packet_path)
    lock = locked(root)
    try:
        packet = load_packet(root)
        return summarize(packet, load_records(root, packet))
    finally:
        os.close(lock)


def main(argv=None):
    parser = SafeArgumentParser(description="Collect private, unverified administrator acceptance observations offline.", allow_abbrev=False)
    sub = parser.add_subparsers(dest="command", required=True, parser_class=SafeArgumentParser)
    prepare_parser = sub.add_parser("prepare", allow_abbrev=False)
    for flag in ("package", "plan", "out"):
        prepare_parser.add_argument("--" + flag, required=True)
    record_parser = sub.add_parser("record", allow_abbrev=False)
    record_parser.add_argument("--packet", required=True)
    record_parser.add_argument("--sheet", required=True)
    summary_parser = sub.add_parser("summary", allow_abbrev=False)
    summary_parser.add_argument("--packet", required=True)
    try:
        raw = sys.argv[1:] if argv is None else argv
        require(type(raw) is list and len(raw) % 2 == 1 and all(type(value) is str for value in raw))
        flags = raw[1::2]
        require(len(flags) == len(set(flags)) and all(flag.startswith("--") and "=" not in flag for flag in flags))
        require(all(not value.startswith("--") for value in raw[2::2]))
        args = parser.parse_args(raw)
        require(sys.platform == "linux")
        result = prepare(args.package, args.plan, args.out) if args.command == "prepare" else record(args.packet, args.sheet) if args.command == "record" else summary(args.packet)
        print(canonical(result).decode(), end="")
        return 0
    except Exception:
        print("Administrator acceptance command refused or unavailable; no independent approval is established.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
