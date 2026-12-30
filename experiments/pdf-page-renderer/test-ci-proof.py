"""Candidate-free behavioral checks for CI source, acquisition and evidence boundaries."""
import base64
import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import subprocess
import os
import signal
import sys
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location("proof_ci", Path(__file__).with_name("ci-proof.py"))
CI = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(CI)


class Response(io.BytesIO):
    url = "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz"


class CiProofTests(unittest.TestCase):
    def test_browser_pins_match_the_workspace_and_runner_copy(self):
        manifest = json.loads((CI.REPO / "package.json").read_text())
        self.assertEqual(manifest["devDependencies"]["@playwright/test"], CI.PLAYWRIGHT_VERSION)
        workflow = (CI.REPO / ".github/workflows/pdf-renderer-proof.yml").read_text()
        self.assertIn(f"browser/{CI.BROWSER_RELATIVE} /opt/legal-workbench-pdf-renderer-proof/", workflow)

    def test_download_checks_bounded_bytes_sha512_and_fresh_destination(self):
        payload = b"owned archive control"
        integrity = "sha512-" + base64.b64encode(hashlib.sha512(payload).digest()).decode()
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "archive"
            with patch.object(CI.urllib.request, "build_opener") as opener:
                opener.return_value.open.return_value = Response(payload)
                CI.checked_download(Response.url, target, CI.sha(payload), len(payload), integrity)
            self.assertEqual(target.read_bytes(), payload)
            with self.assertRaises(ValueError):
                CI.checked_download(Response.url, target, CI.sha(payload))

    def test_bad_hash_and_unowned_url_leave_no_output(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "archive"
            with patch.object(CI.urllib.request, "build_opener") as opener:
                opener.return_value.open.return_value = Response(b"changed archive")
                with self.assertRaises(ValueError):
                    CI.checked_download(Response.url, target, "0" * 64)
            self.assertFalse(target.exists())
            with self.assertRaises(ValueError):
                CI.checked_download("https://unowned.invalid/archive", target, "0" * 64)

    def test_redirect_refuses_before_a_second_request(self):
        with self.assertRaises(ValueError):
            CI.NoRedirect().redirect_request(None, None, 302, "redirect", {}, "http://127.0.0.1/")
        self.assertIsNone(CI.urllib.request.ProxyHandler({}).proxies.get("https"))

    def test_exact_fixture_set_and_original_binding_limit_evidence_names(self):
        fixtures = json.loads((CI.HERE / "fixture-index.json").read_text())["cases"]
        results = {"results": []}
        for mode in ["built", "vite", "forwarded"]:
            cases = [{"id": item["id"], "state": "refused"} for item in fixtures]
            plain = next(item for item in fixtures if item["id"] == "plain")
            cases[0] = {"id": "plain", "state": "ready", "sha256": plain["sha256"],
                        "pageNumber": plain["pageNumber"], "imageSha256": "0" * 64}
            results["results"].append({"mode": mode, "cases": cases, "lifecycle": [{}] * 9})
        for mode in ["built", "vite", "forwarded"]:
            for blocked in [False, True]:
                results["results"].append({"mode": mode, "blockWasm": blocked,
                                          "compiled": 0 if blocked else 3, "apiBlocked": True})
        names = CI.evidence_names(results)
        self.assertEqual(len(names), 6)
        altered = copy.deepcopy(results)
        altered["results"][0]["cases"][0]["id"] = "../private"
        with self.assertRaises(ValueError):
            CI.evidence_names(altered)
        altered = copy.deepcopy(results)
        altered["results"][0]["cases"][0]["sha256"] = "1" * 64
        with self.assertRaises(ValueError):
            CI.evidence_names(altered)

    def test_browser_inventory_rejects_symlinked_or_missing_executable(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / CI.BROWSER_NAME).write_bytes(b"owned executable control")
            self.assertEqual(len(CI.inventory(root)), 1)
            (root / "escape").symlink_to("/etc/passwd")
            with self.assertRaises(ValueError):
                CI.inventory(root)

    def test_clean_source_identity_rejects_tracked_mutation(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            subprocess.run(["git", "init", "-q", str(root)], check=True)
            (root / "owned.txt").write_text("owned synthetic source")
            subprocess.run(["git", "-C", str(root), "add", "owned.txt"], check=True)
            subprocess.run(["git", "-C", str(root), "-c", "user.name=Owned proof",
                            "-c", "user.email=owned@example.invalid", "commit", "-qm", "owned source"], check=True)
            with patch.object(CI, "REPO", root), patch.object(CI, "PROOF_PATHS", ["owned.txt"]):
                identity = CI.source_identity()
                self.assertTrue(identity["cleanTrackedSource"])
                self.assertEqual(identity["files"]["owned.txt"]["sha256"], CI.sha(b"owned synthetic source"))
                (root / "owned.txt").write_text("changed source")
                with self.assertRaises(ValueError):
                    CI.source_identity()

    def test_download_limit_refuses_without_writing(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(CI, "MAX_DOWNLOAD_BYTES", 3):
            target = Path(directory) / "archive"
            with patch.object(CI.urllib.request, "build_opener") as opener:
                opener.return_value.open.return_value = Response(b"1234")
                with self.assertRaises(ValueError):
                    CI.checked_download(Response.url, target, CI.sha(b"1234"))
            self.assertFalse(target.exists())

    def test_dead_leader_detached_term_resistant_child_is_reaped_without_touching_unrelated_group(self):
        with tempfile.TemporaryDirectory() as directory:
            pid_file = Path(directory) / "owned.pid"
            child = "import os,signal,time; signal.signal(signal.SIGTERM,signal.SIG_IGN); open(" + repr(str(pid_file)) + ", 'w').write(str(os.getpid())); time.sleep(60)"
            leader = "import subprocess,sys,time,os; subprocess.Popen([sys.executable,'-I','-B','-c'," + repr(child) + "],start_new_session=True)\nwhile not os.path.exists(" + repr(str(pid_file)) + "): time.sleep(0.005)"
            unrelated = subprocess.Popen([sys.executable, "-I", "-B", "-c", "import time; time.sleep(60)"], start_new_session=True)
            try:
                result = CI.PROCESSES.supervise([sys.executable, "-I", "-B", "-c", leader], timeout=5)
                self.assertEqual(result["exitCode"], 0)
                self.assertEqual(result["cleanup"]["remaining"], 0)
                self.assertGreaterEqual(result["cleanup"]["ownedProcesses"], 2)
                self.assertGreaterEqual(result["cleanup"]["reapedAdoptedChildren"], 1)
                self.assertGreaterEqual(result["cleanup"]["killSignals"], 1)
                self.assertTrue(pid_file.exists())
                self.assertIsNone(unrelated.poll())
                if pid_file.exists():
                    self.assertFalse(Path("/proc/" + pid_file.read_text()).exists())
                with self.assertRaises(ValueError):
                    CI.PROCESSES.cleanup_owned(CI.PROCESSES.Invocation())
            finally:
                os.killpg(unrelated.pid, signal.SIGKILL)
                unrelated.wait()

    def test_timeout_cleans_an_actual_term_resistant_detached_child(self):
        child = "import signal,time; signal.signal(signal.SIGTERM,signal.SIG_IGN); time.sleep(60)"
        leader = "import subprocess,sys,time; subprocess.Popen([sys.executable,'-I','-B','-c'," + repr(child) + "],start_new_session=True); time.sleep(60)"
        result = CI.PROCESSES.supervise([sys.executable, "-I", "-B", "-c", leader], timeout=0.2)
        self.assertEqual(result["exitCode"], 124)
        self.assertEqual(result["cleanup"]["remaining"], 0)
        self.assertGreaterEqual(result["cleanup"]["ownedProcesses"], 2)

    def test_oversized_initial_receipt_creates_no_upload_directory(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(CI, "ARTIFACT", Path(directory)), patch.object(CI, "MAX_REPORT_BYTES", 8):
            with self.assertRaises(ValueError):
                CI.export_evidence({"exitCode": 1, "owned": "oversized metadata"})
            self.assertFalse((Path(directory) / "evidence").exists())

    def test_runner_permission_plan_cannot_run_on_local_vps(self):
        with patch.dict(CI.os.environ, {"GITHUB_ACTIONS": "false"}, clear=True):
            with self.assertRaises(ValueError):
                CI.runner_only()


if __name__ == "__main__":
    unittest.main()
