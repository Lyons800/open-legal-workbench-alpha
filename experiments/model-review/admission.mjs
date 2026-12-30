import { createWebFidelityAdmissionFromFiles } from './web-admission-files.mjs';
import { summarizeWebFidelityAdmission } from './web-admission.mjs';
import { privateInput, newPrivateOutput, writePrivateArtifact } from './private-files.mjs';
import { seal } from './review-schema.mjs';

const commands = {
  create: ['--case', '--exports', '--mapping', '--decision', '--originals', '--out'],
  summary: ['--admission', '--out'],
};
const invalid = () => {
  throw new Error('WEB_ADMISSION_COMMAND_INVALID');
};

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if ((command === '--help' || command === 'help') && !args.length) {
    console.log(
      'Private version-bound admission of complete web fidelity exports. No provider calls or legal acceptance.',
    );
    for (const [name, flags] of Object.entries(commands))
      console.log(`${name} ${flags.map((flag) => `${flag} PATH`).join(' ')}`);
    return;
  }
  if (!Object.hasOwn(commands, command) || args.length % 2) invalid();
  const flags = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index],
      value = args[index + 1];
    if (
      !commands[command].includes(flag) ||
      Object.hasOwn(flags, flag) ||
      !value ||
      value.startsWith('--')
    )
      invalid();
    flags[flag] = value;
  }
  if (!commands[command].every((flag) => Object.hasOwn(flags, flag))) invalid();
  await newPrivateOutput(flags['--out']);
  const artifact =
    command === 'create'
      ? await createWebFidelityAdmissionFromFiles({
          casePath: flags['--case'],
          exportsPath: flags['--exports'],
          mappingPath: flags['--mapping'],
          decisionPath: flags['--decision'],
          originalsDirectory: flags['--originals'],
        })
      : seal('web-fidelity-admission-summary', {
          summary: summarizeWebFidelityAdmission(await privateInput(flags['--admission'])),
        });
  await writePrivateArtifact(flags['--out'], artifact);
  console.log(
    JSON.stringify({
      status: 'written',
      artifactSha256: artifact.sha256,
      authority: 'operator-attested-not-verified',
      legalAcceptance: 'not-assessed',
    }),
  );
}

main().catch(() => {
  console.error(
    'Admission command failed: invalid bounded private input, binding, original, path or existing output.',
  );
  process.exitCode = 1;
});
