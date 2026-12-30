import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  ROOT,
  canonical,
  explicitProfile,
  implementationBinding,
  loadCorpus,
  prepareAssessment,
  sha,
} from './harness.mjs';
import { keys, list, text, unique, validatePlanInput } from './review-schema.mjs';
import { sealReferencePlan, validateSealedPlan } from './review-reference.mjs';
import {
  collectReviews,
  createAdjudicationTemplate,
  createReviewTemplate,
  prepareReview,
  validateCollection,
  validatePacket,
} from './review-collection.mjs';
import { scoreCollection } from './review-scorecard.mjs';
import { privateInput as input, privateParent, writePrivateArtifact } from './private-files.mjs';
import { loadPrivateCaseMap } from './private-case-files.mjs';
import { preparePrivateCase } from './private-cases.mjs';

const commands = {
  seal: { required: ['--plan', '--out'], optional: ['--profiles', '--cases', '--originals'] },
  packet: {
    required: ['--plan', '--observations', '--out'],
    optional: ['--profiles', '--cases', '--originals', '--fidelity', '--admissions'],
  },
  sheet: { required: ['--packet', '--reviewer', '--out'], optional: [] },
  collect: { required: ['--packet', '--ratings', '--out'], optional: ['--adjudications'] },
  'adjudication-sheet': { required: ['--collection', '--out'], optional: [] },
  score: { required: ['--collection', '--out'], optional: [] },
};
const invalid = () => {
  throw new Error('QUALIFIED_REVIEW_INPUT_INVALID');
};

async function preparations(planInput, profilesPath, casesPath, originalsDirectory) {
  const privateMode = planInput.schemaVersion === 2;
  if (privateMode !== (casesPath !== undefined)) invalid();
  if (!privateMode && originalsDirectory !== undefined) invalid();
  const inventory = privateMode
    ? await loadPrivateCaseMap(
        casesPath,
        planInput.references.map((item) => item.caseId),
        originalsDirectory,
      )
    : null;
  const profiles = profilesPath ? await input(profilesPath) : null;
  const caseIds = planInput.references.map((reference) => reference.caseId);
  if (profilesPath !== undefined) keys(profiles, caseIds);
  const result = Object.create(null);
  for (const reference of planInput.references) {
    const corpus = privateMode ? null : await loadCorpus(reference.fixtureId);
    const fixture = corpus?.fixtures[0];
    const profile =
      profilesPath !== undefined
        ? explicitProfile(await input(profiles[reference.caseId], 16_384))
        : undefined;
    result[reference.caseId] = privateMode
      ? preparePrivateCase(
          inventory.entries.find((item) => item.caseId === reference.caseId).artifact,
          profile,
          inventory.sha256,
        )
      : prepareAssessment(fixture.fixture, fixture.sha256, profile, corpus.manifestSha256);
  }
  return result;
}

async function observations(path) {
  const manifest = await input(path);
  keys(manifest, ['entries']);
  const entries = list(manifest.entries, 100);
  unique(entries.map((entry) => entry.scheduleId));
  const result = [];
  for (const entry of entries) {
    keys(entry, ['scheduleId', 'observationFile', 'propositions']);
    result.push({
      scheduleId: entry.scheduleId,
      observation: entry.observationFile === null ? null : await input(entry.observationFile),
      propositions: entry.propositions,
    });
  }
  return result;
}

async function submissions(path) {
  const manifest = await input(path);
  keys(manifest, ['files']);
  const files = list(manifest.files, 200);
  files.forEach((file) => text(file, 4096));
  unique(files.map((file) => resolve(file)));
  const result = [];
  for (const file of files) result.push(await input(file));
  return result;
}

async function fidelityRecords(path) {
  const mapping = await input(path);
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) invalid();
  list(Object.keys(mapping), 40);
  const entries = [];
  for (const [caseId, paths] of Object.entries(mapping)) {
    if (!list(paths, 10).length) invalid();
    unique(paths);
    const reviews = [];
    for (const path of paths) reviews.push(await input(path));
    entries.push({ caseId, reviews });
  }
  return entries;
}

async function admissionRecords(path) {
  const mapping = await input(path);
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) invalid();
  list(Object.keys(mapping), 40);
  const entries = [];
  for (const [caseId, path] of Object.entries(mapping)) {
    text(path, 4096);
    entries.push({ caseId, admission: await input(path) });
  }
  return entries;
}

