import { lstat, realpath, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  MAX_JSON_BYTES,
  canonical,
  sha,
  readBoundedJson,
  prepareAssessment,
  loadCorpus,
  explicitProfile,
  runSynthetic,
  implementationBinding,
  recordObservation,
  assertPrivateInput,
} from './harness.mjs';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!['run', 'prepare', 'record'].includes(command) || args.length % 2) throw new Error();
  const flags = {};
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    if (
      !['--out', '--fixture', '--profile', '--observation'].includes(flag) ||
      Object.hasOwn(flags, flag)
    )
      throw new Error();
    flags[flag] = args[index + 1];
  }
  if (
    !flags['--out'] ||
    (command !== 'run' && !flags['--fixture']) ||
    (command === 'record' && (!flags['--profile'] || !flags['--observation'])) ||
    (command !== 'record' && flags['--observation']) ||
    (command === 'run' && flags['--profile'])
  )
    throw new Error();
  const outputPath = resolve(flags['--out']);
  const parent = dirname(outputPath);
  const parentStat = await lstat(parent);
  if (
    !parentStat.isDirectory() ||
    (await realpath(parent)) !== parent ||
    (command === 'record' && (parentStat.mode & 0o077) !== 0)
  )
    throw new Error();
  let profile;
  if (flags['--profile']) {
    assertPrivateInput(flags['--profile']);
    profile = explicitProfile((await readBoundedJson(flags['--profile'], 16384)).value);
  }
  const implementation = await implementationBinding();
  const corpus = await loadCorpus(flags['--fixture']);
  const fixtures = corpus.fixtures.map((input) =>
    prepareAssessment(input.fixture, input.sha256, profile, corpus.manifestSha256),
  );
  let report;
  if (command === 'record') {
    assertPrivateInput(flags['--observation']);
    const input = await readBoundedJson(flags['--observation']);
    report = recordObservation(fixtures[0], input.value, implementation);
  } else {
    const cases =
      command === 'run'
        ? fixtures.map(runSynthetic)
        : fixtures.map((prepared) => ({ binding: prepared.binding }));
    report = {
      schemaVersion: 1,
      command,
      evidenceKind:
        command === 'run'
          ? 'fabricated-deterministic-engineering-output'
          : 'offline-request-binding-only',
      legalQuality: 'not-evaluated',
      realAccount: 'not-verified',
      qualifiedAnnotations: 'pending',
      fixtureUse: 'public-prompt-development-not-held-out',
      implementation,
      cases,
      ...(command === 'run' ? { passed: cases.every((item) => item.passed) } : {}),
    };
  }
  const bytes = `${JSON.stringify(report, null, 2)}\n`;
  if (Buffer.byteLength(bytes) > MAX_JSON_BYTES) throw new Error();
  await writeFile(outputPath, bytes, { flag: 'wx', mode: 0o600 });
  console.log(
    JSON.stringify({
      status: report.passed === false ? 'failed' : 'recorded',
      reportSha256: sha(canonical(report)),
      legalQuality: 'not-evaluated',
      realAccount: 'not-verified',
    }),
  );
  if (report.passed === false) process.exitCode = 1;
}
main().catch(() => {
  console.error(
    'Acceptance command failed: invalid bounded input, binding, path, build or existing output.',
  );
  process.exitCode = 1;
});
