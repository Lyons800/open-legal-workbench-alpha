"""Behavioral acceptance of the administrator package's input and mount boundary."""

import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
from package import (PACKAGE_FILES, PackageRefused, read_json, render_compose,
                     validate_config, verify_package)


HERE = Path(__file__).resolve().parent
POSTGRES = json.loads((HERE.parent / "container/runtime-lock.json").read_text())["images"]["postgres"]


def encoded(value):
    return (json.dumps(value, sort_keys=True) + "\n").encode()


class PackageBoundary(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="legal-compose-package-")
        self.root = Path(self.temporary.name) / "package"
        self.root.mkdir(mode=0o700)
        self.addCleanup(self.temporary.cleanup)
        for relative in PACKAGE_FILES:
            location = self.root / relative
            location.parent.mkdir(exist_ok=True, mode=0o755)
            location.write_bytes(b"Synthetic fixed package fixture.\n")
        (self.root / "image.tar").write_bytes(b"Synthetic image archive\x00\xff\xfe")
        (self.root / "runtime-lock.json").write_bytes(encoded({"images": {"postgres": POSTGRES}}))
        archive = (self.root / "image.tar").read_bytes()
        transfer = {"schemaVersion": 1, "sourceCommit": "a" * 40, "imageId": "sha256:" + "b" * 64,
                    "archiveBytes": len(archive), "archiveSha256": hashlib.sha256(archive).hexdigest()}
        (self.root / "transfer.json").write_bytes(encoded(transfer))
        self.release = {"schemaVersion": 1, "profile": "compose-linux-x64-manual-v1", "packageSourceCommit": "e" * 40,
                        "sourceCommit": transfer["sourceCommit"], "imageId": transfer["imageId"],
                        "imageArchive": {"bytes": len(archive), "sha256": transfer["archiveSha256"]},
                        "postgresImage": POSTGRES, "schemaVersionExpected": 13,
                        "migrationManifest": [{"version": index + 1, "name": "owned-migration",
                                               "sha256": "c" * 64} for index in range(13)],
                        "files": []}
        for relative in PACKAGE_FILES:
            content = (self.root / relative).read_bytes()
            self.release["files"].append({"path": relative, "bytes": len(content),
                                         "sha256": hashlib.sha256(content).hexdigest()})
        self.write_manifest()
        for relative in PACKAGE_FILES:
            (self.root / relative).chmod(0o600)
        self.config = {"schemaVersion": 1, "installationId": "f63c4c69-3416-4f30-a780-b79619d53d96",
                       "publicOrigin": "https://legal.example.test", "oidcIssuer": "https://id.example.test/tenant",
                       "oidcClientId": "workbench", "apiPort": 4310, "oidcCa": False}
        self.resources = {"projectName": "legal-owned", "dataNetworkName": "legal-owned-data",
                          "edgeNetworkName": "legal-owned-edge", "postgresVolumeName": "legal-owned-postgres"}

    def write_manifest(self):
        raw = encoded(self.release)
        (self.root / "release-manifest.json").write_bytes(raw)
        (self.root / "release-manifest.sha256").write_text(hashlib.sha256(raw).hexdigest() + "\n")
        (self.root / "release-manifest.json").chmod(0o600)
        (self.root / "release-manifest.sha256").chmod(0o600)

    def render(self, config=None):
        return render_compose(self.release, config or self.config, self.resources,
                              self.root, Path(self.temporary.name) / "installation")

    def test_verified_archive_and_metadata_are_bound_without_loading_or_rewriting(self):
        before = {item: (self.root / item).read_bytes() for item in PACKAGE_FILES}
        self.assertEqual(verify_package(self.root), self.release)
        self.assertEqual(before, {item: (self.root / item).read_bytes() for item in PACKAGE_FILES})

    def test_schema14_requires_exact14_ledger_and_schema13_cannot_run_publisher_operator(self):
        with self.assertRaises(PackageRefused):
            render_compose(self.release, self.config, self.resources, self.root,
                           Path(self.temporary.name) / "installation", identity_operation="library-publisher")
        self.release["schemaVersionExpected"] = 14
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

        self.release["migrationManifest"].append({"version": 14, "name": "firm-criteria", "sha256": "d" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        document = render_compose(self.release, self.config, self.resources, self.root,
                                  Path(self.temporary.name) / "installation", identity_operation="library-publisher")
        self.assertEqual(document["services"]["identity"]["command"], ["identity", "library-publisher", "/run/secrets/identity"])
        self.release["schemaVersionExpected"] = 15
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)
        self.release["migrationManifest"].append({"version": 15, "name": "table-assistance", "sha256": "e" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        document = render_compose(self.release, self.config, self.resources, self.root,
                                  Path(self.temporary.name) / "installation", identity_operation="library-publisher")
        self.assertEqual(document["services"]["identity"]["command"], ["identity", "library-publisher", "/run/secrets/identity"])
        self.release["schemaVersionExpected"] = 16
        self.release["migrationManifest"].append({"version": 16, "name": "table-assistance-saves", "sha256": "f" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 17
        self.release["migrationManifest"].append({"version": 17, "name": "table-assistance-batches", "sha256": "0" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 18
        self.release["migrationManifest"].append({"version": 18, "name": "matter-assistant", "sha256": "1" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 19
        self.release["migrationManifest"].append({"version": 19, "name": "source-search", "sha256": "2" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 20
        self.release["migrationManifest"].append({"version": 20, "name": "matter-note-evidence", "sha256": "3" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 21
        self.release["migrationManifest"].append({"version": 21, "name": "matter-retrieval", "sha256": "4" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 22
        self.release["migrationManifest"].append({"version": 22, "name": "matter-conversations", "sha256": "5" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 23
        self.release["migrationManifest"].append({"version": 23, "name": "matter-conversation-notes", "sha256": "6" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 24
        self.release["migrationManifest"].append({"version": 24, "name": "pdf-page-evidence", "sha256": "7" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 25
        self.release["migrationManifest"].append({"version": 25, "name": "pdf-intake-profile", "sha256": "8" * 64})
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        for version, name in [(26, "document-upload-operations"), (27, "pdf-reader")]:
            self.release["schemaVersionExpected"] = version
            self.release["migrationManifest"].append({"version": version, "name": name, "sha256": "9" * 64})
            self.write_manifest()
            self.assertEqual(verify_package(self.root), self.release)
        self.release["schemaVersionExpected"] = 28
        self.release["migrationManifest"].append({"version": 28, "name": "unsupported", "sha256": "9" * 64})
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_original_schema13_closed_inventory_is_verified_without_optional_omissions(self):
        original = list(self.release["files"])
        self.release["files"] = [entry for entry in original if entry["path"] != "upgrade.md"]
        (self.root / "upgrade.md").unlink()
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        self.assertEqual(self.render()["services"]["migrate"]["command"], ["migrate"])
        (self.root / "README.md").write_bytes(b"Changed historical package leaf.\n")
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_original_schema13_inventory_cannot_be_relabelled_as14_or_gain_unlisted_files(self):
        self.release["files"] = [entry for entry in self.release["files"] if entry["path"] != "upgrade.md"]
        (self.root / "upgrade.md").unlink()
        self.write_manifest()
        self.assertEqual(verify_package(self.root), self.release)
        (self.root / "upgrade.md").write_bytes(b"Unlisted historical leaf.\n")
        with self.assertRaises(PackageRefused):
            verify_package(self.root)
        (self.root / "upgrade.md").unlink()
        self.release["schemaVersionExpected"] = 14
        self.release["migrationManifest"].append({"version": 14, "name": "firm-criteria", "sha256": "d" * 64})
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_schema13_partial_legacy_inventory_is_not_another_compatibility_profile(self):
        self.release["files"] = [entry for entry in self.release["files"] if entry["path"] not in ("upgrade.md", "NOTICE")]
        (self.root / "upgrade.md").unlink()
        (self.root / "NOTICE").unlink()
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_archive_tampering_is_refused_before_docker_can_load_it(self):
        archive = self.root / "image.tar"
        archive.write_bytes(archive.read_bytes()[:-1] + b"X")
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_fixed_package_closure_refuses_extra_files_and_empty_directories(self):
        for extra in ("unreviewed.py", "extra"):
            with self.subTest(extra=extra):
                path = self.root / extra
                if extra.endswith(".py"):
                    path.write_text("PRIVATE DATA")
                else:
                    path.mkdir()
                with self.assertRaises(PackageRefused):
                    verify_package(self.root)
                if path.is_dir():
                    path.rmdir()
                else:
                    path.unlink()

    def test_symlink_and_hardlink_substitution_are_refused(self):
        target = self.root / "README.md"
        original = target.read_bytes()
        target.unlink()
        target.symlink_to("NOTICE")
        with self.assertRaises(PackageRefused):
            verify_package(self.root)
        target.unlink()
        target.write_bytes(original)
        alias = Path(self.temporary.name) / "outside-alias"
        os.link(target, alias)
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_group_writable_package_or_inventory_is_refused(self):
        for path in (self.root, self.root / "package.py"):
            with self.subTest(path=path.name):
                previous = path.stat().st_mode & 0o7777
                path.chmod(previous | 0o020)
                with self.assertRaises(PackageRefused):
                    verify_package(self.root)
                path.chmod(previous)

    def test_transfer_manifest_and_migration_order_are_independently_checked(self):
        self.release["sourceCommit"] = "d" * 40
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)
        self.release["sourceCommit"] = "a" * 40
        self.release["migrationManifest"][0]["version"] = 2
        self.write_manifest()
        with self.assertRaises(PackageRefused):
            verify_package(self.root)

    def test_duplicate_json_keys_are_rejected_instead_of_last_value_winning(self):
        file = Path(self.temporary.name) / "duplicate.json"
        file.write_text('{"apiPort": 4310, "apiPort": 9999}')
        file.chmod(0o600)
        with self.assertRaises(PackageRefused):
            read_json(file)

    def test_nonfinite_numbers_and_boolean_ports_are_refused(self):
        for port in (True, False, 0, 1023, 65536, 4310.0, "4310", None):
            with self.subTest(port=port):
                config = {**self.config, "apiPort": port}
                with self.assertRaises(PackageRefused):
                    validate_config(config)
        file = Path(self.temporary.name) / "nan.json"
        file.write_text('{"port": NaN}')
        file.chmod(0o600)
        with self.assertRaises(PackageRefused):
            read_json(file)

    def test_authority_and_interpolation_ambiguities_are_refused(self):
        for field, value in (("oidcClientId", "$PRIVATE"), ("publicOrigin", "https://user:password@example.test"),
                             ("publicOrigin", "https://EXAMPLE.test"), ("publicOrigin", "https://example.test/"),
                             ("publicOrigin", "https://example.test:443"), ("publicOrigin", "http://example.test"),
                             ("publicOrigin", "https://example.test?secret=x"),
                             ("oidcIssuer", "https://id.example.test/#fragment")):
            with self.subTest(field=field, value=value):
                with self.assertRaises(PackageRefused):
                    self.render({**self.config, field: value})
        with self.assertRaises(PackageRefused):
            validate_config({**self.config, "imageId": "arbitrary"})

    def test_generated_services_have_no_startup_migration_or_unreviewed_mounts(self):
        document = self.render()
        self.assertEqual(set(document["services"]), {"postgres", "api", "ingestion", "migrate",
                                                     "preflight", "parserVerify", "identity"})
        for name, service in document["services"].items():
            self.assertNotIn("build", service)
            self.assertNotIn("depends_on", service)
            self.assertNotIn("entrypoint", service)
            self.assertNotIn("use_api_socket", service)
            self.assertEqual(service["pull_policy"], "never")
            for mount in service.get("volumes", []):
                if mount["type"] == "bind":
                    self.assertTrue(mount["read_only"])
                    self.assertFalse(mount["bind"]["create_host_path"])
                    self.assertTrue(mount["target"].startswith("/run/secrets/"))
            if name not in ("api", "ingestion", "postgres"):
                self.assertEqual(service["profiles"], [name])
                self.assertEqual(service["healthcheck"], {"disable": True})
        self.assertEqual(document["services"]["api"]["command"], ["api"])
        self.assertEqual(document["services"]["ingestion"]["command"], ["ingestion"])

    def test_only_api_has_egress_and_loopback_publication_without_worker_identity(self):
        document = self.render()
        for name, service in document["services"].items():
            self.assertEqual(service["networks"], ["data", "edge"] if name == "api" else ["data"])
            if name != "api":
                self.assertNotIn("ports", service)
                self.assertFalse(any(key.startswith("LEGAL_OIDC_") for key in service.get("environment", {})))
        self.assertEqual(document["services"]["api"]["ports"], [{"target": 4310, "published": "4310",
                                                                 "host_ip": "127.0.0.1", "protocol": "tcp"}])
        self.assertTrue(all(item["external"] for item in document["networks"].values()))
        self.assertTrue(document["volumes"]["postgres"]["external"])

    def test_runtime_policy_keeps_namespace_capability_and_resource_confinement(self):
        for name, service in self.render()["services"].items():
            self.assertEqual(service["cap_drop"], ["ALL"])
            self.assertTrue(service["read_only"])
            self.assertEqual(service["ipc"], "private")
            self.assertEqual(service["cgroup"], "private")
            self.assertEqual(service["mem_limit"], 536870912)
            self.assertEqual(service["memswap_limit"], 536870912)
            self.assertEqual(service["pids_limit"], 128)
            self.assertNotIn("pid", service)
            self.assertNotIn("privileged", service)
            if name != "postgres":
                self.assertEqual(service["user"], "10001:10001")
                self.assertTrue(service["init"])
                self.assertIn("apparmor=legal-workbench-container-v1", service["security_opt"])
                self.assertEqual(service["tmpfs"], ["/tmp:rw,noexec,nosuid,nodev,size=16777216,mode=1777"])

    def test_optional_ca_is_only_an_api_leaf_and_render_is_deterministic(self):
        config = {**self.config, "oidcCa": True}
        first = self.render(config)
        self.assertEqual(first, self.render(config))
        self.assertEqual(first["services"]["api"]["environment"]["NODE_EXTRA_CA_CERTS"], "/run/secrets/ca")
        ca = [mount for mount in first["services"]["api"]["volumes"] if mount["target"] == "/run/secrets/ca"]
        self.assertEqual(len(ca), 1)
        self.assertTrue(ca[0]["source"].endswith("/secrets/oidc-ca"))
        self.assertFalse(any(mount["target"] == "/run/secrets/ca" for mount in first["services"]["ingestion"]["volumes"]))

    def test_identity_operations_select_only_fixed_commands_and_the_same_private_input(self):
        for operation in ("provision", "link", "principal-active", "firm-active", "identity-active"):
            with self.subTest(operation=operation):
                document = render_compose(self.release, self.config, self.resources, self.root,
                                          Path(self.temporary.name) / "installation", identity_operation=operation)
                service = document["services"]["identity"]
                self.assertEqual(service["command"], ["identity", operation, "/run/secrets/identity"])
                self.assertEqual(service["networks"], ["data"])
                self.assertEqual(service["environment"], {"LEGAL_ADMIN_DATABASE_URL_FILE": "/run/secrets/database"})
                mounts = {mount["target"]: mount for mount in service["volumes"]}
                self.assertEqual(set(mounts), {"/run/secrets/database", "/run/secrets/identity"})
                self.assertTrue(mounts["/run/secrets/identity"]["source"].endswith("/secrets/identity-input"))
                self.assertTrue(all(mount["read_only"] and not mount["bind"]["create_host_path"] for mount in mounts.values()))
        for operation in ("identity-active --force", "deactivate", "shell", "", None, ["link"]):
            with self.subTest(operation=operation), self.assertRaises(PackageRefused):
                render_compose(self.release, self.config, self.resources, self.root,
                               Path(self.temporary.name) / "installation", identity_operation=operation)

    def test_resource_aliases_and_dynamic_mount_interpolation_are_refused(self):
        resources = {**self.resources, "edgeNetworkName": self.resources["dataNetworkName"]}
        with self.assertRaises(PackageRefused):
            render_compose(self.release, self.config, resources, self.root, self.root)
        with self.assertRaises(PackageRefused):
            render_compose(self.release, self.config, self.resources, self.root,
                           Path(self.temporary.name) / "$HOME")


if __name__ == "__main__":
    unittest.main()
