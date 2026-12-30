import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, basename } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../', import.meta.url));

// These executable fixtures never start PostgreSQL, open a port or access an existing workspace.
const fixtureProgram = String.raw`#!/usr/bin/env node
import { appendFileSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawn } from 'node:child_process';
const name = basename(process.argv[1]);
const scenario = process.env.LEGAL_LIFECYCLE_FIXTURE_SCENARIO;
const log = process.env.LEGAL_LIFECYCLE_FIXTURE_LOG;
const record = (value) => appendFileSync(log, value + '\n');
if (name === 'postgres') {
  console.log('postgres (PostgreSQL) 17.0');
  process.exit(0);
}
record('pid\t' + process.pid);
const data = process.argv[process.argv.indexOf('-D') + 1];
if (name === 'initdb') {
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, 'PG_VERSION'), '17\n');
  record('init\t' + data);
  if (scenario === 'foreign-pid') writeFileSync(join(data, 'postmaster.pid'), '12345\n' + data + '\n');
  if (scenario === 'interrupt-init') {
    const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'legal-lifecycle-owned-grandchild'], { stdio: 'ignore' });
    record('grandchild\t' + grandchild.pid);
    let cancelled = false;
    let ended = false;
    grandchild.once('exit', () => { ended = true; if (cancelled) process.exit(0); });
    process.on('SIGTERM', () => { cancelled = true; if (ended) process.exit(0); });
    record('ready');
    setInterval(() => {}, 1000);
  } else process.exit(0);
} else {
  const operation = process.argv.at(-1);
  record(operation + '\t' + data);
  if (operation === 'start') {
    const directory = scenario === 'wrong-pid' ? '/not-owned' : data;
    writeFileSync(join(data, 'postmaster.pid'), '12345\n' + directory + '\n');
    if (scenario === 'interrupt-start') {
      process.on('SIGTERM', () => process.exit(0));
      record('ready');
      setInterval(() => {}, 1000);
    } else process.exit(1);
  } else if (operation === 'stop') {
    if (scenario === 'stop-fails') process.exit(1);
    unlinkSync(join(data, 'postmaster.pid'));
    process.exit(0);
  } else process.exit(2);
}
`;

async function exists(path) {
  return readFile(path).then(
    () => true,
    () => false,
  );
}

async function events(log) {
  return readFile(log, 'utf8').then(
    (text) => text.trim().split('\n'),
    () => [],
  );
}

function killFixture(pid) {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    if (error?.code !== 'ESRCH') throw error;
  }
}

async function runScenario(directory, scenario) {
  const log = join(directory, `${scenario}.log`);
  const child = spawn(process.execPath, ['scripts/development.mjs', '--temporary', '--api-only'], {
    cwd: project,
    env: {
      ...process.env,
      LEGAL_POSTGRES_BIN: directory,
      LEGAL_LIFECYCLE_FIXTURE_SCENARIO: scenario,
      LEGAL_LIFECYCLE_FIXTURE_LOG: log,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Consume output without logging process output, connection data or inherited environment.
  child.stdout.resume();
  child.stderr.resume();
  const completion = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Lifecycle fixture timed out')), 10_000);
  });
  let data;
  try {
    if (scenario.startsWith('interrupt-')) {
      for (let attempt = 0; attempt < 150; attempt++) {
        if ((await events(log)).includes('ready')) break;
        await delay(20);
      }
      assert.ok(
        (await events(log)).includes('ready'),
        'Fixture must reach its interruptible phase',
      );
      child.kill('SIGTERM');
    }
    const code = await Promise.race([completion, timeout]);
    const recorded = await events(log);
    data = recorded.find((line) => line.startsWith('init\t'))?.slice(5);
    assert.ok(data, 'Fixture must report only its newly initialized data path');
    assert.equal(basename(data), 'postgres');
    assert.ok(basename(dirname(data)).startsWith('legal-workbench-browser-'));
    const operations = recorded.map((line) => line.split('\t')[0]);
    const pidExists = await exists(join(data, 'postmaster.pid'));
    const stateExists = await readFile(join(data, 'PG_VERSION')).then(
      () => true,
      () => false,
    );
    assert.equal(code, scenario.startsWith('interrupt-') ? 143 : 1);
    if (scenario === 'start-fails' || scenario === 'interrupt-start') {
      assert.ok(
        operations.includes('stop'),
        'Failed or interrupted readiness must stop its owned daemon',
      );
      assert.equal(stateExists, false, 'Verified stopped temporary data should be removed');
    }
    if (['stop-fails', 'foreign-pid', 'wrong-pid'].includes(scenario)) {
      assert.ok(pidExists && stateExists, 'Unverified or unowned data must be preserved');
    }
    if (scenario === 'foreign-pid' || scenario === 'wrong-pid') {
      assert.ok(
        !operations.includes('stop'),
        'A mismatched or pre-existing PID must never be stopped',
      );
    }
    if (scenario === 'interrupt-init') {
      assert.ok(
        !operations.includes('start'),
        'Cancellation must never advance into PostgreSQL startup',
      );
      assert.equal(stateExists, false);
      const grandchild = recorded.find((line) => line.startsWith('grandchild\t'))?.slice(11);
      assert.ok(grandchild);
      const alive = await readFile(`/proc/${grandchild}/stat`).then(
        () => true,
        () => false,
      );
      assert.equal(alive, false, 'Owned process-group descendants must be terminated and reaped');
    }
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await completion;
    }
    // A failed assertion must not leave one of these owned fixture processes behind.
    const recorded = await events(log);
    for (const entry of recorded) {
      if (!/^(pid|grandchild)\t[1-9][0-9]*$/.test(entry)) continue;
      const pid = Number(entry.split('\t')[1]);
      const command = await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '');
      if (command.includes(directory) || command.includes('legal-lifecycle-owned-grandchild')) {
        killFixture(pid);
      }
    }
    data ??= recorded.find((line) => line.startsWith('init\t'))?.slice(5);
    // Retained data here belongs to fake binaries only, never a running PostgreSQL server.
    if (
      data &&
      basename(data) === 'postgres' &&
      basename(dirname(data)).startsWith('legal-workbench-browser-')
    ) {
      await rm(dirname(data), { recursive: true, force: true });
    }
  }
}

test('development launcher cancellation and owned database cleanup', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'legal-launcher-fixture-'));
  try {
    for (const name of ['postgres', 'initdb', 'pg_ctl']) {
      // .mjs suffix is unnecessary: this package uses explicit import syntax and Node 24 detects ESM.
      await writeFile(join(directory, name), fixtureProgram, { mode: 0o700 });
    }
    for (const scenario of [
      'start-fails',
      'stop-fails',
      'interrupt-init',
      'interrupt-start',
      'foreign-pid',
      'wrong-pid',
    ]) {
      await t.test(scenario, () => runScenario(directory, scenario));
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
