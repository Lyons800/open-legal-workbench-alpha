import { spawn } from 'node:child_process';
import { access, mkdir, mkdtemp, open, readFile, rm, writeFile } from 'node:fs/promises';
import { userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareDevelopmentDatabase } from '../apps/server/dist/development/setup.js';
import { resolvePostgresBinaries } from './postgres-binaries.mjs';

const project = resolve(import.meta.dirname, '..');
const temporary = process.argv.includes('--temporary');
const apiOnly = process.argv.includes('--api-only');
const migrateOnly = process.argv.includes('--migrate-only');
if (
  process.argv
    .slice(2)
    .some((arg) => !['--api-only', '--migrate-only', '--temporary'].includes(arg))
)
  throw new Error('Unknown development option');
const binaries = (await resolvePostgresBinaries()).binDirectory;
const state = temporary
  ? await mkdtemp('/tmp/legal-workbench-browser-')
  : join(project, '.local/development');
const data = join(state, 'postgres');
const socket = join(state, 'socket');
const children = new Set();
const ownedGroups = new Set();
let started = false;
let stopping = false;
let interrupted;
let launcherLock;
let ownedStartAttempt = false;

function checkInterrupted() {
  if (interrupted || stopping) throw new Error('Development startup was cancelled.');
}

function signalGroup(record, signal) {
  try {
    if (record.child.pid) process.kill(-record.child.pid, signal);
  } catch (error) {
    if (error?.code !== 'ESRCH') return false;
  }
  return true;
}

function groupAlive(record) {
  if (!record.child.pid) return false;
  try {
    process.kill(-record.child.pid, 0);
    return true;
  } catch (error) {
    return error?.code !== 'ESRCH';
  }
}

function execute(command, args, { cleanup = false, managed = false, ...options } = {}) {
  if (!cleanup) checkInterrupted();
  let record;
  const completion = new Promise((accept, reject) => {
    // Each command owns a separate process group, including pnpm/watch descendants.
    const child = spawn(command, args, {
      cwd: project,
      stdio: 'inherit',
      ...options,
      detached: true,
    });
    record = { child, cleanup, managed };
    children.add(record);
    if (!cleanup) ownedGroups.add(record);
    child.once('error', (error) => {
      children.delete(record);
      ownedGroups.delete(record);
      reject(new Error('A development process could not start.', { cause: error }));
    });
    child.once('exit', (code, signal) => {
      children.delete(record);
      const cancelled = !cleanup && (interrupted || stopping);
      if (code === 0 && !cancelled) {
        // Successful short commands finish here; PostgreSQL is stopped through its PID file.
        if (!managed) ownedGroups.delete(record);
        accept();
      } else
        reject(
          new Error(
            cancelled
              ? 'Development startup was cancelled.'
              : `Development process exited with ${signal ?? code}`,
          ),
        );
    });
  });
  // A sibling may win Promise.race before shutdown; every child rejection remains handled.
  record.completion = completion.then(
    () => undefined,
    () => undefined,
  );
  return completion;
}

function interrupt(signal) {
  interrupted ??= signal;
  for (const record of ownedGroups) signalGroup(record, signal);
}
const onInterrupt = () => interrupt('SIGINT');
const onTerminate = () => interrupt('SIGTERM');
process.on('SIGINT', onInterrupt);
process.on('SIGTERM', onTerminate);

async function stopChildren() {
  stopping = true;
  const stopped = () =>
    [...ownedGroups].every((record) => !groupAlive(record)) &&
    [...children].every((record) => record.cleanup);
  for (const record of ownedGroups) signalGroup(record, 'SIGTERM');
  for (let attempt = 0; attempt < 30 && !stopped(); attempt++) await delay(50);
  if (!stopped()) {
    for (const record of ownedGroups) signalGroup(record, 'SIGKILL');
    for (let attempt = 0; attempt < 30 && !stopped(); attempt++) await delay(50);
  }
  return stopped();
}

