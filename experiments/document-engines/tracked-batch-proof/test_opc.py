"""Owned controls for native-carrier identity and exact tracking-setting inventory."""
import copy
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from zipfile import ZipFile

from fixtures import AUTHOR, DATE, KINDS, TARGET_TEXT, fixture_bytes, generate, package_bytes
from opc import (DATE_WARNING, Refusal, W, base, inspect_native, require_editable,
                 validate_tracked, verify_inventory)


def parts(data):
    with ZipFile(io.BytesIO(data)) as archive:
        return {entry.filename: archive.read(entry) for entry in archive.infolist()}


def change(data, part, old, new):
    values = parts(data)
    values[part] = values[part].replace(old.encode(), new.encode())
    return package_bytes(values)


class NativeInventoryControls(unittest.TestCase):
    def refused(self, code, operation):
        with self.assertRaisesRegex(Refusal, '^' + code + '$'):
            operation()

    def test_deterministic_fixtures_keep_plain_target_and_exclude_inherited_revisions(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest = generate(Path(directory))
            retained = json.loads(Path(__file__).with_name('fixture-manifest.json').read_text())
            self.assertEqual(manifest, retained)
            self.assertEqual(len(manifest['fixtures']), 6)
            for row, kind in zip(manifest['fixtures'], KINDS):
                data = (Path(directory) / row['file']).read_bytes()
                self.assertEqual(data, fixture_bytes(kind))
                self.assertEqual(base.digest(data), row['sha256'])
                projection = json.loads((Path(directory) / row['projectionFile']).read_text())
                inventory = json.loads((Path(directory) / row['inventoryFile']).read_text())
                self.assertEqual(len(projection['anchors']), 3)
                self.assertEqual(len(projection['excluded']), 1)
                self.assertEqual(projection['excluded'][0]['reason'], 'unsupported_target')
                target = next(a for a in projection['anchors'] if a['anchorId'] == row['targetSourceAnchorId'])
                self.assertEqual(target['text'], TARGET_TEXT)
                base.verify_anchor(base.read_package(data), projection, target)
                self.assertEqual(verify_inventory(data, inventory), inventory)

    def test_native_carriers_have_exact_part_qname_path_and_xml_fingerprints(self):
        data = fixture_bytes('tracking-absent')
        inventory = inspect_native(data)
        self.assertEqual([(c['kind'], c['nativeId']) for c in inventory['carriers']], [('ins', '0'), ('del', '1')])
        self.assertEqual(len({base.canonical(c['path']) for c in inventory['carriers']}), 2)
        package = base.read_package(data)
        for carrier in inventory['carriers']:
            self.assertEqual(carrier['qname'], {'namespace': W, 'localName': carrier['kind']})
            self.assertEqual(carrier['partUri'], '/word/document.xml')
            self.assertEqual(carrier['author'], AUTHOR)
            self.assertEqual(carrier['date'], DATE)
            self.assertEqual(carrier['textSha256'], base.digest(carrier['text'].encode()))
            node = package.roots['word/document.xml']
            for step in carrier['path'][1:]:
                node = [n for n in node if base.qname(n.tag) == {k: step[k] for k in ('namespace', 'localName')}][step['index'] - 1]
            self.assertEqual(carrier['nodeSha256'], base.node_digest(node))

    def test_native_id_or_author_never_collapses_distinct_carriers(self):
        original = fixture_bytes('tracking-absent')
        # Native-ID reuse across families is retained, never silently matched by ID or author.
        reused = change(original, 'word/document.xml', '<w:del w:id="1"', '<w:del w:id="0"')
        carriers = inspect_native(reused)['carriers']
        self.assertEqual([c['nativeId'] for c in carriers], ['0', '0'])
        self.assertNotEqual(carriers[0]['path'], carriers[1]['path'])
        self.assertNotEqual(carriers[0]['kind'], carriers[1]['kind'])
        self.assertNotEqual(carriers[0]['nodeSha256'], carriers[1]['nodeSha256'])
        another = change(original, 'word/document.xml', AUTHOR, 'Other reviewer')
        self.assertEqual(len(inspect_native(another)['carriers']), 2)

    def test_tracking_absent_on_and_off_retain_exact_subtrees(self):
        absent = inspect_native(fixture_bytes('tracking-absent'))['tracking']
        on = inspect_native(fixture_bytes('tracking-on'))['tracking']
        off = inspect_native(fixture_bytes('tracking-off'))['tracking']
        self.assertEqual(absent, {'partUri': '/word/settings.xml', 'state': 'absent', 'nodeSha256': None, 'subtree': None})
        self.assertEqual(on['state'], 'on')
        self.assertEqual(off['state'], 'off')
        self.assertNotEqual(on['nodeSha256'], off['nodeSha256'])
        alternate = change(fixture_bytes('tracking-off'), 'word/settings.xml', 'w:val="false"', 'w:val="0"')
        alternate_state = inspect_native(alternate)['tracking']
        self.assertEqual(alternate_state['state'], 'off')
        self.assertNotEqual(alternate_state['nodeSha256'], off['nodeSha256'])
        self.assertNotEqual(alternate_state['subtree'], off['subtree'])

    def test_inventory_reproduction_rejects_stale_binary_or_forged_native_metadata(self):
        data = fixture_bytes('tracking-on')
        inventory = inspect_native(data)
        for mutate in [
            lambda i: i.update(inputSha256='f' * 64),
            lambda i: i['carriers'][0].update(nativeId='1'),
            lambda i: i['carriers'][0].update(author='forged'),
            lambda i: i['carriers'][0].update(date='2020-01-01T00:00:00Z'),
            lambda i: i['carriers'][0].update(nodeSha256='f' * 64),
            lambda i: i['tracking'].update(state='off'),
        ]:
            forged = copy.deepcopy(inventory)
            mutate(forged)
            self.refused('stale_native_inventory', lambda: verify_inventory(data, forged))
        altered = change(data, 'word/document.xml', 'Inherited insertion.', 'Changed insertion.')
        self.refused('stale_native_inventory', lambda: verify_inventory(altered, inventory))

    def test_protected_tracking_controls_refuse_before_any_engine_boundary(self):
        for kind in KINDS:
            data = fixture_bytes(kind)
            inventory = inspect_native(data)
            if kind.startswith('protected-'):
                self.assertEqual(len(inventory['protection']), 1)
                self.refused('protected_document_unsupported', lambda: require_editable(data, inventory))
            else:
                self.assertEqual(require_editable(data, inventory), inventory)

    def test_ambiguous_malformed_tracking_and_native_metadata_are_refused(self):
        original = fixture_bytes('tracking-on')
        for old, new, code in [
            ('<w:trackRevisions/>', '<w:trackRevisions/><w:trackRevisions/>', 'ambiguous_tracking_setting'),
            ('<w:trackRevisions/>', '<w:trackRevisions w:val="unknown"/>', 'unsupported_tracking_setting'),
            ('<w:trackRevisions/>', '<w:trackRevisions><w:b/></w:trackRevisions>', 'unsupported_tracking_setting'),
        ]:
            self.refused(code, lambda: inspect_native(change(original, 'word/settings.xml', old, new)))
        for replacement in ['<w:ins', '<w:ins w:id="not-a-number"']:
            malformed = change(original, 'word/document.xml', '<w:ins w:id="0"', replacement)
            self.refused('unsupported_revision_metadata', lambda: inspect_native(malformed))

    def test_comments_and_nonrevision_parts_do_not_supply_revision_authority(self):
        original = fixture_bytes('tracking-absent')
        altered = change(original, 'word/document.xml', '<w:body>', '<w:body><!-- inherited native IDs are not handles -->')
        original_inventory = inspect_native(original)
        altered_inventory = inspect_native(altered)
        self.assertEqual(original_inventory['carriers'], altered_inventory['carriers'])
        self.assertNotEqual(original_inventory['inputSha256'], altered_inventory['inputSha256'])
        self.refused('stale_native_inventory', lambda: verify_inventory(altered, original_inventory))

    def test_cli_outputs_inventory_or_fixed_refusal_with_no_traceback(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / 'source.docx'
            data = fixture_bytes('tracking-on')
            source.write_bytes(data)
            command = [sys.executable, str(Path(__file__).with_name('opc.py')), '--input', str(source)]
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(base.canonical(json.loads(result.stdout)), base.canonical(inspect_native(data)))
            source.write_bytes(b'not a package')
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(json.loads(result.stdout)['reason'], 'invalid_archive')
            self.assertEqual(result.stderr, '')
            self.assertNotIn(directory, result.stdout)


class TrackedEnvelopeControls(unittest.TestCase):
    def setUp(self):
        self.original = fixture_bytes('tracking-absent')
        version = '80f6fe0a-cedf-598a-ac8a-3f8c5946c05c'
        self.projection = base.inspect(self.original, version)
        self.anchor = next(a for a in self.projection['anchors'] if a['text'] == TARGET_TEXT)
        self.start = TARGET_TEXT.encode().index(b'30')
        self.end = self.start + 2
        self.date = '2026-10-28T10:00:00Z'
        self.raw = self.target_package('tracked')
        source = {'inputVersionId': version, 'inputSha256': base.digest(self.original),
                  'projectionSha256': self.projection['projectionSha256'], 'sourceAnchorId': self.anchor['anchorId'],
                  'targetPath': self.anchor['path'], 'nodeSha256': self.anchor['nodeSha256'],
                  'fullTextSha256': self.anchor['textSha256'], 'sourceRangeUtf8': {'start': self.start, 'end': self.end},
                  'expectedTextSha256': base.digest(b'30'), 'replacementSha256': base.digest(b'60')}
        rows = []
        for kind, identity, text in [('del', '1001', '30'), ('ins', '1002', '60')]:
            rows.append({'id': 'proof-added-' + kind, 'partUri': '/word/document.xml', 'family': 'content_delete' if kind == 'del' else 'content_insert',
                         'type': 'delete' if kind == 'del' else 'insert', 'constituentIds': [identity],
                         'constituentKeys': ['kind=Content:' + W + ':' + kind + ':' + identity],
                         'author': AUTHOR, 'date': self.date, 'text': text, 'resolutionStatus': 'supported'})
        source_inventory = inspect_native(self.original)
        before_rows = []
        for carrier in source_inventory['carriers']:
            kind = carrier['kind']
            before_rows.append({'id': 'proof-inherited-' + kind, 'partUri': carrier['partUri'],
                                'family': 'content_delete' if kind == 'del' else 'content_insert',
                                'type': 'delete' if kind == 'del' else 'insert',
                                'constituentIds': [carrier['nativeId']],
                                'constituentKeys': ['kind=Content:' + W + ':' + kind + ':' + carrier['nativeId']],
                                'author': carrier['author'], 'date': carrier['date'], 'text': carrier['text'],
                                'resolutionStatus': 'supported'})
        self.receipt = {'schemaVersion': 1, 'source': source, 'sourceInventory': source_inventory,
                        'beforeRevisions': before_rows, 'afterRevisions': copy.deepcopy(rows + before_rows),
                        'rawCandidateSha256': base.digest(self.raw), 'batch': {'mode': 'atomic', 'status': 'ok',
                        'success': True, 'rolledBack': False, 'baseVersion': 0, 'resultVersion': 1,
                        'packageHash': 'f' * 64, 'warnings': [DATE_WARNING],
                        'commentChanges': {'added': [], 'removed': [], 'modified': []},
                        'annotationChanges': {'added': [], 'removed': [], 'modified': []},
                        'revisionChanges': {'added': rows, 'removed': [], 'modified': []}}}
        self.request = {'operation': 'tracked', 'projection': self.projection, 'anchor': self.anchor,
                        'start': self.start, 'end': self.end, 'replacement': '60', 'author': AUTHOR,
                        'receipt': self.receipt}

    def target_package(self, operation):
        def run(text, deleted=False):
            name = 'delText' if deleted else 't'
            return '<w:r><w:' + name + ' xml:space="preserve">' + text + '</w:' + name + '></w:r>'
        target = '<w:p>' + run('Ordinary target: notice is ')
        if operation == 'tracked':
            for kind, identity, text in [('del', '1001', '30'), ('ins', '1002', '60')]:
                target += '<w:' + kind + ' w:id="' + identity + '" w:author="' + AUTHOR + '" w:date="' + self.date + '">' + run(text, kind == 'del') + '</w:' + kind + '>'
        else:
            target += run('60' if operation == 'accept' else '30')
        target += run(' days.') + '</w:p>'
        old = '<w:p>' + run(TARGET_TEXT) + '</w:p>'
        return change(self.original, 'word/document.xml', old, target)

    def validate(self, candidate=None, request=None, raw=None, tracked=None):
        return validate_tracked(self.original, self.raw if candidate is None else candidate,
                                self.request if request is None else request,
                                self.raw if raw is None else raw, tracked)

    def refused(self, code, operation):
        with self.assertRaisesRegex(Refusal, '^' + code + '$'):
            operation()

    def test_independent_expected_tracked_accept_reject_preserve_inherited_same_author(self):
        self.assertEqual(self.validate()['status'], 'passed')
        for operation in ['accept', 'reject']:
            request = {**self.request, 'operation': operation}
            result = self.validate(self.target_package(operation), request, tracked=self.raw)
            self.assertEqual(result['status'], 'passed')
            self.assertTrue(result['inheritedNativeCarriersPreserved'])
            self.assertEqual(result['inheritedCarrierCount'], 2)
            self.assertFalse(result['wordCompatibilityVerified'])

    def test_receipt_source_range_hash_and_actual_raw_bytes_are_bound(self):
        self.refused('receipt_raw_candidate_mismatch', lambda: self.validate(raw=self.original))
        for field, value in [('inputSha256', 'f' * 64), ('sourceAnchorId', 'forged'),
                             ('sourceRangeUtf8', {'start': 0, 'end': 2}), ('replacementSha256', 'f' * 64)]:
            request = copy.deepcopy(self.request)
            request['receipt']['source'][field] = value
            self.refused('receipt_source_mismatch', lambda: self.validate(request=request))
        request = copy.deepcopy(self.request)
        request['receipt']['sourceInventory']['carriers'][0]['author'] = 'forged'
        self.refused('receipt_source_inventory_mismatch', lambda: self.validate(request=request))

    def test_forged_or_inherited_native_receipt_keys_refuse_without_author_filter(self):
        for mutate in [
            lambda row: row.update(constituentIds=['1'], constituentKeys=['kind=Content:' + W + ':del:1']),
            lambda row: row.update(constituentKeys=['kind=Content:' + W + ':ins:1001']),
            lambda row: row.update(author='Other reviewer'),
            lambda row: row.update(date='2020-01-01T00:00:00Z'),
            lambda row: row.update(text='wrong'),
            lambda row: row.update(family='format_change'),
        ]:
            request = copy.deepcopy(self.request)
            mutate(request['receipt']['batch']['revisionChanges']['added'][0])
            self.refused('receipt_registry_delta_mismatch', lambda: self.validate(request=request))

    def test_incomplete_hash_warning_or_other_domain_delta_receipts_refuse(self):
        for mutate in [
            lambda b: b.update(packageHash=None),
            lambda b: b.update(packageHash=''),
            lambda b: b.update(packageHash='x' * 64),
            lambda b: b.update(warnings=['unknown engine warning']),
            lambda b: b.update(warnings=None),
            lambda b: b.update(commentChanges={'added': ['unproved comment'], 'removed': [], 'modified': []}),
            lambda b: b.update(annotationChanges={'added': [], 'removed': [], 'modified': ['unproved annotation']}),
        ]:
            request = copy.deepcopy(self.request)
            mutate(request['receipt']['batch'])
            self.refused('receipt_batch_mismatch', lambda: self.validate(request=request))

    def test_receipt_numeric_versions_refuse_python_boolean_integer_aliases(self):
        request = copy.deepcopy(self.request)
        request['receipt']['schemaVersion'] = True
        self.refused('receipt_source_mismatch', lambda: self.validate(request=request))
        for field, value in [('baseVersion', False), ('resultVersion', True)]:
            request = copy.deepcopy(self.request)
            request['receipt']['batch'][field] = value
            self.refused('receipt_batch_mismatch', lambda: self.validate(request=request))

    def test_before_after_registry_rows_must_match_independent_native_inventory_and_added_delta(self):
        for mutate in [
            lambda r: r.update(beforeRevisions=[]),
            lambda r: r.update(afterRevisions=r['afterRevisions'][:-1]),
            lambda r: r['beforeRevisions'][0].update(author='forged same native key'),
            lambda r: r['afterRevisions'][0].update(text='unproved insertion'),
            lambda r: r['afterRevisions'][1].update(id=r['afterRevisions'][0]['id']),
            lambda r: r['afterRevisions'][0].update(constituentKeys=['kind=Content:' + W + ':ins:1001']),
        ]:
            request = copy.deepcopy(self.request)
            mutate(request['receipt'])
            self.refused('receipt_registry_mismatch', lambda: self.validate(request=request))
        request = copy.deepcopy(self.request)
        request['receipt']['batch']['revisionChanges']['added'] = request['receipt']['batch']['revisionChanges']['added'][:1]
        self.refused('receipt_added_mismatch', lambda: self.validate(request=request))
        request = copy.deepcopy(self.request)
        request['receipt']['afterRevisions'][-1]['id'] = 'changed inherited session ID'
        self.refused('receipt_registry_delta_mismatch', lambda: self.validate(request=request))

    def test_adapter_cannot_alter_native_carrier_xml_or_inherited_history(self):
        changed = change(self.raw, 'word/document.xml', 'w:date="' + self.date + '"', 'w:date="2020-01-01T00:00:00Z"')
        self.refused('adapted_native_carriers_changed', lambda: self.validate(changed))
        changed = change(self.raw, 'word/document.xml', 'Inherited insertion.', 'Changed insertion.')
        request = copy.deepcopy(self.request)
        request['receipt']['rawCandidateSha256'] = base.digest(changed)
        self.refused('inherited_revision_changed', lambda: self.validate(changed, request, raw=changed))

    def test_extra_target_attributes_formatting_prefix_or_topology_are_not_masked(self):
        for old, new in [
            ('<w:del w:id="1001"', '<w:del unknown="attribute" w:id="1001"'),
            ('<w:t xml:space="preserve">60</w:t>', '<w:t xml:space="preserve">6</w:t><w:t xml:space="preserve">0</w:t>'),
            ('<w:t xml:space="preserve">60</w:t>', '<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">60</w:t>'),
            ('notice is </w:t>', 'notice was </w:t>'),
        ]:
            changed = change(self.raw, 'word/document.xml', old, new)
            request = copy.deepcopy(self.request)
            request['receipt']['rawCandidateSha256'] = base.digest(changed)
            self.refused('tracked_target_mismatch', lambda: self.validate(changed, request, raw=changed))

    def test_settings_collateral_and_unrelated_package_deltas_refuse(self):
        changed = change(self.raw, 'word/settings.xml', '<w:zoom', '<w:trackRevisions/><w:zoom')
        self.refused('tracking_setting_changed', lambda: self.validate(changed))
        changed = change(self.raw, 'word/document.xml', 'An unchanged neighbour.', 'Changed neighbour.')
        self.refused('outside_target_changed', lambda: self.validate(changed))
        changed = change(self.raw, 'word/styles.xml', 'Liberation Serif', 'Changed font')
        self.refused('outside_target_changed', lambda: self.validate(changed))
        request = {**self.request, 'operation': 'accept'}
        self.refused('tracked_candidate_missing', lambda: self.validate(self.target_package('accept'), request))

    def test_accept_or_reject_cannot_resolve_same_author_inherited_carriers(self):
        for operation in ['accept', 'reject']:
            resolved = self.target_package(operation)
            changed = change(resolved, 'word/document.xml', 'Inherited insertion.', 'Changed inherited.')
            self.refused('outside_target_changed', lambda: self.validate(changed, {**self.request, 'operation': operation}, tracked=self.raw))
            self.refused('tracked_target_mismatch', lambda: self.validate(self.target_package('reject' if operation == 'accept' else 'accept'),
                         {**self.request, 'operation': operation}, tracked=self.raw))

    def test_cli_runs_independent_tracked_validator_without_emitting_source_text(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            original, raw, request = root / 'original.docx', root / 'raw.docx', root / 'request.json'
            original.write_bytes(self.original)
            raw.write_bytes(self.raw)
            request.write_text(json.dumps(self.request))
            command = [sys.executable, str(Path(__file__).with_name('opc.py')), '--original', str(original),
                       '--candidate', str(raw), '--raw-tracked', str(raw), '--request', str(request)]
            result = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)['status'], 'passed')
            self.assertNotIn(TARGET_TEXT, result.stdout)
            self.assertNotIn(directory, result.stdout)
            self.assertEqual(result.stderr, '')


if __name__ == '__main__':
    unittest.main()
