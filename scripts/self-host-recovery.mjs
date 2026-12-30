import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyRelease } from '../ops/self-host/verify-release.mjs';

/** No database URL is accepted: the fixed child controller creates its own cluster. */
export function recoveryArguments(args) {
  if (args.length !== 4 || args[0] !== '--bundle' || args[2] !== '--report')
    throw new Error('Use --bundle <absolute assembled directory> --report <absolute report path>.');
  if (!isAbsolute(args[1]) || !isAbsolute(args[3]))
    throw new Error('Recovery bundle and report paths must be absolute.');
  return { bundle: resolve(args[1]), report: resolve(args[3]) };
}

async function main() {
  const configuration = recoveryArguments(process.argv.slice(2));
  const project = resolve(import.meta.dirname, '..');
  const bundle = await realpath(configuration.bundle);
  // Refuse a changed or incomplete artifact before launching the private database controller.
  await verifyRelease({ directory: bundle });
  const child = spawn(
    process.execPath,
    [
      'scripts/isolated-postgres.mjs',
      '--',
      process.execPath,
      '--test',
      '--test-concurrency=1',
      'apps/server/dist/infrastructure/postgres/release-recovery.integration.test.js',
    ],
    {
      cwd: project,
      stdio: 'inherit',
      env: {
        ...process.env,
        LEGAL_RECOVERY_BUNDLE: bundle,
        LEGAL_RECOVERY_REPORT: configuration.report,
        // This entry never reuses or inherits a controller supplied by another caller.
        LEGAL_TEST_DATABASE_URL: '',
        LEGAL_TEST_POSTGRES_DATA_DIRECTORY: '',
      },
    },
  );
  const forward = (signal) => child.kill(signal);
  const interrupt = () => forward('SIGINT');
  const terminate = () => forward('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  const code = await new Promise((accept, reject) => {
    child.once('error', reject);
    child.once('exit', (exit) => accept(exit ?? 1));
  });
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', terminate);
  process.exitCode = code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  await main().catch(() => {
    console.error(
      'Recovery verification refused or failed; private database diagnostics withheld.',
    );
    process.exitCode = 1;
  });