async function pidFile() {
  try {
    return await readFile(join(data, 'postmaster.pid'), 'utf8');
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}
const quote = (value) => `'${value.replaceAll("'", "'\"'\"'")}'`;
const postgresQuote = (value) => `'${value.replaceAll("'", "''")}'`;
await mkdir(state, { recursive: true, mode: 0o700 });
await mkdir(socket, { recursive: true, mode: 0o700 });
const fresh = !(await access(join(data, 'PG_VERSION')).then(
  () => true,
  () => false,
));
try {
  checkInterrupted();
  // A failed second launcher must never stop a cluster owned by the first.
  try {
    launcherLock = await open(join(state, 'launcher.lock'), 'wx', 0o600);
  } catch (error) {
    throw new Error(
      'This workspace has a launcher lock. Stop its owner and inspect the lock before retrying.',
      { cause: error },
    );
  }
  await launcherLock.writeFile(`${process.pid}\n`);
  checkInterrupted();
  if (migrateOnly && fresh)
    throw new Error('Run pnpm dev to initialize a fresh development workspace.');
  if (fresh) {
    await execute(
      join(binaries, 'initdb'),
      ['-D', data, '--no-locale', '--encoding=UTF8', '--auth-local=trust', '--auth-host=reject'],
      { stdio: 'ignore' },
    );
  }
  checkInterrupted();
  if ((await pidFile()) !== null)
    throw new Error(
      'This development cluster already has a PID file. Stop its owning process before starting another instance.',
    );
  const runtimeConfig = join(state, 'postgres.conf');
  await writeFile(
    runtimeConfig,
    [
      `data_directory = ${postgresQuote(data)}`,
      `hba_file = ${postgresQuote(join(data, 'pg_hba.conf'))}`,
      `ident_file = ${postgresQuote(join(data, 'pg_ident.conf'))}`,
      "listen_addresses = ''",
      `unix_socket_directories = ${postgresQuote(socket)}`,
      'unix_socket_permissions = 0700',
      'port = 5432',
      'max_connections = 30',
      "shared_buffers = '32MB'",
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
  checkInterrupted();
  ownedStartAttempt = true;
  await execute(
    join(binaries, 'pg_ctl'),
    [
      '-D',
      data,
      '-l',
      join(state, 'postgres.log'),
      '-w',
      '-t',
      '15',
      '-o',
      `-c config_file=${quote(runtimeConfig)}`,
      'start',
    ],
    { stdio: 'ignore' },
  );
  started = true;
  checkInterrupted();
  const databaseUrl = new URL(
    `postgresql://${encodeURIComponent(userInfo().username)}@localhost/postgres`,
  );
  databaseUrl.searchParams.set('host', socket);
  const connectionString = databaseUrl.toString();
  // This explicit developer command prepares only its own private, persistent cluster.
  const applicationConnectionString = await prepareDevelopmentDatabase(
    connectionString,
    fresh,
    migrateOnly,
  );
  checkInterrupted();
  if (migrateOnly) {
    console.log('Development migrations applied.');
  } else {
    const env = {
      ...process.env,
      LEGAL_DEVELOPMENT_MODE: '1',
      LEGAL_PARSER_PROFILE: 'development-subprocess-v1',
      LEGAL_DATABASE_URL: applicationConnectionString,
    };
    console.log(
      temporary
        ? 'Temporary browser-test workspace.'
        : 'Local development only. State persists in .local/development.',
    );
    const processes = [
      execute(process.execPath, ['--watch', 'apps/server/dist/development/main.js'], {
        env,
        managed: true,
      }),
      execute(process.execPath, ['--watch', 'apps/server/dist/worker.js'], { env, managed: true }),
      execute('pnpm', ['exec', 'tsc', '-b', '--watch', '--preserveWatchOutput'], { managed: true }),
    ];
    if (!apiOnly)
      processes.push(
        execute('pnpm', ['--filter', '@open-legal-workbench/web', 'dev'], { managed: true }),
      );
    await Promise.race(processes);
  }
} catch (error) {
  console.error(
    interrupted
      ? 'Development startup was cancelled.'
      : error instanceof Error
        ? error.message
        : 'Development startup failed.',
  );
  // Never print connection strings, client documents or raw database diagnostics.
  process.exitCode = interrupted === 'SIGINT' ? 130 : interrupted === 'SIGTERM' ? 143 : 1;
} finally {
  const childrenStopped = await stopChildren();
  let verifiedStopped = false;
  if (launcherLock) {
    try {
      const currentPidFile = await pidFile();
      let stopConfirmed = !ownedStartAttempt || started;
      // Even a failed pg_ctl readiness check may have started our daemon.
      if (ownedStartAttempt && (started || currentPidFile !== null) && currentPidFile !== null) {
        const [pid, directory] = currentPidFile.split('\n');
        if (!/^[1-9][0-9]*$/.test(pid ?? '') || directory !== data) {
          console.error(
            'The development PID file does not identify the owned cluster. Its files were preserved.',
          );
          process.exitCode = 1;
        } else {
          await execute(
            join(binaries, 'pg_ctl'),
            ['-D', data, '-w', '-t', '15', '-m', 'fast', 'stop'],
            { stdio: 'ignore', cleanup: true },
          );
          stopConfirmed = true;
        }
      }
      // A cancelled startup without a PID file may still have a daemon starting: preserve it.
      verifiedStopped = stopConfirmed && (await pidFile()) === null;
      if (!verifiedStopped && ownedStartAttempt && currentPidFile === null) {
        console.error(
          'Development database startup could not be verified stopped. Its files were preserved.',
        );
        process.exitCode = 1;
      }
    } catch {
      console.error(
        'The private development database needs an explicit stop. Its files were preserved.',
      );
      process.exitCode = 1;
    }
    await launcherLock.close();
    await rm(join(state, 'launcher.lock'), { force: true });
  }
  if (!childrenStopped) {
    console.error('A development process group is still present. Its workspace was preserved.');
    process.exitCode = 1;
  }
  // Never delete or reseed a persistent development database.
  if (temporary && childrenStopped && verifiedStopped)
    await rm(state, { recursive: true, force: true });
  process.removeListener('SIGINT', onInterrupt);
  process.removeListener('SIGTERM', onTerminate);
}
