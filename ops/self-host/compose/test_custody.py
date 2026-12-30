"""Offline invariants; opt-in pinned real-tool tests never alter product settings."""

import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
import custody


class CustodyFixture:
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(dir="/tmp")
        self.root = Path(self.temporary.name)
        self.backup = self.root / "backup"
        self.backup.mkdir(mode=0o700)
        self.make_backup(b"PGDMP\x00\xffsynthetic confidential archive")

    def make_backup(self, archive):
        self.archive = archive
        metadata = custody.canonical({"schemaVersion": 1, "kind": "quiesced-compose-backup-v1",
                                     "quiesced": True, "exactApplicationRole": True,
                                     "archiveBytes": len(self.archive), "archiveSha256": custody.sha(self.archive)})
        self.expected = custody.sha(metadata)
        self.parts = (self.archive, metadata, (self.expected + "\n").encode())
        for name, data in zip(custody.FILES, self.parts):
            (self.backup / name).write_bytes(data)
            (self.backup / name).chmod(0o600)

    def tearDown(self):
        self.temporary.cleanup()

    def envelope(self):
        stream = io.BytesIO()
        custody.write_envelope(stream, self.parts)
        return stream.getvalue()

    def file(self, name, data, mode=0o600):
        path = self.root / name
        path.write_bytes(data)
        path.chmod(mode)
        return path


