"""Owned acceptance corpus; never changes historical inputs or runtime profiles."""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import sys
import uuid
from xml.sax.saxutils import escape
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

HERE = Path(__file__).resolve().parent
ENGINES = HERE.parents[1]
ROOT = ENGINES.parents[1]
CORPUS_ID = 'owned-docx-word-acceptance-v1'
W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
NOTICE = 'The notice period is 30 days.'
UNICODE_NOTICE = 'Éire / E\u0301ire / العربية / 🧾: notice is 30 days.'


def load(name, path, sibling_imports=False):
    previous = sys.modules.pop('opc', None) if sibling_imports else None
    if sibling_imports:
        sys.path.insert(0, str(path.parent))
    try:
        spec = importlib.util.spec_from_file_location(name, path)
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
        return module
    finally:
        if sibling_imports:
            sys.path.pop(0)
            sys.modules.pop('opc', None)
            if previous is not None:
                sys.modules['opc'] = previous


binding = load('_acceptance_inspect_binding', ROOT / 'services/documents/inspect_binding.py')
extract = binding.extract
structural = load('_acceptance_structural_fixtures', ENGINES / 'structural-proof/fixtures.py', True)
tracked = load('_acceptance_tracked_fixtures', ENGINES / 'tracked-batch-proof/fixtures.py', True)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode('utf8')


CONFIGURATION_SHA = sha(json.dumps({'schemaVersion': 1, 'mediaType': extract.DOCX_MEDIA_TYPE,
    'representation': 'accepted-main-body-text', 'lineEndings': 'lf'}, separators=(',', ':')).encode())


def parts(data):
    with ZipFile(io.BytesIO(data)) as archive:
        return {entry.filename: archive.read(entry) for entry in archive.infolist()}


def package(contents):
    output = io.BytesIO()
    with ZipFile(output, 'w', ZIP_DEFLATED) as archive:
        for name, data in sorted(contents.items()):
            entry = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            entry.compress_type = ZIP_DEFLATED
            archive.writestr(entry, data)
    return output.getvalue()


def paragraph(text):
    return '<w:p><w:r><w:t xml:space="preserve">' + escape(text) + '</w:t></w:r></w:p>'


def extra_body(identity):
    body = parts((ENGINES / 'fixtures' / (identity + '.docx')).read_bytes())['word/document.xml'].decode()
    # This generator owns the exact three introductory paragraphs in the retained fixtures.
    neighbour = paragraph('An untouched provision remains unchanged. Its anchor and text must survive.')
    return body.split(neighbour, 1)[1].split('<w:sectPr>', 1)[0]


def new_bytes(kind):
    contents = parts((ENGINES / 'fixtures/38-combined.docx').read_bytes())
    document = contents['word/document.xml'].decode()
    if kind == 'combined-layout-review':
        additions = (extra_body('08-merged-table') + extra_body('09-nested-table') +
            extra_body('35-numbering-restart') +
            '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Retained styled heading</w:t></w:r></w:p>' +
            '<w:p><w:r><w:t>Retained split </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>run</w:t></w:r></w:p>')
        document = document.replace('<w:sectPr>', additions + '<w:sectPr>', 1)
    elif kind == 'combined-unicode-repetition':
        cell = '<w:tc><w:tcPr/>' + paragraph(UNICODE_NOTICE) + '</w:tc>'
        table = '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr>' + cell + cell + '</w:tr></w:tbl>'
        document = document.replace(paragraph(NOTICE), paragraph(UNICODE_NOTICE) + paragraph(UNICODE_NOTICE) + table, 1)
    else:
        raise ValueError('unknown_acceptance_fixture')
    document = document.replace('SYNTHETIC ENGINE FIXTURE 38: combined.', 'SYNTHETIC ACCEPTANCE FIXTURE: ' + kind + '.', 1)
    contents['word/document.xml'] = document.encode()
    return package(contents)


