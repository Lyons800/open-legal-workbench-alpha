"""Exercise the actual preview converter with synthetic fixtures from the repository."""
import base64
import json
from pathlib import Path
import subprocess
import tarfile

root = Path(__file__).resolve().parents[2]
probe = """
import http.client, socket, sys
conn = http.client.HTTPConnection('localhost', timeout=10)
conn.sock = socket.socket(socket.AF_UNIX)
conn.sock.settimeout(10)
conn.sock.connect('/run/pdf-text/convert.sock')
conn.request('POST','/convert',sys.stdin.buffer.read(),{'Content-Type':'application/pdf'})
response = conn.getresponse()
if response.status != int(sys.argv[1]):
    sys.exit('Unexpected conversion status: %d' % response.status)
if response.status == 200:
    sys.stdout.buffer.write(response.read())
"""


def check(pdf, expected):
    return subprocess.check_output(
        ["docker", "compose", "exec", "-T", "pdf-text", "python3", "-ISB", "-c", probe, str(expected)],
        cwd=root,
        input=pdf,
        timeout=20,
    )


if __name__ == "__main__":
    plain = json.loads((root / "services/documents/pdf/self-test.json").read_bytes())
    text = check(base64.b64decode(plain["base64"]), 200)
    if text != b"Owned agreement paragraph.\nPayment falls due after ten days.":
        raise SystemExit("Unexpected conversion result")
    check(b"%PDF-incomplete", 422)
    archive = root / "experiments/pdf-acceptance-fixtures/owned-acceptance-cases-v1.tar.gz"
    with tarfile.open(archive) as examples:
        for name in ("acroform", "aes256-empty-password", "unapplied-redaction",
                     "blank-interleaved", "pages-129"):
            check(examples.extractfile("pdfs/" + name + ".pdf").read(), 422)
        # pypdf 7 drops the trailing LF, so this older fixture is exactly at the limit.
        boundary = examples.extractfile("pdfs/text-over-2mib.pdf").read()
        if check(boundary, 200) != b"A" * (2 * 1024 * 1024):
            raise SystemExit("Incorrect output at the text limit")
        # Replace one WinAnsi character without shifting the PDF offsets. In UTF-8
        # the replacement occupies two bytes, putting the result one byte over.
        check(boundary.replace(b"(AAAA", b"(\xe9AAA", 1), 422)
    print("PDF text import, exact text limit and seven refusals passed.")
