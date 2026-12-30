import { canonical, explicitProfile, implementationBinding, sha } from './harness.mjs';
import {
  privateInput,
  privateJson,
  newPrivateOutput,
  writePrivateArtifact,
} from './private-files.mjs';
import { loadPrivateCaseMap } from './private-case-files.mjs';
import {
  ingestPrivateCase,
  preparePrivateCase,
  recordPrivateObservation,
  validatePrivateCase,
  validatePrivateCaseInventory,
} from './private-cases.mjs';
import { ingestDocxCase, verifyDocxCase } from './original-extraction-files.mjs';

const commands = {
  ingest: { required: ['--input', '--out'], optional: [] },
  'ingest-docx': { required: ['--input', '--originals', '--out'], optional: [] },
  'verify-docx': { required: ['--case', '--originals', '--out'], optional: [] },
  prepare: { required: ['--case', '--out'], optional: ['--profile', '--cases', '--originals'] },
  record: {
    required: ['--case', '--profile', '--observation', '--out'],
    optional: ['--cases', '--originals'],
  },
};
const invalid = () => {
  throw new Error('PRIVATE_CASE_COMMAND_INVALID');
};

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if ((command === '--help' || command === 'help') && !args.length) {
    console.log(
      'Offline private text/DOCX cases. No provider calls or verified holdout; DOCX reproduction is not human fidelity.',
    );
    for (const [name, spec] of Object.entries(commands))
      console.log(
        `${name} ${spec.required.map((flag) => `${flag} PATH`).join(' ')} ${spec.optional.map((flag) => `[${flag} PATH]`).join(' ')}`,
      );
    return;
  }
  if (!Object.hasOwn(commands, command) || args.length % 2) invalid();
  const spec = commands[command];
  const flags = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index],
      value = args[index + 1];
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
  await newPrivateOutput(flags['--out']);
  let artifact;
  if (command === 'ingest' || command === 'ingest-docx') {
    const { value, sha256, byteLength } = await privateJson(flags['--input']);
    artifact =
      command === 'ingest'
        ? ingestPrivateCase(value, { sha256, byteLength })
        : await ingestDocxCase(value, { sha256, byteLength }, flags['--originals']);
  } else if (command === 'verify-docx') {
    artifact = await verifyDocxCase(
      validatePrivateCase(await privateInput(flags['--case'])),
      flags['--originals'],
    );
  } else {
    const privateCase = validatePrivateCase(await privateInput(flags['--case']));
    if (privateCase.schemaVersion === 2) await verifyDocxCase(privateCase, flags['--originals']);
    else if (flags['--originals'] && !flags['--cases']) invalid();
    const inventory = flags['--cases']
      ? await loadPrivateCaseMap(flags['--cases'], undefined, flags['--originals'])
      : {
          entries: [{ caseId: privateCase.input.id, artifact: privateCase }],
          sha256: validatePrivateCaseInventory([
            { caseId: privateCase.input.id, artifact: privateCase },
          ]),
        };
    if (!inventory.entries.some((entry) => entry.artifact.sha256 === privateCase.sha256)) invalid();
    const profile = flags['--profile']
      ? explicitProfile(await privateInput(flags['--profile'], 16384))
      : undefined;
    const prepared = preparePrivateCase(privateCase, profile, inventory.sha256);
    const implementation = await implementationBinding();
    artifact =
      command === 'record'
        ? recordPrivateObservation(
            prepared,
            await privateInput(flags['--observation']),
            implementation,
          )
        : {
            schemaVersion: prepared.binding.schemaVersion,
            command: 'prepare',
            evidenceKind: 'offline-private-request-binding-only',
            legalQuality: 'not-evaluated',
            realAccount: 'not-verified',
            qualifiedAnnotations: 'pending',
            fixtureUse: 'private-cases-self-attested-not-certified-held-out',
            implementation,
            cases: [{ binding: prepared.binding }],
          };
  }
  await writePrivateArtifact(flags['--out'], artifact);
  console.log(
    JSON.stringify({
      status: 'written',
      artifactSha256: sha(canonical(artifact)),
      legalAcceptance: 'not-assessed',
      heldOut: 'not-established',
    }),
  );
}
main().catch(() => {
  console.error(
    'Private case command failed: invalid bounded private input, binding, declaration, path or existing output.',
  );
  process.exitCode = 1;
});
