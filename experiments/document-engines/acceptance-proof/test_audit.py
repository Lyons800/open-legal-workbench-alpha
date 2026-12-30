"""Owned pair-audit controls, not an engine or Word acceptance test."""
from copy import deepcopy
import io
from pathlib import Path
import sys
import unittest
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audit


def rewrite(data, changes):
    result = io.BytesIO()
    with ZipFile(io.BytesIO(data)) as source, ZipFile(result, 'w') as target:
        for entry in source.infolist():
            target.writestr(entry, changes.pop(entry.filename, source.read(entry)))
        for name, value in changes.items():
            target.writestr(name, value)
    return result.getvalue()


def pair(name='01-plain'):
    original = (audit.ROOT / 'experiments/document-engines/fixtures' / (name + '.docx')).read_bytes()
    with ZipFile(io.BytesIO(original)) as archive:
        document = archive.read('word/document.xml')
    final = rewrite(original, {'word/document.xml': document.replace(b'30 days', b'60 days')})
    extracted = audit.extract.extract_document(original, audit.extract.DOCX_MEDIA_TYPE)
    text = extracted['normalizedText'].encode('utf8')
    start = text.index(b'30 days')
    expected = text[:start] + b'60' + text[start + 2:]
    binding = {'operationSha256': audit.digest(b'owned unit operation'),
               'source': {'originalSha256': audit.digest(original), 'originalByteLength': len(original),
                          'extraction': {'normalizedTextSha256': audit.digest(text), 'warnings': extracted['warnings']},
                          'selection': {'startByte': start, 'endByte': start + 2, 'selectedTextSha256': audit.digest(b'30')},
                          'replacementSha256': audit.digest(b'60'), 'expectedTextSha256': audit.digest(expected)},
               'finalSha256': audit.digest(final), 'finalByteLength': len(final), 'replacement': '60', 'selectedText': '30'}
    return original, final, binding


class PairAuditTests(unittest.TestCase):
    def test_exact_whole_text_and_untouched_parts_have_separate_mechanical_scope(self):
        original, final, binding = pair()
        result = audit.audit_pair(original, final, binding)
        self.assertEqual(result['status'], 'passed')
        self.assertEqual(result['observedTextSha256'], binding['source']['expectedTextSha256'])
        self.assertFalse(result['wordCompatibilityVerified'])
        self.assertFalse(result['artifactApproved'])

    def test_substitution_and_stale_selection_are_refused(self):
        original, final, binding = pair()
        for path, value in [('finalSha256', '0' * 64), ('selectedText', 'wrong'), ('replacement', '90')]:
            changed = deepcopy(binding)
            changed[path] = value
            with self.assertRaises(ValueError):
                audit.audit_pair(original, final, changed)

    def test_other_document_text_and_untouched_xml_changes_are_refused(self):
        original, final, binding = pair()
        with ZipFile(io.BytesIO(final)) as archive:
            document = archive.read('word/document.xml')
            styles = archive.read('word/styles.xml')
        for part, content in [('word/document.xml', document.replace(b'60 days', b'90 days')),
                              ('word/styles.xml', styles.replace(b'Normal', b'Changed'))]:
            changed = rewrite(final, {part: content})
            changed_binding = {**binding, 'finalSha256': audit.digest(changed), 'finalByteLength': len(changed)}
            with self.assertRaises(ValueError):
                audit.audit_pair(original, changed, changed_binding)

    def test_part_inventory_and_binary_payload_changes_are_refused(self):
        original, final, binding = pair()
        changed = rewrite(final, {'owned-unexpected.bin': b'new part'})
        changed_binding = {**binding, 'finalSha256': audit.digest(changed), 'finalByteLength': len(changed)}
        with self.assertRaises(ValueError):
            audit.audit_pair(original, changed, changed_binding)
        original = rewrite(original, {'owned-binary.bin': b'unchanged binary'})
        final = rewrite(final, {'owned-binary.bin': b'changed binary'})
        binding['source']['originalSha256'], binding['source']['originalByteLength'] = audit.digest(original), len(original)
        binding['finalSha256'], binding['finalByteLength'] = audit.digest(final), len(final)
        with self.assertRaisesRegex(ValueError, 'binary_part_changed'):
            audit.audit_pair(original, final, binding)


if __name__ == '__main__':
    unittest.main()
