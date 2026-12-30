import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  ROOT,
  MAX_JSON_BYTES,
  sha,
  canonical,
  loadCorpus,
  prepareAssessment,
  syntheticOutput,
  syntheticEnvelope,
  validateAssessment,
  runSynthetic,
  recordObservation,
  readBoundedJson,
  validateFixture,
  implementationBinding,
  assertPrivateInput,
  syntheticProfile,
} from '../experiments/model-review/harness.mjs';

function fixture() {
  return {
    schemaVersion: 1,
    id: 'unit-unicode',
    title: 'Owned synthetic boundary fixture',
    tags: ['unicode'],
    jurisdiction: 'ireland',
    provenance: {
      kind: 'owned-synthetic',
      license: 'Apache-2.0',
      author: 'Repository contributors',
    },
    sources: [
      {
        id: 'contract',
        normalizedText: '\uFEFF🎾 Cafe\u0301. Unique notice. Repeat. Repeat.\n',
        extractionWarnings: [],
      },
      { id: 'amendment', normalizedText: '', extractionWarnings: ['Synthetic missing page.'] },
    ],
    criteria: [
      { id: 'notice', text: 'Literal notice check.' },
      { id: 'missing', text: 'Literal missing-text check.' },
    ],
    expectations: {
      annotations: 'pending-qualified-review',
      positiveCitations: [
        {
          criterionId: 'notice',
          sourceId: 'contract',
          quote: 'Cafe\u0301.',
          outcome: 'evidenced-issue',
        },
      ],
      unassessedCriterionIds: ['missing'],
      negativeCitationProbes: [
        {
          criterionId: 'notice',
          sourceId: 'contract',
          quote: 'Café.',
          expectedError: 'INVALID_EVIDENCE',
        },
        {
          criterionId: 'notice',
          sourceId: 'contract',
          quote: 'Repeat.',
          expectedError: 'INVALID_EVIDENCE',
        },
      ],
      boundaries: [],
    },
  };
}
const prepare = (value = fixture()) => prepareAssessment(value, sha(canonical(value)));
const bytes = (prepared) =>
  Buffer.from(JSON.stringify(syntheticEnvelope(syntheticOutput(prepared))));
function observation(prepared, implementation) {
  return {
    schemaVersion: 1,
    binding: prepared.binding,
    implementationSha256: implementation.sha256,
    permission: {
      reference: 'operator assertion only',
      approvedFor: 'synthetic-public-fixtures',
      spendLimitMicros: 100,
      currency: 'EUR',
    },
    observed: {
      recordedAt: '2026-10-27T00:00:00.000Z',
      latencyMs: null,
      costMicros: null,
      currency: 'EUR',
    },
    receipt: {
      base64: bytes(prepared).toString('base64'),
      httpStatus: 200,
      providerRequestId: null,
    },
  };
}

test('public corpus inventory has exact digests and every synthetic boundary probe passes production validation', async () => {
  const corpus = await loadCorpus();
  assert.equal(corpus.fixtures.length, 10);
  assert.equal(
    corpus.fixtures.reduce((sum, item) => sum + item.fixture.criteria.length, 0),
    19,
  );
  for (const item of corpus.fixtures) {
    const report = runSynthetic(
      prepareAssessment(item.fixture, item.sha256, undefined, corpus.manifestSha256),
    );
    assert.equal(
      report.passed,
      true,
      JSON.stringify(report.checks.filter((check) => !check.passed)),
    );
    assert.equal(report.usage, null);
    assert.equal(report.costMicros, null);
    assert.equal(report.legalQuality, 'not-evaluated');
    assert.equal(report.binding.corpusManifestSha256, corpus.manifestSha256);
  }
});

test('source identity preserves BOM and code points, and canonical spans use half-open UTF-8 bytes', () => {
  const prepared = prepare();
  const value = validateAssessment(prepared, bytes(prepared));
  assert.equal(value.spans[0].startByte, Buffer.byteLength('\uFEFF🎾 '));
  assert.equal(value.spans[0].endByte, Buffer.byteLength('\uFEFF🎾 Cafe\u0301.'));
  assert.equal(value.spans[0].quote, 'Cafe\u0301.');
  assert.equal(prepared.binding.sources[0].utf8Sha256, sha(fixture().sources[0].normalizedText));
  assert.equal(
    prepared.binding.sources[0].codePoints,
    Array.from(fixture().sources[0].normalizedText).length,
  );
  assert.equal(value.result.usage, null);
  assert.equal(value.result.warnings[1].warnings[0], 'Synthetic missing page.');
  assert.equal(value.result.assessments[1].outcome, 'unassessed');
  const changed = fixture();
  changed.sources[0].normalizedText = changed.sources[0].normalizedText.normalize('NFC');
  const normalized = prepare(changed);
  assert.notEqual(
    normalized.binding.sources[0].codePointSequenceSha256,
    prepared.binding.sources[0].codePointSequenceSha256,
  );
  assert.notEqual(normalized.plan.requestSha256, prepared.plan.requestSha256);
  assert.equal(runSynthetic(prepared).passed, true);
});

