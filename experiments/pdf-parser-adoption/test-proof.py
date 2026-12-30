"""Owned-source preflight tests only. Never imports or executes pypdf."""
import importlib.util
import json
from pathlib import Path
import tempfile
import os
import signal
import subprocess
import sys
import time
from unittest.mock import patch
import unittest
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("proof_runner", HERE / "run.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)
class ProofTests(unittest.TestCase):
    def bundle(self, root):
        (root / "worker.py").write_text("owned proof")
        entries = [{"path": "worker.py", "bytes": 11, "sha256": runner.digest(b"owned proof")}]
        (root / "proof-manifest.json").write_text(json.dumps({"schemaVersion": 1, "kind": "pdf-candidate-proof-only", "files": entries}))
    def test_tampered_member_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.bundle(root)
            runner.verify(root)
            (root / "worker.py").write_text("tampered")
            with self.assertRaises(ValueError):
                runner.verify(root)
    def test_extra_and_symlink_members_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.bundle(root)
            (root / "unexpected").write_text("unexpected")
            with self.assertRaises(ValueError):
                runner.verify(root)
            (root / "unexpected").unlink()
            (root / "link").symlink_to(root / "worker.py")
            with self.assertRaises(ValueError):
                runner.verify(root)
    def test_invocation_refusal_closes_owned_descriptors(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "parser-seccomp.bpf").write_bytes(b"owned-not-executed-filter")
            before = len(os.listdir("/proc/self/fd"))
            with patch.object(runner, "invocation", side_effect=ValueError("owned refusal")):
                with self.assertRaises(ValueError):
                    runner.run(root, "native", "extract")
            self.assertEqual(len(os.listdir("/proc/self/fd")), before)
    def test_nested_manifest_basename_is_still_inventoried(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.bundle(root)
            (root / "nested").mkdir()
            (root / "nested/proof-manifest.json").write_text("unlisted nested payload")
            with self.assertRaises(ValueError):
                runner.verify(root)
    def test_dead_leader_and_term_resistant_descendant_are_cleaned_without_other_groups(self):
        with tempfile.TemporaryDirectory() as directory:
            child_pid = Path(directory) / "owned-child.pid"
            helper = (
                "import os,signal,sys,time\n"
                "read,write=os.pipe()\n"
                "child=os.fork()\n"
                "if child==0:\n"
                " os.close(read)\n"
                " signal.signal(signal.SIGTERM,signal.SIG_IGN)\n"
                " open(sys.argv[1],'w').write(str(os.getpid()))\n"
                " os.write(write,b'1');os.close(write)\n"
                " while True: time.sleep(1)\n"
                "os.close(write);os.read(read,1);os.close(read);os._exit(0)\n"
            )
            options = {"stdin": subprocess.PIPE, "stdout": subprocess.PIPE, "stderr": subprocess.PIPE, "cwd": "/", "env": {"PATH": "/usr/bin:/bin"}, "close_fds": True}
            target = runner.spawn_owned([sys.executable, "-I", "-B", "-c", helper, str(child_pid)], **options)
            unrelated = runner.spawn_owned([sys.executable, "-I", "-B", "-c", "import time;time.sleep(30)"], **options)
            try:
                result = runner.consume_owned(target, wall_seconds=0.25)
                self.assertEqual(result["parentStatus"], "wall-limit")
                self.assertEqual(target.returncode, 0)
                pid = int(child_pid.read_text())
                state = runner._proc_stat(pid)
                self.assertTrue(state is None or state["state"] in ("Z", "X"))
                self.assertIsNone(unrelated.poll(), "Stopping one owned group must preserve another")
                with self.assertRaises(ValueError):
                    runner.stop_owned(object())
                self.assertIsNone(unrelated.poll())
                self.assertLess(result["elapsedMs"], 3000)
            finally:
                runner.stop_owned(target)
                runner.stop_owned(unrelated)
                for process in (target, unrelated):
                    for stream in (process.stdin, process.stdout, process.stderr):
                        if stream and not stream.closed:
                            stream.close()
    def test_historical_fixture_transport_is_closed(self):
        data = json.loads((HERE / "fixtures/inventory.json").read_bytes())
        archive = HERE / "fixtures" / data["archive"]["path"]
        self.assertEqual(runner.digest(archive.read_bytes()), data["archive"]["sha256"])
        self.assertEqual(len([m for m in data["members"] if m["path"].endswith(".pdf")]), 15)
    def test_shared_capsule_closed_transport_and_archive_tamper(self):
        spec = importlib.util.spec_from_file_location("proof_prepare", HERE / "prepare.py")
        assembler = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(assembler)
        source = HERE.parents[1] / "experiments/pdf-acceptance-fixtures"
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            record = assembler.unpack_inventory(source, root / "corpus")
            self.assertEqual(record["pdfCount"], 13)
            self.assertEqual(len(list((root / "corpus/pdfs").glob("*.pdf"))), 13)
            manifest = json.loads((root / "corpus/manifest.json").read_bytes())
            self.assertEqual(len(manifest["files"]), 13)
            bad = root / "bad"
            bad.mkdir()
            (bad / "inventory.json").write_bytes((source / "inventory.json").read_bytes())
            (bad / record["archive"]["path"]).write_bytes(b"not the reviewed capsule")
            with self.assertRaises(ValueError):
                assembler.unpack_inventory(bad, root / "must-not-create")
            self.assertFalse((root / "must-not-create").exists())
if __name__ == "__main__":
    unittest.main()
