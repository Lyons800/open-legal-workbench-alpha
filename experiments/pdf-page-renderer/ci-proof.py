"""Clean-head renderer CI orchestration. No package resolver, source authoring or VPS host changes."""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
import time
import urllib.request

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
ARTIFACT = REPO / ".artifacts/pdf-renderer-proof"
PLAYWRIGHT_VERSION = "1.66.1"
BROWSER_REVISION = "1260"
BROWSER_RELATIVE = Path(f"chromium_headless_shell-{BROWSER_REVISION}/chrome-headless-shell-linux64")
BROWSER_NAME = "chrome-headless-shell"
OWNED_BROWSER = Path("/opt/legal-workbench-pdf-renderer-proof") / BROWSER_RELATIVE.name
PROFILE_NAME = "legal-workbench-pdf-renderer-ci"
MAX_DOWNLOAD_BYTES = 16 * 1024 * 1024
MAX_EVIDENCE_FILES = 64
MAX_EVIDENCE_BYTES = 16 * 1024 * 1024
MAX_REPORT_BYTES = 2 * 1024 * 1024
MAX_PNG_BYTES = 1024 * 1024
PROCESS_SPEC = importlib.util.spec_from_file_location("renderer_ci_processes", HERE / "ci-processes.py")
PROCESSES = importlib.util.module_from_spec(PROCESS_SPEC)
PROCESS_SPEC.loader.exec_module(PROCESSES)
PROOF_PATHS = [
    ".github/workflows/pdf-renderer-proof.yml", ".node-version", "package.json", "pnpm-lock.yaml",
    "experiments/pdf-page-renderer", "experiments/pdf-acceptance-fixtures",
]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")


def inventory(root):
    result = {}
    for path in sorted(root.rglob("*")):
        if path.is_symlink():
            raise ValueError("Symlink in owned browser closure")
        if path.is_file():
            result[str(path.relative_to(root))] = {"bytes": path.stat().st_size, "sha256": sha(path.read_bytes())}
        elif not path.is_dir():
            raise ValueError("Unsupported browser member")
    if not result or BROWSER_NAME not in result:
        raise ValueError("Pinned browser missing")
    return result


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise ValueError("Candidate redirect refused")


def checked_download(url, output, expected_sha256, expected_bytes=None, integrity=None):
    if output.exists() or output.is_symlink():
        raise ValueError("Fresh download required")
    allowed = [
        "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz",
        "https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4-11.dsc",
        "https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4.orig.tar.gz",
        "https://deb.debian.org/debian/pool/main/f/fonts-liberation/fonts-liberation_1.07.4-11.debian.tar.xz",
    ]
    if url not in allowed:
        raise ValueError("Unowned download URL")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(url, timeout=45) as response:
        if response.url != url:
            raise ValueError("Candidate redirect refused")
        data = response.read(MAX_DOWNLOAD_BYTES + 1)
    if len(data) > MAX_DOWNLOAD_BYTES or sha(data) != expected_sha256:
        raise ValueError("Candidate download hash/bound refused")
    if expected_bytes is not None and len(data) != expected_bytes:
        raise ValueError("Candidate download length refused")
    if integrity:
        import base64
        if integrity != "sha512-" + base64.b64encode(hashlib.sha512(data).digest()).decode("ascii"):
            raise ValueError("Candidate SRI refused")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(data)
    return {"url": url, "bytes": len(data), "sha256": sha(data)}


def runner_only():
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("RUNNER_ENVIRONMENT") != "github-hosted" or os.environ.get("RUNNER_OS") != "Linux":
        raise ValueError("Runner preparation is only for the disposable hosted Linux job")
    if os.getuid() == 0:
        raise ValueError("Proof must run as unprivileged runner")
    if Path("/sys/module/apparmor/parameters/enabled").read_text().strip() != "Y":
        raise ValueError("Runner AppArmor required")
    if Path("/proc/sys/kernel/apparmor_restrict_unprivileged_userns").read_text().strip() != "1":
        raise ValueError("Runner restricted-userns baseline required; never change its global value")


def runner_plan():
    runner_only()
    if OWNED_BROWSER.parent.exists():
        raise ValueError("Fresh root-owned browser destination required")
    source_root = Path(os.environ["PLAYWRIGHT_BROWSERS_PATH"])
    if source_root.resolve() != ARTIFACT / "browser":
        raise ValueError("Owned Playwright download path required")
    source = source_root / BROWSER_RELATIVE
    files = inventory(source)
    playwright = json.loads((REPO / f"node_modules/.pnpm/playwright-core@{PLAYWRIGHT_VERSION}/node_modules/playwright-core/browsers.json").read_text())
    selected = [b for b in playwright["browsers"] if b["name"] == "chromium-headless-shell"]
    if len(selected) != 1 or selected[0]["revision"] != BROWSER_REVISION or selected[0]["browserVersion"] != "161.0.8219.4":
        raise ValueError("Pinned browser registry identity refused")
    profile = (
        'abi <abi/4.0>,\ninclude <tunables/global>\n'
        'profile ' + PROFILE_NAME + ' "' + str(OWNED_BROWSER / BROWSER_NAME) +
        '" flags=(unconfined) {\n  userns,\n}\n'
    )
    (ARTIFACT / "runner-apparmor.profile").write_text(profile)
    write_json(ARTIFACT / "runner-plan.json", {"browser": str(OWNED_BROWSER / BROWSER_NAME),
               "files": files, "profileSha256": sha(profile.encode()), "scope": "exact executable userns shim; not additional AppArmor confinement"})


