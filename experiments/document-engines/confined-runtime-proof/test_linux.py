"""Deterministic original policy tests; actual OS denial is a separate no-skip harness."""

import hashlib
import json
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch

import policy
import supervisor


def evaluate_filter(number, *, architecture=0xC000003E, arguments=(0, 0, 0, 0, 0, 0)):
    data = struct.pack("<IIQ6Q", number, architecture, 0, *arguments)
    instructions = list(struct.iter_unpack("<HBBI", policy.seccomp_filter()))
    accumulator, offset = 0, 0
    for _ in range(len(instructions) + 1):
        code, yes, no, value = instructions[offset]
        if code == 0x20:
            accumulator = struct.unpack_from("<I", data, value)[0]
            offset += 1
        elif code == 0x15:
            offset += 1 + (yes if accumulator == value else no)
        elif code == 0x45:
            offset += 1 + (yes if accumulator & value else no)
        elif code == 0x06:
            return value
        else:
            raise AssertionError("Unexpected policy instruction")
    raise AssertionError("Policy did not terminate")


class PolicyTests(unittest.TestCase):
    def test_cpu_accounting_accepts_known_optional_counters_and_requires_kernel_usage(self):
        with tempfile.TemporaryDirectory() as name:
            path = Path(name) / "cpu.stat"
            path.write_text("usage_usec 15000123\nuser_usec 14000000\nsystem_usec 1000123\nnice_usec 12\ncore_sched.force_idle_usec 77\nnr_periods 17\nnr_throttled 3\nthrottled_usec 100\nnr_bursts 0\nburst_usec 0\n")
            self.assertEqual(supervisor.cpu_usage(path), 15000123)
            path.write_text("usage_usec 10\nunknown_counter 1\n")
            with self.assertRaises(ValueError):
                supervisor.cpu_usage(path)
            path.write_text("user_usec 1\n")
            with self.assertRaises(KeyError):
                supervisor.cpu_usage(path)

    def test_syscall_policy_rejects_foreign_abis_process_clones_and_network(self):
        self.assertEqual(evaluate_filter(0, architecture=0x40000003), 0x80000000)
        self.assertEqual(evaluate_filter(0x40000000), 0x00050001)
        for syscall in (2, 41, 42, 53, 57, 58, 101, 142, 144, 165, 272, 310, 311, 321, 425, 438):
            self.assertEqual(evaluate_filter(syscall), 0x00050001)
        self.assertEqual(evaluate_filter(435), 0x00050026)
        for syscall in (143, 145):
            self.assertEqual(evaluate_filter(syscall), 0x7FFF0000)
        for flags in (0, 17, 0x100, 0x3D0F11, 0x3D0F00 | (1 << 32), 0x3D0F00 | 0x20000000):
            self.assertEqual(evaluate_filter(56, arguments=(flags, 0, 0, 0, 0, 0)), 0x00050001)
        self.assertEqual(evaluate_filter(56, arguments=(0x3D0F00, 0, 0, 0, 0, 0)), 0x7FFF0000)

    def test_open_policy_allows_reads_but_refuses_every_write_create_form(self):
        import os
        for flags in (os.O_RDONLY, os.O_RDONLY | os.O_CLOEXEC, os.O_PATH | os.O_DIRECTORY):
            self.assertEqual(evaluate_filter(257, arguments=(0, 0, flags, 0, 0, 0)), 0x7FFF0000)
        for flags in (os.O_WRONLY, os.O_RDWR, os.O_CREAT, os.O_TRUNC, os.O_APPEND, os.O_TMPFILE):
            self.assertEqual(evaluate_filter(257, arguments=(0, 0, flags, 0, 0, 0)), 0x00050001)

    def test_fixed_invocation_does_not_mount_host_trees_or_share_namespaces(self):
        bundle = {"directory": Path("/owned/bundle"), "paths": {"lib/x86_64-linux-gnu/libc.so.6": "0" * 64}}
        invocation = policy.invocation(bundle, "probe", 3)
        self.assertEqual(invocation[:2], ["/usr/bin/prlimit", "--cpu=15:15"])
        self.assertIn("--unshare-all", invocation)
        self.assertIn("--assert-userns-disabled", invocation)
        self.assertNotIn("--share-net", invocation)
        self.assertIn("/owned/bundle/probe.mjs", invocation)
        self.assertEqual(invocation[-1], "/bootstrap")
        for forbidden in ("/home", "/tmp", "/etc", "/sys/fs/cgroup", "/usr/lib", "/usr/bin/python3"):
            self.assertNotIn(forbidden, invocation)
        with self.assertRaises(ValueError):
            policy.invocation(bundle, "other", 3)

    def test_candidate_entry_mounts_only_fixed_readonly_helpers_and_refuses_wrong_capability(self):
        bundle = {"directory": Path("/owned/bundle"), "paths": {}, "capability": policy.CANDIDATE_CAPABILITY}
        invocation = policy.invocation(bundle, "candidate", 3)
        self.assertIn("/owned/bundle/candidate.mjs", invocation)
        for path in policy.CANDIDATE_ASSETS - {"candidate.mjs"}:
            position = invocation.index("/owned/bundle/" + path)
            self.assertEqual(invocation[position - 1], "--ro-bind")
            self.assertEqual(invocation[position + 1], "/" + path)
        self.assertNotIn("--bind", invocation)
        for program in ("project", "probe"):
            with self.assertRaisesRegex(ValueError, "unsupported_program"):
                policy.invocation(bundle, program, 3)
        with self.assertRaisesRegex(ValueError, "unsupported_program"):
            policy.invocation({"directory": bundle["directory"], "paths": {}}, "candidate", 3)


