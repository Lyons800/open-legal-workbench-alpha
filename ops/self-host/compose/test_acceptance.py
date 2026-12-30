"""Synthetic protocol tests, not retained firm observations or certification."""
import copy
import fcntl
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
import acceptance
import acceptance_protocol as protocol
import test_package
from admin import Refused, canonical, exclusive_write, sha

PRIVATE = "PRIVATE SYNTHETIC OBSERVATION ONLY, no actual firm or independent administrator."


class AdministratorAcceptance(unittest.TestCase):
    def test_package_binding_accepts_exact_schema13_through27_but_refuses_boolean_and_future28(self):
        binding = {"manifestSha256": "a" * 64, "sourceCommit": "b" * 40,
                   "packageSourceCommit": "c" * 40, "imageId": "sha256:" + "d" * 64,
                   "imageArchiveSha256": "e" * 64, "imageArchiveBytes": 1,
                   "postgresImage": test_package.POSTGRES, "schemaVersionExpected": 13,
                   "migrationManifestSha256": "f" * 64}
        for version in range(13, 28):
            with self.subTest(schema=version):
                protocol.validate_package_binding({**binding, "schemaVersionExpected": version})
        for invalid in (True, False, 12, 28, 29, "27", 27.0):
            with self.subTest(schema=invalid):
                with self.assertRaises(Refused):
                    protocol.validate_package_binding({**binding, "schemaVersionExpected": invalid})

    def test_actual_schema24_to27_package_prepare_pending_without_independent_approval(self):
        for version in (24, 25, 26, 27):
            with self.subTest(schema=version):
                self.fixture.release["schemaVersionExpected"] = version
                self.fixture.release["migrationManifest"] = [
                    {"version": index + 1, "name": "owned-migration", "sha256": "c" * 64}
                    for index in range(version)
                ]
                self.fixture.write_manifest()
                plan = {**self.plan, "expectedPackageSha256": sha((self.fixture.root / "release-manifest.json").read_bytes())}
                plan_path = self.parent / ("plan-schema" + str(version) + ".json")
                exclusive_write(plan_path, canonical(plan))
                output = self.parent / ("packet-schema" + str(version))
                result = acceptance.prepare(self.fixture.root, plan_path, output)
                self.assertEqual(result["collectionStatus"], "pending")
                self.assertEqual(result["observationCount"], 0)
                self.assertTrue(all(status == "pending" for status in result["gates"].values()))
                self.assertFalse(result["productionApproved"])
                self.assertFalse(result["confidentialUseApproved"])
                packet = acceptance.load_packet(output)
                self.assertEqual(packet["package"]["schemaVersionExpected"], version)
                self.assertEqual(acceptance.summary(output), result)
        self.fixture.release["schemaVersionExpected"] = 28
        self.fixture.release["migrationManifest"].append({"version": 28, "name": "owned-future", "sha256": "c" * 64})
        self.fixture.write_manifest()
        plan = {**self.plan, "expectedPackageSha256": sha((self.fixture.root / "release-manifest.json").read_bytes())}
        plan_path = self.parent / "plan-schema28.json"
        exclusive_write(plan_path, canonical(plan))
        output = self.parent / "refused-packet-schema28"
        with self.assertRaises(test_package.PackageRefused):
            acceptance.prepare(self.fixture.root, plan_path, output)
        self.assertFalse(output.exists())

    def setUp(self):
        with patch.object(tempfile, "tempdir", "/tmp"):
            self.fixture = test_package.PackageBoundary(methodName="runTest")
            self.fixture.setUp()
        self.addCleanup(self.fixture.doCleanups)
        for name in acceptance.IMPLEMENTATION_FILES:
            data = (Path(acceptance.__file__).parent / name).read_bytes()
            (self.fixture.root / name).write_bytes(data)
            entry = next(item for item in self.fixture.release["files"] if item["path"] == name)
            entry.update(bytes=len(data), sha256=sha(data))
        self.fixture.write_manifest()
        self.parent = Path(self.fixture.temporary.name)
        self.root = self.parent / "packet"
        self.manifest_sha = sha((self.fixture.root / "release-manifest.json").read_bytes())
        self.config = {key: self.fixture.config[key] for key in ("schemaVersion", "publicOrigin", "oidcIssuer", "oidcClientId", "apiPort")}
        self.plan = {"schemaVersion": 1, "environment": "actual-firm-staging", "expectedPackageSha256": self.manifest_sha,
                     "scope": {"firmReference": PRIVATE, "environmentReference": PRIVATE, "permissionReference": PRIVATE, "excludedConfidentialData": True},
                     "configuration": self.config,
                     "operator": {"id": "synthetic-operator", "name": PRIVATE, "role": PRIVATE, "priorInvolvement": False, "conflicts": PRIVATE},
                     "reviewer": {"id": "synthetic-reviewer", "name": PRIVATE, "role": PRIVATE, "priorInvolvement": False, "conflicts": PRIVATE}}
        self.plan_path = self.parent / "plan.json"
        exclusive_write(self.plan_path, canonical(self.plan))
        self.prepared = acceptance.prepare(self.fixture.root, self.plan_path, self.root)
        self.packet = acceptance.load_packet(self.root)
        self.state_path = self.parent / "installation-state.json"
        self.state = {"schemaVersion": 1, "revision": 12, "phase": "running", "pending": None, "package": str(self.fixture.root),
                      "packageSha256": self.manifest_sha, "sourceCommit": self.fixture.release["sourceCommit"], "config": self.fixture.config,
                      "resources": self.fixture.resources,
                      "receipts": {name: {"kind": "volume" if name == "volume" else "network", "identifier": name + "-synthetic-owned", "snapshot": {"created": "synthetic"}} for name in ("data", "edge", "volume")}}
        exclusive_write(self.state_path, canonical(self.state))
        self.cipher_sha = None

    def save_sheet(self, stage, *, disposition="observed-no-issue", inputs=None):
        sheet = protocol.template(self.packet, stage)
        sheet.update({"observedAt": self.packet["preparedAt"], "disposition": disposition, "independenceAttested": True, "notes": PRIVATE})
        for check in sheet["checks"]:
            check.update(status="pass" if disposition == "observed-no-issue" else "needs-attention", notes=PRIVATE)
        sheet["inputs"] = inputs or ({"installationState": str(self.state_path)} if stage in ("fresh-install", "firm-identity-tls", "continuity") else {})
        sheet["expectedCiphertextSha256"] = self.cipher_sha if stage in ("encrypted-custody", "recovery") else None
        evidence = self.root / "evidence" / (stage + ".txt")
        if not evidence.exists():
            exclusive_write(evidence, PRIVATE.encode())
        sheet["evidenceFiles"] = ["evidence/" + evidence.name]
        path = self.root / "sheets" / (stage + ".json")
        path.write_bytes(canonical(sheet))
        return sheet, "sheets/" + path.name

    def record_stage(self, stage, **kwargs):
        _, path = self.save_sheet(stage, **kwargs)
        return acceptance.record(self.root, path)

    def through_continuity(self):
        for stage in ("preparation", "fresh-install", "firm-identity-tls", "continuity"):
            self.record_stage(stage)

    def recovery_inputs(self):
        backup = self.parent / "backup"
        backup.mkdir(mode=0o700)
        archive = b"PGDMP\x00\xffSynthetic archive, not PostgreSQL recovery proof."
        descriptor = {"schemaVersion": 1, "kind": "quiesced-compose-backup-v1", "installationId": self.fixture.config["installationId"], "packageSha256": self.manifest_sha,
                      "sourceCommit": self.fixture.release["sourceCommit"], "imageId": self.fixture.release["imageId"], "postgresImage": self.fixture.release["postgresImage"],
                      "postgresVersion": "pg_dump (PostgreSQL) 17.11", "migrationManifest": self.fixture.release["migrationManifest"],
                      "archiveSha256": sha(archive), "archiveBytes": len(archive), "quiesced": True, "exactApplicationRole": True,
                      "fingerprint": {"rowsSha256": "a" * 64, "privilegesSha256": "b" * 64, "tableCount": 12}}
        raw = json.dumps(descriptor, indent=2).encode() + b"\n"
        for name, data in (("archive.dump", archive), ("backup.json", raw), ("backup.sha256", (sha(raw) + "\n").encode())):
            exclusive_write(backup / name, data)
        sealed = self.parent / "sealed"
        sealed.mkdir(mode=0o700)
        ciphertext = b"age-encryption.org/v1\nSYNTHETIC HEADER FIXTURE: NOT ACTUAL ENCRYPTION."
        self.cipher_sha = sha(ciphertext)
        receipt = {"schemaVersion": 1, "kind": "age-compose-custody-v1", "ciphertextSha256": self.cipher_sha, "ciphertextBytes": len(ciphertext), "ageVersion": "1.3.2", "recipientType": "MLKEM768-X25519", "recipientCount": 1}
        exclusive_write(sealed / "recovery.age", ciphertext)
        exclusive_write(sealed / "custody.json", canonical(receipt))
        stopped = copy.deepcopy(self.state)
        stopped["phase"] = "stopped"
        stopped["config"]["installationId"] = "864ebf5b-4b5e-49e9-9adc-ce9690a04a7b"
        stopped["restoredFrom"] = sha(canonical(descriptor))
        for name in stopped["receipts"]:
            stopped["receipts"][name]["identifier"] += "-fresh"
        stopped_path, running_path = self.parent / "stopped-state.json", self.parent / "running-state.json"
        exclusive_write(stopped_path, canonical(stopped))
        stopped["phase"] = "running"
        exclusive_write(running_path, canonical(stopped))
        return backup, sealed, stopped_path, running_path

    def test_templates_pending_and_not_importable(self):
        self.assertEqual(self.prepared["collectionStatus"], "pending")
        self.assertTrue(all(value == "pending" for value in self.prepared["gates"].values()))
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/preparation.json")
        self.assertEqual(acceptance.summary(self.root)["observationCount"], 0)

    def test_shipped_cli_requires_private_received_package_and_keeps_collection_pending(self):
        received_package = self.fixture.root
        output = self.parent / "shipped-cli-packet"
        # GitHub artifact extraction does not preserve a builder's private root mode.
        # These are the actual shipped collector and tool bytes from the fixture package.
        environment = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "LC_ALL": "C.UTF-8"}
        arguments = ["/usr/bin/python3", str(received_package / "acceptance.py"), "prepare",
                     "--package", str(received_package), "--plan", str(self.plan_path), "--out", str(output)]
        received_package.chmod(0o755)
        refused = subprocess.run(arguments, capture_output=True, check=False, env=environment, timeout=10)
        self.assertEqual(refused.returncode, 1)
        self.assertEqual(refused.stdout, b"")
        self.assertEqual(refused.stderr, b"Administrator acceptance command refused or unavailable; no independent approval is established.\n")
        self.assertFalse(output.exists())
        received_package.chmod(0o700)
        prepared = subprocess.run(arguments, capture_output=True, check=False, env=environment, timeout=10)
        self.assertEqual(prepared.returncode, 0)
        self.assertEqual(prepared.stderr, b"")
        result = json.loads(prepared.stdout)
        self.assertEqual(result["collectionStatus"], "pending")
        self.assertEqual(result["observationCount"], 0)
        self.assertTrue(all(value == "pending" for value in result["gates"].values()))
        self.assertFalse(result["productionApproved"])
        self.assertFalse(result["confidentialUseApproved"])
        inspected = subprocess.run(["/usr/bin/python3", str(received_package / "acceptance.py"), "summary", "--packet", str(output)],
                                   capture_output=True, check=False, env=environment, timeout=10)
        self.assertEqual(inspected.returncode, 0)
        self.assertEqual(inspected.stderr, b"")
        self.assertEqual(json.loads(inspected.stdout), result)

    def test_expected_package_and_duplicate_keys_refuse_before_output(self):
        self.plan["expectedPackageSha256"] = "0" * 64
        self.plan_path.write_bytes(canonical(self.plan))
        with self.assertRaises(Refused):
            acceptance.prepare(self.fixture.root, self.plan_path, self.parent / "wrong-package")
        self.assertFalse((self.parent / "wrong-package").exists())
        self.plan_path.write_bytes(b'{"schemaVersion":1,"schemaVersion":1}')
        with self.assertRaises(Refused):
            acceptance.prepare(self.fixture.root, self.plan_path, self.parent / "duplicate")

    def test_no_skipping_or_cross_packet_challenge(self):
        _, path = self.save_sheet("fresh-install")
        with self.assertRaises(Refused):
            acceptance.record(self.root, path)
        sheet, path = self.save_sheet("preparation")
        sheet["challenge"] = "0" * 64
        (self.root / path).write_bytes(canonical(sheet))
        with self.assertRaises(Refused):
            acceptance.record(self.root, path)

    def test_exact_replay_and_conflicting_intent_or_evidence(self):
        result = self.record_stage("preparation")
        self.assertEqual(acceptance.record(self.root, "sheets/preparation.json"), result)
        path = self.root / "sheets/preparation.json"
        sheet = json.loads(path.read_bytes())
        sheet["notes"] += " Changed intent."
        path.write_bytes(canonical(sheet))
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/preparation.json")
        sheet["notes"] = PRIVATE
        path.write_bytes(canonical(sheet))
        (self.root / sheet["evidenceFiles"][0]).write_bytes(b"Changed evidence bytes")
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/preparation.json")

    def test_missing_independence_partial_checks_and_prior_involvement_refuse(self):
        for mutation in (lambda value: value.update(independenceAttested=False), lambda value: value["checks"][0].update(status="not-run"), lambda value: value.update(notes="short")):
            sheet, _ = self.save_sheet("preparation")
            mutation(sheet)
            with self.assertRaises(Refused):
                protocol.validate_sheet(sheet, self.packet)
        packet = copy.deepcopy(self.packet)
        packet["plan"]["operator"]["priorInvolvement"] = True
        sheet, _ = self.save_sheet("preparation")
        sheet.update(packetSha256=sha(canonical(packet)))
        with self.assertRaises(Refused):
            protocol.validate_sheet(sheet, packet)

    def test_attention_history_blocks_later_positive_and_next_stage(self):
        self.assertEqual(self.record_stage("preparation", disposition="needs-attention")["collectionStatus"], "needs-attention")
        for stage in ("preparation", "fresh-install"):
            _, path = self.save_sheet(stage)
            with self.assertRaises(Refused):
                acceptance.record(self.root, path)
        self.assertEqual(acceptance.summary(self.root)["observationCount"], 1)

    def test_configuration_package_pending_and_installation_substitution_refuse(self):
        self.record_stage("preparation")
        self.record_stage("fresh-install")
        changes = [("pending", {"operation": "unknown"}), ("packageSha256", "0" * 64), ("sourceCommit", "0" * 40)]
        for field, value in changes:
            changed = copy.deepcopy(self.state)
            changed[field] = value
            self.state_path.write_bytes(canonical(changed))
            _, path = self.save_sheet("firm-identity-tls")
            with self.assertRaises(Refused):
                acceptance.record(self.root, path)
        for field, value in (("oidcIssuer", "https://other.example.test"), ("installationId", "864ebf5b-4b5e-49e9-9adc-ce9690a04a7b")):
            changed = copy.deepcopy(self.state)
            changed["config"][field] = value
            self.state_path.write_bytes(canonical(changed))
            _, path = self.save_sheet("firm-identity-tls")
            with self.assertRaises(Refused):
                acceptance.record(self.root, path)

    def test_complete_history_is_only_unverified_attestations_and_safe_summary(self):
        self.through_continuity()
        backup, sealed, stopped, running = self.recovery_inputs()
        self.record_stage("encrypted-custody", inputs={"backup": str(backup), "sealed": str(sealed)})
        binding = acceptance.load_records(self.root, self.packet)[-1]["binding"]["backup"]
        self.assertNotEqual(binding["metadataRawSha256"], binding["metadataCanonicalSha256"])
        self.record_stage("recovery", inputs={"recoveredBackup": str(backup), "sealed": str(sealed), "restoredStoppedState": str(stopped), "restoredRunningState": str(running)})
        result = self.record_stage("independent-review")
        self.assertEqual(result["collectionStatus"], "complete-unverified-attestations")
        self.assertFalse(result["productionApproved"])
        self.assertFalse(result["confidentialUseApproved"])
        self.assertEqual(result["independence"], "self-attested-not-verified")
        self.assertEqual(acceptance.summary(self.root), result)
        for private in (PRIVATE, str(self.parent), self.config["oidcIssuer"]):
            self.assertNotIn(private, json.dumps(result))
        (backup / "archive.dump").unlink()
        self.assertEqual(acceptance.summary(self.root), result)

    def test_corrupt_ciphertext_backup_and_restore_binding_refuse(self):
        self.through_continuity()
        backup, sealed, stopped, running = self.recovery_inputs()
        self.record_stage("encrypted-custody", inputs={"backup": str(backup), "sealed": str(sealed)})
        inputs = {"recoveredBackup": str(backup), "sealed": str(sealed), "restoredStoppedState": str(stopped), "restoredRunningState": str(running)}
        original = (sealed / "recovery.age").read_bytes()
        (sealed / "recovery.age").write_bytes(original + b"changed")
        _, path = self.save_sheet("recovery", inputs=inputs)
        with self.assertRaises(Refused):
            acceptance.record(self.root, path)
        (sealed / "recovery.age").write_bytes(original)
        value = json.loads(stopped.read_bytes())
        value["restoredFrom"] = "0" * 64
        stopped.write_bytes(canonical(value))
        with self.assertRaises(Refused):
            acceptance.record(self.root, path)
        (backup / "archive.dump").write_bytes(b"PGDMPchanged")
        with self.assertRaises(Refused):
            acceptance.record(self.root, path)

    def test_retained_evidence_tool_drift_and_private_io_refuse(self):
        self.record_stage("preparation")
        directory = next((self.root / "records").iterdir())
        (directory / "evidence-0").write_bytes(b"retained evidence changed")
        with self.assertRaises(Refused):
            acceptance.summary(self.root)
        (directory / "evidence-0").write_bytes(PRIVATE.encode())
        with patch.object(acceptance, "implementation_sha", return_value="0" * 64):
            with self.assertRaises(Refused):
                acceptance.summary(self.root)
        evidence = self.root / "evidence/preparation.txt"
        evidence.unlink()
        evidence.symlink_to(self.plan_path)
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/preparation.json")
        evidence.unlink()
        os.link(self.plan_path, evidence)
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/preparation.json")
        evidence.unlink()
        exclusive_write(evidence, b"x" * (acceptance.MAX_EVIDENCE + 1))
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/preparation.json")

    def test_pilot_and_synthetic_environments_cannot_fill_actual_firm_stage(self):
        for environment in ("pilot-preparation", "synthetic-rehearsal"):
            packet = copy.deepcopy(self.packet)
            packet["plan"]["environment"] = environment
            sheet, _ = self.save_sheet("firm-identity-tls")
            sheet["packetSha256"] = sha(canonical(packet))
            with self.assertRaises(Refused):
                protocol.validate_sheet(sheet, packet)

    def test_attention_can_retain_failed_installation_without_fabricating_mechanical_binding(self):
        self.record_stage("preparation")
        sheet, path = self.save_sheet("fresh-install", disposition="needs-attention")
        sheet["inputs"]["installationState"] = None
        (self.root / path).write_bytes(canonical(sheet))
        result = acceptance.record(self.root, path)
        self.assertEqual(result["gates"]["fresh-install"], "needs-attention")
        retained = acceptance.load_records(self.root, self.packet)[-1]
        self.assertEqual(retained["binding"], {"mechanicalVerification": "not-established"})

    def test_closed_fields_boolean_versions_relative_escape_and_duplicate_flags_refuse(self):
        sheet, _ = self.save_sheet("preparation")
        for mutate in (lambda value: value.update(secret=PRIVATE), lambda value: value.update(schemaVersion=True), lambda value: value.update(evidenceFiles=["evidence/../private-key.txt"]), lambda value: value.update(observedAt="2000-01-01T00:00:00Z")):
            changed = copy.deepcopy(sheet)
            mutate(changed)
            with self.assertRaises(Refused):
                protocol.validate_sheet(changed, self.packet)
        for arguments in (["summary", "--packet", str(self.root), "--packet", str(self.root)], ["summary", "--packet=" + str(self.root)], ["summary", "--unknown", PRIVATE]):
            with redirect_stderr(io.StringIO()), redirect_stdout(io.StringIO()):
                self.assertEqual(acceptance.main(arguments), 1)

    def test_restored_resource_reuse_refuses_even_with_distinct_installation(self):
        self.through_continuity()
        backup, sealed, stopped, running = self.recovery_inputs()
        self.record_stage("encrypted-custody", inputs={"backup": str(backup), "sealed": str(sealed)})
        for path in (stopped, running):
            value = json.loads(path.read_bytes())
            value["receipts"]["volume"] = copy.deepcopy(self.state["receipts"]["volume"])
            path.write_bytes(canonical(value))
        _, path = self.save_sheet("recovery", inputs={"recoveredBackup": str(backup), "sealed": str(sealed), "restoredStoppedState": str(stopped), "restoredRunningState": str(running)})
        with self.assertRaises(Refused):
            acceptance.record(self.root, path)

    def test_replay_rechecks_state_and_retained_binding_closed_schema(self):
        self.record_stage("preparation")
        self.record_stage("fresh-install")
        changed = copy.deepcopy(self.state)
        changed["config"]["oidcClientId"] = "other-client"
        self.state_path.write_bytes(canonical(changed))
        with self.assertRaises(Refused):
            acceptance.record(self.root, "sheets/fresh-install.json")
        directory = sorted((self.root / "records").iterdir())[-1]
        retained = json.loads((directory / "record.json").read_bytes())
        retained["binding"]["unknownPrivateField"] = PRIVATE
        (directory / "record.json").write_bytes(canonical(retained))
        (directory / "record.sha256").write_bytes((sha(canonical(retained)) + "\n").encode())
        with self.assertRaises(Refused):
            acceptance.summary(self.root)

    def test_retained_boolean_schema_version_and_mismatched_active_collector_refuse(self):
        self.record_stage("preparation")
        directory = next((self.root / "records").iterdir())
        retained = json.loads((directory / "record.json").read_bytes())
        retained["schemaVersion"] = True
        (directory / "record.json").write_bytes(canonical(retained))
        (directory / "record.sha256").write_bytes((sha(canonical(retained)) + "\n").encode())
        with self.assertRaises(Refused):
            acceptance.summary(self.root)
        location = self.fixture.root / "acceptance_protocol.py"
        data = location.read_bytes() + b"\n# Different trusted collector version.\n"
        location.write_bytes(data)
        entry = next(item for item in self.fixture.release["files"] if item["path"] == "acceptance_protocol.py")
        entry.update(bytes=len(data), sha256=sha(data))
        self.fixture.write_manifest()
        expected = sha((self.fixture.root / "release-manifest.json").read_bytes())
        with self.assertRaises(Refused):
            acceptance.package_binding(self.fixture.root, expected)

    def test_writer_lock_and_cli_diagnostics_never_print_private_inputs(self):
        fd = os.open(self.root / "lock", os.O_RDWR)
        self.addCleanup(os.close, fd)
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        with self.assertRaises(BlockingIOError):
            acceptance.summary(self.root)
        stdout, stderr = io.StringIO(), io.StringIO()
        with redirect_stdout(stdout), redirect_stderr(stderr):
            result = acceptance.main(["summary", "--packet", PRIVATE])
        self.assertEqual(result, 1)
        self.assertEqual(stdout.getvalue(), "")
        self.assertNotIn(PRIVATE, stderr.getvalue())
        self.assertIn("no independent approval", stderr.getvalue())


if __name__ == "__main__":
    unittest.main()
