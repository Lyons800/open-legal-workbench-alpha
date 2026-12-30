// Serial opt-in acceptance through the actual public confined candidate adapter.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { release } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  prepareUnapprovedCandidate,
  stageCandidateRuntime,
} from '../../../services/document-candidates/index.mjs';
import { prepareCorpus } from './corpus/corpus.mjs';
import {
  assertExpected,
  bindCase,
  canonicalJson,
  canonicalSha,
  measureFailure,
  sha256,
  verifyPrepared,
} from './protocol.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const args = process.argv.slice(2).filter((value) => value !== '--');
assert.ok(
  args.length <= 1 && args.every((value) => value === '--record'),
  'Only --record is supported',
);
const output = join(root, '.artifacts/docx-acceptance-proof');
await mkdir(output, { recursive: true, mode: 0o700 });
const directory = await mkdtemp(join(output, 'run-'));
const environment = { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
const writeJson = async (path, value) =>
  writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });

async function sourcePaths(directory, prefix) {
  const paths = [];
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name, 'en'),
  )) {
    if (entry.isDirectory())
      paths.push(...(await sourcePaths(join(directory, entry.name), `${prefix}/${entry.name}`)));
    else if (entry.isFile() && /\.(mjs|mts|py|c)$/.test(entry.name))
      paths.push(`${prefix}/${entry.name}`);
  }
  return paths;
}
const enforcementPaths = [
  ...(await sourcePaths(
    join(root, 'services/document-candidates'),
    'services/document-candidates',
  )),
  'services/documents/extract.py',
  'services/documents/inspect_binding.py',
].sort();
const harnessPaths = [
  'run.mjs',
  'protocol.mjs',
  'audit.py',
  'corpus/corpus.mjs',
  'corpus/generate.py',
  'corpus/manifest.json',
].map((name) => `experiments/document-engines/acceptance-proof/${name}`);
const historicalPaths = [
  'structural-proof/results/bridge-proof.json',
  'live-session-proof/results/live-session-proof.json',
  'saved-candidate-proof/results/saved-candidate-proof.json',
  'tracked-batch-proof/results/tracked-batch-proof.json',
  'confined-runtime-proof/results/confined-runtime-proof.json',
  'confined-candidate-proof/results/confined-candidate-proof.json',
].map((name) => `experiments/document-engines/${name}`);
const inventory = async (paths) =>
  Promise.all(
    paths.map(async (path) => ({ path, sha256: sha256(await readFile(join(root, path))) })),
  );
const enforcementSources = await inventory(enforcementPaths);
const harnessSources = await inventory(harnessPaths);
const historicalReports = await inventory(historicalPaths);
const { manifest, files } = await prepareCorpus(join(directory, 'corpus'));
const staged = await stageCandidateRuntime(join(directory, 'runtime'));
const profile = { ...staged, configurationSha256: sha256(JSON.stringify(staged)) };
await writeJson(join(directory, 'profile.json'), profile);
const candidateManifest = JSON.parse(
  await readFile(join(staged.candidateBundleDirectory, 'manifest.json'), 'utf8'),
);
const readonlyManifest = JSON.parse(
  await readFile(join(staged.readonlyBundleDirectory, 'manifest.json'), 'utf8'),
);
assert.deepEqual(candidateManifest.engineIdentity, readonlyManifest.engineIdentity);
const context = {
  corpusSha256: canonicalSha(manifest),
  harnessSourceSha256: canonicalSha(harnessSources),
  enforcementSourceSha256: canonicalSha(enforcementSources),
  engine: candidateManifest.engineIdentity,
};
const records = [],
  pairs = [];
