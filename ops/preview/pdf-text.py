"""Convert one fictional PDF to UTF-8. Never emit native evidence or page-map metadata."""
import fcntl
import io
import logging
import os
from pathlib import Path
import re
import resource
import runpy
import socket
import socketserver
import subprocess
import sys
from http.server import BaseHTTPRequestHandler

SOCKET = "/run/pdf-text/convert.sock"
MAX_PDF = 5 * 1024 * 1024
MAX_TEXT = 2 * 1024 * 1024


def convert():
    for limit, value in (
        (resource.RLIMIT_AS, 256 * 1024 * 1024),
        (resource.RLIMIT_CPU, 3),
        (resource.RLIMIT_CORE, 0),
        (resource.RLIMIT_FSIZE, 0),
        (resource.RLIMIT_NOFILE, 32),
    ):
        resource.setrlimit(limit, (value, value))
    # Reuse the pinned reader and structural refusals, without claiming native isolation.
    # Restore the interpreter search path after loading the native policy module.
    stdlib = sys.path.copy()
    policy = runpy.run_path("/converter/extract_pdf.py")
    sys.path[:] = [*stdlib, "/pdf-package"]
    logging.disable(logging.CRITICAL)
    raw = sys.stdin.buffer.read(MAX_PDF + 1)
    if not raw.startswith(b"%PDF-") or len(raw) > MAX_PDF:
        raise ValueError()
    reader = policy["bound_reader_type"]()(io.BytesIO(raw), strict=True)
    if reader.is_encrypted or not 1 <= len(reader.pages) <= 128:
        raise ValueError()
    policy["structural_policy"](reader)
    output = bytearray()
    for page in reader.pages:
        text = page.extract_text(extraction_mode="plain")
        if not text.strip() or re.search(r"[\x00-\x08\x0b\x0e-\x1f\x7f-\x9f]", text):
            raise ValueError()
        if output:
            output.extend(b"\n\n")
        output.extend(text.encode("utf-8"))
        if len(output) > MAX_TEXT:
            raise ValueError()
    sys.stdout.buffer.write(output)


class Converter(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, *_):
        pass

    def do_POST(self):
        if self.path != "/convert" or self.headers.get("Content-Type") != "application/pdf":
            self.send_error(400)
            return
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch(r"[1-9][0-9]{0,6}", length) or int(length) > MAX_PDF:
            self.send_error(413)
            return
        raw = self.rfile.read(int(length))
        if len(raw) != int(length):
            self.send_error(400)
            return
        try:
            result = subprocess.run(
                [sys.executable, "-ISB", __file__, "convert"],
                input=raw,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                timeout=5,
            )
        except subprocess.TimeoutExpired:
            self.send_error(422)
            return
        if result.returncode or not 0 < len(result.stdout) <= MAX_TEXT:
            self.send_error(422)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(result.stdout)))
        self.end_headers()
        self.wfile.write(result.stdout)


class Server(socketserver.UnixStreamServer):
    def handle_error(self, *_):
        # Do not log request data or converter diagnostics.
        pass


if __name__ == "__main__":
    if sys.argv[1:] == ["convert"]:
        try:
            convert()
        except Exception:
            raise SystemExit(1) from None
    elif sys.argv[1:] == ["health"]:
        with socket.socket(socket.AF_UNIX) as probe:
            probe.settimeout(2)
            probe.connect(SOCKET)
    else:
        os.umask(0o077)
        # Only the lock owner may clear a stale socket after a container restart.
        directory = os.open(Path(SOCKET).parent, os.O_RDONLY | os.O_DIRECTORY)
        fcntl.flock(directory, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if Path(SOCKET).is_socket():
            os.unlink(SOCKET)
        with Server(SOCKET, Converter) as server:
            server.serve_forever()