test('known zero receipt usage differs from unknown usage and never establishes zero cost', () => {
  const prepared = prepare();
  const receipt = Buffer.from(
    JSON.stringify(
      syntheticEnvelope(syntheticOutput(prepared), {
        usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      }),
    ),
  );
  assert.deepEqual(validateAssessment(prepared, receipt).result.usage, {
    inputTokens: 0,
    outputTokens: 0,
  });
  const implementation = { sha256: 'a'.repeat(64) };
  const imported = observation(prepared, implementation);
  imported.receipt.base64 = receipt.toString('base64');
  const report = recordObservation(prepared, imported, implementation);
  assert.equal(report.observed.costMicros, null);
  assert.deepEqual(report.usage, { inputTokens: 0, outputTokens: 0 });
});

test('import binds complete request, fixture and implementation while omitting private payloads', () => {
  const prepared = prepare();
  const implementation = { sha256: 'a'.repeat(64) };
  const input = observation(prepared, implementation);
  const report = recordObservation(prepared, input, implementation);
  assert.equal(report.validation, 'valid');
  assert.equal(report.realAccount, 'not-verified');
  assert.equal(report.permissionAttestation, 'operator-supplied-unverified-not-authorization');
  assert.equal(report.attestedSpendLimitMicros, 100);
  assert.equal(report.attestedCurrency, 'EUR');
  assert.equal(report.observed.latencyMs, null);
  assert.equal(report.returnedModel, 'synthetic-no-model-executed');
  assert.equal(report.returnedModelSha256, sha('synthetic-no-model-executed'));
  const encoded = JSON.stringify(report);
  assert.equal(encoded.includes(input.permission.reference), false);
  assert.equal(encoded.includes(input.receipt.base64), false);
  assert.equal(encoded.includes('Fabricated deterministic'), false);
  assert.equal(encoded.includes('Cafe'), false);
  for (const mutate of [
    (value) => {
      value.binding.fixtureSha256 = 'b'.repeat(64);
    },
    (value) => {
      value.binding.requestSha256 = 'b'.repeat(64);
    },
    (value) => {
      value.binding.sources[0].utf8Bytes++;
    },
    (value) => {
      value.implementationSha256 = 'b'.repeat(64);
    },
    (value) => {
      value.extra = true;
    },
    (value) => {
      value.permission.extra = true;
    },
    (value) => {
      value.observed.costMicros = -1;
    },
    (value) => {
      value.observed.recordedAt = '2026-02-31T00:00:00.000Z';
    },
    (value) => {
      value.observed.currency = 'GBP';
    },
    (value) => {
      value.receipt.base64 += '\n';
    },
    (value) => {
      value.receipt.providerRequestId = 'bad\ntrace';
    },
  ]) {
    const changed = JSON.parse(JSON.stringify(input));
    mutate(changed);
    assert.throws(
      () => recordObservation(prepared, changed, implementation),
      /ACCEPTANCE_INPUT_INVALID/,
    );
  }
  const changedFixture = fixture();
  changedFixture.sources[0].normalizedText += 'Changed bytes.';
  assert.throws(
    () => recordObservation(prepare(changedFixture), input, implementation),
    /ACCEPTANCE_INPUT_INVALID/,
  );
});

test('import hashes unsafe returned model IDs, classifies known failures and fails on internal exceptions', () => {
  const prepared = prepare();
  const implementation = { sha256: 'a'.repeat(64) };
  const input = observation(prepared, implementation);
  const unsafeModel = 'https://private-account.example.invalid/opaque';
  input.receipt.base64 = Buffer.from(
    JSON.stringify(syntheticEnvelope(syntheticOutput(prepared), { model: unsafeModel })),
  ).toString('base64');
  const valid = recordObservation(prepared, input, implementation);
  assert.equal(valid.returnedModel, null);
  assert.equal(valid.returnedModelSha256, sha(unsafeModel));
  assert.equal(JSON.stringify(valid).includes(unsafeModel), false);
  input.receipt.base64 = Buffer.from(
    JSON.stringify(syntheticEnvelope(syntheticOutput(prepared), { status: 'incomplete' })),
  ).toString('base64');
  const incomplete = recordObservation(prepared, input, implementation);
  assert.equal(incomplete.validation, 'RESPONSE_INCOMPLETE');
  assert.equal(incomplete.usage, null);
  assert.equal(incomplete.usageProvenance, 'unknown-after-validation-failure');
  input.receipt.base64 = bytes(prepared).toString('base64');
  Object.defineProperty(prepared, 'sources', {
    get: () => {
      throw new Error('Unexpected private failure');
    },
  });
  assert.throws(
    () => recordObservation(prepared, input, implementation),
    /Unexpected private failure/,
  );
});

