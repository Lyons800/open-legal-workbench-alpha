"""Malicious child diagnostics cannot bypass the independent host controller."""
import base64
import copy
import importlib.util
import json
from pathlib import Path
import unittest

SOURCE = Path(__file__).resolve().parents[3] / 'services/document-candidates/confined-runtime-proof/supervisor.py'
spec = importlib.util.spec_from_file_location('diagnostic_supervisor', SOURCE)
supervisor = importlib.util.module_from_spec(spec)
spec.loader.exec_module(supervisor)


class DiagnosticTests(unittest.TestCase):
    def fixture(self, program='candidate'):
        binary = b'Owned synthetic opaque original'
        request = {'runtimeManifestSha256': 'a' * 64, 'inputSha256': supervisor.sha256(binary),
                   'contentBase64': base64.b64encode(binary).decode()}
        wire = (json.dumps(request, separators=(',', ':')) + '\n').encode()
        checkpoint = 'source-structural-bind' if program == 'candidate' else 'fresh-refusal-policy'
        diagnostic = {'schemaVersion': 1, 'kind': 'docx-runtime-failure-v1',
                      'profileId': supervisor.policy.PROFILE_ID, 'program': program,
                      'runtimeManifestSha256': request['runtimeManifestSha256'],
                      'requestSha256': supervisor.sha256(wire), 'inputSha256': request['inputSha256'],
                      'checkpoint': checkpoint, 'invariant': supervisor.policy.FAILURE_CHECKPOINTS[program][checkpoint]}
        observed = {'started': True, 'empty': True, 'reaped': True, 'exitCode': 1, 'signal': None,
                    'timedOut': False, 'outputLimit': False, 'candidateStarted': program == 'candidate',
                    'probeStarted': False, 'memoryEvents': {'oom': 0, 'oom_kill': 0}, 'pidsEvents': {'max': 0}}
        error = (supervisor.policy.CANDIDATE_MARKER if program == 'candidate' else b'') + b'{"error":"DOCX_RUNTIME_UNAVAILABLE"}\n'
        return diagnostic, observed, wire, error

    def invoke(self, diagnostic, observed, wire, error, program='candidate', uninterrupted=True):
        output = (json.dumps(diagnostic, separators=(',', ':')) + '\n').encode()
        return supervisor.failure_diagnostic(output, error, {'manifestSha256': 'a' * 64}, program, wire, observed, uninterrupted)

    def test_exact_clean_failure_is_bounded_and_does_not_expose_content(self):
        for program in ('candidate', 'project'):
            diagnostic, observed, wire, error = self.fixture(program)
            self.assertEqual(self.invoke(diagnostic, observed, wire, error, program), diagnostic)
            self.assertNotIn('Owned synthetic', json.dumps(diagnostic))

    def test_untrusted_fields_codes_messages_and_identities_are_rejected(self):
        diagnostic, observed, wire, error = self.fixture()
        for changes in ({'schemaVersion': True}, {'schemaVersion': 1.0}, {'kind': 'completed'},
                        {'runtimeManifestSha256': 'b' * 64}, {'requestSha256': 'c' * 64},
                        {'inputSha256': 'd' * 64}, {'program': 'project'}, {'checkpoint': 'unknown'},
                        {'invariant': 'raw error text'}, {'text': 'Owned synthetic secret'},
                        {'stack': '/private/path'}, {'success': True}):
            with self.subTest(changes=changes):
                self.assertIsNone(self.invoke({**diagnostic, **changes}, observed, wire, error))
        for changes in ({'inputSha256': 'd' * 64}, {'contentBase64': base64.b64encode(b'Changed').decode()}):
            changed = (json.dumps({**json.loads(wire), **changes}, separators=(',', ':')) + '\n').encode()
            rebound = {**diagnostic, 'requestSha256': supervisor.sha256(changed)}
            self.assertIsNone(self.invoke(rebound, observed, changed, error))

    def test_lifecycle_resource_cancellation_and_raw_stderr_refuse_metadata(self):
        diagnostic, observed, wire, error = self.fixture()
        for changes in ({'started': False}, {'empty': False}, {'reaped': False}, {'exitCode': 0},
                        {'signal': 9}, {'timedOut': True}, {'outputLimit': True}, {'probeStarted': True},
                        {'candidateStarted': False}, {'memoryEvents': {'oom': 1}}, {'pidsEvents': {'max': 1}},
                        {'memoryEvents': {}}, {'pidsEvents': {}}):
            with self.subTest(changes=changes):
                self.assertIsNone(self.invoke(diagnostic, {**observed, **changes}, wire, error))
        self.assertIsNone(self.invoke(diagnostic, observed, wire, error, uninterrupted=False))
        for raw in (b'', error + b'Private stack', b'Private stderr'):
            self.assertIsNone(self.invoke(diagnostic, observed, wire, raw))

    def test_oversize_truncated_duplicate_and_multiple_frames_are_not_diagnostics(self):
        diagnostic, observed, wire, error = self.fixture()
        output = (json.dumps(diagnostic, separators=(',', ':')) + '\n').encode()
        for changed in (output + output, output[:-1], b'X' * 1025, b'\xef\xbb\xbf' + output,
                        output.replace(b'"schemaVersion":1', b'"schemaVersion":1,"schemaVersion":1')):
            self.assertIsNone(supervisor.failure_diagnostic(changed, error, {'manifestSha256': 'a' * 64}, 'candidate', wire, observed, True))


if __name__ == '__main__':
    unittest.main()
