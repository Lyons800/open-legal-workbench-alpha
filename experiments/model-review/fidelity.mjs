import { canonical, sha } from './harness.mjs';
import { privateInput, newPrivateOutput, writePrivateArtifact } from './private-files.mjs';
import { validatePrivateCase } from './private-cases.mjs';
import { keys, list, unique } from './private-case-schema.mjs';
import { createFidelityBundle, collectFidelityBundle } from './fidelity-files.mjs';
import { summarizeFidelityReviews } from './extraction-fidelity.mjs';

const commands = {
  packet: { required: ['--case', '--assignment', '--originals', '--out'] },
  collect: { required: ['--bundle', '--review', '--out'] },
  summary: { required: ['--reviews', '--case', '--out'] },
};
const invalid = () => {
  throw new Error('FIDELITY_COMMAND_INVALID');
};

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if ((command === '--help' || command === 'help') && !args.length) {
    console.log(
      'Private original/extracted-text review packets and human attestations. No renderer or legal acceptance.',
    );
    for (const [name, spec] of Object.entries(commands))
      console.log(`${name} ${spec.required.map((flag) => `${flag} PATH`).join(' ')}`);
    return;
  }
  if (!Object.hasOwn(commands, command) || args.length % 2) invalid();
  const spec = commands[command],
    flags = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index],
      value = args[index + 1];
    if (
      !spec.required.includes(flag) ||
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
  if (command === 'packet') {
    artifact = await createFidelityBundle(
      validatePrivateCase(await privateInput(flags['--case'])),
      await privateInput(flags['--assignment']),
      flags['--originals'],
      flags['--out'],
    );
  } else {
    if (command === 'collect')
      artifact = await collectFidelityBundle(
        flags['--bundle'],
        await privateInput(flags['--review']),
      );
    else {
      const manifest = await privateInput(flags['--reviews']);
      keys(manifest, ['files']);
      list(manifest.files, 10);
      unique(manifest.files);
      const records = [];
      for (const path of manifest.files) records.push(await privateInput(path));
      const content = {
        schemaVersion: 1,
        kind: 'extraction-fidelity-summary-export',
        summary: summarizeFidelityReviews(
          records,
          validatePrivateCase(await privateInput(flags['--case'])),
        ),
      };
      artifact = { ...content, sha256: sha(canonical(content)) };
    }
    await writePrivateArtifact(flags['--out'], artifact);
  }
  console.log(
    JSON.stringify({
      status: 'written',
      artifactSha256: sha(canonical(artifact)),
      reviewAuthentication: 'not-verified',
      legalAcceptance: 'not-assessed',
    }),
  );
}
main().catch(() => {
  console.error(
    'Fidelity command failed: invalid bounded private input, binding, packet material, path or existing output.',
  );
  process.exitCode = 1;
});
