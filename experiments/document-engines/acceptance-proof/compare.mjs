// Separate post-run regression consumer. It never changes the measured baseline or grants Word acceptance.
import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalSha, sha256 } from './protocol.mjs';

function engineProvenance(engine) {
  return Object.fromEntries(
    [
      'sourceCommit',
      'sourceArchiveSha256',
      'patchSha256',
      'profile',
      'sdkVersion',
      'workloadSet',
      'artifactCount',
    ].map((key) => [key, engine[key]]),
  );
}

function fingerprints(report) {
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.experiment, 'owned-docx-acceptance-v1');
  assert.equal(report.harnessStatus, 'passed');
  assert.equal(report.wordAcceptance, 'not-run');
  assert.equal(report.artifactApproved, false);
  assert.equal(report.productCandidateCommitted, false);
  assert.equal(report.historicalReportsModified, false);
  assert.equal(canonicalSha(report.enforcementSources), report.enforcementSourceSha256);
  assert.equal(canonicalSha(report.harnessSources), report.harnessSourceSha256);
  assert.equal(report.records.length, 65);
  assert.equal(new Set(report.records.map((row) => row.caseId)).size, 65);
  for (const row of report.records) {
    assert.ok(['prepared', 'refused', 'failed-closed'].includes(row.status));
    assert.equal(row.binding.caseId, row.caseId);
    assert.equal(row.binding.corpusSha256, report.corpusSha256);
    assert.equal(row.binding.source.fixtureId, row.fixtureId);
    assert.deepEqual(row.binding.profile.engine, report.engine);
    for (const key of [
      'configurationSha256',
      'candidateManifestSha256',
      'readonlyManifestSha256',
      'validatorSourceSha256',
    ])
      assert.equal(row.binding.profile[key], report.profile[key]);
  }
  const count = (status) => report.records.filter((row) => row.status === status).length;
  assert.equal(report.counts.prepared, count('prepared'));
  assert.equal(report.counts.refused, count('refused'));
  assert.equal(report.counts.failedClosed, count('failed-closed'));
  assert.equal(report.counts.cases, report.records.length);
  assert.equal(report.counts.fixtures, new Set(report.records.map((row) => row.fixtureId)).size);
  assert.equal(report.counts.independentlyAudited, count('prepared'));
  assert.equal(report.counts.freshConfinedReopens, count('prepared'));
  return report.records
    .map((row) => ({
      caseId: row.caseId,
      fixtureId: row.fixtureId,
      features: row.features,
      expectation: row.expectation,
      caseSha256: row.binding.caseSha256,
      source: row.binding.source,
      status: row.status,
      reason: row.reason ?? null,
      stage: row.stage ?? null,
      cause: row.cause ?? null,
      rawValidation:
        row.status === 'prepared'
          ? { status: row.rawValidation.status, reason: row.rawValidation.reason ?? null }
          : null,
      exactAttributeValidation:
        row.status === 'prepared'
          ? {
              status: row.exactAttributeValidation.status,
              reason: row.exactAttributeValidation.reason ?? null,
            }
          : null,
      finalValidation:
        row.status === 'prepared'
          ? {
              status: row.finalValidation.status,
              validator: row.finalValidation.validator,
              intraTargetFormattingVerified: row.finalValidation.intraTargetFormattingVerified,
              wordCompatibilityVerified: row.finalValidation.wordCompatibilityVerified,
            }
          : null,
      rebound:
        row.status === 'prepared'
          ? {
              resolvedBindings: row.rebound.resolvedBindings,
              sourceOutOfProfileCount: row.rebound.sourceOutOfProfileCount,
            }
          : null,
    }))
    .sort((left, right) => left.caseId.localeCompare(right.caseId, 'en'));
}

/** Compare source and outcome invariants, rather than host/build-instance byte identities. */
export function assertMatrix(retained, actual) {
  const expected = fingerprints(retained),
    observed = fingerprints(actual);
  assert.equal(actual.corpusSha256, retained.corpusSha256, 'Acceptance corpus identity changed');
  assert.equal(
    actual.enforcementSourceSha256,
    retained.enforcementSourceSha256,
    'Enforcement source changed',
  );
  assert.equal(
    actual.harnessSourceSha256,
    retained.harnessSourceSha256,
    'Measured harness source changed',
  );
  assert.equal(
    actual.profile.validatorSourceSha256,
    retained.profile.validatorSourceSha256,
    'Independent validator source changed',
  );
  assert.deepEqual(
    engineProvenance(actual.engine),
    engineProvenance(retained.engine),
    'Pinned engine provenance changed',
  );
  assert.deepEqual(
    actual.historicalReports,
    retained.historicalReports,
    'Historical evidence changed',
  );
  assert.deepEqual(actual.counts, retained.counts, 'Measured outcome counts changed');
  assert.equal(actual.broaderDocxAcceptance, retained.broaderDocxAcceptance);
  assert.deepEqual(observed, expected, 'Measured case outcome or exact source binding changed');
  return {
    matrixStatus: 'passed',
    cases: observed.length,
    broaderDocxAcceptance: actual.broaderDocxAcceptance,
    wordAcceptance: 'not-run',
    artifactApproved: false,
  };
}

async function main() {
  assert.equal(
    process.argv.slice(2).filter((value) => value !== '--').length,
    0,
    'No arguments are supported',
  );
  const output = fileURLToPath(
    new URL('../../../.artifacts/docx-acceptance-proof/', import.meta.url),
  );
  const latest = JSON.parse(await readFile(resolve(output, 'latest.json'), 'utf8'));
  assert.equal(latest.schemaVersion, 1);
  const directory = resolve(latest.directory);
  assert.ok(directory.startsWith(resolve(output) + sep));
  assert.equal(await realpath(directory), directory);
  const bytes = await readFile(resolve(directory, 'report.json'));
  assert.ok(bytes.length <= 2097152);
  assert.equal(sha256(bytes), latest.reportSha256, 'Actual report bytes changed');
  const actual = JSON.parse(bytes.toString('utf8'));
  const retained = JSON.parse(
    await readFile(new URL('./results/acceptance-proof.json', import.meta.url), 'utf8'),
  );
  console.log(JSON.stringify(assertMatrix(retained, actual)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