async function tooling() {
  const paths = [
    'experiments/model-review/review.mjs',
    'experiments/model-review/review-schema.mjs',
    'experiments/model-review/review-reference.mjs',
    'experiments/model-review/review-collection.mjs',
    'experiments/model-review/review-scorecard.mjs',
    'experiments/model-review/private-cases.mjs',
    'experiments/model-review/private-case-files.mjs',
    'experiments/model-review/private-files.mjs',
    'experiments/model-review/private-case-schema.mjs',
    'experiments/model-review/docx-cases.mjs',
    'experiments/model-review/original-extractions.mjs',
    'experiments/model-review/original-extraction-files.mjs',
    'experiments/model-review/extraction-fidelity.mjs',
    'experiments/model-review/fidelity-files.mjs',
    'experiments/model-review/fidelity.mjs',
    'experiments/model-review/web-admission.mjs',
    'experiments/model-review/web-admission-files.mjs',
    'experiments/model-review/admission.mjs',
    'apps/server/src/modules/extraction-fidelity/index.ts',
    'apps/server/src/modules/extraction-fidelity/domain.ts',
    'apps/server/dist/modules/extraction-fidelity/index.js',
    'apps/server/dist/modules/extraction-fidelity/domain.js',
  ];
  const files = [];
  for (const path of paths) files.push({ path, sha256: sha(await readFile(resolve(ROOT, path))) });
  const value = { nodeVersion: process.version, files };
  return { ...value, sha256: sha(canonical(value)) };
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if ((command === '--help' || command === 'help') && !args.length) {
    console.log(
      'Offline qualified-review collection. No provider calls or credential verification.',
    );
    for (const [name, spec] of Object.entries(commands))
      console.log(
        `${name} ${spec.required.join(' PATH ')} PATH ${spec.optional.map((flag) => `[${flag} PATH]`).join(' ')}`,
      );
    return;
  }
  if (!Object.hasOwn(commands, command) || args.length % 2) invalid();
  const spec = commands[command];
  const flags = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (
      ![...spec.required, ...spec.optional].includes(flag) ||
      Object.hasOwn(flags, flag) ||
      !value ||
      value.startsWith('--')
    )
      invalid();
    flags[flag] = value;
  }
  if (!spec.required.every((flag) => Object.hasOwn(flags, flag))) invalid();
  await privateParent(flags['--out']);
  let artifact;
  if (command === 'seal') {
    const plan = validatePlanInput(await input(flags['--plan']));
    artifact = sealReferencePlan(
      plan,
      await preparations(plan, flags['--profiles'], flags['--cases'], flags['--originals']),
      await implementationBinding(),
    );
  } else if (command === 'packet') {
    const plan = validateSealedPlan(await input(flags['--plan']));
    artifact = prepareReview(
      plan,
      await observations(flags['--observations']),
      await preparations(plan.input, flags['--profiles'], flags['--cases'], flags['--originals']),
      await implementationBinding(),
      flags['--fidelity'] ? await fidelityRecords(flags['--fidelity']) : undefined,
      flags['--admissions'] ? await admissionRecords(flags['--admissions']) : undefined,
    );
  } else if (command === 'sheet') {
    artifact = createReviewTemplate(
      validatePacket(await input(flags['--packet'])),
      flags['--reviewer'],
    );
  } else if (command === 'collect') {
    artifact = collectReviews(
      validatePacket(await input(flags['--packet'])),
      await submissions(flags['--ratings']),
      flags['--adjudications'] ? await submissions(flags['--adjudications']) : [],
    );
  } else if (command === 'adjudication-sheet') {
    artifact = createAdjudicationTemplate(validateCollection(await input(flags['--collection'])));
  } else {
    artifact = {
      schemaVersion: 1,
      kind: 'qualified-review-scorecard-export',
      tooling: await tooling(),
      scorecard: scoreCollection(validateCollection(await input(flags['--collection']))),
    };
  }
  await writePrivateArtifact(flags['--out'], artifact);
  console.log(
    JSON.stringify({
      status: 'written',
      artifactSha256: sha(canonical(artifact)),
      qualificationVerification: 'not-verified',
      legalAcceptance: 'not-assessed',
    }),
  );
}

main().catch(() => {
  console.error(
    'Review command failed: invalid bounded private input, binding, role, path or existing output.',
  );
  process.exitCode = 1;
});
