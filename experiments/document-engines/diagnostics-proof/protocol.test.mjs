import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { compareOutcomes, REFERENCE_CASES, verifyEnforcementTransition } from './protocol.mjs';
import {
  encodeFailureDiagnostic,
  failureIdentity,
  sha256,
} from '../../../services/document-candidates/confined-runtime-proof/protocol.mjs';

const baseline = JSON.parse(
  readFileSync(
    new URL('../acceptance-proof/results/acceptance-proof.json', import.meta.url),
    'utf8',
  ),
);
function records(ids) {
  return baseline.records
    .filter((row) => ids.includes(row.caseId))
    .map((row) => {
      const record = globalThis.structuredClone(row);
      if (row.status === 'prepared') record.independentAuditPassed = true;
      if (row.status === 'failed-closed') {
        const candidate = row.stage === 'mutation';
        const identity = failureIdentity(
          Buffer.from('Owned synthetic diagnostic request'),
          candidate
            ? row.binding.profile.candidateManifestSha256
            : row.binding.profile.readonlyManifestSha256,
          candidate ? 'candidate' : 'project',
          candidate ? row.binding.source.originalSha256 : sha256('Owned final'),
        );
        record.failureDiagnostic = JSON.parse(
          encodeFailureDiagnostic(
            identity,
            candidate ? 'source-structural-bind' : 'fresh-refusal-policy',
          ),
        );
      }
      return record;
    });
}
test('bounded references and complete matrix compare unchanged outcomes without rewriting historical tooling identity', () => {
  for (const ids of [REFERENCE_CASES, baseline.records.map((row) => row.caseId)]) {
    const actual = records(ids);
    const summary = compareOutcomes(baseline, actual, ids);
    assert.equal(summary.selectedCases, ids.length);
    assert.equal(summary.broaderDocxAcceptance, 'blocked');
    assert.equal(summary.wordAcceptance, 'not-run');
    assert.equal(summary.artifactApproved, false);
    assert.equal(summary.historicalOutcomesUnchanged, true);
    if (ids.length === 65)
      assert.deepEqual([summary.prepared, summary.refused, summary.failedClosed], [12, 17, 36]);
  }
});
test('missing, duplicate, changed-source, reclassified or unverified cases cannot satisfy the diagnostic matrix', () => {
  for (const change of [
    (rows) => rows.pop(),
    (rows) => {
      rows[1] = globalThis.structuredClone(rows[0]);
    },
    (rows) => {
      rows[1].binding.source.originalSha256 = 'd'.repeat(64);
    },
    (rows) => {
      rows[1].status = 'refused';
    },
    (rows) => {
      rows[1].cause = 'assumed-fix';
    },
    (rows) => {
      rows[1].failureDiagnostic = undefined;
    },
    (rows) => {
      rows[1].failureDiagnostic.checkpoint = 'raw exception';
    },
    (rows) => {
      rows[1].failureDiagnostic.runtimeManifestSha256 = 'd'.repeat(64);
    },
    (rows) => {
      rows[1].finalCandidateAccepted = true;
    },
    (rows) => {
      rows[0].independentAuditPassed = false;
    },
  ]) {
    const actual = records(REFERENCE_CASES);
    change(actual);
    assert.throws(() => compareOutcomes(baseline, actual, REFERENCE_CASES));
  }
  assert.throws(() =>
    compareOutcomes(baseline, records(REFERENCE_CASES), [...REFERENCE_CASES, REFERENCE_CASES[0]]),
  );
});

test('the reviewed source transition rejects an omitted, extra or silently changed enforcement asset', () => {
  const transition = JSON.parse(
    readFileSync(new URL('./enforcement-transition.json', import.meta.url), 'utf8'),
  );
  const current = baseline.enforcementSources.map((row) => ({
    ...row,
    sha256:
      transition.changes.find((change) => change.path === row.path)?.afterSha256 ?? row.sha256,
  }));
  verifyEnforcementTransition(baseline, current, transition);
  for (const change of [
    (rows) => rows.pop(),
    (rows) =>
      rows.push({ path: 'services/document-candidates/unreviewed.mjs', sha256: 'a'.repeat(64) }),
    (rows) => {
      rows[0].sha256 = 'a'.repeat(64);
    },
    (rows) => {
      rows.at(-1).sha256 = 'b'.repeat(64);
    },
  ]) {
    const actual = globalThis.structuredClone(current);
    change(actual);
    assert.throws(() => verifyEnforcementTransition(baseline, actual, transition));
  }
});
