import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyRelease } from './verify-release.mjs';

/** Verify the owned bundle before selecting an explicit executable composition. */
export async function runRelease({ directory, command, arguments: args = [] }) {
  const manifest = await verifyRelease({ directory });
  if (
    !Object.hasOwn(manifest.entrypoints, command) ||
    !['api', 'ingestion', 'identity', 'migrate', 'preflight', 'parserVerify'].includes(command) ||
    process.platform !== 'linux' ||
    process.arch !== 'x64' ||
    process.versions.node !== manifest.runtime.node ||
    args.some((argument) => typeof argument !== 'string')
  )
    throw new Error('Release command refused.');
  const environment = { ...process.env };
  if (command === 'api' || command === 'ingestion') {
    if (
      (environment.LEGAL_RELEASE_PROFILE !== undefined &&
        environment.LEGAL_RELEASE_PROFILE !== 'native-manual-v1') ||
      (environment.LEGAL_PARSER_PROFILE !== undefined &&
        environment.LEGAL_PARSER_PROFILE !== 'linux-bubblewrap-v1')
    )
      throw new Error('Release command refused.');
    environment.LEGAL_RELEASE_PROFILE = 'native-manual-v1';
    environment.LEGAL_PARSER_PROFILE = 'linux-bubblewrap-v1';
  }
  const child = spawn(
    process.execPath,
    [resolve(directory, manifest.entrypoints[command]), ...args],
    {
      cwd: directory,
      env: environment,
      stdio: 'inherit',
    },
  );
  const stop = (signal) => child.kill(signal);
  const term = () => stop('SIGTERM');
  const interrupt = () => stop('SIGINT');
  process.on('SIGTERM', term);
  process.on('SIGINT', interrupt);
  try {
    return await new Promise((resolveExit, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolveExit(code ?? (signal === 'SIGINT' ? 130 : 143)));
    });
  } finally {
    process.removeListener('SIGTERM', term);
    process.removeListener('SIGINT', interrupt);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [command, ...args] = process.argv.slice(2);
    process.exitCode = await runRelease({
      directory: resolve(import.meta.dirname, '../..'),
      command,
      arguments: args,
    });
  } catch {
    console.error('Release command refused or unavailable.');
    process.exitCode = 1;
  }
}