test('fixture provenance, unknown fields and malformed Unicode reject instead of becoming acceptance claims', () => {
  for (const mutate of [
    (value) => {
      value.provenance.kind = 'private-client';
    },
    (value) => {
      value.extra = true;
    },
    (value) => {
      value.sources[0].normalizedText = '\ud800';
    },
    (value) => {
      value.expectations.annotations = 'qualified-reviewed';
    },
    (value) => {
      value.expectations.positiveCitations[0].outcome = 'unassessed';
    },
    (value) => {
      value.expectations.unassessedCriterionIds = ['notice', 'missing'];
    },
  ]) {
    const value = fixture();
    mutate(value);
    assert.throws(() => validateFixture(value), /ACCEPTANCE_INPUT_INVALID/);
  }
});

test('bounded reader refuses oversized, malformed UTF-8, nested, symlink and repository-private inputs', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-acceptance-input-'));
  try {
    const file = join(directory, 'input.json');
    await writeFile(file, '{}');
    assert.deepEqual((await readBoundedJson(file)).value, {});
    const link = join(directory, 'link.json');
    await symlink(file, link);
    await assert.rejects(readBoundedJson(link), /ACCEPTANCE_INPUT_INVALID/);
    await writeFile(file, Buffer.alloc(MAX_JSON_BYTES + 1, 32));
    await assert.rejects(readBoundedJson(file), /ACCEPTANCE_INPUT_INVALID/);
    await writeFile(file, Buffer.from([0x22, 0xff, 0x22]));
    await assert.rejects(readBoundedJson(file), /ACCEPTANCE_INPUT_INVALID/);
    await writeFile(file, '['.repeat(26) + '0' + ']'.repeat(26));
    await assert.rejects(readBoundedJson(file), /ACCEPTANCE_INPUT_INVALID/);
    assert.throws(() => assertPrivateInput(join(ROOT, 'receipt.json')), /ACCEPTANCE_INPUT_INVALID/);
    assert.doesNotThrow(() => assertPrivateInput(join(ROOT, '.artifacts', 'receipt.json')));
    assert.doesNotThrow(() => assertPrivateInput(file));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('CLI writes fresh 0600 reports, refuses overwrite and traversal, and emits safe failures', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-acceptance-cli-'));
  try {
    const output = join(directory, 'report.json');
    const run = (...args) =>
      spawnSync(process.execPath, ['experiments/model-review/run.mjs', ...args], {
        cwd: ROOT,
        encoding: 'utf8',
      });
    const first = run('run', '--out', output);
    assert.equal(first.status, 0, first.stderr);
    const report = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(report.passed, true);
    assert.equal((await stat(output)).mode & 0o777, 0o600);
    assert.equal(run('run', '--out', output).status, 1);
    assert.equal(
      run('prepare', '--fixture', '../escape', '--out', join(directory, 'other.json')).status,
      1,
    );
    assert.equal(
      run('record', '--fixture', '01-ew-notice-baseline', '--out', join(directory, 'record.json'))
        .status,
      1,
    );
    assert.equal(first.stdout.includes('normalizedText'), false);
    const descriptor = join(directory, 'profile.json');
    const { configurationSha256, ...profile } = syntheticProfile();
    void configurationSha256;
    await writeFile(descriptor, JSON.stringify({ schemaVersion: 1, profiles: [profile] }), {
      mode: 0o600,
    });
    const preparedPath = join(directory, 'prepared.json');
    assert.equal(
      run(
        'prepare',
        '--fixture',
        '01-ew-notice-baseline',
        '--profile',
        descriptor,
        '--out',
        preparedPath,
      ).status,
      0,
    );
    const preparedReport = JSON.parse(await readFile(preparedPath, 'utf8'));
    const corpus = await loadCorpus('01-ew-notice-baseline');
    const item = corpus.fixtures[0];
    const prepared = prepareAssessment(
      item.fixture,
      item.sha256,
      syntheticProfile(),
      corpus.manifestSha256,
    );
    const imported = observation(prepared, preparedReport.implementation);
    const observationPath = join(directory, 'observation.json');
    await writeFile(observationPath, JSON.stringify(imported), { mode: 0o600 });
    const recordedPath = join(directory, 'recorded.json');
    const recorded = run(
      'record',
      '--fixture',
      '01-ew-notice-baseline',
      '--profile',
      descriptor,
      '--observation',
      observationPath,
      '--out',
      recordedPath,
    );
    assert.equal(recorded.status, 0, recorded.stderr);
    const recordedReport = JSON.parse(await readFile(recordedPath, 'utf8'));
    assert.equal(recordedReport.validation, 'valid');
    assert.equal(recordedReport.realAccount, 'not-verified');
    assert.equal(recordedReport.receiptSha256, sha(bytes(prepared)));
    const binding = await implementationBinding();
    assert.ok(binding.files.some((file) => file.path.endsWith('/assessment.ts')));
    assert.ok(binding.files.some((file) => file.path.endsWith('/assessment.js')));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
