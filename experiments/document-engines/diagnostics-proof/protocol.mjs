import assert from 'node:assert/strict';
import { canonicalSha } from '../acceptance-proof/protocol.mjs';
import { validateFailureDiagnostic } from '../../../services/document-candidates/confined-runtime-proof/protocol.mjs';

export const REFERENCE_CASES = Object.freeze([
  '01-plain-notice',
  '02-styles-notice',
  '07-table-notice',
  '10-decimal-numbering-notice',
  '29-section-break-notice',
  '14-footnotes-notice',
  '22-simple-field-notice',
  '45-tracking-absent-notice',
  '38-combined-notice',
  '07-table-table-cell',
  '48-protected-on-notice',
]);

const DIAGNOSTIC_SOURCES = Object.freeze([
  'services/document-candidates/confined-candidate-proof/worker.mjs',
  'services/document-candidates/confined-runtime-proof/linux.mjs',
  'services/document-candidates/confined-runtime-proof/policy.py',
  'services/document-candidates/confined-runtime-proof/protocol.mjs',
  'services/document-candidates/confined-runtime-proof/supervisor.py',
  'services/document-candidates/confined-runtime-proof/worker.mjs',
  'services/document-candidates/saved-candidate-proof/engine.mjs',
]);

/** The reviewed seven-file transition supplements the complete current enforcement inventory. */
export function verifyEnforcementTransition(baseline, current, transition) {
  assert.deepEqual(Object.keys(transition).sort(), [
    'baselineReportSha256',
    'basisCommit',
    'changes',
    'schemaVersion',
  ]);
  assert.equal(transition.schemaVersion, 1);
  assert.equal(transition.basisCommit, '703bceaf12c10305cd859faedbad2134df88f376');
  assert.deepEqual(
    current.map((row) => row.path),
    baseline.enforcementSources.map((row) => row.path),
  );
  assert.deepEqual(
    transition.changes.map((row) => row.path),
    DIAGNOSTIC_SOURCES,
  );
  for (const actual of current) {
    const old = baseline.enforcementSources.find((row) => row.path === actual.path);
    const change = transition.changes.find((row) => row.path === actual.path);
    if (change) {
      assert.deepEqual(Object.keys(change).sort(), ['afterSha256', 'beforeSha256', 'path']);
      assert.equal(change.beforeSha256, old.sha256);
      assert.equal(
        actual.sha256,
        change.afterSha256,
        'Diagnostic source changed without a reviewed transition',
      );
      assert.notEqual(change.afterSha256, change.beforeSha256);
    } else assert.equal(actual.sha256, old.sha256, 'Non-diagnostic enforcement changed');
  }
}

/** New diagnostic tooling is bound separately; no historical provenance hash is waived or rewritten. */
export function compareOutcomes(baseline, records, selectedIds) {
  assert.equal(baseline.schemaVersion, 1);
  assert.equal(baseline.experiment, 'owned-docx-acceptance-v1');
  assert.equal(baseline.records.length, 65);
  assert.equal(new Set(selectedIds).size, selectedIds.length);
  assert.equal(records.length, selectedIds.length);
  assert.equal(new Set(records.map((row) => row.caseId)).size, records.length);
  const expected = baseline.records.filter((row) => selectedIds.includes(row.caseId));
  assert.equal(expected.length, selectedIds.length);
  for (const actual of records) {
    const old = expected.find((row) => row.caseId === actual.caseId);
    assert.ok(old, 'Unexpected diagnostic case');
    for (const key of ['fixtureId', 'features', 'expectation', 'status'])
      assert.deepEqual(actual[key], old[key], `Historical case changed: ${key}`);
    for (const key of ['caseSha256', 'corpusSha256', 'source'])
      assert.deepEqual(actual.binding[key], old.binding[key], `Historical source changed: ${key}`);
    for (const key of ['stage', 'reason', 'cause'])
      assert.equal(actual[key] ?? null, old[key] ?? null, `Historical outcome changed: ${key}`);
    if (actual.status === 'failed-closed') {
      assert.equal(actual.finalCandidateAccepted, false);
      const diagnostic = actual.failureDiagnostic;
      assert.ok(diagnostic, 'A failed reference needs a verified checkpoint');
      validateFailureDiagnostic(diagnostic, {
        ...diagnostic,
        program: actual.stage === 'mutation' ? 'candidate' : 'project',
        runtimeManifestSha256:
          actual.stage === 'mutation'
            ? actual.binding.profile.candidateManifestSha256
            : actual.binding.profile.readonlyManifestSha256,
      });
      if (actual.stage === 'mutation')
        assert.equal(diagnostic.inputSha256, actual.binding.source.originalSha256);
    } else assert.equal(actual.failureDiagnostic, undefined);
    if (actual.status === 'prepared') assert.equal(actual.independentAuditPassed, true);
  }
  return {
    selectedCases: records.length,
    prepared: records.filter((row) => row.status === 'prepared').length,
    refused: records.filter((row) => row.status === 'refused').length,
    failedClosed: records.filter((row) => row.status === 'failed-closed').length,
    historicalOutcomesUnchanged: true,
    // Source equality is tested above; complete new tooling identities are retained separately.
    observedOutcomesSha256: canonicalSha(
      records
        .map((row) => ({
          caseId: row.caseId,
          status: row.status,
          stage: row.stage ?? null,
          reason: row.reason ?? null,
        }))
        .sort((a, b) => a.caseId.localeCompare(b.caseId, 'en')),
    ),
    broaderDocxAcceptance: 'blocked',
    wordAcceptance: 'not-run',
    artifactApproved: false,
  };
}