def runner_verify():
    runner_only()
    plan = json.loads((ARTIFACT / "runner-plan.json").read_text())
    if inventory(OWNED_BROWSER) != plan["files"]:
        raise ValueError("Copied browser closure differs")
    for path in [OWNED_BROWSER.parent, OWNED_BROWSER, *OWNED_BROWSER.rglob("*")]:
        stat = path.stat()
        if stat.st_uid != 0 or stat.st_mode & 0o6022:
            raise ValueError("Browser root ownership/no-write/no-setid boundary refused")
    profile = Path("/etc/apparmor.d") / PROFILE_NAME
    if profile.stat().st_uid != 0 or profile.stat().st_mode & 0o022 or sha(profile.read_bytes()) != plan["profileSha256"]:
        raise ValueError("Installed profile identity refused")
    write_json(ARTIFACT / "runner-verified.json", {
        "profile": PROFILE_NAME, "profileSha256": plan["profileSha256"],
        "browser": plan["browser"], "browserFiles": plan["files"],
        "restrictedUnprivilegedUserns": 1, "uid": os.getuid(),
        "scope": "owned root-writable-only binary userns permission; Chromium owns its sandbox",
    })


def acquire():
    lock = json.loads((HERE / "asset-lock.json").read_text())
    fonts = json.loads((HERE / "font-source-lock.json").read_text())
    acquired = ARTIFACT / "acquired"
    if acquired.exists():
        raise ValueError("Fresh acquisition directory required")
    results = [checked_download(
        "https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz",
        acquired / "pdfjs/pdfjs-dist-6.5.438.tgz", lock["archiveSha256"],
        integrity=lock["archiveIntegrity"])]
    for item in fonts["files"]:
        results.append(checked_download(item["url"], acquired / "fonts" / item["path"], item["sha256"], item["bytes"]))
    write_json(ARTIFACT / "acquired.json", {"files": results})


def source_identity():
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=REPO, text=True).strip()
    if not re.fullmatch("[a-f0-9]{40}", head):
        raise ValueError("Git head refused")
    if subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=no"], cwd=REPO, text=True).strip():
        raise ValueError("Clean tracked source required")
    paths = subprocess.check_output(["git", "ls-files", "-z", "--", *PROOF_PATHS], cwd=REPO).decode().split("\0")
    files = {}
    for name in filter(None, paths):
        path = REPO / name
        data = path.read_bytes()
        if path.is_symlink() or data != subprocess.check_output(["git", "show", head + ":" + name], cwd=REPO):
            raise ValueError("Committed source identity refused")
        files[name] = {"bytes": len(data), "sha256": sha(data)}
    if not files:
        raise ValueError("Missing committed proof source")
    return {"commit": head, "cleanTrackedSource": True, "files": files}


def evidence_names(results):
    names = []
    probes = [item for item in results["results"] if "cases" not in item]
    if len(probes) != 6 or len(results["results"]) != 9:
        raise ValueError("Exact mode and CSP probe set required")
    actual_probes = {(item["mode"], item["blockWasm"]) for item in probes}
    if actual_probes != {(mode, blocked) for mode in ["built", "vite", "forwarded"] for blocked in [False, True]}:
        raise ValueError("All CSP control pairs required")
    for item in probes:
        if item["compiled"] != (0 if item["blockWasm"] else 3) or item["apiBlocked"] is not True:
            raise ValueError("CSP control outcome refused")
    seen_modes = []
    fixtures = {case["id"]: case for case in json.loads((HERE / "fixture-index.json").read_text())["cases"]}
    for result in results["results"]:
        if "cases" not in result:
            continue
        mode = result["mode"]
        if mode not in ["built", "vite", "forwarded"] or mode in seen_modes or len(result["cases"]) != 28 or len(result["lifecycle"]) != 9:
            raise ValueError("Closed proof mode/count refused")
        seen_modes.append(mode)
        if {case["id"] for case in result["cases"]} != set(fixtures):
            raise ValueError("Exact synthetic original set required")
        for case in result["cases"]:
            fixture = fixtures[case["id"]]
            if case["state"] == "ready" and (case["sha256"] != fixture["sha256"] or case["pageNumber"] != fixture["pageNumber"]):
                raise ValueError("Synthetic original binding refused")
            if case["state"] == "ready":
                name = mode + "-" + case["id"] + "-p" + str(case["pageNumber"]) + ".png"
                if not re.fullmatch(r"(built|vite|forwarded)-[a-z0-9_-]+-p[0-9]+\.png", name):
                    raise ValueError("Synthetic evidence name refused")
                names.append((name, case["imageSha256"]))
        names.append((mode + "-caller-mutation.png", next(c["imageSha256"] for c in result["cases"] if c["id"] == "plain")))
    if seen_modes != ["built", "vite", "forwarded"]:
        raise ValueError("All delivery paths required")
    return names


