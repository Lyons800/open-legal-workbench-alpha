"""Regression tests for the proof-only Debian snapshot replay."""
import hashlib
from http.client import HTTPConnection
from pathlib import Path
import runpy
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread
import unittest
from unittest.mock import patch
from io import BytesIO


CACHE = runpy.run_path(str(Path(__file__).with_name("container-apt-cache.py")))
SNAPSHOT = "20261031T000000Z"
ARCHIVE = "debian"
ROOT = f"http://snapshot.debian.org/archive/{ARCHIVE}/{SNAPSHOT}/"
PACKAGE = "pool/main/p/python3/python3_3.13.5-1+test_amd64.deb"
INDEX = "dists/trixie/main/binary-amd64/Packages.xz"
BODY = b"synthetic fixture for the transport"
DIGEST = hashlib.sha256(BODY).hexdigest()


class CacheTest(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.entries = {(ARCHIVE, path): (len(BODY), DIGEST) for path in (PACKAGE, INDEX)}

    def request(self, path, method="GET", host="snapshot.debian.org"):
        with CACHE["CacheServer"](("127.0.0.1", 0), SNAPSHOT, self.entries, self.root) as server:
            worker = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01})
            worker.start()
            connection = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
            try:
                connection.request(method, path, headers={"Host": host})
                response = connection.getresponse()
                return response.status, response.read(), set(server.served)
            finally:
                connection.close()
                server.shutdown()
                worker.join()

    def test_build_inputs_are_exclusive_and_source_identity_is_exact(self):
        command = [
            sys.executable, str(Path(__file__).with_name("container-apt-cache.py")),
            "--cache", str(self.root), "build", "--context", "staged-context", "--iidfile", "image-id",
        ]
        commit = "f" * 40
        cases = (
            ([], "one of the arguments"),
            (["--bundle", "staged-bundle", "--source-commit", commit], "not allowed with argument"),
            (["--source-commit", "bad"], "full lowercase Git commit SHA"),
        )
        for arguments, message in cases:
            with self.subTest(arguments=arguments):
                result = subprocess.run(command + arguments, capture_output=True, text=True, timeout=10)
                self.assertEqual(result.returncode, 2)
                self.assertIn(message, result.stderr)
        self.assertEqual(list(self.root.iterdir()), [])

    def test_package_and_index_alias(self):
        for _, path in self.entries:
            target = self.root / ARCHIVE / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(BODY)

        status, body, _ = self.request(ROOT + PACKAGE.replace("+", "%2b"))
        self.assertEqual((status, body), (200, BODY))
        alias = INDEX.replace("Packages.xz", f"by-hash/SHA256/{DIGEST}")
        status, body, _ = self.request(ROOT + alias)
        self.assertEqual((status, body), (200, BODY))
        status, body, served = self.request(ROOT + PACKAGE, method="HEAD")
        self.assertEqual((status, body, served), (200, b"", set()))

    def test_refuses_unlisted_requests(self):
        invalid = (
            ("http://example.com/" + PACKAGE, "snapshot.debian.org"),
            (ROOT + PACKAGE, "example.com"),
            (ROOT + "../" + PACKAGE, "snapshot.debian.org"),
            (ROOT + PACKAGE + "?altered", "snapshot.debian.org"),
            (ROOT + PACKAGE + ".other", "snapshot.debian.org"),
        )
        for path, host in invalid:
            with self.subTest(path=path, host=host):
                status, _, served = self.request(path, host=host)
                self.assertEqual((status, served), (404, set()))
        self.assertEqual(self.request("example.com:443", method="CONNECT")[0], 501)

    def test_replaces_poisoned_cache_only_with_matching_bytes(self):
        target = self.root / ARCHIVE / PACKAGE
        target.parent.mkdir(parents=True)
        wrong = b"X" * len(BODY)
        target.write_bytes(wrong)
        prepare = CACHE["prepare"]
        entries = {(ARCHIVE, PACKAGE): (len(BODY), DIGEST)}
        with patch.dict(prepare.__globals__, {"urlopen": lambda *a, **k: BytesIO(wrong)}):
            with self.assertRaisesRegex(RuntimeError, "size or SHA-256 mismatch"):
                prepare(SNAPSHOT, entries, self.root)
        self.assertEqual(target.read_bytes(), wrong)
        with patch.dict(prepare.__globals__, {"urlopen": lambda *a, **k: BytesIO(BODY)}):
            prepare(SNAPSHOT, entries, self.root)
        self.assertEqual(target.read_bytes(), BODY)
        self.assertFalse(target.with_suffix(".deb.partial").exists())


if __name__ == "__main__":
    unittest.main()
