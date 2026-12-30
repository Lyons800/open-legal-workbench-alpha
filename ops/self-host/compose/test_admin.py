"""Behavioral lifecycle tests; actual Docker/Compose acceptance is a separate CI job."""

import copy
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
import admin
from package import PACKAGE_FILES, render_compose


def release(image="a", source="b", schema=13):
    return {"schemaVersion": 1, "profile": "compose-linux-x64-manual-v1",
            "sourceCommit": source * 40, "packageSourceCommit": "c" * 40,
            "imageId": "sha256:" + image * 64, "imageArchive": {"bytes": 1, "sha256": "d" * 64},
            "postgresImage": "postgres:17.11-trixie@sha256:" + "e" * 64,
            "schemaVersionExpected": schema,
            "migrationManifest": [{"version": i, "name": "migration", "sha256": "f" * 64} for i in range(1, schema + 1)],
            "files": [{"path": name, "bytes": 1, "sha256": "d" * 64} for name in PACKAGE_FILES]}


class FakeEngine:
    """An engine protocol double, never selected by production configuration."""

    def __init__(self):
        self.items = {"container": {}, "network": {}, "volume": {}, "image": {}}
        self.calls = []
        self.sequence = 0
        self.administrator = None
        self.fail = None
        self.archive = b"PGDMP\x00\xff\x80synthetic archive"
        self.state_changed = False
        self.role_safe = True
        self.publisher_status = {"revision": 0, "active": False}

    def prerequisites(self, package_root):
        self.calls.append(["prerequisites"])

    def identifier(self):
        self.sequence += 1
        return format(self.sequence, "064x")

    def inspect(self, kind, identifier):
        values = self.items[kind]
        for item in values.values():
            if identifier in (item.get("Id"), item.get("Name")):
                return copy.deepcopy(item)
        raise admin.Refused()

    def container(self, service):
        state = self.administrator.state
        document = self.administrator.compose()[0]
        expected = document["services"][service]
        package, descriptor = self.administrator.release()
        identifier = self.identifier()
        host = {"ReadonlyRootfs": True, "CapDrop": ["ALL"], "CapAdd": None,
                "Privileged": False, "IpcMode": "private", "CgroupnsMode": "private", "PidMode": "",
                "Memory": 536870912, "MemorySwap": 536870912, "NanoCpus": 1000000000,
                "PidsLimit": 128, "RestartPolicy": {"Name": "no"},
                "MaskedPaths": ["/proc/kcore", "/proc/keys", "/proc/timer_list", "/sys/firmware"],
                "ReadonlyPaths": ["/proc/bus", "/proc/fs", "/proc/irq", "/proc/sys", "/proc/sysrq-trigger"],
                "Tmpfs": dict(value.split(":", 1) for value in expected["tmpfs"])}
        environment = {"LEGAL_BIND_HOST": "0.0.0.0", "LEGAL_PORT": "4310"} if service != "postgres" else {}
        environment.update(expected.get("environment", {}))
        if service != "postgres":
            host.update({"Init": True, "SecurityOpt": ["no-new-privileges:true", "apparmor=legal-workbench-container-v1", "seccomp=" + (package / "security" / "seccomp.json").read_text()]})
        else:
            host["SecurityOpt"] = ["no-new-privileges:true"]
        if service == "api":
            host["PortBindings"] = {"4310/tcp": [{"HostIp": "127.0.0.1", "HostPort": str(state["config"]["apiPort"])}]}
        mounts = []
        for value in expected.get("volumes", []):
            mount = {"Type": value["type"], "Destination": value["target"], "RW": value["type"] == "volume"}
            if value["type"] == "bind":
                mount["Source"] = value["source"]
            else:
                mount["Name"] = state["resources"]["postgresVolumeName"]
            mounts.append(mount)
        config = {"User": expected["user"], "Labels": expected["labels"], "Image": expected["image"],
                  "Cmd": expected.get("command"), "Env": [key + "=" + value for key, value in environment.items()],
                  "Entrypoint": ["/usr/local/bin/node", "/opt/container/run.mjs"],
                  "Healthcheck": {"Test": ["CMD", "/usr/local/bin/node", "/opt/container/healthcheck.mjs"] if service == "api" else ["NONE"]}}
        networks = {state["resources"][key + "NetworkName"]: {"NetworkID": state["receipts"][key]["identifier"]} for key in (["data", "edge"] if service == "api" else ["data"])}
        return {"Id": identifier, "Created": "2026-11-01T00:00:00Z", "Name": expected["container_name"],
                "Image": state["postgresImageId"] if service == "postgres" else descriptor["imageId"],
                "Config": config, "HostConfig": host, "Mounts": mounts, "NetworkSettings": {"Networks": networks},
                "State": {"Running": False, "ExitCode": 0, "Health": {"Status": "healthy"}},
                "AppArmorProfile": "legal-workbench-container-v1"}

    def run(self, argv, **options):
        self.calls.append(list(argv))
        if self.fail and self.fail(argv):
            raise admin.Refused()
        if argv[:2] == ["image", "load"]:
            descriptor = self.administrator.release()[1]
            self.items["image"][descriptor["imageId"]] = {"Id": descriptor["imageId"], "Os": "linux", "Architecture": "amd64", "Config": {"Labels": {"org.opencontainers.image.revision": descriptor["sourceCommit"]}}}
        elif argv[:2] == ["image", "pull"]:
            self.items["image"][argv[2]] = {"Id": "sha256:" + "1" * 64, "Name": argv[2], "Os": "linux", "Architecture": "amd64"}
        elif len(argv) > 1 and argv[1] == "ls":
            kind = argv[0]
            if kind == "container" and "--filter" in argv:
                volume = argv[argv.index("--filter") + 1].removeprefix("volume=")
                return b"\n".join(value["Id"].encode() for value in self.items[kind].values() if any(mount.get("Name") == volume for mount in value["Mounts"]))
            return b"\n".join(value["Name"].encode() for value in self.items[kind].values())
        elif argv[0] in ("network", "volume") and argv[1] == "create":
            kind = argv[0]
            labels = dict(argv[index + 1].split("=", 1) for index, value in enumerate(argv) if value == "--label")
            value = {"Name": argv[-1], "Driver": "bridge" if kind == "network" else "local", "Scope": "local", "Labels": labels, "Options": None}
            if kind == "network":
                value.update({"Id": self.identifier(), "Created": "2026-11-01", "Internal": "--internal" in argv, "EnableIPv6": False, "IPAM": {}, "Containers": {}})
            else:
                value["CreatedAt"] = "2026-11-01"
            self.items[kind][value["Name"]] = value
            return (value.get("Id") or value["Name"]).encode()
        elif argv[0] == "compose":
            if "config" in argv:
                assert "--profile" in argv and argv[argv.index("--profile") + 1] == "*"
                return admin.canonical(self.administrator.compose()[0])
            if "create" in argv:
                assert "--profile" not in argv
                value = self.container(argv[-1])
                self.items["container"][value["Id"]] = value
        elif argv[:2] in (["container", "start"], ["container", "stop"], ["container", "wait"], ["container", "logs"], ["container", "rm"]):
            value = self.items["container"][argv[-1]]
            if argv[1] == "start":
                value["State"]["Running"] = True
            elif argv[1] == "stop":
                value["State"]["Running"] = False
            elif argv[1] == "wait":
                value["State"]["Running"] = False
                return b"0\n"
            elif argv[1] == "logs":
                service = value["Name"].split("-")[-1]
                if service == "preflight":
                    return admin.canonical({"status": "compatible", "expectedSchemaVersion": self.administrator.release()[1]["schemaVersionExpected"]})
                if service == "parserVerify":
                    return b'{"profile":"linux-container-bubblewrap-v1","status":"available"}'
                if service == "identity" and self.administrator.state.get("identityOperation") == "library-publisher-status":
                    return admin.canonical(self.publisher_status)
                return b"fixed success"
            elif argv[1] == "rm":
                del self.items["container"][argv[-1]]
        elif argv[:2] == ["container", "exec"]:
            if "psql" in argv:
                sql = options["input_data"].decode()
                if "json_build_object('safe'" in sql:
                    return admin.canonical({"safe": self.role_safe})
                if "json_build_object('fresh'" in sql:
                    return b'{"fresh":true}'
                if "json_build_object('quiet'" in sql:
                    return b'{"quiet":true}'
                if "json_agg(c.relname" in sql:
                    return b'["schema_migrations","document_versions"]'
                if "'rows', count(*)" in sql:
                    return admin.canonical({"rows": 2 if self.state_changed else 1, "digest": "a" * 32})
                if "'relations'" in sql:
                    return b'{"relations":[],"columns":[],"functions":[],"schema":["postgres","acl"]}'
                if "ORDER BY version) FROM workbench.schema_migrations" in sql:
                    return admin.canonical(self.administrator.release()[1]["migrationManifest"])
                return b""
            if "pg_dump" in argv:
                if "--version" in argv:
                    return b"pg_dump (PostgreSQL) 17.11\n"
                options["output_file"].write(self.archive)
            elif "pg_restore" in argv:
                if "--version" in argv:
                    return b"pg_restore (PostgreSQL) 17.11\n"
                assert options["input_file"].read() == self.archive
        return b""


class LifecycleTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(dir="/tmp")
        self.root = Path(self.temporary.name)
        self.root.chmod(0o700)
        self.package = self.root / "package"
        self.package.mkdir()
        (self.package / "security").mkdir()
        (self.package / "security" / "seccomp.json").write_text('{"syscalls":[]}')
        (self.package / "release-manifest.json").write_bytes(admin.canonical(release()))
        self.descriptors = {str(self.package): release()}
        self.verify = patch.object(admin, "verify_package", side_effect=lambda value: copy.deepcopy(self.descriptors[str(value)]))
        self.verify.start()
        self.chown = patch.object(admin.os, "fchown")
        self.chown.start()
        self.config = self.root / "input.json"
        admin.exclusive_write(self.config, admin.canonical({"schemaVersion": 1, "publicOrigin": "https://workspace.example.test", "oidcIssuer": "https://identity.example.test", "oidcClientId": "client", "apiPort": 4310}))
        self.secret = self.root / "secret"
        admin.exclusive_write(self.secret, b"private synthetic secret")
        self.installation = self.root / "installation"
        admin.initialize(self.installation, self.package, self.config, self.secret)
        original = admin.read_leaf
        # Nonroot unit runner cannot chown; production always verifies actual fixed UIDs.
        self.reader = patch.object(admin, "read_leaf", side_effect=lambda path, **kwargs: original(path, **{**kwargs, "owner": os.geteuid() if kwargs.get("owner") in (999, 10001) else kwargs.get("owner")}))
        self.reader.start()
        self.engine = FakeEngine()
        self.admin = admin.Administrator(self.installation, self.engine)
        self.engine.administrator = self.admin

    def tearDown(self):
        self.reader.stop()
        self.chown.stop()
        self.verify.stop()
        self.temporary.cleanup()

    def test_install_is_explicit_stopped_and_does_not_seed_identity(self):
        self.assertEqual(self.engine.calls, [])
        self.admin.install()
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertNotIn("identity", self.admin.state["receipts"])
        self.assertTrue(any("migrate" == call[-1] for call in self.engine.calls))
        self.assertTrue(all("down" not in call and "--force" not in call and "--remove-orphans" not in call for call in self.engine.calls))
        with self.assertRaises(admin.Refused):
            self.admin.install()

    def test_start_stop_backup_and_restore_preserve_binary_bytes_and_private_custody(self):
        self.admin.install()
        self.admin.start()
        self.assertEqual(self.admin.state["phase"], "running")
        directory = self.root / "backup"
        result = self.admin.backup(directory)
        self.assertEqual(result["archiveSha256"], admin.sha(self.engine.archive))
        self.assertEqual((directory / "archive.dump").read_bytes(), self.engine.archive)
        self.assertEqual((directory / "archive.dump").stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.admin.state["phase"], "stopped")
        original_volume = self.admin.state["receipts"]["volume"]["identifier"]
        other = self.root / "restored"
        admin.initialize(other, self.package, self.config, self.secret)
        restored = admin.Administrator(other, self.engine)
        self.engine.administrator = restored
        restored.restore(directory)
        self.assertEqual(restored.state["phase"], "stopped")
        self.assertNotEqual(restored.state["receipts"]["volume"]["identifier"], original_volume)
        self.assertNotIn("api", restored.state["receipts"])

    def test_pending_creation_crash_is_never_adopted_or_resumed(self):
        self.engine.fail = lambda argv: argv[:2] == ["network", "create"]
        with self.assertRaises(admin.Refused):
            self.admin.install()
        self.assertEqual(self.admin.state["pending"]["operation"], "create-data")
        self.engine.fail = None
        calls = len(self.engine.calls)
        with self.assertRaises(admin.Refused):
            self.admin.install()
        self.assertEqual(len(self.engine.calls), calls)

    def test_post_start_snapshot_drift_remains_refused_with_fixed_mac_field_reason(self):
        original = self.engine.run

        def changed_after_start(argv, **kwargs):
            result = original(argv, **kwargs)
            if argv[:2] == ["container", "start"]:
                item = self.engine.items["container"][argv[-1]]
                if item["Name"].endswith("-postgres"):
                    item["Config"]["MacAddress"] = "private synthetic metadata"
            return result

        with patch.object(self.engine, "run", side_effect=changed_after_start), self.assertRaises(admin.Refused) as refused:
            self.admin.install()
        self.assertEqual(refused.exception.reason, "owned-config-mac-address")
        self.assertEqual(self.admin.state["phase"], "initialized")
        self.assertIsNone(self.admin.state["pending"])
        self.assertEqual(sum(value["kind"] == "container" for value in self.admin.state["receipts"].values()), 1)
        self.assertNotIn("private", admin.refusal_diagnostic(refused.exception))

    def test_equivalent_mount_permutation_preserves_identity_but_authority_changes_refuse(self):
        self.admin.install()
        identifier = self.admin.state["receipts"]["postgres"]["identifier"]
        item = self.engine.items["container"][identifier]
        expected = copy.deepcopy(self.admin.state["receipts"]["postgres"]["snapshot"])
        item["Mounts"].reverse()
        self.assertEqual(admin.resource_snapshot("container", self.admin.owned("postgres")), expected)
        self.assertEqual(len(self.admin.owned("postgres")["Mounts"]), 2)
        bind = next(mount for mount in item["Mounts"] if mount["Type"] == "bind")
        bind["RW"] = True
        with self.assertRaises(admin.Refused) as refused:
            self.admin.owned("postgres")
        self.assertEqual(refused.exception.reason, "owned-mount-rw")
        bind["RW"] = False
        original_source = bind["Source"]
        bind["Source"] = "/private/substituted-secret"
        with self.assertRaises(admin.Refused) as refused:
            self.admin.owned("postgres")
        self.assertEqual(refused.exception.reason, "owned-mount-source")
        bind["Source"] = original_source
        self.assertEqual(admin.resource_snapshot("container", self.admin.owned("postgres")), expected)

    def test_duplicate_mount_destination_is_refused_even_with_unchanged_count(self):
        self.admin.install()
        identifier = self.admin.state["receipts"]["postgres"]["identifier"]
        item = self.engine.items["container"][identifier]
        item["Mounts"][1] = copy.deepcopy(item["Mounts"][0])
        with self.assertRaises(admin.Refused) as refused:
            self.admin.owned("postgres")
        self.assertEqual(refused.exception.reason, "owned-mount-shape")

    def test_complete_ulimit_permutation_is_stable_but_limit_changes_refuse(self):
        nofile = {"Name": "nofile", "Soft": 1024, "Hard": 2048, "Unknown": "retained"}
        nproc = {"Name": "nproc", "Soft": 4096, "Hard": 8192}
        original_container = self.engine.container

        def with_daemon_defaults(service):
            item = original_container(service)
            item["HostConfig"]["Ulimits"] = [copy.deepcopy(nproc), copy.deepcopy(nofile)]
            return item

        with patch.object(self.engine, "container", side_effect=with_daemon_defaults):
            self.admin.install()
        identifier = self.admin.state["receipts"]["postgres"]["identifier"]
        item = self.engine.items["container"][identifier]
        expected = copy.deepcopy(self.admin.state["receipts"]["postgres"]["snapshot"])
        item["HostConfig"]["Ulimits"].reverse()
        self.assertEqual(admin.resource_snapshot("container", self.admin.owned("postgres")), expected)
        self.assertEqual(expected["HostConfig"]["Ulimits"][0], nofile)
        for field in ("Soft", "Hard", "Unknown"):
            selected = next(value for value in item["HostConfig"]["Ulimits"] if value["Name"] == "nofile")
            original = selected[field]
            selected[field] = "changed" if field == "Unknown" else original + 1
            with self.assertRaises(admin.Refused) as refused:
                self.admin.owned("postgres")
            self.assertEqual(refused.exception.reason, "owned-host-ulimits")
            selected[field] = original
        removed = item["HostConfig"]["Ulimits"].pop()
        with self.assertRaises(admin.Refused):
            self.admin.owned("postgres")
        item["HostConfig"]["Ulimits"].append(removed)
        item["HostConfig"]["Ulimits"].append({"Name": "stack", "Soft": 1, "Hard": 2})
        with self.assertRaises(admin.Refused):
            self.admin.owned("postgres")

    def test_engine_clearing_safe_oom_pointer_after_start_preserves_owned_identity(self):
        original_container = self.engine.container
        original_run = self.engine.run

        def created_with_false(service):
            item = original_container(service)
            item["HostConfig"]["OomKillDisable"] = False
            return item

        def clear_unsupported_pointer(argv, **kwargs):
            result = original_run(argv, **kwargs)
            if argv[:2] == ["container", "start"]:
                self.engine.items["container"][argv[-1]]["HostConfig"]["OomKillDisable"] = None
            return result

        with patch.object(self.engine, "container", side_effect=created_with_false), patch.object(self.engine, "run", side_effect=clear_unsupported_pointer):
            self.admin.install()
            self.admin.start()
        self.assertEqual(self.admin.state["phase"], "running")
        for service in ("postgres", "api", "ingestion"):
            self.assertIsNone(self.admin.owned(service)["HostConfig"]["OomKillDisable"])
            self.assertIs(self.admin.state["receipts"][service]["snapshot"]["HostConfig"]["OomKillDisable"], False)

    def test_oom_kill_disable_true_is_refused_by_snapshot_and_independent_effective_policy(self):
        self.admin.install()
        identifier = self.admin.state["receipts"]["postgres"]["identifier"]
        item = self.engine.items["container"][identifier]
        item["HostConfig"]["OomKillDisable"] = True
        with self.assertRaises(admin.Refused) as refused:
            self.admin.owned("postgres")
        self.assertEqual(refused.exception.reason, "owned-host-oom-kill-disable")
        with self.assertRaises(admin.Refused) as refused:
            self.admin.assert_container_policy("postgres", copy.deepcopy(item))
        self.assertEqual(refused.exception.reason, "owned-host-oom-kill-disable")
    def test_readiness_reports_owned_postgres_exit_and_bounded_running_timeout(self):
        self.admin.install()
        identifier = self.admin.state["receipts"]["postgres"]["identifier"]
        state = self.engine.items["container"][identifier]["State"]
        original = self.engine.run

        def not_ready(argv, **kwargs):
            if "pg_isready" in argv:
                raise admin.Refused()
            return original(argv, **kwargs)

        state.update({"Running": False, "ExitCode": 1})
        with patch.object(self.engine, "run", side_effect=not_ready), self.assertRaises(admin.Refused) as refused:
            self.admin.wait_database()
        self.assertEqual(refused.exception.reason, "postgres-exit-1")
        state.update({"Running": True, "ExitCode": 0})
        with patch.object(self.engine, "run", side_effect=not_ready), patch.object(admin.time, "sleep"), self.assertRaises(admin.Refused) as refused:
            self.admin.wait_database()
        self.assertEqual(refused.exception.reason, "postgres-readiness-timeout")

    def test_sql_transport_failure_has_only_fixed_sql_stage(self):
        self.admin.install()
        original = self.engine.run

        def sql_failure(argv, **kwargs):
            if "psql" in argv:
                raise OSError("private database error and input path")
            return original(argv, **kwargs)

        with patch.object(self.engine, "run", side_effect=sql_failure), self.assertRaises(admin.Refused) as refused:
            self.admin.sql("SELECT 1;")
        self.assertEqual(refused.exception.reason, "postgres-sql")
        self.assertNotIn("private", admin.refusal_diagnostic(refused.exception))

    def test_existing_volume_or_container_names_are_not_adopted(self):
        name = self.admin.state["resources"]["postgresVolumeName"]
        self.engine.items["volume"][name] = {"Name": name}
        with self.assertRaises(admin.Refused):
            self.admin.install()
        self.assertNotIn("volume", self.admin.state["receipts"])

    def test_captured_resource_replacement_and_unsafe_container_drift_refused(self):
        self.admin.install()
        self.admin.start()
        item = self.engine.items["container"][self.admin.state["receipts"]["api"]["identifier"]]
        item["HostConfig"]["Privileged"] = True
        with self.assertRaises(admin.Refused):
            self.admin.stop()
        self.assertTrue(item["State"]["Running"])

    def test_foreign_network_endpoint_and_extra_volume_consumer_refused(self):
        self.admin.install()
        network = self.engine.items["network"][self.admin.state["resources"]["dataNetworkName"]]
        network["Containers"] = {"f" * 64: {}}
        with self.assertRaises(admin.Refused):
            self.admin.start()
        self.assertNotIn("api", self.admin.state["receipts"])

    def test_migration_failure_leaves_stopped_recovery_required(self):
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.install()
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        with self.assertRaises(admin.Refused):
            self.admin.start()

    def test_backup_refuses_role_drift_and_archive_corruption_without_resuming(self):
        self.admin.install()
        self.admin.start()
        self.engine.role_safe = False
        with self.assertRaises(admin.Refused):
            self.admin.backup(self.root / "refused")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.engine.role_safe = True
        directory = self.root / "backup"
        self.admin.backup(directory)
        (directory / "archive.dump").write_bytes(b"PGDMPchanged")
        with self.assertRaises(admin.Refused):
            admin.verify_backup(directory)

    def test_restore_requires_identical_state_and_acl_fingerprint(self):
        self.admin.install()
        directory = self.root / "backup"
        self.admin.backup(directory)
        other = self.root / "restored"
        admin.initialize(other, self.package, self.config, self.secret)
        restored = admin.Administrator(other, self.engine)
        self.engine.administrator = restored
        self.engine.state_changed = True
        with self.assertRaises(admin.Refused):
            restored.restore(directory)
        self.assertEqual(restored.state["phase"], "recovery-required")
        self.assertNotIn("api", restored.state["receipts"])

    def test_restore_streams_exact_verified_bytes_even_if_archive_path_changes(self):
        self.admin.install()
        directory = self.root / "backup"
        self.admin.backup(directory)
        other = self.root / "restored"
        admin.initialize(other, self.package, self.config, self.secret)
        restored = admin.Administrator(other, self.engine)
        self.engine.administrator = restored
        original = restored.prepare_database

        def substituted_after_verification():
            original()
            (directory / "archive.dump").write_bytes(b"PGDMPsubstituted SQL archive")

        restored.prepare_database = substituted_after_verification
        # FakeEngine asserts actual pg_restore stdin == original archive, not replaced path.
        with self.assertRaises(admin.Refused):
            restored.restore(directory)
        self.assertTrue(any("pg_restore" in call and "--single-transaction" in call for call in self.engine.calls))
        self.assertEqual(restored.state["phase"], "recovery-required")

    def candidate(self, schema=13):
        path = self.root / "candidate"
        path.mkdir()
        (path / "security").mkdir()
        (path / "security" / "seccomp.json").write_text('{"syscalls":[]}')
        value = release("2", "3", schema)
        (path / "release-manifest.json").write_bytes(admin.canonical(value))
        self.descriptors[str(path)] = value
        return path

    def test_same_schema_upgrade_keeps_recovery_point_and_requires_explicit_start(self):
        self.admin.install()
        self.admin.start()
        candidate = self.candidate()
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["package"], str(candidate))
        self.assertIn("recoveryPoint", self.admin.state["previousRelease"])
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3")["imageId"])

    def test_upgrade_rejects_changed_or_extended_migration_history_before_quiescing(self):
        self.admin.install()
        self.admin.start()
        candidate = self.candidate()
        self.descriptors[str(candidate)]["migrationManifest"][0]["sha256"] = "0" * 64
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "running")
        self.assertFalse((self.root / "upgrade-backup").exists())

    def test_exact_schema13_to14_upgrade_preserves_old_recovery_and_stays_stopped(self):
        self.admin.install()
        self.admin.start()
        candidate = self.candidate(14)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 13)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 14)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 13)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 14)["imageId"])

    def schema14_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=14))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-14 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema14_to15_upgrade_retains_stopped_schema14_recovery_point(self):
        self.schema14_installation()
        candidate = self.candidate(15)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 14)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 15)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 14)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 15)["imageId"])

    def test_schema15_migration_failure_preserves_schema14_backup_and_stopped_recovery_required_state(self):
        self.schema14_installation()
        candidate = self.candidate(15)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 14)

    def test_schema14_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema14_installation()
        candidate = self.candidate(15)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((15, [{**item, "sha256": "0" * 64} if item["version"] == 14 else item for item in release(schema=15)["migrationManifest"]]),
                               (16, release(schema=16)["migrationManifest"]),
                               (13, release(schema=13)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema15_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=15))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-15 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema15_to16_upgrade_retains_stopped_schema15_recovery_point(self):
        self.schema15_installation()
        candidate = self.candidate(16)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 15)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 16)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 15)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 16)["imageId"])

    def test_schema16_migration_failure_preserves_schema15_backup_and_stopped_recovery_required_state(self):
        self.schema15_installation()
        candidate = self.candidate(16)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 15)

    def test_schema15_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema15_installation()
        candidate = self.candidate(16)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((16, [{**item, "sha256": "0" * 64} if item["version"] == 15 else item for item in release(schema=16)["migrationManifest"]]),
                               (17, release(schema=17)["migrationManifest"]),
                               (14, release(schema=14)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema16_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=16))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-16 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema16_to17_upgrade_retains_stopped_schema16_recovery_point(self):
        self.schema16_installation()
        candidate = self.candidate(17)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 16)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 17)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 16)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 17)["imageId"])

    def test_schema17_migration_failure_preserves_schema16_backup_and_stopped_recovery_required_state(self):
        self.schema16_installation()
        candidate = self.candidate(17)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 16)

    def test_schema16_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema16_installation()
        candidate = self.candidate(17)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((17, [{**item, "sha256": "0" * 64} if item["version"] == 16 else item for item in release(schema=17)["migrationManifest"]]),
                               (18, release(schema=18)["migrationManifest"]),
                               (15, release(schema=15)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema17_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=17))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-17 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema17_to18_upgrade_retains_stopped_schema17_recovery_point(self):
        self.schema17_installation()
        candidate = self.candidate(18)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 17)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 18)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 17)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 18)["imageId"])

    def test_schema18_migration_failure_preserves_schema17_backup_and_stopped_recovery_required_state(self):
        self.schema17_installation()
        candidate = self.candidate(18)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 17)

    def test_schema17_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema17_installation()
        candidate = self.candidate(18)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((18, [{**item, "sha256": "0" * 64} if item["version"] == 17 else item for item in release(schema=18)["migrationManifest"]]),
                               (19, release(schema=19)["migrationManifest"]),
                               (16, release(schema=16)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema18_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=18))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-18 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema18_to19_upgrade_retains_stopped_schema18_recovery_point(self):
        self.schema18_installation()
        candidate = self.candidate(19)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 18)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 19)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 18)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 19)["imageId"])

    def test_schema19_migration_failure_preserves_schema18_backup_and_stopped_recovery_required_state(self):
        self.schema18_installation()
        candidate = self.candidate(19)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 18)

    def test_schema18_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema18_installation()
        candidate = self.candidate(19)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((19, [{**item, "sha256": "0" * 64} if item["version"] == 18 else item for item in release(schema=19)["migrationManifest"]]),
                               (20, release(schema=20)["migrationManifest"]),
                               (17, release(schema=17)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema19_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=19))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-19 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema19_to20_upgrade_retains_stopped_schema19_recovery_point(self):
        self.schema19_installation()
        candidate = self.candidate(20)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 19)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 20)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 19)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 20)["imageId"])

    def test_schema20_migration_failure_preserves_schema19_backup_and_stopped_recovery_required_state(self):
        self.schema19_installation()
        candidate = self.candidate(20)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 19)

    def test_schema19_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema19_installation()
        candidate = self.candidate(20)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((20, [{**item, "sha256": "0" * 64} if item["version"] == 19 else item for item in release(schema=20)["migrationManifest"]]),
                               (21, release(schema=21)["migrationManifest"]),
                               (18, release(schema=18)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema20_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=20))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-20 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema20_to21_upgrade_retains_stopped_schema20_recovery_point(self):
        self.schema20_installation()
        candidate = self.candidate(21)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 20)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 21)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 20)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 21)["imageId"])

    def test_schema21_migration_failure_preserves_schema20_backup_and_stopped_recovery_required_state(self):
        self.schema20_installation()
        candidate = self.candidate(21)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 20)

    def test_schema20_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema20_installation()
        candidate = self.candidate(21)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((21, [{**item, "sha256": "0" * 64} if item["version"] == 20 else item for item in release(schema=21)["migrationManifest"]]),
                               (22, release(schema=22)["migrationManifest"]),
                               (19, release(schema=19)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema21_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=21))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-21 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema21_to22_upgrade_retains_stopped_schema21_recovery_point(self):
        self.schema21_installation()
        candidate = self.candidate(22)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 21)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 22)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 21)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 22)["imageId"])

    def test_schema22_migration_failure_preserves_schema21_backup_and_stopped_recovery_required_state(self):
        self.schema21_installation()
        candidate = self.candidate(22)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 21)

    def test_schema21_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema21_installation()
        candidate = self.candidate(22)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((22, [{**item, "sha256": "0" * 64} if item["version"] == 21 else item for item in release(schema=22)["migrationManifest"]]),
                               (23, release(schema=23)["migrationManifest"]),
                               (20, release(schema=20)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema22_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=22))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-22 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema22_to23_upgrade_retains_stopped_schema22_recovery_point(self):
        self.schema22_installation()
        candidate = self.candidate(23)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 22)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 23)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 22)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 23)["imageId"])

    def test_schema23_migration_failure_preserves_schema22_backup_and_stopped_recovery_required_state(self):
        self.schema22_installation()
        candidate = self.candidate(23)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 22)

    def test_schema22_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema22_installation()
        candidate = self.candidate(23)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((23, [{**item, "sha256": "0" * 64} if item["version"] == 22 else item for item in release(schema=23)["migrationManifest"]]),
                               (24, release(schema=24)["migrationManifest"]),
                               (21, release(schema=21)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema23_installation(self):
        descriptor = self.descriptors[str(self.package)]
        descriptor.update(release(schema=23))
        (self.package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        # A fresh schema-23 installation is selected deliberately; no old journal is relabelled.
        self.admin._release_cache = None
        self.admin.state["packageSha256"] = admin.sha(admin.canonical(descriptor))
        self.admin.save()
        self.admin.install()
        self.admin.start()

    def test_exact_schema23_to24_upgrade_retains_stopped_schema23_recovery_point(self):
        self.schema23_installation()
        candidate = self.candidate(24)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 23)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 24)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 23)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 24)["imageId"])

    def test_schema24_migration_failure_preserves_schema23_backup_and_stopped_recovery_required_state(self):
        self.schema23_installation()
        candidate = self.candidate(24)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 23)

    def test_schema23_upgrade_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.schema23_installation()
        candidate = self.candidate(24)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((24, [{**item, "sha256": "0" * 64} if item["version"] == 23 else item for item in release(schema=24)["migrationManifest"]]),
                               (25, release(schema=25)["migrationManifest"]),
                               (22, release(schema=22)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def schema24_installation(self):
        # Deliberately initialize a separate schema24 package/journal before installing anything.
        self.assertEqual(self.admin.state["phase"], "initialized")
        self.assertEqual(self.engine.calls, [])
        package = self.root / "schema24-package"
        package.mkdir()
        (package / "security").mkdir()
        (package / "security" / "seccomp.json").write_text('{"syscalls":[]}')
        descriptor = release(schema=24)
        (package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        self.descriptors[str(package)] = descriptor
        self.package = package
        self.installation = self.root / "schema24-installation"
        admin.initialize(self.installation, package, self.config, self.secret)
        self.admin = admin.Administrator(self.installation, self.engine)
        self.engine.administrator = self.admin
        self.admin.install()
        self.admin.start()

    def test_exact_schema24_to25_upgrade_keeps_schema24_backup_and_selects25_only_after_explicit_start(self):
        self.schema24_installation()
        candidate = self.candidate(25)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["package"], str(candidate))
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 24)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 25)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(previous["migrationManifest"], release(schema=24)["migrationManifest"])
        self.assertEqual(previous["sourceCommit"], release(schema=24)["sourceCommit"])
        self.assertEqual(previous["imageId"], release(schema=24)["imageId"])
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertNotIn("ingestion", self.admin.state["receipts"])
        self.assertEqual(self.admin.owned("migrate")["Image"], release("2", "3", 25)["imageId"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 25)["imageId"])
        self.assertEqual(self.admin.owned("ingestion")["Image"], release("2", "3", 25)["imageId"])

    def test_schema25_migration_failure_keeps_schema24_backup_and_no_running_api(self):
        self.schema24_installation()
        candidate = self.candidate(25)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertNotIn("ingestion", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(previous["migrationManifest"], release(schema=24)["migrationManifest"])
        self.assertEqual(previous["imageId"], release(schema=24)["imageId"])
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 24)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 25)
        self.assertFalse(any("pg_restore" in call and "--version" not in call for call in self.engine.calls))
        with self.assertRaises(admin.Refused):
            self.admin.start()

    def test_schema24_upgrade_refuses_changed_prefix_skip26_and_downgrade23_before_backup(self):
        self.schema24_installation()
        candidate = self.candidate(25)
        descriptor = self.descriptors[str(candidate)]
        before = len(self.engine.calls)
        for schema, ledger in ((25, [{**item, "sha256": "0" * 64} if item["version"] == 24 else item for item in release(schema=25)["migrationManifest"]]),
                               (26, release(schema=26)["migrationManifest"]),
                               (23, release(schema=23)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertEqual(self.admin.state["package"], str(self.package))
                self.assertFalse((self.root / "refused-backup").exists())
                self.assertEqual(len(self.engine.calls), before)

    def reader_upgrade_installation(self, schema):
        # Initialize a separate prior release package and journal.
        self.assertEqual(self.admin.state["phase"], "initialized")
        self.assertEqual(self.engine.calls, [])
        package = self.root / f"schema{schema}-package"
        package.mkdir()
        (package / "security").mkdir()
        (package / "security" / "seccomp.json").write_text('{"syscalls":[]}')
        descriptor = release(schema=schema)
        (package / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        self.descriptors[str(package)] = descriptor
        self.package = package
        self.installation = self.root / f"schema{schema}-installation"
        admin.initialize(self.installation, package, self.config, self.secret)
        self.admin = admin.Administrator(self.installation, self.engine)
        self.engine.administrator = self.admin
        self.admin.install()
        self.admin.start()

    def test_schema26_to27_upgrade_retains_schema26_backup_and_stops_before_start(self):
        self.reader_upgrade_installation(26)
        candidate = self.candidate(27)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 26)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 27)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(previous["migrationManifest"], release(schema=26)["migrationManifest"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 27)["imageId"])

    def test_exact_schema25_to26_upgrade_keeps_schema25_backup_and_selects26_only_after_explicit_start(self):
        self.reader_upgrade_installation(25)
        candidate = self.candidate(26)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["package"], str(candidate))
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 25)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 26)
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(previous["migrationManifest"], release(schema=25)["migrationManifest"])
        self.assertEqual(previous["sourceCommit"], release(schema=25)["sourceCommit"])
        self.assertEqual(previous["imageId"], release(schema=25)["imageId"])
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertNotIn("ingestion", self.admin.state["receipts"])
        self.assertEqual(self.admin.owned("migrate")["Image"], release("2", "3", 26)["imageId"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], release("2", "3", 26)["imageId"])
        self.assertEqual(self.admin.owned("ingestion")["Image"], release("2", "3", 26)["imageId"])

    def test_schema26_migration_failure_keeps_schema25_backup_and_no_running_api(self):
        self.reader_upgrade_installation(25)
        candidate = self.candidate(26)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertNotIn("ingestion", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(previous["migrationManifest"], release(schema=25)["migrationManifest"])
        self.assertEqual(previous["imageId"], release(schema=25)["imageId"])
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 25)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 26)
        self.assertFalse(any("pg_restore" in call and "--version" not in call for call in self.engine.calls))
        with self.assertRaises(admin.Refused):
            self.admin.start()

    def test_schema25_upgrade_refuses_changed_prefix_skip27_and_downgrade24_before_backup(self):
        self.reader_upgrade_installation(25)
        candidate = self.candidate(26)
        descriptor = self.descriptors[str(candidate)]
        before = len(self.engine.calls)
        for schema, ledger in ((26, [{**item, "sha256": "0" * 64} if item["version"] == 25 else item for item in release(schema=26)["migrationManifest"]]),
                               (27, release(schema=27)["migrationManifest"]),
                               (24, release(schema=24)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertEqual(self.admin.state["package"], str(self.package))
                self.assertFalse((self.root / "refused-backup").exists())
                self.assertEqual(len(self.engine.calls), before)

    def test_same_schema25_replacement_retains_exact_ledger_and_stopped_recovery(self):
        self.schema24_installation()
        candidate = self.candidate(25)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.admin.start()
        replacement = self.root / "replacement25"
        replacement.mkdir()
        (replacement / "security").mkdir()
        (replacement / "security" / "seccomp.json").write_text('{"syscalls":[]}')
        descriptor = release("4", "5", 25)
        (replacement / "release-manifest.json").write_bytes(admin.canonical(descriptor))
        self.descriptors[str(replacement)] = descriptor
        self.admin.upgrade(replacement, self.root / "same-schema-backup")
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertEqual(self.admin.state["previousRelease"]["fromSchema"], 25)
        self.assertEqual(self.admin.state["previousRelease"]["toSchema"], 25)
        previous, _ = admin.verify_backup(self.root / "same-schema-backup")
        self.assertEqual(previous["migrationManifest"], release("2", "3", 25)["migrationManifest"])
        self.assertEqual(previous["imageId"], release("2", "3", 25)["imageId"])
        self.assertNotIn("api", self.admin.state["receipts"])
        self.admin.start()
        self.assertEqual(self.admin.owned("api")["Image"], descriptor["imageId"])

    def test_schema_transition_refuses_changed_prefix_skips_and_downgrades_before_backup(self):
        self.admin.install()
        self.admin.start()
        candidate = self.candidate(14)
        descriptor = self.descriptors[str(candidate)]
        for schema, ledger in ((14, [{**item, "sha256": "0" * 64} if item["version"] == 13 else item for item in release(schema=14)["migrationManifest"]]),
                               (15, release(schema=15)["migrationManifest"]),
                               (12, release(schema=12)["migrationManifest"])):
            with self.subTest(schema=schema):
                descriptor["schemaVersionExpected"] = schema
                descriptor["migrationManifest"] = ledger
                with self.assertRaises(admin.Refused):
                    self.admin.upgrade(candidate, self.root / "refused-backup")
                self.assertEqual(self.admin.state["phase"], "running")
                self.assertFalse((self.root / "refused-backup").exists())

    def test_schema14_migration_failure_keeps_schema13_backup_and_no_running_api(self):
        self.admin.install()
        self.admin.start()
        candidate = self.candidate(14)
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        previous, _ = admin.verify_backup(self.root / "upgrade-backup")
        self.assertEqual(len(previous["migrationManifest"]), 13)

    def test_library_publisher_refuses_old_runtime_before_reading_private_input(self):
        self.admin.install()
        before = len(self.engine.calls)
        for operation in ("library-publisher", "library-publisher-status"):
            with self.assertRaises(admin.Refused):
                self.admin.identity(operation, self.root / "absent-private-input")
        self.assertEqual(len(self.engine.calls), before)
        self.assertEqual(self.admin.state["phase"], "stopped")

    def test_library_publisher_status_projects_only_validated_revision_and_active_after_cleanup(self):
        self.admin.install()
        candidate = self.candidate(14)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        data = self.root / "publisher-status.json"
        admin.exclusive_write(data, b'{"operator":"synthetic","firmId":"owned-firm","principalId":"owned-principal"}')
        self.engine.publisher_status = {"revision": 7, "active": False}
        self.assertEqual(self.admin.identity("library-publisher-status", data), {"publisher": {"revision": 7, "active": False}})
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertFalse((self.installation / "secrets" / "identity-input").exists())
        self.assertNotIn("identity", self.admin.state["receipts"])

    def test_library_publisher_status_refuses_extra_private_output_without_echoing_it(self):
        self.admin.install()
        candidate = self.candidate(14)
        self.admin.upgrade(candidate, self.root / "upgrade-backup")
        data = self.root / "publisher-status.json"
        admin.exclusive_write(data, b'{"operator":"synthetic","firmId":"owned-firm","principalId":"owned-principal"}')
        self.engine.publisher_status = {"revision": 1, "active": True, "private": "NEVER-ECHO-OWNED-SYNTHETIC"}
        with self.assertRaises(admin.Refused) as caught:
            self.admin.identity("library-publisher-status", data)
        self.assertNotIn("NEVER-ECHO", str(caught.exception))
        self.assertEqual(self.admin.state["phase"], "recovery-required")

    def test_upgrade_failure_does_not_restart_old_image_or_restore_in_place(self):
        self.admin.install()
        candidate = self.candidate()
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-migrate")
        with self.assertRaises(admin.Refused):
            self.admin.upgrade(candidate, self.root / "upgrade-backup")
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertTrue((self.root / "upgrade-backup" / "backup.json").exists())

    def test_identity_is_explicit_stopped_and_command_is_allowlisted(self):
        self.admin.install()
        data = self.root / "identity.json"
        admin.exclusive_write(data, b'{"operator":"synthetic"}')
        self.admin.identity("link", data)
        self.assertEqual(self.admin.state["phase"], "stopped")
        self.assertNotIn("identity", self.admin.state["receipts"])
        self.assertFalse((self.installation / "secrets" / "identity-input").exists())
        with self.assertRaises(admin.Refused):
            self.admin.identity("arbitrary-command", data)

    def test_each_identity_operation_binds_private_bytes_to_one_finite_operator(self):
        self.admin.install()
        data = self.root / "identity.json"
        inputs = {
            "provision": {"operator": "synthetic", "principalId": "owned-principal", "firmId": "owned-firm", "displayName": "Owned fixture", "createFirm": True},
            "link": {"operator": "synthetic", "principalId": "owned-principal", "firmId": "owned-firm", "issuer": "https://identity.example.test", "subject": "private synthetic subject"},
            "principal-active": {"operator": "synthetic", "principalId": "owned-principal", "active": False},
            "firm-active": {"operator": "synthetic", "firmId": "owned-firm", "active": False},
            "identity-active": {"operator": "synthetic", "issuer": "https://identity.example.test", "subject": "private synthetic subject", "active": False},
        }
        original = self.engine.run
        observed = []

        def checked_operator(argv, **kwargs):
            if argv[0] == "compose" and "create" in argv and argv[-1] == "identity":
                private = self.installation / "secrets" / "identity-input"
                operation = self.admin.state["identityOperation"]
                expected = admin.canonical(inputs[operation])
                self.assertEqual(private.read_bytes(), expected)
                self.assertEqual(private.stat().st_mode & 0o777, 0o400)
                command = self.admin.compose()[0]["services"]["identity"]["command"]
                self.assertEqual(command, ["identity", operation, "/run/secrets/identity"])
                observed.append(operation)
            return original(argv, **kwargs)

        with patch.object(self.engine, "run", side_effect=checked_operator):
            for operation, value in inputs.items():
                with self.subTest(operation=operation):
                    raw = admin.canonical(value)
                    if data.exists():
                        data.unlink()
                    admin.exclusive_write(data, raw)
                    self.admin.identity(operation, data)
                    self.assertEqual(data.read_bytes(), raw)
                    self.assertEqual(self.admin.state["phase"], "stopped")
                    self.assertIsNone(self.admin.state["pending"])
                    self.assertNotIn("identity", self.admin.state["receipts"])
                    self.assertFalse((self.installation / "secrets" / "identity-input").exists())
                    self.assertNotIn("private synthetic subject", (self.installation / "state.json").read_text())
        self.assertEqual(observed, list(inputs))

    def test_identity_refuses_malformed_private_input_before_engine_or_journal_mutation(self):
        self.admin.install()
        data = self.root / "identity.json"
        for raw in (b"[]", b"null", b'{"active":true,"active":false}', b'{"active":NaN}', b"not-json"):
            with self.subTest(raw=raw):
                if data.exists():
                    data.unlink()
                admin.exclusive_write(data, raw)
                before = (self.installation / "state.json").read_bytes()
                calls = len(self.engine.calls)
                with self.assertRaises((admin.Refused, ValueError)):
                    self.admin.identity("identity-active", data)
                self.assertEqual((self.installation / "state.json").read_bytes(), before)
                self.assertEqual(len(self.engine.calls), calls)
                self.assertFalse((self.installation / "secrets" / "identity-input").exists())

    def test_revocation_requires_stopped_state_and_no_pending_operation(self):
        self.admin.install()
        data = self.root / "identity.json"
        admin.exclusive_write(data, b'{"operator":"synthetic","principalId":"owned","active":false}')
        self.admin.start()
        for operation in ("principal-active", "firm-active", "identity-active"):
            with self.subTest(operation=operation):
                calls = len(self.engine.calls)
                before = (self.installation / "state.json").read_bytes()
                with self.assertRaises(admin.Refused):
                    self.admin.identity(operation, data)
                self.assertEqual(len(self.engine.calls), calls)
                self.assertEqual((self.installation / "state.json").read_bytes(), before)
        self.admin.stop()
        self.admin.state["pending"] = {"operation": "interrupted-owned-operation", "id": "owned"}
        self.admin.save()
        calls = len(self.engine.calls)
        with self.assertRaises(admin.Refused):
            self.admin.identity("principal-active", data)
        self.assertEqual(len(self.engine.calls), calls)

    def test_failed_revocation_preserves_private_input_and_requires_recovery(self):
        self.admin.install()
        data = self.root / "identity.json"
        admin.exclusive_write(data, b'{"operator":"synthetic","principalId":"owned","active":false}')
        self.engine.fail = lambda argv: argv[:2] == ["container", "wait"] and self.engine.items["container"][argv[-1]]["Name"].endswith("-identity")
        with self.assertRaises(admin.Refused):
            self.admin.identity("principal-active", data)
        self.assertEqual(self.admin.state["phase"], "recovery-required")
        private = self.installation / "secrets" / "identity-input"
        self.assertEqual(private.read_bytes(), data.read_bytes())
        self.assertEqual(private.stat().st_mode & 0o777, 0o400)
        self.assertNotIn("api", self.admin.state["receipts"])
        self.assertNotIn("ingestion", self.admin.state["receipts"])
        calls = len(self.engine.calls)
        with self.assertRaises(admin.Refused):
            self.admin.identity("principal-active", data)
        self.assertEqual(len(self.engine.calls), calls)


class CustodyTests(unittest.TestCase):
    def test_identity_cli_accepts_only_the_native_bounded_operations(self):
        for operation in ("provision", "link", "principal-active", "firm-active", "identity-active"):
            with self.subTest(operation=operation):
                parsed = admin.arguments(["--installation", "/private/installation", "identity", "--operation", operation, "--input", "/private/input"])
                self.assertEqual(parsed.operation, operation)
                self.assertEqual(parsed.input, "/private/input")
        for operation in ("deactivate", "identity-active --force", "shell", ""):
            with self.subTest(operation=operation), self.assertRaises(admin.Refused):
                admin.arguments(["--installation", "/private/installation", "identity", "--operation", operation, "--input", "/private/input"])

    def test_only_none_and_literal_false_share_safe_oom_snapshot_form(self):
        missing = {"Mounts": [], "HostConfig": {"Unknown": "retained"}}
        false = {"Mounts": [], "HostConfig": {"OomKillDisable": False, "Unknown": "retained"}}
        none = {"Mounts": [], "HostConfig": {"OomKillDisable": None, "Unknown": "retained"}}
        self.assertEqual(admin.resource_snapshot("container", missing), admin.resource_snapshot("container", false))
        self.assertEqual(admin.resource_snapshot("container", none), admin.resource_snapshot("container", false))
        self.assertIsNone(none["HostConfig"]["OomKillDisable"])
        self.assertEqual(admin.resource_snapshot("container", none)["HostConfig"]["Unknown"], "retained")
        for value in (True, 0, 1, "false", [], {}):
            with self.subTest(value_type=type(value).__name__), self.assertRaises(admin.Refused) as refused:
                admin.resource_snapshot("container", {"Mounts": [], "HostConfig": {"OomKillDisable": value}})
            self.assertEqual(refused.exception.reason, "owned-host-oom-kill-disable")

    def test_mount_snapshot_retains_unknown_fields_and_rejects_invalid_destinations(self):
        mount = {"Destination": "/run/secrets/database", "Type": "bind", "Unknown": "retained private value"}
        item = {"Mounts": [mount], "HostConfig": {}}
        snapshot = admin.resource_snapshot("container", item)
        self.assertEqual(snapshot["Mounts"][0], mount)
        changed = copy.deepcopy(item)
        changed["Mounts"][0]["Unknown"] = "changed private value"
        self.assertNotEqual(admin.resource_snapshot("container", changed), snapshot)
        for destination in (None, "", "relative", "//run/secrets", "/run/../secrets", "/run/./secrets", "/run//secrets", "/run/secrets\x00"):
            with self.subTest(destination=destination), self.assertRaises(admin.Refused) as refused:
                admin.resource_snapshot("container", {"Mounts": [{"Destination": destination}]})
            self.assertEqual(refused.exception.reason, "owned-mount-shape")

    def test_ulimit_shape_none_and_all_values_remain_bound(self):
        base = {"Mounts": [], "HostConfig": {"Ulimits": None}}
        original = admin.resource_snapshot("container", base)
        self.assertIsNone(original["HostConfig"]["Ulimits"])
        for value in ([], [{"Name": "nofile", "Soft": 1, "Hard": 2}]):
            changed = admin.resource_snapshot("container", {"Mounts": [], "HostConfig": {"Ulimits": value}})
            self.assertNotEqual(original, changed)
        changed = admin.resource_snapshot("container", {"Mounts": [], "HostConfig": {"Ulimits": [{"Name": "nofile", "Soft": 1, "Hard": 2}]}})
        self.assertEqual(admin.snapshot_mismatch_reason("container", original, changed), "owned-host-ulimits-null-to-list")
        for value in ({}, "private malformed", [None], [{"Name": ""}], [{"Name": "../private"}],
                      [{"Name": "nofile"}], [{"Name": "nofile", "Soft": True, "Hard": 2}],
                      [{"Name": "nofile", "Soft": -2, "Hard": 2}],
                      [{"Name": "nofile", "Soft": 1, "Hard": 2}, {"Name": "nofile", "Soft": 3, "Hard": 4}],
                      [{"Name": "nofile", "Soft": 1, "Hard": 2}] * 65):
            with self.subTest(shape=type(value).__name__), self.assertRaises(admin.Refused) as refused:
                admin.resource_snapshot("container", {"Mounts": [], "HostConfig": {"Ulimits": value}})
            self.assertEqual(refused.exception.reason, "owned-host-ulimits")

    def test_known_hostconfig_fields_project_only_static_reasons_and_preserve_unknown_fallback(self):
        for field, expected in admin.HOST_CONFIG_FIELD_REASONS.items():
            before = {"Config": {}, "HostConfig": {field: "private original value"}, "Mounts": []}
            after = {"Config": {}, "HostConfig": {field: "private changed value"}, "Mounts": []}
            reason = admin.snapshot_mismatch_reason("container", before, after)
            self.assertEqual(reason, expected)
            self.assertIn(reason, admin.REFUSAL_REASONS)
            self.assertNotIn("private", reason)
        self.assertEqual(admin.snapshot_mismatch_reason("container", {"HostConfig": {}},
                                                       {"HostConfig": {"private unknown field": "private value"}}),
                         "owned-host-other")

    def test_snapshot_diagnostics_project_fixed_schema_fields_without_values(self):
        original = {"Id": "private id", "Created": "private time", "Name": "private name", "Image": "private image",
                    "Config": {"MacAddress": "private address"}, "HostConfig": {"Runtime": "private runtime"},
                    "Mounts": [{"Mode": "private mode", "Source": "private source"}]}
        for section, field, reason in (("Config", "MacAddress", "owned-config-mac-address"),
                                      ("Config", "Unrecognized", "owned-config-other"),
                                      ("HostConfig", "Runtime", "owned-host-runtime"),
                                      ("HostConfig", "Unrecognized", "owned-host-other"),
                                      ("Mounts", "Mode", "owned-mount-mode"),
                                      ("Mounts", "Source", "owned-mount-source"),
                                      ("Mounts", "Unrecognized", "owned-mount-other")):
            changed = copy.deepcopy(original)
            target = changed[section][0] if section == "Mounts" else changed[section]
            target[field] = "other private value"
            actual = admin.snapshot_mismatch_reason("container", original, changed)
            self.assertEqual(actual, reason)
            self.assertIn(actual, admin.REFUSAL_REASONS)
            self.assertNotIn("private", actual)

    def test_postgres_state_diagnostics_never_include_raw_error_or_unknown_exit(self):
        private = "private runtime path and credential"
        for state, expected in (({"Running": True}, None),
                                ({"Running": False, "OOMKilled": True}, "postgres-oom"),
                                ({"Running": False, "Error": private + " permission denied"}, "postgres-start-permission"),
                                ({"Running": False, "Error": private + " read-only file system"}, "postgres-start-readonly"),
                                ({"Running": False, "Error": private + " no such file or directory"}, "postgres-start-missing"),
                                ({"Running": False, "Error": private}, "postgres-start-error"),
                                ({"Running": False, "ExitCode": 972}, "postgres-exit-other")):
            reason = admin.postgres_state_reason(state)
            self.assertEqual(reason, expected)
            if reason is not None:
                self.assertIn(reason, admin.REFUSAL_REASONS)
                self.assertNotIn(private, reason)

    def test_refusal_reason_allowlist_and_output_never_echo_exception_details(self):
        for reason in admin.REFUSAL_REASONS:
            with self.subTest(reason=reason), self.assertRaises(admin.Refused) as error:
                admin.require(False, reason)
            self.assertEqual(error.exception.reason, reason)
            self.assertEqual(admin.refusal_diagnostic(error.exception),
                             "Administrator operation refused or unavailable; reason=" + reason + "; services are not automatically resumed.")
        private = "postgresql://private:credential@host/private-input"
        for error in (ValueError(private), admin.Refused(private)):
            self.assertEqual(admin.refusal_diagnostic(error),
                             "Administrator operation refused or unavailable; reason=unavailable; services are not automatically resumed.")
            self.assertNotIn(private, str(admin.Refused(private)))
        with self.assertRaises(admin.Refused) as classified:
            with admin.refusal_stage("plugin-hash"):
                raise OSError(private)
        self.assertEqual(classified.exception.reason, "plugin-hash")
        with self.assertRaises(admin.Refused) as classified:
            with admin.refusal_stage("host-tools-metadata"):
                admin.require(False, "plugin-shadowed")
        self.assertEqual(classified.exception.reason, "plugin-shadowed")

    def test_invalid_cli_never_echoes_unknown_private_arguments(self):
        output = io.StringIO()
        with patch("sys.stderr", output), self.assertRaises(admin.Refused):
            admin.arguments(["--installation", "/private/installation", "identity", "--operation", "private unknown value", "--input", "/private/input"])
        self.assertEqual(output.getvalue(), "")

    def test_private_leaf_under_replaceable_parent_is_refused_before_mutation(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            root = Path(directory)
            root.chmod(0o700)
            parent = root / "replaceable"
            parent.mkdir(mode=0o777)
            parent.chmod(0o777)
            target = parent / "new-installation"
            with self.assertRaises(admin.Refused):
                admin.private_directory(target, create=True)
            self.assertFalse(target.exists())
            leaf = parent / "private-input"
            leaf.write_bytes(b"private")
            leaf.chmod(0o600)
            with self.assertRaises(admin.Refused):
                admin.read_leaf(leaf)
            parent.chmod(0o700)
            self.assertEqual(admin.read_leaf(leaf), b"private")

    def test_parent_controlled_by_different_uid_is_refused(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            root = Path(directory)
            root.chmod(0o700)
            child = root / "child"
            original = Path.lstat

            def other_owner(path, *args, **kwargs):
                value = original(path, *args, **kwargs)
                if path == root:
                    fields = list(value)
                    fields[4] = os.geteuid() + 1
                    return os.stat_result(fields)
                return value

            with patch.object(Path, "lstat", other_owner), self.assertRaises(admin.Refused):
                admin.trusted_ancestors(child)

    def test_private_leaves_refuse_links_permissions_and_other_owner(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            path = Path(directory) / "input"
            admin.exclusive_write(path, b"private")
            self.assertEqual(admin.read_leaf(path), b"private")
            with self.assertRaises(admin.Refused):
                admin.read_leaf(path, owner=os.geteuid() + 1)
            path.chmod(0o644)
            with self.assertRaises(admin.Refused):
                admin.read_leaf(path)
            link = Path(directory) / "link"
            link.symlink_to(path)
            with self.assertRaises(admin.Refused):
                admin.read_leaf(link)
            path.chmod(0o600)
            hardlink = Path(directory) / "hardlink"
            hardlink.hardlink_to(path)
            with self.assertRaises(admin.Refused):
                admin.read_leaf(path)

    def test_json_refuses_duplicate_keys_and_nonfinite_numbers(self):
        for value in (b'{"a":1,"a":2}', b'{"a":NaN}'):
            with self.assertRaises(admin.Refused):
                admin.parse_json(value)

    def test_lock_refuses_competing_controller(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            root = Path(directory)
            root.chmod(0o700)
            admin.exclusive_write(root / "state.json", admin.canonical({"schemaVersion": 1}))
            admin.exclusive_write(root / "lock", b"lock")
            with admin.Administrator(root, FakeEngine()):
                with self.assertRaises(admin.Refused):
                    with admin.Administrator(root, FakeEngine()):
                        self.fail("Competing controller obtained authority")

    def test_binary_transport_preserves_bytes_and_uses_only_fixed_local_authority(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            root = Path(directory)
            root.chmod(0o700)
            runner = admin.Engine(root)
            popen = subprocess.Popen
            observed = []

            def child(argv, **kwargs):
                observed.append((argv, kwargs["env"]))
                return popen([sys.executable, "-c", "import sys; sys.stdout.buffer.write(bytes([80,71,68,77,80,0,255,128]))"], **kwargs)

            with patch.object(admin.subprocess, "Popen", side_effect=child), patch.dict(os.environ, {"DOCKER_HOST": "tcp://foreign:2375", "HTTPS_PROXY": "https://foreign"}):
                output = io.BytesIO()
                runner.run(["container", "exec", "owned", "pg_dump"], output_file=output)
            self.assertEqual(output.getvalue(), b"PGDMP\x00\xff\x80")
            argv, env = observed[0]
            self.assertEqual(argv[:5], ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock", "--config", str(root / "docker-config")])
            self.assertEqual(set(env), {"PATH", "HOME", "LANG"})
            self.assertNotIn("DOCKER_HOST", env)

    def test_transport_stops_at_independent_output_bound(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            root = Path(directory)
            root.chmod(0o700)
            runner = admin.Engine(root)
            popen = subprocess.Popen
            with patch.object(admin, "OUTPUT_LIMIT", 10), patch.object(admin.subprocess, "Popen", side_effect=lambda argv, **kwargs: popen([sys.executable, "-c", "import sys; sys.stdout.buffer.write(b'x'*1000)"], **kwargs)):
                with self.assertRaises(admin.Refused):
                    runner.run(["info"])

    def test_transport_terminates_owned_plugin_descendants_on_success_and_overflow(self):
        for succeeds in (True, False):
            with self.subTest(succeeds=succeeds), tempfile.TemporaryDirectory(dir="/tmp") as directory:
                root = Path(directory)
                root.chmod(0o700)
                pid_path = root / "child-pid"
                runner = admin.Engine(root)
                popen = subprocess.Popen
                program = "import pathlib, subprocess, sys, time; p=subprocess.Popen([sys.executable,'-c','import time; time.sleep(60)'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); pathlib.Path(sys.argv[1]).write_text(str(p.pid)); "
                program += "print('ok',flush=True)" if succeeds else "print('x'*1024,flush=True); time.sleep(60)"
                with patch.object(admin, "OUTPUT_LIMIT", 10), patch.object(admin.subprocess, "Popen", side_effect=lambda argv, **kwargs: popen([sys.executable, "-c", program, str(pid_path)], **kwargs)):
                    if succeeds:
                        self.assertEqual(runner.run(["compose"]), b"ok\n")
                    else:
                        with self.assertRaises(admin.Refused):
                            runner.run(["compose"])
                pid = int(pid_path.read_text())
                for _ in range(100):
                    proc = Path("/proc") / str(pid) / "stat"
                    try:
                        state = proc.read_text().split(")", 1)[1].split()[0]
                    except (FileNotFoundError, ProcessLookupError):
                        # Reaping can remove /proc between lookup and read.
                        break
                    if state == "Z":
                        break
                    time.sleep(0.01)
                else:
                    self.fail("Owned plugin descendant survived transport completion")

    def test_plugin_sha_and_enforcing_policy_are_checked_before_authority(self):
        with tempfile.TemporaryDirectory(dir="/tmp") as directory:
            root = Path(directory)
            root.chmod(0o700)
            executable = Path(sys.executable).resolve()
            # This test uses a real immutable host executable as byte fixture; it is never run.
            if executable.stat().st_uid != 0 or any(parent.stat().st_mode & 0o022 for parent in executable.parents):
                self.skipTest("A root-owned nonwritable executable fixture is unavailable")
            tools = {"compose": {"version": admin.COMPOSE_VERSION, "sha256": admin.sha(executable.read_bytes())}}
            (root / "host-tools.json").write_bytes(admin.canonical(tools))
            profiles = root / "profiles"
            profiles.write_text("legal-workbench-container-v1 (enforce)\n")
            info = {"ClientInfo": {"Plugins": [{"Name": "compose", "Path": str(executable)}]}, "OSType": "linux", "Architecture": "x86_64", "SecurityOptions": ["name=apparmor"]}
            calls = []

            def metadata(argv, **_):
                calls.append(argv)
                return admin.canonical(info) if argv[0] == "info" else (admin.COMPOSE_VERSION + "\n").encode()

            with patch.object(admin, "APPARMOR_PROFILES", profiles):
                engine = admin.Engine(root)
                with patch.object(engine, "run", side_effect=metadata):
                    engine.prerequisites(root)
                self.assertEqual(calls[-1], ["compose", "version", "--short"])
                tools["compose"]["sha256"] = "0" * 64
                (root / "host-tools.json").write_bytes(admin.canonical(tools))
                calls.clear()
                engine = admin.Engine(root)
                with patch.object(engine, "run", side_effect=metadata), self.assertRaises(admin.Refused) as refused:
                    engine.prerequisites(root)
                self.assertEqual(refused.exception.reason, "plugin-hash")
                self.assertFalse(any(call[0] == "compose" for call in calls))
                tools["compose"]["sha256"] = admin.sha(executable.read_bytes())
                (root / "host-tools.json").write_bytes(admin.canonical(tools))
                profiles.write_text("legal-workbench-container-v1 (complain)\n")
                engine = admin.Engine(root)
                with patch.object(engine, "run", side_effect=metadata), self.assertRaises(admin.Refused) as refused:
                    engine.prerequisites(root)
                self.assertEqual(refused.exception.reason, "apparmor-enforcement")
                profiles.write_text("legal-workbench-container-v1 (enforce)\n")
                info["ClientInfo"]["Plugins"][0]["ShadowedPaths"] = ["/private/another-plugin"]
                engine = admin.Engine(root)
                calls.clear()
                with patch.object(engine, "run", side_effect=metadata), self.assertRaises(admin.Refused) as refused:
                    engine.prerequisites(root)
                self.assertEqual(refused.exception.reason, "plugin-shadowed")
                self.assertFalse(any(call[0] == "compose" for call in calls))


if __name__ == "__main__":
    unittest.main()
