import { execFile } from 'node:child_process';
import { mkdtemp, realpath, rm, writeFile, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
const execute = promisify(execFile);
const repo = resolve(import.meta.dirname, '..');
function refused() {
  throw new Error('Owned PDF store proof arguments refused');
}
export function parsePdfStoreProofArguments(args) {
  const options = {};
  if (!Array.isArray(args) || args.length !== 6) refused();
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index],
      value = args[index + 1];
    if (
      !['--runtime', '--configuration', '--report'].includes(key) ||
      typeof value !== 'string' ||
      !value ||
      Object.hasOwn(options, key)
    )
      refused();
    options[key] = value;
  }
  for (const key of ['--runtime', '--report'])
    if (!isAbsolute(options[key] ?? '') || resolve(options[key]) !== options[key]) refused();
  if (!/^[a-f0-9]{64}$/u.test(options['--configuration'] ?? '')) refused();
  if (
    options['--report'] === options['--runtime'] ||
    options['--report'].startsWith(options['--runtime'] + '/')
  )
    refused();
  return Object.freeze({
    runtimeDirectory: options['--runtime'],
    configurationSha256: options['--configuration'],
    reportPath: options['--report'],
  });
}
export async function runPdfStoreProof(args) {
  return runPdfStoreProofWithProduct(parsePdfStoreProofArguments(args), {
    kind: 'compiled-source',
    directory: repo,
  });
}
export async function runPdfStoreProofWithProduct(options, product) {
  if (
    (await realpath(options.runtimeDirectory)) !== options.runtimeDirectory ||
    (await realpath(dirname(options.reportPath))) !== dirname(options.reportPath)
  )
    refused();
  try {
    await lstat(options.reportPath);
    refused();
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  if (!connectionString || !process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY) refused();
  const corpusDirectory = await mkdtemp(join(tmpdir(), 'owned-pdf-store-corpus-'));
  let report;
  try {
    await execute(
      '/usr/bin/python3',
      ['-I', '-S', '-B', join(repo, 'scripts/pdf-runtime-corpus.py'), corpusDirectory],
      {
        env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
        maxBuffer: 1024 * 1024,
        timeout: 30000,
      },
    );
    const { runPdfIngestionRuntimeProof } =
      await import('../apps/server/dist/test-support/pdf-ingestion-runtime.js');
    report = await runPdfIngestionRuntimeProof({
      ...options,
      product,
      connectionString,
      corpusDirectory,
      goldenPath: join(repo, 'services/documents/pdf/acceptance-golden.json'),
    });
  } catch {
    report = {
      schemaVersion: 1,
      scope: 'Owned PDF store proof setup failure; no acceptance claimed',
      configurationSha256: options.configurationSha256,
      cases: [],
      checks: [],
      failures: [{ stage: 'setup', code: 'OWNED_PROOF_FAILED' }],
    };
  } finally {
    await rm(corpusDirectory, { recursive: true, force: true });
  }
  await writeFile(options.reportPath, JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  return report;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = await runPdfStoreProof(process.argv.slice(2));
    console.log(
      JSON.stringify({
        cases: report.cases.length,
        checks: report.checks.length,
        failures: report.failures,
        configurationSha256: report.configurationSha256,
        scope: report.scope,
      }),
    );
    if (report.failures.length) process.exitCode = 1;
  } catch {
    console.error(JSON.stringify({ status: 'refused', code: 'OWNED_PDF_STORE_PROOF_REFUSED' }));
    process.exitCode = 1;
  }
}
