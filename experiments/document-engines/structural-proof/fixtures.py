"""Four original, deterministic first-gate fixtures; never rewrite the legacy 40 inputs."""
from __future__ import annotations
import argparse
import hashlib
import io
import json
from pathlib import Path
import uuid
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from opc import W, R, inspect, read_package, verify_anchor

ROOT = Path(__file__).resolve().parent
LEGACY = ROOT.parent / 'fixtures' / '01-plain.docx'
REPEATED = 'Repeated identical clause: notice is 30 days.'


def paragraph(text):
    return '<w:p><w:r><w:t xml:space="preserve">' + escape(text) + '</w:t></w:r></w:p>'


def package_bytes(parts):
    output = io.BytesIO()
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        for name, data in sorted(parts.items()):
            entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            archive.writestr(entry, data)
    return output.getvalue()


def fixture_bytes(kind):
    with ZipFile(LEGACY) as archive:
        parts = {entry.filename: archive.read(entry) for entry in archive.infolist()}
    label = paragraph('SYNTHETIC STRUCTURAL PROOF: ' + kind + '. Not a legal agreement.')
    repeated = paragraph(REPEATED)
    sect = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>'
    if kind == 'repeated-body':
        body = label + repeated + repeated + paragraph('An unchanged neighbour.')
    elif kind == 'repeated-cells':
        cell = '<w:tc><w:tcPr/><w:p><w:r><w:t xml:space="preserve">' + escape(REPEATED) + '</w:t></w:r></w:p></w:tc>'
        body = label + '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>' + cell + cell + '</w:tr></w:tbl>' + paragraph('An unchanged neighbour.')
    elif kind == 'repeated-stories':
        body = label + repeated + paragraph('An unchanged neighbour.')
        parts['word/header1.xml'] = ('<?xml version="1.0" encoding="UTF-8"?><w:hdr xmlns:w="' + W + '">' + repeated + '</w:hdr>').encode()
        rel = '<Relationship Id="rStructuralHeader" Type="' + R + '/header" Target="header1.xml"/>'
        parts['word/_rels/document.xml.rels'] = parts['word/_rels/document.xml.rels'].replace(b'</Relationships>', (rel + '</Relationships>').encode())
        override = '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>'
        parts['[Content_Types].xml'] = parts['[Content_Types].xml'].replace(b'</Types>', (override + '</Types>').encode())
        sect = '<w:sectPr><w:headerReference w:type="default" r:id="rStructuralHeader"/><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>'
    elif kind == 'unicode-split-runs':
        body = label + '<w:p><w:r><w:t xml:space="preserve">Café é 🧾: notice is </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>30 days</w:t></w:r><w:r><w:t>.</w:t></w:r></w:p>' + paragraph('An unchanged neighbour.')
    else:
        raise ValueError('unknown_owned_fixture')
    parts['word/document.xml'] = ('<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="' + W + '" xmlns:r="' + R + '"><w:body>' + body + sect + '</w:body></w:document>').encode()
    return package_bytes(parts)


def generate(directory):
    directory.mkdir(parents=True, exist_ok=True)
    records = []
    for index, kind in enumerate(['repeated-body', 'repeated-cells', 'repeated-stories', 'unicode-split-runs'], 41):
        data = fixture_bytes(kind)
        filename = f'{index}-{kind}.docx'
        version_id = str(uuid.uuid5(uuid.NAMESPACE_URL, 'urn:legal-workbench:owned-structural-proof:' + kind))
        projection = inspect(data, version_id)
        package = read_package(data)
        for anchor in projection['anchors']:
            verify_anchor(package, projection, anchor)
        (directory / filename).write_bytes(data)
        (directory / (filename + '.projection.json')).write_text(json.dumps(projection, ensure_ascii=False, indent=2) + '\n')
        records.append({'id': f'{index}-{kind}', 'file': filename, 'inputVersionId': version_id,
                        'sha256': hashlib.sha256(data).hexdigest(), 'byteLength': len(data),
                        'anchorCount': len(projection['anchors']), 'projectionFile': filename + '.projection.json'})
    return {'schemaVersion': 1, 'license': 'Apache-2.0',
            'provenance': 'Original synthetic structural fixtures derived from owned legacy 01-plain package; no third-party or client content.',
            'generation': 'Sorted ZIP entries with fixed 1980 timestamps; legacy 40 fixtures untouched.',
            'fixtures': records}


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(generate(args.out), ensure_ascii=False, indent=2))
