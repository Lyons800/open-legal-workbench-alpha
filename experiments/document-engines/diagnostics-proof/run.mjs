// Explicit owned offline measurement. No baseline writes, public candidate or Word acceptance.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  stageCandidateRuntime,
  prepareUnapprovedCandidate,
} from '../../../services/document-candidates/index.mjs';
import { ConfinedRuntimeError } from '../../../services/document-candidates/confined-runtime-proof/linux.mjs';
import { prepareCorpus } from '../acceptance-proof/corpus/corpus.mjs';
import {
  bindCase,
  measureFailure,
  verifyPrepared,
  assertExpected,
  canonicalSha,
  sha256,
} from '../acceptance-proof/protocol.mjs';
import { compareOutcomes, REFERENCE_CASES, verifyEnforcementTransition } from './protocol.mjs';

const args = process.argv.slice(2).filter((value) => value !== '--');
assert.ok(
  args.length === 0 || (args.length === 1 && args[0] === '--all'),
  'Only --all is supported',
);
const root = fileURLToPath(new URL('../../../', import.meta.url));
const output = join(root, '.artifacts/docx-diagnostics-proof');
await mkdir(output, { recursive: true, mode: 0o700 });
const directory = await mkdtemp(join(output, 'run-'));
const writeJson = (path, value) =>
  writeFile(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
const baselinePath = 'experiments/document-engines/acceptance-proof/results/acceptance-proof.json';
const baselineBytes = await readFile(join(root, baselinePath));
const baseline = JSON.parse(baselineBytes);
const transitionPath = 'experiments/document-engines/diagnostics-proof/enforcement-transition.json';
const transition = JSON.parse(await readFile(join(root, transitionPath), 'utf8'));
assert.equal(sha256(baselineBytes), transition.baselineReportSha256);
async function sources(path, relative) {
  const result = [];
  for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  )) {
    const name = `${relative}/${entry.name}`;
    if (entry.isDirectory()) result.push(...(await sources(join(path, entry.name), name)));
    else if (/\.(mjs|mts|py|c)$/.test(entry.name)) result.push(name);
  }
  return result;
}
const paths = [
  ...(await sources(join(root, 'services/document-candidates'), 'services/document-candidates')),
  'services/documents/extract.py',
  'services/documents/inspect_binding.py',
].sort();
const harnessPaths = [
  'diagnostics-proof/run.mjs',
  'diagnostics-proof/protocol.mjs',
  'diagnostics-proof/enforcement-transition.json',
  'acceptance-proof/protocol.mjs',
  'acceptance-proof/audit.py',
  'acceptance-proof/corpus/corpus.mjs',
  'acceptance-proof/corpus/generate.py',
  'acceptance-proof/corpus/manifest.json',
].map((name) => `experiments/document-engines/${name}`);
const inventory = (files) =>
  Promise.all(
    files.map(async (path) => ({ path, sha256: sha256(await readFile(join(root, path))) })),
  );
const enforcementSources = await inventory(paths);
verifyEnforcementTransition(baseline, enforcementSources, transition);
assert.deepEqual(
  await inventory(baseline.harnessSources.map((row) => row.path)),
  baseline.harnessSources,
  'Historical acceptance tooling changed',
);
const harnessSources = await inventory(harnessPaths);
const historical = await inventory(baseline.historicalReports.map((row) => row.path));
assert.deepEqual(historical, baseline.historicalReports);
const { manifest, files } = await prepareCorpus(join(directory, 'corpus'));
const staged = await stageCandidateRuntime(join(directory, 'runtime'));
const profile = { ...staged, configurationSha256: sha256(JSON.stringify(staged)) };
const runtime = JSON.parse(
  await readFile(join(profile.candidateBundleDirectory, 'manifest.json'), 'utf8'),
);
const readonly = JSON.parse(
  await readFile(join(profile.readonlyBundleDirectory, 'manifest.json'), 'utf8'),
);
assert.deepEqual(runtime.engineIdentity, readonly.engineIdentity);
for (const key of [
  'sourceCommit',
  'sourceArchiveSha256',
  'patchSha256',
  'profile',
  'sdkVersion',
  'workloadSet',
  'artifactCount',
])
  assert.equal(runtime.engineIdentity[key], baseline.engine[key]);
