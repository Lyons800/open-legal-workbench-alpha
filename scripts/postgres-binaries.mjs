import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { promisify } from 'node:util';

const execute = promisify(execFile);

async function inspect(binDirectory) {
  const directory = resolve(binDirectory);
  const initdb = join(directory, 'initdb');
  const pgCtl = join(directory, 'pg_ctl');
  const postgres = join(directory, 'postgres');
  await Promise.all([initdb, pgCtl, postgres].map((path) => access(path, constants.X_OK)));
  const { stdout } = await execute(postgres, ['--version'], { timeout: 5000 });
  const version = /\(PostgreSQL\)\s+(\d+)(?:\.\d+)*/.exec(stdout);
  const majorVersion = Number(version?.[1]);
  if (!Number.isSafeInteger(majorVersion) || majorVersion < 16) {
    throw new Error('PostgreSQL 16 or newer server binaries are required');
  }
  return Object.freeze({ binDirectory: directory, majorVersion, initdb, pgCtl, postgres });
}

/** Finds an installed server toolchain; never installs packages or touches a database. */
export async function resolvePostgresBinaries() {
  const explicit = process.env.LEGAL_POSTGRES_BIN;
  if (explicit) {
    try {
      return await inspect(explicit);
    } catch (error) {
      throw new Error('LEGAL_POSTGRES_BIN must contain PostgreSQL 16 or newer server binaries', {
        cause: error,
      });
    }
  }
  const candidates = [];
  try {
    const { stdout } = await execute('pg_config', ['--bindir'], { timeout: 5000 });
    if (stdout.trim()) candidates.push(stdout.trim());
  } catch {
    // Minimal installations may have server binaries without PostgreSQL development tools.
  }
  candidates.push('/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin');
  candidates.push(...(process.env.PATH ?? '').split(delimiter).filter(Boolean));
  for (const candidate of new Set(candidates)) {
    try {
      return await inspect(candidate);
    } catch {
      // Continue only for implicit discovery. An invalid explicit override fails above.
    }
  }
  throw new Error('PostgreSQL 16 or newer server binaries were not found; set LEGAL_POSTGRES_BIN');
}
