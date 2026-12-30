"""Replay verified public Debian snapshot inputs for a staged container proof."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ipaddress import IPv4Address
import json
from pathlib import Path
import re
import subprocess
from threading import Lock, Thread
from urllib.error import URLError
from urllib.parse import quote, unquote
from urllib.request import Request, urlopen


MANIFEST = Path(__file__).with_suffix(".json")
SNAPSHOT_HOST = "snapshot.debian.org"
SUITES = {
    "debian": ("trixie", "trixie-updates"),
    "debian-security": ("trixie-security",),
}
PACKAGE_PATH = re.compile(r"pool/(?:[a-z0-9.+~_-]+/)+[a-z0-9.+~_-]+\.deb", re.I)
DIGEST = re.compile(r"[a-f0-9]{64}")


def load_manifest(path):
    manifest = json.loads(path.read_text())
    snapshot = manifest["snapshot"]
    if not re.fullmatch(r"[0-9]{8}T[0-9]{6}Z", snapshot):
        raise ValueError("Invalid Debian snapshot timestamp")
    required = {
        (archive, f"dists/{suite}/{path}")
        for archive, suites in SUITES.items()
        for suite in suites
        for path in ("InRelease", "main/binary-amd64/Packages.xz")
    }
    entries = {}
    for archive, path, size, digest in manifest["files"]:
        key = (archive, path)
        if (
            archive not in SUITES
            or (key not in required and not PACKAGE_PATH.fullmatch(path))
            or key in entries
            or type(size) is not int
            or not 0 < size <= 64 * 1024 * 1024
            or not DIGEST.fullmatch(digest)
        ):
            raise ValueError(f"Invalid Debian input {key}")
        entries[key] = (size, digest)
    if not required <= entries.keys() or not entries.keys() - required:
        raise ValueError("Incomplete Debian cache manifest")
    return snapshot, entries


def urls(snapshot, archive, path, digest):
    snapshot_root = f"https://{SNAPSHOT_HOST}/archive/{archive}/{snapshot}"
    mirror = f"https://deb.debian.org/{archive}"
    if path.endswith("/Packages.xz"):
        alias = f"{path.rsplit('/', 1)[0]}/by-hash/SHA256/{digest}"
        return (f"{mirror}/{alias}", f"{snapshot_root}/{alias}", f"{snapshot_root}/{path}")
    relative = quote(path, safe="/+")
    if path.endswith(".deb"):
        return (f"{mirror}/{relative}", f"{snapshot_root}/{relative}")
    return (f"{snapshot_root}/{relative}", f"{mirror}/{relative}")


def prepare(snapshot, entries, root):
    def get(item):
        (archive, path), (size, digest) = item
        target = root / archive / path
        if target.is_file() and target.stat().st_size == size:
            if hashlib.sha256(target.read_bytes()).hexdigest() == digest:
                return
        failures = []
        for url in urls(snapshot, archive, path, digest):
            try:
                request = Request(url, headers={"User-Agent": "release-proof-apt-cache/1"})
                with urlopen(request, timeout=25) as response:
                    body = response.read(size + 1)
                if len(body) == size and hashlib.sha256(body).hexdigest() == digest:
                    target.parent.mkdir(parents=True, exist_ok=True)
                    temp = target.with_suffix(f"{target.suffix}.partial")
                    temp.write_bytes(body)
                    temp.replace(target)
                    return
                failures.append("size or SHA-256 mismatch")
            except (URLError, OSError, HTTPException) as error:
                failures.append(str(error))
        raise RuntimeError(f"Could not verify {archive}/{path} ({'; '.join(failures)})")

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(get, entries.items()))
    print(f"Verified {len(entries)} public Debian inputs", flush=True)


class CacheServer(ThreadingHTTPServer):
    def __init__(self, address, snapshot, entries, root):
        self.routes = {}
        self.served = set()
        self.served_lock = Lock()
        self.expected = {key for key in entries if key[1].endswith(".deb")}
        for (archive, path), (size, digest) in entries.items():
            prefix = f"/archive/{archive}/{snapshot}/"
            item = (archive, path, size)
            self.routes[prefix + path] = item
            if path.endswith("/Packages.xz"):
                index = path.rsplit("/", 1)[0]
                self.routes[f"{prefix}{index}/by-hash/SHA256/{digest}"] = item
        self.root = root
        super().__init__(address, CacheRequest)


class CacheRequest(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        return

    def reply(self, send_body):
        prefix = f"http://{SNAPSHOT_HOST}"
        item = None
        if self.path.startswith(f"{prefix}/") and self.headers.get("Host") == SNAPSHOT_HOST:
            item = self.server.routes.get(unquote(self.path.removeprefix(prefix)))
        if item is None:
            self.send_error(404)
            return

        archive, path, size = item
        body = (self.server.root / archive / path).read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(size))
        self.end_headers()
        if send_body:
            self.wfile.write(body)
            with self.server.served_lock:
                self.server.served.add((archive, path))

    def do_GET(self):
        self.reply(send_body=True)

    def do_HEAD(self):
        self.reply(send_body=False)


def build(args, snapshot, entries):
    bridge = subprocess.check_output(
        ["docker", "network", "inspect", "bridge", "--format", "{{(index .IPAM.Config 0).Gateway}}"],
        text=True,
    ).strip()
    address = IPv4Address(bridge)
    if not address.is_private or address.is_loopback or address.is_unspecified:
        raise ValueError("Expected a private Docker bridge gateway")
    with CacheServer((str(address), 0), snapshot, entries, args.cache) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            proxy = f"http://apt-cache:{server.server_port}"
            if args.bundle is not None:
                build_input = ["--build-context", f"bundle={args.bundle}"]
            else:
                build_input = ["--build-arg", f"SOURCE_COMMIT={args.source_commit}"]
            subprocess.run(
                [
                    "docker", "buildx", "build", "--platform", "linux/amd64", "--load", "--no-cache",
                    "--add-host", "apt-cache:host-gateway", "--build-arg", f"http_proxy={proxy}",
                    *build_input, "--iidfile", str(args.iidfile),
                    "--file", str(args.context / "Dockerfile"), str(args.context),
                ],
                check=True,
            )
            with server.served_lock:
                missing = server.expected - server.served
            if missing:
                raise RuntimeError(f"Container build omitted expected Debian inputs: {sorted(missing)}")
            print(f"Container build requested all {len(server.expected)} pinned Debian packages", flush=True)
        finally:
            server.shutdown()
            thread.join()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, required=True)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("prepare")
    builder = commands.add_parser("build")
    builder.add_argument("--context", type=Path, required=True)
    inputs = builder.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--bundle", type=Path)
    inputs.add_argument("--source-commit")
    builder.add_argument("--iidfile", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "build" and args.source_commit is not None:
        if not re.fullmatch(r"[a-f0-9]{40}", args.source_commit):
            builder.error("--source-commit must be a full lowercase Git commit SHA")
    snapshot, entries = load_manifest(MANIFEST)
    prepare(snapshot, entries, args.cache)
    if args.command == "build":
        build(args, snapshot, entries)


if __name__ == "__main__":
    main()