assert.equal(
  profile.validatorSourceSha256,
  baseline.profile.validatorSourceSha256,
  'Independent Python validator changed',
);
const context = {
  corpusSha256: canonicalSha(manifest),
  engine: runtime.engineIdentity,
  enforcementSourceSha256: canonicalSha(enforcementSources),
  harnessSourceSha256: canonicalSha(harnessSources),
};
assert.equal(context.corpusSha256, baseline.corpusSha256);
const selectedIds = args[0] === '--all' ? manifest.cases.map((row) => row.id) : REFERENCE_CASES;
const records = [];
for (const example of manifest.cases.filter((row) => selectedIds.includes(row.id))) {
  const fixture = manifest.fixtures.find((row) => row.id === example.fixtureId);
  assert.ok(fixture);
  const material = files.get(fixture.id);
  assert.ok(material);
  const { input, binding } = bindCase({
    example,
    fixture,
    originalBytes: material.bytes,
    extraction: material.extraction,
    profile,
    context,
  });
  const caseDirectory = join(directory, 'cases', example.id);
  await mkdir(caseDirectory, { recursive: true, mode: 0o700 });
  const common = {
    caseId: example.id,
    fixtureId: fixture.id,
    features: fixture.features,
    expectation: example.candidateExpectation,
    binding,
  };
  let produced;
  try {
    produced = await prepareUnapprovedCandidate(input, profile);
  } catch (error) {
    const failure = measureFailure(error, profile);
    assertExpected(example, failure.status, failure);
    const record = { ...common, ...failure };
    if (failure.status === 'failed-closed') {
      assert.ok(error instanceof ConfinedRuntimeError);
      assert.ok(
        error.failureDiagnostic && Object.isFrozen(error.failureDiagnostic),
        'Missing host-verified diagnostic',
      );
      record.failureDiagnostic = error.failureDiagnostic;
    }
    records.push(record);
    await writeJson(join(caseDirectory, 'record.json'), record);
    console.log(
      JSON.stringify({
        caseId: example.id,
        status: record.status,
        checkpoint: record.failureDiagnostic?.checkpoint ?? null,
      }),
    );
    continue;
  }
  const verified = verifyPrepared(input, produced, profile);
  assertExpected(example, 'prepared');
  const raw = join(caseDirectory, 'raw.docx'),
    final = join(caseDirectory, 'final.docx');
  await writeFile(raw, produced.rawBytes, { mode: 0o600 });
  await writeFile(final, produced.finalBytes, { mode: 0o600 });
  const auditBinding = join(caseDirectory, 'audit-binding.json');
  await writeJson(auditBinding, {
    ...binding,
    ...verified,
    replacement: input.replacement,
    selectedText: input.selectedText,
  });
  const audit = JSON.parse(
    execFileSync(
      '/usr/bin/python3',
      [
        '-I',
        '-B',
        join(root, 'experiments/document-engines/acceptance-proof/audit.py'),
        join(directory, 'corpus', fixture.file),
        final,
        auditBinding,
      ],
      {
        encoding: 'utf8',
        env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
        timeout: 10000,
        maxBuffer: 1048576,
      },
    ),
  );
  assert.equal(audit.status, 'passed');
  assert.equal(audit.finalSha256, verified.finalSha256);
  assert.equal(audit.operationSha256, binding.operationSha256);
  assert.equal(audit.expectedTextSha256, binding.source.expectedTextSha256);
  assert.equal(audit.observedTextSha256, binding.source.expectedTextSha256);
  assert.equal(audit.wordCompatibilityVerified, false);
  assert.equal(audit.artifactApproved, false);
  await writeJson(join(caseDirectory, 'audit.json'), audit);
  await writeJson(join(caseDirectory, 'receipt.json'), produced.receipt);
  const record = {
    ...common,
    status: 'prepared',
    ...verified,
    independentAuditPassed: true,
    auditSha256: canonicalSha(audit),
  };
  records.push(record);
  await writeJson(join(caseDirectory, 'record.json'), record);
  console.log(JSON.stringify({ caseId: example.id, status: record.status, checkpoint: null }));
}
assert.deepEqual(
  await readFile(join(root, baselinePath)),
  baselineBytes,
  'Historical baseline was modified',
);
assert.deepEqual(
  await inventory(paths),
  enforcementSources,
  'Enforcement changed during measurement',
);
assert.deepEqual(
  await inventory(harnessPaths),
  harnessSources,
  'Harness changed during measurement',
);
assert.deepEqual(await inventory(baseline.historicalReports.map((row) => row.path)), historical);
const summary = compareOutcomes(baseline, records, selectedIds);
const report = {
  schemaVersion: 1,
  experiment: 'owned-docx-diagnostics-v1',
  scope: args[0] === '--all' ? 'all-65' : 'reference-11',
  baselineReportSha256: sha256(baselineBytes),
  corpusSha256: context.corpusSha256,
  engine: runtime.engineIdentity,
  profile: Object.fromEntries(
    [
      'id',
      'configurationSha256',
      'candidateManifestSha256',
      'readonlyManifestSha256',
      'validatorSourceSha256',
    ].map((key) => [key, profile[key]]),
  ),
  enforcementSources,
  harnessSources,
  enforcementSourceSha256: context.enforcementSourceSha256,
  harnessSourceSha256: context.harnessSourceSha256,
  historicalReports: historical,
  enforcementTransitionSha256: canonicalSha(transition),
  summary,
  records,
};
const reportPath = join(directory, 'report.json');
await writeJson(reportPath, report);
await writeJson(join(output, 'latest.json'), {
  schemaVersion: 1,
  directory,
  reportSha256: sha256(await readFile(reportPath)),
});
console.log(JSON.stringify(summary));