def fixture_sources():
    rows = []
    for family, relative in [('legacy', 'fixture-manifest.json'), ('structural', 'structural-proof/fixture-manifest.json'), ('tracked', 'tracked-batch-proof/fixture-manifest.json')]:
        manifest = json.loads((ENGINES / relative).read_text())
        for source in manifest['fixtures']:
            identity = source['id']
            if family == 'legacy':
                data = (ENGINES / 'fixtures' / source['file']).read_bytes()
                source_path = 'experiments/document-engines/fixtures/' + source['file']
            elif family == 'structural':
                data = structural.fixture_bytes(identity.split('-', 1)[1])
                source_path = 'experiments/document-engines/structural-proof/fixtures.py'
            else:
                data = tracked.fixture_bytes(identity.split('-', 1)[1])
                source_path = 'experiments/document-engines/tracked-batch-proof/fixtures.py'
            if sha(data) != source['sha256'] or len(data) != source['byteLength']:
                raise ValueError('historical_fixture_changed:' + identity)
            version = source.get('inputVersionId') or str(uuid.uuid5(uuid.NAMESPACE_URL, 'urn:legal-workbench:owned-acceptance:' + identity))
            features = source.get('features') or [identity.split('-', 1)[1]]
            rows.append(({'id': identity, 'file': source['file'], 'originalVersionId': version,
                'sha256': sha(data), 'byteLength': len(data), 'features': features,
                'provenance': {'kind': family, 'sourcePath': source_path,
                    'sourceManifestPath': 'experiments/document-engines/' + relative},
                'extractionFile': identity + '.extraction.json'}, data))
    for number, kind, features in [
        (51, 'combined-layout-review', ['combined', 'styles', 'multilevel-numbering', 'numbering-restart', 'merged-table', 'nested-table', 'comments', 'revisions', 'fields', 'bookmarks', 'headers', 'footers', 'notes', 'split-runs']),
        (52, 'combined-unicode-repetition', ['combined', 'unicode-composed', 'unicode-decomposed', 'rtl', 'supplementary-scalar', 'repeated-body', 'repeated-cells', 'comments', 'revisions', 'fields', 'headers', 'notes']),
    ]:
        identity = f'{number}-{kind}'
        data = new_bytes(kind)
        rows.append(({'id': identity, 'file': identity + '.docx',
            'originalVersionId': str(uuid.uuid5(uuid.NAMESPACE_URL, 'urn:legal-workbench:owned-acceptance:' + identity)),
            'sha256': sha(data), 'byteLength': len(data), 'features': features,
            'provenance': {'kind': 'acceptance', 'sourcePath': 'experiments/document-engines/acceptance-proof/corpus/generate.py',
                'sourceManifestPath': 'experiments/document-engines/acceptance-proof/corpus/manifest.json'},
            'extractionFile': identity + '.extraction.json'}, data))
    return rows


def blocks(data):
    document = extract.parse_xml(parts(data)['word/document.xml'])
    body = next(node for node in document if extract.word_name(node) == 'body')
    return extract.block_text(body)


def case(fixture, data, extraction, suffix, block_index, start, end, expected_status,
         expectation='observe-validated-or-refused', reason=None, replacement='60'):
    texts = blocks(data)
    raw = texts[block_index].encode('utf8')
    selected = raw[start:end].decode('utf8')
    if not selected or raw[:start].decode('utf8') is None or raw[end:].decode('utf8') is None:
        raise ValueError('invalid_owned_selection')
    offset = sum(len(text.encode('utf8')) + 1 for text in texts[:block_index])
    absolute_start, absolute_end = offset + start, offset + end
    actual = binding.inspect_binding(data, absolute_start, absolute_end)['selection']
    expected = {'status': expected_status}
    if reason:
        expected['reason'] = reason
    observed = {key: actual[key] for key in ('status', 'reason') if key in actual}
    if observed != expected:
        raise ValueError(f'owned_binding_expectation_changed:{fixture["id"]}:{suffix}:{observed}')
    return {'id': fixture['id'] + '-' + suffix, 'fixtureId': fixture['id'],
        'originalVersionId': fixture['originalVersionId'],
        'extraction': {'normalizedTextSha256': sha(extraction['normalizedText'].encode('utf8')),
            'warnings': extraction['warnings'], 'extractorId': extraction['extractorId'],
            'extractorVersion': extraction['extractorVersion'], 'configurationSha256': CONFIGURATION_SHA},
        'selection': {'startByte': absolute_start, 'endByte': absolute_end,
            'selectedText': selected, 'selectedTextSha256': sha(selected.encode('utf8')),
            'recipe': {'blockIndex': block_index, 'startByte': start, 'endByte': end}},
        'replacement': replacement, 'bindingExpectation': expected, 'candidateExpectation': expectation,
        'purpose': 'Exact accepted-main-text source binding; preserve every surrounding package part.' if expected_status == 'resolved'
            else 'Refuse this exact unsupported source target without retargeting an ordinary neighbour.'}