for (const example of manifest.cases) {
  const fixture = manifest.fixtures.find((value) => value.id === example.fixtureId);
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
  await writeJson(join(caseDirectory, 'request.json'), input.manifest);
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
    await writeJson(join(caseDirectory, 'failure-observation.json'), {
      schemaVersion: 1,
      caseId: example.id,
      name:
        typeof error?.name === 'string' && /^[A-Za-z]{1,80}$/.test(error.name)
          ? error.name
          : 'UnknownError',
      reason:
        typeof error?.reason === 'string' && /^[a-z_0-9]{1,80}$/.test(error.reason)
          ? error.reason
          : null,
      resourceObservation:
        error?.name === 'ConfinedRuntimeError' ? (error.resourceObservation ?? null) : null,
      confinement: error?.name === 'CandidateValidationError' ? (error.confinement ?? null) : null,
    });
    const refusal = measureFailure(error, profile);
    assertExpected(example, refusal.status, refusal);
    const record = { ...common, ...refusal };
    records.push(record);
    await writeJson(join(caseDirectory, 'record.json'), record);
    console.log(
      JSON.stringify({ caseId: example.id, status: refusal.status, reason: refusal.reason }),
    );
    continue;
  }
  // Integrity/audit/expectation failures are fatal and cannot become observed corpus refusals.
  const verified = verifyPrepared(input, produced, profile);
  assertExpected(example, 'prepared');
  const paths = {
    originalFile: `corpus/${fixture.file}`,
    rawFile: `cases/${example.id}/raw.docx`,
    finalFile: `cases/${example.id}/final.docx`,
    receiptFile: `cases/${example.id}/receipt.json`,
    auditFile: `cases/${example.id}/audit.json`,
  };
  await writeFile(join(directory, paths.rawFile), produced.rawBytes, { mode: 0o600 });
  await writeFile(join(directory, paths.finalFile), produced.finalBytes, { mode: 0o600 });
  await writeJson(join(directory, paths.receiptFile), produced.receipt);
  const auditBinding = {
    ...binding,
    ...verified,
    replacement: input.replacement,
    selectedText: input.selectedText,
  };
  await writeJson(join(caseDirectory, 'audit-binding.json'), auditBinding);
  const audit = JSON.parse(
    execFileSync(
      '/usr/bin/python3',
      [
        '-I',
        '-B',
        fileURLToPath(new URL('./audit.py', import.meta.url)),
        join(directory, paths.originalFile),
        join(directory, paths.finalFile),
        join(caseDirectory, 'audit-binding.json'),
      ],
      { encoding: 'utf8', env: environment, timeout: 10000, maxBuffer: 1048576 },
    ),
  );
  assert.equal(audit.status, 'passed');
  assert.equal(audit.operationSha256, binding.operationSha256);
  assert.equal(audit.finalSha256, verified.finalSha256);
  assert.equal(audit.expectedTextSha256, binding.source.expectedTextSha256);
  assert.equal(audit.observedTextSha256, binding.source.expectedTextSha256);
  assert.equal(audit.wordCompatibilityVerified, false);
  assert.equal(audit.artifactApproved, false);
  await writeJson(join(directory, paths.auditFile), audit);
  const proof = produced.receipt.proof;
  const record = {
    ...common,
    status: 'prepared',
    ...verified,
    auditSha256: canonicalSha(audit),
    candidateBytesProduced: true,
    finalCandidateAccepted: true,
    rawValidation: proof.rawValidation,
    exactAttributeValidation: proof.exactAttributeValidation,
    finalValidation: proof.finalValidation,
    rebound: proof.rebound,
  };
  records.push(record);
  pairs.push({
    caseId: example.id,
    fixtureId: fixture.id,
    features: fixture.features,
    binding,
    ...paths,
    ...verified,
    auditSha256: record.auditSha256,
  });
  await writeJson(join(caseDirectory, 'record.json'), record);
  console.log(
    JSON.stringify({ caseId: example.id, status: 'prepared', finalSha256: verified.finalSha256 }),
  );
}
assert.equal(records.length, manifest.cases.length);
assert.equal(new Set(records.map((value) => value.caseId)).size, records.length);
assert.deepEqual(
  await inventory(enforcementPaths),
  enforcementSources,
  'Enforcement source changed during acceptance',
);
assert.deepEqual(
  await inventory(harnessPaths),
  harnessSources,
  'Harness source changed during acceptance',
);
assert.deepEqual(
  await inventory(historicalPaths),
  historicalReports,
  'Historical reports changed during acceptance',
);
const prepared = records.filter((value) => value.status === 'prepared');
const broadRefusals = records.filter(
  (value) => value.expectation === 'observe-validated-or-refused' && value.status === 'refused',
);
const failedClosed = records.filter((value) => value.status === 'failed-closed');
const report = {
  schemaVersion: 1,
  experiment: 'owned-docx-acceptance-v1',
  harnessStatus: 'passed',
  broaderDocxAcceptance:
    broadRefusals.length || failedClosed.length ? 'blocked' : 'measured-within-owned-profile',
  wordAcceptance: 'not-run',
  artifactApproved: false,
  productCandidateCommitted: false,
  node: process.version,
  host: { platform: process.platform, architecture: process.arch, kernel: release() },
  corpusSha256: context.corpusSha256,
  engine: context.engine,
  profile: {
    configurationSha256: profile.configurationSha256,
    candidateManifestSha256: profile.candidateManifestSha256,
    readonlyManifestSha256: profile.readonlyManifestSha256,
    validatorSourceSha256: profile.validatorSourceSha256,
  },
  enforcementSources,
  enforcementSourceSha256: context.enforcementSourceSha256,
  harnessSources,
  harnessSourceSha256: context.harnessSourceSha256,
  historicalReports,
  historicalReportsModified: false,
  counts: {
    fixtures: manifest.fixtures.length,
    cases: records.length,
    prepared: prepared.length,
    refused: records.filter((value) => value.status === 'refused').length,
    failedClosed: failedClosed.length,
    broadRefusals: broadRefusals.length,
    independentlyAudited: prepared.length,
    freshConfinedReopens: prepared.length,
    requiredPrepared: records.filter((value) => value.expectation === 'required-prepared').length,
    requiredRefused: records.filter((value) => value.expectation === 'required-refused').length,
  },
  scope:
    'Owned synthetic DOCX only, through the unchanged opt-in public confined adapter. Strict package validation, independent whole-text and untouched-part audit, and fresh confined reopen. Refusals do not imply no engine execution. No native Word acceptance, broader product binding, artifact approval, export or supported distribution.',
  records,
};
const serialized = `${JSON.stringify(report, null, 2)}\n`;
await writeFile(join(directory, 'report.json'), serialized, { mode: 0o600 });
await writeJson(join(directory, 'pair-index.json'), {
  schemaVersion: 1,
  experiment: report.experiment,
  reportFile: 'report.json',
  reportSha256: sha256(serialized),
  corpusSha256: context.corpusSha256,
  pairs,
});
await writeJson(join(output, 'latest.json'), {
  schemaVersion: 1,
  directory,
  reportSha256: sha256(serialized),
});
if (args.includes('--record')) {
  const { format, resolveConfig } = await import('prettier');
  const target = fileURLToPath(new URL('./results/acceptance-proof.json', import.meta.url));
  await mkdir(fileURLToPath(new URL('./results/', import.meta.url)), { recursive: true });
  await writeFile(
    target,
    await format(serialized, { ...(await resolveConfig(target)), parser: 'json' }),
  );
}
console.log(
  canonicalJson({
    harnessStatus: report.harnessStatus,
    broaderDocxAcceptance: report.broaderDocxAcceptance,
    wordAcceptance: report.wordAcceptance,
    counts: report.counts,
    reportSha256: sha256(serialized),
  }),
);
