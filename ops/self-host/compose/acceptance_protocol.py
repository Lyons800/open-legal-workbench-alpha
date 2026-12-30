"""Closed, offline administrator observation protocol; no operational authority.

Every human/environment/independence statement is an unverified attestation.
The protocol neither connects to a host nor approves confidential operation.
"""

import datetime
import re
import uuid

from admin import canonical, require, sha
from package import validate_config

VERSION = 1
STAGES = {
    "preparation": ("permission-and-scope", "trusted-artifact-custody", "independent-administrator", "supported-host-and-tools"),
    "fresh-install": ("absent-installation-target", "shipped-interface-only", "effective-confinement", "scoped-secrets-and-networking"),
    "firm-identity-tls": ("actual-firm-client-registration", "exact-callback-and-issuer", "certificate-chain-hostname-validity", "canonical-host-and-cache-policy", "browser-login-logout-and-session", "explicit-principal-link-no-email-provisioning"),
    "continuity": ("owned-synthetic-original", "worker-and-saved-history", "restart-and-session-continuity", "manual-profile-external-dispatch-disabled"),
    "encrypted-custody": ("quiesced-runtime-stopped", "reviewed-encryption-and-recipient-policy", "separate-recoverable-key-custody", "off-host-durable-copy", "configuration-and-credential-recovery-inventory"),
    "recovery": ("independent-ciphertext-retrieval", "separate-key-retrieval", "fresh-installation-and-volume", "stopped-restore-inspection", "post-snapshot-authority-reconciliation", "explicit-start-and-retained-browser-history"),
    "independent-review": ("complete-exact-bound-evidence", "independence-and-conflicts", "scope-and-limitations-understood", "remaining-release-gates-recorded"),
}
INPUTS = {
    "preparation": (), "fresh-install": ("installationState",),
    "firm-identity-tls": ("installationState",), "continuity": ("installationState",),
    "encrypted-custody": ("backup", "sealed"),
    "recovery": ("recoveredBackup", "sealed", "restoredStoppedState", "restoredRunningState"),
    "independent-review": (),
}
HEX = re.compile(r"[a-f0-9]{64}\Z")
COMMIT = re.compile(r"[a-f0-9]{40}\Z")
IDENTIFIER = re.compile(r"[a-z][a-z0-9-]{1,63}\Z")


def keys(value, expected):
    require(type(value) is dict and set(value) == set(expected))


def text(value, maximum=4096, minimum=1):
    require(type(value) is str and minimum <= len(value) <= maximum)
    require(all(ord(char) >= 32 and ord(char) != 127 for char in value))
    value.encode("utf-8", errors="strict")
    return value


def digest(value):
    require(type(value) is str and HEX.fullmatch(value))
    return value


def identifier(value):
    require(type(value) is str and IDENTIFIER.fullmatch(value))
    return value


def uuid_value(value):
    require(type(value) is str and str(uuid.UUID(value)) == value)
    return value


def timestamp(value):
    text(value, 20)
    require(re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z", value))
    return datetime.datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=datetime.timezone.utc)


def person(value):
    keys(value, ("id", "name", "role", "priorInvolvement", "conflicts"))
    identifier(value["id"])
    for field in ("name", "role", "conflicts"):
        text(value[field], 1024)
    require(type(value["priorInvolvement"]) is bool)


def validate_plan(plan):
    keys(plan, ("schemaVersion", "environment", "expectedPackageSha256", "scope", "configuration", "operator", "reviewer"))
    require(type(plan["schemaVersion"]) is int and plan["schemaVersion"] == VERSION)
    require(plan["environment"] in ("pilot-preparation", "synthetic-rehearsal", "actual-firm-staging"))
    digest(plan["expectedPackageSha256"])
    keys(plan["scope"], ("firmReference", "environmentReference", "permissionReference", "excludedConfidentialData"))
    for field in ("firmReference", "environmentReference", "permissionReference"):
        text(plan["scope"][field], 2048)
    require(plan["scope"]["excludedConfidentialData"] is True)
    keys(plan["configuration"], ("schemaVersion", "publicOrigin", "oidcIssuer", "oidcClientId", "apiPort"))
    validate_config({**plan["configuration"], "installationId": "00000000-0000-4000-8000-000000000000", "oidcCa": False})
    person(plan["operator"])
    person(plan["reviewer"])
    require(plan["operator"]["id"] != plan["reviewer"]["id"])
    return plan


def validate_package_binding(value):
    keys(value, ("manifestSha256", "sourceCommit", "packageSourceCommit", "imageId", "imageArchiveSha256", "imageArchiveBytes", "postgresImage", "schemaVersionExpected", "migrationManifestSha256"))
    for field in ("manifestSha256", "imageArchiveSha256", "migrationManifestSha256"):
        digest(value[field])
    for field in ("sourceCommit", "packageSourceCommit"):
        require(type(value[field]) is str and COMMIT.fullmatch(value[field]))
    require(type(value["imageId"]) is str and re.fullmatch(r"sha256:[a-f0-9]{64}", value["imageId"]))
    require(type(value["imageArchiveBytes"]) is int and 0 < value["imageArchiveBytes"] <= 2_147_483_648)
    text(value["postgresImage"], 256)
    require(type(value["schemaVersionExpected"]) is int and value["schemaVersionExpected"] in (13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27))


