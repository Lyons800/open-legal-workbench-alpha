"""Explicit pinned-binary acceptance. Missing tools are a failure, never a skip."""

import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import custody
from test_custody import CustodyFixture


class RealAgeTests(CustodyFixture, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.make_backup(b"PGDMP\x00\xffsynthetic confidential archive" + b"z" * 131072)
        self.age = Path(os.environ["CUSTODY_TEST_AGE_BIN"])
        self.keygen = Path(os.environ["CUSTODY_TEST_KEYGEN_BIN"])
        self.assertEqual(custody.sha(self.age.read_bytes()), custody.BINARY_SHA256)
        self.assertEqual(custody.sha(self.keygen.read_bytes()), "0a0009db842259d6717f7eeb30acb6b90d2a2eb924c6acd0a0db0ca1f1537899")
        # Only file ownership verification is substituted on unprivileged development hosts.
        # Root acceptance deliberately exercises the real verifier with installed pinned bytes.
        self.verifier = None
        if os.geteuid() != 0:
            self.verifier = patch.object(custody, "verify_tool", return_value=str(self.age))
            self.verifier.start()
        self.identities = []
        self.recipients = []
        for number in range(3):
            identity = self.root / ("identity-" + str(number))
            result = subprocess.run([str(self.keygen), "-pq", "-o", str(identity)], capture_output=True, check=True)
            self.assertEqual(result.returncode, 0)
            identity.chmod(0o600)
            public = subprocess.run([str(self.keygen), "-y", str(identity)], capture_output=True, check=True).stdout
            self.identities.append(identity)
            self.recipients.append(public)
        self.keys = self.file("recipients", self.recipients[0] + self.recipients[1])

    def tearDown(self):
        if self.verifier:
            self.verifier.stop()
        super().tearDown()

    def test_real_round_trip_with_each_independent_recovery_identity(self):
        sealed = self.root / "sealed"
        receipt = custody.seal(self.backup, self.expected, self.keys, self.age, sealed)
        self.assertEqual(custody.verify_sealed(sealed, receipt["ciphertextSha256"]), receipt)
        self.assertEqual(receipt["recipientCount"], 2)
        self.assertNotIn(self.archive, (sealed / "recovery.age").read_bytes())
        self.assertEqual(set(receipt), {"schemaVersion", "kind", "ciphertextSha256", "ciphertextBytes", "ageVersion", "recipientType", "recipientCount"})
        for number in (0, 1):
            restored = self.root / ("opened-" + str(number))
            custody.unseal(sealed, receipt["ciphertextSha256"], self.identities[number], self.age, restored)
            self.assertEqual(custody.backup_parts(restored, self.expected), self.parts)
        self.assertEqual(custody.backup_parts(self.backup, self.expected), self.parts)
        with self.assertRaises(custody.Refused):
            custody.unseal(sealed, receipt["ciphertextSha256"], self.identities[0], self.age, self.backup)

    def test_real_wrong_key_and_corrupt_final_auth_never_create_output(self):
        sealed = self.root / "sealed"
        receipt = custody.seal(self.backup, self.expected, self.keys, self.age, sealed)
        output = self.root / "opened"
        with self.assertRaises(custody.Refused):
            custody.unseal(sealed, receipt["ciphertextSha256"], self.identities[2], self.age, output)
        self.assertFalse(output.exists())
        original = (sealed / "recovery.age").read_bytes()
        for number, damaged in enumerate((original[:-1], original[:-20], original + b"extra",
                                          original[:-1] + bytes([original[-1] ^ 1]),
                                          original[:100] + b"X" + original[101:])):
            (sealed / "recovery.age").write_bytes(damaged)
            changed = {**receipt, "ciphertextSha256": custody.sha(damaged), "ciphertextBytes": len(damaged)}
            (sealed / "custody.json").write_bytes(custody.canonical(changed))
            output = self.root / ("damaged-" + str(number))
            with self.assertRaises(custody.Refused):
                custody.unseal(sealed, changed["ciphertextSha256"], self.identities[0], self.age, output)
            self.assertFalse(output.exists())
        with self.assertRaises(custody.Refused):
            custody.verify_sealed(sealed, receipt["ciphertextSha256"])

    def test_real_malformed_authenticated_envelope_is_not_recovery_material(self):
        with tempfile.TemporaryFile(dir=self.root) as source, tempfile.TemporaryFile(dir=self.root) as target:
            source.write(b"authenticated, but not a backup envelope")
            source.seek(0)
            custody.run_age(self.age, ["--encrypt", "--recipients-file"], source, target, self.root,
                            secret=self.recipients[0])
            value, size = custody.stream_digest(target)
            receipt = {"schemaVersion": 1, "kind": "age-compose-custody-v1", "ciphertextSha256": value,
                       "ciphertextBytes": size, "ageVersion": "1.3.2", "recipientType": "MLKEM768-X25519", "recipientCount": 1}
            sealed = self.root / "sealed-malformed"
            custody.publish(sealed, (("recovery.age", target), ("custody.json", custody.canonical(receipt))))
        output = self.root / "opened-malformed"
        with self.assertRaises(custody.Refused):
            custody.unseal(sealed, value, self.identities[0], self.age, output)
        self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