def export_evidence(receipt):
    target = ARTIFACT / "evidence"
    if target.exists():
        raise ValueError("Fresh evidence directory required")
    receipt_bytes = (json.dumps(receipt, indent=2) + "\n").encode()
    if len(receipt_bytes) > MAX_REPORT_BYTES:
        raise ValueError("Initial receipt bound refused")
    target.mkdir()
    (target / "receipt.json").write_bytes(receipt_bytes)
    names = [("acquired.json", None), ("runner-verified.json", None)]
    if (ARTIFACT / "results.json").exists():
        names.append(("results.json", None))
    elif (ARTIFACT / "exploratory-observations.json").exists():
        names.append(("exploratory-observations.json", None))
    if receipt["exitCode"] == 0:
        results = json.loads((ARTIFACT / "results.json").read_text())
        if results.get("chromiumSandboxRequested") is not True or results.get("sandboxDisableFlags") != []:
            raise ValueError("Observed sandbox launch assertion missing")
        names += evidence_names(results)
    total = (target / "receipt.json").stat().st_size
    for name, expected_hash in names:
        path = ARTIFACT / name
        if path.is_symlink() or not path.is_file():
            raise ValueError("Evidence member refused")
        data = path.read_bytes()
        cap = MAX_PNG_BYTES if name.endswith(".png") else MAX_REPORT_BYTES
        if len(data) > cap or (expected_hash is not None and sha(data) != expected_hash):
            raise ValueError("Evidence bound/hash refused")
        total += len(data)
        if total > MAX_EVIDENCE_BYTES or len(list(target.iterdir())) >= MAX_EVIDENCE_FILES:
            raise ValueError("Evidence aggregate bound refused")
        (target / name).write_bytes(data)
    write_json(target / "inventory.json", {"files": [
        {"path": p.name, "bytes": p.stat().st_size, "sha256": sha(p.read_bytes())}
        for p in sorted(target.iterdir())], "payloadBytes": total})
    exported = list(target.iterdir())
    if len(exported) > MAX_EVIDENCE_FILES or sum(path.stat().st_size for path in exported) > MAX_EVIDENCE_BYTES:
        raise ValueError("Final evidence bounds refused")


def run():
    runner_only()
    identity = source_identity()
    verified = json.loads((ARTIFACT / "runner-verified.json").read_text())
    if os.environ.get("PDF_RENDERER_PROOF_EXECUTABLE") != str(OWNED_BROWSER / BROWSER_NAME):
        raise ValueError("Exact CI browser required")
    if inventory(OWNED_BROWSER) != verified["browserFiles"]:
        raise ValueError("Browser closure changed after verification")
    if (ARTIFACT / "results.json").exists() or (ARTIFACT / "evidence").exists():
        raise ValueError("Fresh execution/evidence target required")
    started = time.time()
    exit_code = 124
    ownership = {"status": "not-completed"}
    try:
        result = PROCESSES.supervise(["node", str(HERE / "run.mjs")], timeout=300, cwd=REPO)
        exit_code = result["exitCode"]
        ownership = result["cleanup"]
    finally:
        try:
            source_unchanged = source_identity() == identity
        except ValueError:
            source_unchanged = False
        if not source_unchanged:
            exit_code = 1
        receipt = {"source": identity, "sourceUnchangedAfterRun": source_unchanged, "ownedProcessCleanup": ownership, "exitCode": exit_code, "durationSeconds": round(time.time() - started, 3),
                   "scope": "clean committed head; all paths; synthetic only; no product adoption",
                   "browserSha256": sha((OWNED_BROWSER / BROWSER_NAME).read_bytes()),
                   "stageManifestSha256": sha((ARTIFACT / "public/stage-manifest.json").read_bytes())}
        write_json(ARTIFACT / "ci-receipt.json", receipt)
        export_evidence(receipt)
    if exit_code != 0:
        raise SystemExit(exit_code)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("operation", choices=["runner-plan", "runner-verify", "acquire", "run"])
    args = parser.parse_args()
    ARTIFACT.mkdir(parents=True, exist_ok=True)
    {"runner-plan": runner_plan, "runner-verify": runner_verify, "acquire": acquire, "run": run}[args.operation]()


if __name__ == "__main__":
    main()
