"""Resolve saved synthetic bytes independently; never carry forward engine handles."""
import argparse
import json
from pathlib import Path
import uuid

from validation import opc


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--input', type=Path, required=True)
    parser.add_argument('--source-version', required=True)
    args = parser.parse_args()
    with args.input.open('rb') as stream:
        data = stream.read(opc.MAX_ARCHIVE + 1)
    package = opc.read_package(data)
    # A reproducible offline identity, not a database version or idempotency receipt.
    source = uuid.UUID(args.source_version)
    version = str(uuid.uuid5(source, 'saved-candidate:' + package.input_sha256))
    assert version != str(source)
    projection = opc.inspect(data, version)
    for anchor in projection['anchors']:
        opc.verify_anchor(package, projection, anchor)
    print(json.dumps(projection, ensure_ascii=True))


if __name__ == '__main__':
    main()