class BundleTests(unittest.TestCase):
    def verify(self, directory, program=None):
        digest = hashlib.sha256((directory / "manifest.json").read_bytes()).hexdigest()
        return supervisor.verify_bundle(str(directory), digest, program)

    def fixture(self, directory, candidate=False):
        paths = ["node/bin/node", "bootstrap", "project.mjs", "probe.mjs", "protocol.mjs", "bindings.mjs", "package.json", "runtime/core.js", *["runtime/owned-" + str(index) for index in range(226)], *sorted(policy.LIBRARIES)]
        if candidate:
            paths.extend(sorted(policy.CANDIDATE_ASSETS))
        entries = []
        for name in paths:
            path = directory / name
            path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            path.write_bytes(b"owned-synthetic-runtime-asset")
            path.chmod(0o400)
            entries.append({"path": name, "sha256": hashlib.sha256(path.read_bytes()).hexdigest()})
        manifest = {"schemaVersion": 1, "profileId": policy.PROFILE_ID, "engineIdentity": {**policy.ENGINE_IDENTITY, "artifactManifestSha256": "0" * 64}, "node": {"version": "v24.22.1", "sha256": entries[0]["sha256"]}, "build": {"compiler": "owned-test", "bootstrapSourceSha256": "0" * 64}, "entries": entries}
        if candidate:
            manifest.update(schemaVersion=2, capability=policy.CANDIDATE_CAPABILITY)
        for path in directory.rglob("*"):
            if path.is_dir():
                path.chmod(0o700)
        (directory / "manifest.json").write_text(json.dumps(manifest))
        (directory / "manifest.json").chmod(0o600)
        return manifest

    def test_candidate_manifest_has_exact_extra_assets_and_program_capability(self):
        for candidate in (False, True):
            with tempfile.TemporaryDirectory() as name:
                directory = Path(name)
                self.fixture(directory, candidate)
                observed = self.verify(directory, "candidate" if candidate else "project")
                self.assertEqual(len(observed["paths"]), 246 if candidate else 241)
                for program in (("project", "probe", "unknown") if candidate else ("candidate", "unknown")):
                    with self.assertRaisesRegex(ValueError, "program_capability"):
                        self.verify(directory, program)

    def test_candidate_helpers_refuse_missing_changed_symlinked_or_unlisted_payloads(self):
        for asset in sorted(policy.CANDIDATE_ASSETS):
            with self.subTest(asset=asset), tempfile.TemporaryDirectory() as name:
                directory = Path(name)
                self.fixture(directory, True)
                path = directory / asset
                original = path.read_bytes()
                path.unlink()
                with self.assertRaisesRegex(ValueError, "inventory"):
                    self.verify(directory)
                path.write_bytes(b"changed-helper")
                path.chmod(0o400)
                with self.assertRaisesRegex(ValueError, "asset_digest"):
                    self.verify(directory)
                path.unlink()
                path.symlink_to(directory / "project.mjs")
                with self.assertRaisesRegex(ValueError, "file"):
                    self.verify(directory)
                path.unlink()
                path.write_bytes(original)
                path.chmod(0o400)
                unlisted = directory / "candidate-extra.mjs"
                unlisted.write_bytes(b"unlisted-helper")
                unlisted.chmod(0o400)
                with self.assertRaisesRegex(ValueError, "inventory"):
                    self.verify(directory)

    def test_candidate_manifest_rejects_unknown_capability_schema_and_downgrades(self):
        with tempfile.TemporaryDirectory() as name:
            directory = Path(name)
            original = self.fixture(directory, True)
            for changes in ({"schemaVersion": 2.0}, {"schemaVersion": 3}, {"schemaVersion": 1}, {"capability": "arbitrary-code"}):
                manifest = {**original, **changes}
                (directory / "manifest.json").write_text(json.dumps(manifest))
                with self.assertRaisesRegex(ValueError, "manifest"):
                    self.verify(directory)

    def test_manifest_requires_exact_inventory_and_asset_hashes(self):
        with tempfile.TemporaryDirectory() as name:
            directory = Path(name)
            manifest = self.fixture(directory)
            self.assertEqual(len(self.verify(directory)["paths"]), 241)
            extra = directory / "unexpected"
            extra.write_bytes(b"not-an-asset")
            with self.assertRaises(ValueError):
                self.verify(directory)
            extra.unlink()
            target = directory / "runtime/core.js"
            target.chmod(0o600)
            target.write_bytes(b"changed")
            with self.assertRaises(ValueError):
                self.verify(directory)
            target.unlink()
            target.symlink_to(directory / "project.mjs")
            with self.assertRaises(ValueError):
                self.verify(directory)
            manifest["entries"].append(manifest["entries"][0])
            (directory / "manifest.json").write_text(json.dumps(manifest))
            with self.assertRaises(ValueError):
                self.verify(directory)

    def test_duplicate_json_keys_and_unsupported_profile_are_refused(self):
        with self.assertRaises(ValueError):
            supervisor.decode_json(b'{"key":1,"key":2}')
        with tempfile.TemporaryDirectory() as name:
            directory = Path(name)
            manifest = self.fixture(directory)
            manifest["profileId"] = "linux-bubblewrap-v1"
            (directory / "manifest.json").write_text(json.dumps(manifest))
            with self.assertRaises(ValueError):
                self.verify(directory)

    def test_manifest_integer_fields_refuse_boolean_and_float_equivalence(self):
        with tempfile.TemporaryDirectory() as name:
            directory = Path(name)
            original = self.fixture(directory)
            for key, value in (("schemaVersion", True), ("artifactCount", 227.0)):
                manifest = json.loads(json.dumps(original))
                if key == "schemaVersion":
                    manifest[key] = value
                else:
                    manifest["engineIdentity"][key] = value
                (directory / "manifest.json").write_text(json.dumps(manifest))
                with self.assertRaises(ValueError):
                    self.verify(directory)

    def test_self_consistent_rewritten_bundle_does_not_bypass_trusted_manifest_pin(self):
        with tempfile.TemporaryDirectory() as name:
            directory = Path(name)
            manifest = self.fixture(directory)
            original = hashlib.sha256((directory / "manifest.json").read_bytes()).hexdigest()
            path = directory / "project.mjs"
            path.chmod(0o600)
            path.write_bytes(b"owned-altered-program")
            for entry in manifest["entries"]:
                if entry["path"] == "project.mjs":
                    entry["sha256"] = hashlib.sha256(path.read_bytes()).hexdigest()
            (directory / "manifest.json").write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError, "manifest_pin"):
                supervisor.verify_bundle(str(directory), original)
            with self.assertRaisesRegex(ValueError, "manifest_pin"):
                supervisor.verify_bundle(str(directory), None)

    def test_missing_owned_delegation_fails_before_job_creation(self):
        with patch.object(supervisor.os, "getuid", return_value=0):
            with self.assertRaises(ValueError):
                supervisor.prepare_cgroup()


if __name__ == "__main__":
    unittest.main()