def validate_packet(packet, implementation_sha):
    keys(packet, ("schemaVersion", "kind", "acceptanceId", "challenge", "preparedAt", "implementationSha256", "package", "plan"))
    require(type(packet["schemaVersion"]) is int and packet["schemaVersion"] == VERSION)
    require(packet["kind"] == "administrator-acceptance-v1")
    uuid_value(packet["acceptanceId"])
    digest(packet["challenge"])
    timestamp(packet["preparedAt"])
    require(digest(packet["implementationSha256"]) == implementation_sha)
    validate_plan(packet["plan"])
    validate_package_binding(packet["package"])
    require(packet["plan"]["expectedPackageSha256"] == packet["package"]["manifestSha256"])
    return packet


def template(packet, stage):
    require(stage in STAGES)
    return {"schemaVersion": VERSION, "kind": "administrator-observation-v1", "observationId": str(uuid.uuid4()),
            "acceptanceId": packet["acceptanceId"], "challenge": packet["challenge"], "packetSha256": sha(canonical(packet)),
            "stage": stage, "observerId": packet["plan"]["reviewer" if stage == "independent-review" else "operator"]["id"],
            "observedAt": None, "disposition": "not-run", "independenceAttested": False, "notes": "",
            "checks": [{"id": check, "status": "not-run", "notes": ""} for check in STAGES[stage]],
            "inputs": {field: None for field in INPUTS[stage]}, "expectedCiphertextSha256": None,
            "evidenceFiles": []}


def validate_sheet(sheet, packet, *, recording=True):
    keys(sheet, ("schemaVersion", "kind", "observationId", "acceptanceId", "challenge", "packetSha256", "stage", "observerId", "observedAt", "disposition", "independenceAttested", "notes", "checks", "inputs", "expectedCiphertextSha256", "evidenceFiles"))
    require(type(sheet["schemaVersion"]) is int and sheet["schemaVersion"] == VERSION and sheet["kind"] == "administrator-observation-v1")
    uuid_value(sheet["observationId"])
    require(sheet["acceptanceId"] == packet["acceptanceId"] and sheet["challenge"] == packet["challenge"] and sheet["packetSha256"] == sha(canonical(packet)))
    stage = sheet["stage"]
    require(type(stage) is str and stage in STAGES)
    person_key = "reviewer" if stage == "independent-review" else "operator"
    require(sheet["observerId"] == packet["plan"][person_key]["id"])
    require(type(sheet["independenceAttested"]) is bool)
    require(sheet["disposition"] in ("not-run", "observed-no-issue", "needs-attention"))
    require(type(sheet["checks"]) is list and len(sheet["checks"]) == len(STAGES[stage]))
    for expected, check in zip(STAGES[stage], sheet["checks"]):
        keys(check, ("id", "status", "notes"))
        require(check["id"] == expected and check["status"] in ("not-run", "pass", "needs-attention"))
        text(check["notes"], 4096, 0 if not recording else 12)
    keys(sheet["inputs"], INPUTS[stage])
    require(type(sheet["evidenceFiles"]) is list and len(sheet["evidenceFiles"]) <= 8)
    require(len(set(sheet["evidenceFiles"])) == len(sheet["evidenceFiles"]))
    for path in sheet["evidenceFiles"]:
        relative_path(path)
        require(path.startswith("evidence/") and path.endswith((".json", ".txt", ".png", ".jpg", ".jpeg", ".pdf")))
    if recording:
        require(sheet["disposition"] != "not-run" and sheet["evidenceFiles"])
        require(timestamp(sheet["observedAt"]) >= timestamp(packet["preparedAt"]))
        text(sheet["notes"], 8192, 12)
        for path in sheet["inputs"].values():
            if path is None and sheet["disposition"] == "needs-attention":
                continue
            text(path, 4096)
            require(path.startswith("/"))
        if stage in ("encrypted-custody", "recovery"):
            if sheet["expectedCiphertextSha256"] is not None or sheet["disposition"] != "needs-attention":
                digest(sheet["expectedCiphertextSha256"])
        else:
            require(sheet["expectedCiphertextSha256"] is None)
        if sheet["disposition"] == "observed-no-issue":
            require(all(check["status"] == "pass" for check in sheet["checks"]))
            require(sheet["independenceAttested"] and not packet["plan"][person_key]["priorInvolvement"])
            if stage == "firm-identity-tls":
                require(packet["plan"]["environment"] == "actual-firm-staging")
    return sheet


def relative_path(value):
    text(value, 256)
    require(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]*", value) and all(part not in ("", ".", "..") for part in value.split("/")))
    return value


def summarize(packet, records):
    counts = {stage: {"observed": 0, "attention": 0} for stage in STAGES}
    for record in records:
        sheet = record["sheet"]
        validate_sheet(sheet, packet)
        counts[sheet["stage"]]["observed" if sheet["disposition"] == "observed-no-issue" else "attention"] += 1
    gates = {stage: "needs-attention" if values["attention"] else "observed-self-attested" if values["observed"] else "pending" for stage, values in counts.items()}
    complete = all(value == "observed-self-attested" for value in gates.values()) and packet["plan"]["environment"] == "actual-firm-staging"
    return {"schemaVersion": VERSION, "kind": "administrator-acceptance-summary-v1", "acceptanceId": packet["acceptanceId"],
            "packetSha256": sha(canonical(packet)), "packageSha256": packet["package"]["manifestSha256"],
            "collectionStatus": "complete-unverified-attestations" if complete else "needs-attention" if any(value == "needs-attention" for value in gates.values()) else "pending",
            "gates": gates, "observationCount": len(records), "independence": "self-attested-not-verified",
            "productionApproved": False, "confidentialUseApproved": False}