class CustodyTests(CustodyFixture, unittest.TestCase):
    def test_exact_binary_envelope_round_trip_preserves_all_bytes(self):
        self.assertEqual(custody.read_envelope(io.BytesIO(self.envelope())), self.parts)
        self.assertEqual(custody.backup_parts(self.backup, self.expected), self.parts)
        with self.assertRaises(custody.Refused):
            custody.backup_parts(self.backup, "0" * 64)

    def test_envelope_refuses_truncation_trailing_substitution_and_bad_metadata(self):
        original = self.envelope()
        for value in (original[:-1], original + b"extra", original[:10], b"different" + original[9:],
                      original[:-70] + b"X" + original[-69:]):
            with self.subTest(length=len(value)), self.assertRaises((custody.Refused, ValueError)):
                custody.read_envelope(io.BytesIO(value))
        bad = (self.parts[0], self.parts[1].replace(b'"quiesced":true', b'"quiesced":false'), self.parts[2])
        with self.assertRaises(custody.Refused):
            custody.write_envelope(io.BytesIO(), bad)

    def test_envelope_rejects_unknown_members_duplicate_names_and_oversized_claims(self):
        index = {"schemaVersion": 1, "files": [{"path": name, "bytes": len(data), "sha256": custody.sha(data)}
                                                    for name, data in zip(custody.FILES, self.parts)]}
        candidates = []
        changed = json.loads(json.dumps(index))
        changed["files"][0]["path"] = "../archive.dump"
        candidates.append(changed)
        changed = json.loads(json.dumps(index))
        changed["files"][1]["path"] = "archive.dump"
        candidates.append(changed)
        changed = json.loads(json.dumps(index))
        changed["files"][0]["bytes"] = custody.ARCHIVE_LIMIT + 1
        candidates.append(changed)
        candidates.append({**index, "extension": True})
        for value in candidates:
            encoded = custody.canonical(value)
            envelope = custody.MAGIC + struct.pack(">I", len(encoded)) + encoded + b"".join(self.parts)
            with self.subTest(value=value), self.assertRaises(custody.Refused):
                custody.read_envelope(io.BytesIO(envelope))
        with self.assertRaises(custody.Refused):
            custody.read_envelope(io.BytesIO(custody.MAGIC + struct.pack(">I", 65536)))

    def test_keys_refuse_external_plugins_classic_password_and_duplicate_recipients(self):
        for value in (b"age1classic\n", b"ssh-ed25519 AAA\n", b"age1plugin1fake\n", b"password\n",
                      b"age1pq1" + b"q" * 40 + b"\nage1pq1" + b"q" * 40 + b"\n"):
            path = self.file("keys", value)
            with self.subTest(value=value), self.assertRaises(custody.Refused):
                custody.key_lines(path)
        for value in (b"AGE-SECRET-KEY-1" + b"Q" * 40, b"AGE-PLUGIN-FAKE"):
            path = self.file("identity", value)
            with self.assertRaises(custody.Refused):
                custody.key_lines(path, identity=True)

    def test_private_inputs_refuse_links_writable_modes_and_existing_outputs(self):
        source = self.file("source", b"data")
        link = self.root / "link"
        link.symlink_to(source)
        with self.assertRaises(custody.Refused):
            custody.read_leaf(link)
        hard = self.root / "hard"
        os.link(source, hard)
        with self.assertRaises(custody.Refused):
            custody.read_leaf(source)
        source.unlink()
        hard.chmod(0o644)
        with self.assertRaises(custody.Refused):
            custody.read_leaf(hard)
        with self.assertRaises(custody.Refused):
            custody.new_output(self.backup)
        with self.assertRaises(custody.Refused):
            custody.verify_tool(hard)

    def test_transport_withholds_partial_output_and_bounds_owned_process_group(self):
        script = self.file("fake-age", b"#!/usr/bin/python3\nimport os,sys\nsys.stdout.buffer.write(b'partial plaintext')\nsys.stdout.flush()\nsys.stderr.write('SYNTHETIC_PRIVATE_DIAGNOSTIC')\nsys.exit(1)\n", 0o755)
        target = io.BytesIO()
        with patch.object(custody, "verify_tool", return_value=str(script)), self.assertRaises(custody.Refused):
            custody.run_age(script, [], subprocess.DEVNULL, target, self.root)
        self.assertEqual(target.getvalue(), b"partial plaintext")
        hanging = self.file("hanging-age", b"#!/usr/bin/python3\nimport time\ntime.sleep(30)\n", 0o755)
        with patch.object(custody, "verify_tool", return_value=str(hanging)), self.assertRaises(custody.Refused):
            custody.run_age(hanging, [], subprocess.DEVNULL, io.BytesIO(), self.root, timeout=0.1)
        excessive = self.file("excess-age", b"#!/usr/bin/python3\nimport sys\nsys.stdout.buffer.write(b'x'*10000)\n", 0o755)
        with patch.object(custody, "verify_tool", return_value=str(excessive)), self.assertRaises(custody.Refused):
            custody.run_age(excessive, [], subprocess.DEVNULL, io.BytesIO(), self.root, limit=100)

    def test_failure_never_publishes_partial_output_or_private_diagnostics(self):
        keys = self.file("recipients", b"age1pq1" + b"q" * 40 + b"\n")
        output = self.root / "sealed"
        def partial(*args, **kwargs):
            args[3].write(b"not accepted ciphertext")
            raise RuntimeError("SYNTHETIC_PRIVATE_DIAGNOSTIC")
        with patch.object(custody, "run_age", side_effect=partial), self.assertRaises(RuntimeError):
            custody.seal(self.backup, self.expected, keys, self.root / "age", output)
        self.assertFalse(output.exists())
        errors = io.StringIO()
        with patch.object(custody.os, "geteuid", return_value=0), patch.object(custody, "seal", side_effect=RuntimeError("SYNTHETIC_PRIVATE_DIAGNOSTIC")), patch("sys.stderr", errors):
            code = custody.main(["seal", "--backup", str(self.backup), "--expected-backup-sha256", self.expected,
                                 "--recipients", str(keys), "--age-bin", str(self.root / "age"), "--output", str(output)])
        self.assertEqual(code, 1)
        self.assertNotIn("SYNTHETIC", errors.getvalue())
        self.assertNotIn(str(self.root), errors.getvalue())




if __name__ == "__main__":
    unittest.main()
