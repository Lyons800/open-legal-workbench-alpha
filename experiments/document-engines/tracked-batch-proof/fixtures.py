"""Original deterministic tracked controls; legacy and structural fixtures stay unchanged."""
from __future__ import annotations

import argparse
import io
import json
from pathlib import Path
import uuid
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from opc import W, base, inspect_native, verify_inventory

ROOT = Path(__file__).resolve().parent
BASELINE = ROOT.parent / 'fixtures' / '01-plain.docx'
AUTHOR = 'Workbench Proof Reviewer'
DATE = '2026-10-28T09:00:00Z'
TARGET_TEXT = 'Ordinary target: notice is 30 days.'
KINDS = ['tracking-absent', 'tracking-on', 'tracking-off', 'protected-on', 'protected-off', 'tracking-explicit-on']


def package_bytes(parts):
    output = io.BytesIO()
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        for name, data in sorted(parts.items()):
            entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            archive.writestr(entry, data)
    return output.getvalue()


def fixture_bytes(kind):
    if kind not in KINDS:
        raise ValueError('unknown_owned_fixture')
    with ZipFile(BASELINE) as archive:
        parts = {entry.filename: archive.read(entry) for entry in archive.infolist()}
    def paragraph(text):
        return '<w:p><w:r><w:t xml:space="preserve">' + text + '</w:t></w:r></w:p>'
    inherited = ('<w:p><w:ins w:id="0" w:author="' + AUTHOR + '" w:date="' + DATE + '">'
                 '<w:r><w:t xml:space="preserve">Inherited insertion.</w:t></w:r></w:ins>'
                 '<w:del w:id="1" w:author="' + AUTHOR + '" w:date="' + DATE + '">'
                 '<w:r><w:delText xml:space="preserve">Inherited deletion.</w:delText></w:r></w:del></w:p>')
    body = (paragraph('SYNTHETIC TRACKED BATCH PROOF: ' + kind + '. Not a legal agreement.') +
            paragraph(TARGET_TEXT) + paragraph('An unchanged neighbour.') + inherited +
            '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>')
    parts['word/document.xml'] = ('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="' + W +
                                  '" xmlns:r="' + base.R + '"><w:body>' + body + '</w:body></w:document>').encode()
    if kind == 'tracking-explicit-on':
        tracking = '<w:trackRevisions w:val="true"/>'
    elif kind.endswith('-on'):
        tracking = '<w:trackRevisions/>'
    elif kind.endswith('-off'):
        tracking = '<w:trackRevisions w:val="false"/>'
    else:
        tracking = ''
    protection = '<w:documentProtection w:edit="trackedChanges" w:enforcement="1"/>' if kind.startswith('protected-') else ''
    parts['word/settings.xml'] = parts['word/settings.xml'].replace(b'<w:zoom', (tracking + protection + '<w:zoom').encode(), 1)
    return package_bytes(parts)


def generate(directory):
    directory.mkdir(parents=True, exist_ok=True)
    rows = []
    for number, kind in enumerate(KINDS, 45):
        identity = f'{number}-{kind}'
        filename = identity + '.docx'
        version = str(uuid.uuid5(uuid.NAMESPACE_URL, 'urn:legal-workbench:owned-tracked-batch-proof:' + kind))
        data = fixture_bytes(kind)
        projection, inventory = base.inspect(data, version), inspect_native(data)
        package = base.read_package(data)
        for anchor in projection['anchors']:
            base.verify_anchor(package, projection, anchor)
        verify_inventory(data, inventory)
        target = next(anchor for anchor in projection['anchors'] if anchor['text'] == TARGET_TEXT)
        (directory / filename).write_bytes(data)
        (directory / (filename + '.projection.json')).write_text(json.dumps(projection, ensure_ascii=True, indent=2) + '\n')
        (directory / (filename + '.inventory.json')).write_text(json.dumps(inventory, ensure_ascii=True, indent=2) + '\n')
        rows.append({'id': identity, 'file': filename, 'inputVersionId': version,
                     'sha256': base.digest(data), 'byteLength': len(data),
                     'projectionFile': filename + '.projection.json', 'inventoryFile': filename + '.inventory.json',
                     'targetSourceAnchorId': target['anchorId'], 'sourceAnchorCount': len(projection['anchors']),
                     'sourceExcludedCount': len(projection['excluded']), 'inheritedCarrierCount': len(inventory['carriers']),
                     'trackingState': inventory['tracking']['state'], 'protected': bool(inventory['protection'])})
    return {'schemaVersion': 1, 'license': 'Apache-2.0',
            'provenance': 'Original synthetic tracked controls derived from owned legacy 01-plain package; no third-party or client content.',
            'generation': 'Sorted ZIP entries with fixed 1980 timestamps; original 40 and structural 4 controls unchanged.',
            'fixtures': rows}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(generate(args.out), ensure_ascii=True, indent=2))