def cases_for(fixture, data, extraction):
    identity = fixture['id']
    if identity.startswith('42-'):
        text = blocks(data)[1]
        prefix = text.split('\t')[0] + '\tRepeated identical clause: notice is '
    elif identity.startswith('44-'):
        prefix = 'Café é 🧾: notice is '
    elif identity.startswith(('41-', '43-')):
        prefix = 'Repeated identical clause: notice is '
    elif int(identity[:2]) in range(45, 51):
        prefix = 'Ordinary target: notice is '
    elif identity.startswith('52-'):
        prefix = 'Éire / E\u0301ire / العربية / 🧾: notice is '
    else:
        prefix = 'The notice period is '
    unsupported = identity.startswith(('03-', '42-', '44-', '48-', '49-'))
    protected = identity.startswith(('48-', '49-'))
    start = len(prefix.encode('utf8'))
    initial = case(fixture, data, extraction, 'notice', 1, start, start + 2,
        'unsupported' if unsupported else 'resolved',
        'required-refused' if unsupported else 'required-prepared' if identity == '01-plain' else 'observe-validated-or-refused',
        'protected_document' if protected else 'unsupported_target' if unsupported else None)
    if initial['selection']['selectedText'] != '30':
        raise ValueError('owned_notice_recipe_changed:' + identity)
    rows = [initial]
    # Explicit block/byte recipes target structures, never a matching ordinary paragraph.
    negatives = {
        '02-styles': ('styled', 'A styled heading'),
        '07-table': ('table-cell', 'Cell A'),
        '10-decimal-numbering': ('numbered', 'First numbered clause'),
        '11-multilevel-numbering': ('multilevel', 'First numbered clause'),
        '16-one-comment': ('comment-anchor', 'Commented passage 10'),
        '18-insertion': ('inherited-insertion', 'Inherited inserted wording'),
        '22-simple-field': ('simple-field', '1'),
        '23-complex-field': ('complex-field', 'Saved field result'),
        '24-bookmark': ('bookmark', 'Bookmarked retained text'),
        '25-external-hyperlink': ('hyperlink', 'Synthetic external link'),
        '27-content-control': ('content-control', 'Content control value'),
        '34-character-format': ('run-formatting', 'Bold italic underlined text'),
    }
    if identity in negatives:
        suffix, selected = negatives[identity]
        if not blocks(data)[3].startswith(selected):
            raise ValueError('owned_structure_recipe_changed:' + identity)
        rows.append(case(fixture, data, extraction, suffix, 3, 0, len(selected.encode('utf8')),
            'unsupported', 'required-refused', 'unsupported_target', 'Replacement owned text'))
    if identity.startswith('52-'):
        # Select the second identical body paragraph, proving byte coordinates survive repetition.
        rows.append(case(fixture, data, extraction, 'second-identical-body', 2, start, start + 2, 'resolved'))
    return rows


def generate(directory):
    directory.mkdir(parents=True, exist_ok=True)
    fixtures, cases = [], []
    for fixture, data in fixture_sources():
        extraction = extract.extract_document(data, extract.DOCX_MEDIA_TYPE)
        fixtures.append(fixture)
        cases.extend(cases_for(fixture, data, extraction))
        (directory / fixture['file']).write_bytes(data)
        (directory / fixture['extractionFile']).write_text(json.dumps(extraction, ensure_ascii=False, indent=2) + '\n')
    manifest = {'schemaVersion': 1, 'corpusId': CORPUS_ID, 'license': 'Apache-2.0',
        'provenance': 'Original synthetic Apache-2.0 controls only; 50 immutable historical sources and two owned combinations. No client or third-party document content.',
        'generation': 'Sorted ZIP entries, fixed 1980 timestamps; historical source hashes must reproduce. Extraction recipes are explicit block and half-open UTF-8 byte coordinates, never fuzzy or quote-based retargeting.',
        'rendering': {'status': 'unavailable', 'reason': 'Bundled LibreOffice resolution is unavailable in the current environment. No desktop renderer or Microsoft Word acceptance is substituted.'},
        'fixtures': fixtures, 'cases': cases}
    (directory / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=True, indent=2) + '\n')
    return manifest


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(generate(args.out), ensure_ascii=True, indent=2))
