import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { resolvePostgresBinaries } from './postgres-binaries.mjs';

const project = resolve(import.meta.dirname, '..');
let activeChild;
let interrupted;

function run(command, args, options = {}) {
  return new Promise((accept, reject) => {
    const child = spawn(command, args, { cwd: project, stdio: 'inherit', ...options });
    activeChild = child;
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (activeChild === child) activeChild = undefined;
      if (code === 0) accept();
      else reject(new Error(`${command} exited with ${signal ?? code}`));
    });
  });
}

function freePort() {
  return new Promise((accept, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string')
        return reject(new Error('No loopback port allocated'));
      server.close((error) => (error ? reject(error) : accept(address.port)));
    });
  });
}

const stopForSignal = (signal) => {
  interrupted = signal;
  activeChild?.kill(signal);
};
const interrupt = () => stopForSignal('SIGINT');
const terminate = () => stopForSignal('SIGTERM');
process.on('SIGINT', interrupt);
process.on('SIGTERM', terminate);

// mkdtemp creates a private directory; this runner never discovers or reuses another cluster.
const root = await mkdtemp('/tmp/legal-workbench-pg-');
const data = join(root, 'data');
const socket = join(root, 'socket');
const logfile = join(root, 'postgres.log');
let started = false;
let binaries;
try {
  binaries = await resolvePostgresBinaries();
  await mkdir(socket, { mode: 0o700 });
  const username = userInfo().username;
  await run(
    binaries.initdb,
    [
      '-D',
      data,
      '--no-locale',
      '--encoding=UTF8',
      '--auth-local=trust',
      '--auth-host=trust',
      `--username=${username}`,
    ],
    { stdio: 'ignore' },
  );
  const port = await freePort();
  // Trust authentication applies only to this freshly initialized private test cluster.
  // PostgreSQL listens on loopback and a socket inside the private temporary directory.
  try {
    await run(
      binaries.pgCtl,
      [
        '-D',
        data,
        '-l',
        logfile,
        '-w',
        '-t',
        '15',
        '-o',
        `-F -h 127.0.0.1 -p ${port} -k ${socket} -c max_connections=40`,
        'start',
      ],
      { stdio: 'ignore' },
    );
    started = true;
  } catch (error) {
    // Even a failed pg_ctl readiness check may have launched a server; finally checks its PID file.
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n${await readFile(logfile, 'utf8').catch(() => 'No PostgreSQL log')}`,
      { cause: error },
    );
  }
  if (interrupted) throw new Error(`Interrupted by ${interrupted}`);
  const configured = process.argv.slice(2);
  if (configured[0] === '--') configured.shift();
  let command = configured.shift();
  let args = configured;
  if (!command) {
    command = process.execPath;
    const directory = join(project, 'apps/server/dist/infrastructure/postgres');
    const files = (await readdir(directory))
      .filter((file) => file.endsWith('.integration.test.js'))
      .sort();
    if (!files.length) throw new Error('Build integration tests before running this command');
    args = ['--test', '--test-concurrency=1', ...files.map((file) => join(directory, file))];
  }
  const databaseUrl = `postgresql://${encodeURIComponent(username)}@127.0.0.1:${port}/postgres`;
  await run(command, args, {
    env: {
      ...process.env,
      LEGAL_TEST_DATABASE_URL: databaseUrl,
      LEGAL_TEST_POSTGRES_DATA_DIRECTORY: data,
    },
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = interrupted === 'SIGINT' ? 130 : interrupted === 'SIGTERM' ? 143 : 1;
} finally {
  // A PID file can exist even if startup timed out. Stop only the cluster we just created.
  const pidExists = await readFile(join(data, 'postmaster.pid'), 'utf8').then(
    () => true,
    () => false,
  );
  if (started || pidExists) {
    try {
      await run(binaries.pgCtl, ['-D', data, '-w', '-t', '15', '-m', 'immediate', 'stop'], {
        stdio: 'ignore',
      });
    } catch (error) {
      console.error(
        'Failed to stop isolated PostgreSQL:',
        error instanceof Error ? error.message : String(error),
      );
      process.exitCode = 1;
      // Preserve this private directory for diagnosis instead of deleting files under a live server.
      started = true;
    }
    if (
      !(await readFile(join(data, 'postmaster.pid'), 'utf8').then(
        () => true,
        () => false,
      ))
    )
      started = false;
  }
  if (!started) await rm(root, { recursive: true, force: true });
  process.removeListener('SIGINT', interrupt);
  process.removeListener('SIGTERM', terminate);
}
