import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  browserParserProfile,
  parseBrowserArguments,
  spawnOwnedProcess,
  stopOwnedProcess,
} from './browser-tests.mjs';
import {
  browserCohorts,
  manualBrowserReportTag,
  assessmentBrowserReportTag,
  runBrowserCohorts,
} from './browser-cohorts.mjs';

test('development parser is explicit and limited to the preview browser files', () => {
  const preview = { LEGAL_BROWSER_PREVIEW_PROOF: '1' };
  const files = [
    'tests/browser/sample-matter.spec.ts',
    'tests/browser/preview-provider.spec.ts',
    'tests/browser/preview-pdf-text.spec.ts',
  ];
  const profile = (args, env = preview) => browserParserProfile(parseBrowserArguments(args), env);
  assert.equal(profile([], {}), 'linux-bubblewrap-v1');
  assert.equal(profile(files, {}), 'linux-bubblewrap-v1');
  assert.equal(profile(files), 'development-subprocess-v1');
  assert.equal(profile(['--project=vite-chromium', files[0]]), 'development-subprocess-v1');
  for (const args of [
    [],
    ['--project=built-chromium'],
    ['tests/browser/*'],
    ['--assessment-fixture', ...files],
    ['--candidate-fixture', ...files],
    [...files, 'tests/browser/journey.spec.ts'],
  ])
    assert.throws(() => profile(args), /explicit preview/);
  for (const key of ['LEGAL_BROWSER_PDF_PROOF', 'LEGAL_BROWSER_ORIGINAL_PDF_PROOF'])
    assert.throws(() => profile(files, { ...preview, [key]: '1' }), /explicit preview/);
});

test('default manual coverage partitions complete owned built, Vite and forwarded lifecycles', () => {
  const expected = [
    ['--project=built-chromium'],
    ['--project=vite-chromium', '--shard=1/2'],
    ['--project=vite-chromium', '--shard=2/2'],
    ['--project=forwarded-chromium'],
  ];
  for (const input of [[], ['--']])
    assert.deepEqual(browserCohorts(parseBrowserArguments(input)), expected);
  for (const input of [
    ['--project=built-chromium'],
    ['--project', 'vite-chromium', '--grep', 'exact saved result'],
    ['tests/browser/published-table.spec.ts'],
    ['--grep', 'lost reply'],
    ['--project=built-chromium', '--project=vite-chromium'],
  ]) {
    const original = [...input];
    assert.deepEqual(browserCohorts(parseBrowserArguments(input)), [original]);
    assert.deepEqual(input, original);
  }
  for (const flag of ['--candidate-fixture']) {
    assert.deepEqual(browserCohorts(parseBrowserArguments([flag])), [[flag]]);
    assert.deepEqual(
      browserCohorts(parseBrowserArguments([flag, '--', '--grep', 'owned progress'])),
      [[flag, '--grep', 'owned progress']],
    );
  }
});

test('Vite shard reports are distinct closed names and explicit scoped requests keep their exact arguments', () => {
  for (const index of [1, 2]) {
    const shard = `${index}/2`;
    const expected = `manual-vite-${index}-of-2`;
    for (const selector of [[`--shard=${shard}`], ['--shard', shard]]) {
      const args = ['--project=vite-chromium', ...selector, '--grep', 'owned unchanged case'];
      assert.equal(manualBrowserReportTag(args), expected);
      assert.deepEqual(browserCohorts(parseBrowserArguments(args)), [args]);
    }
  }
  for (const args of [
    ['--project=vite-chromium', '--shard=1/3'],
    ['--project=vite-chromium', '--shard=../../outside'],
    ['--project=vite-chromium', '--shard=1/2', '--shard=2/2'],
    ['--project=vite-chromium', '--shard'],
    ['--project=built-chromium', '--shard=1/2'],
  ])
    assert.equal(manualBrowserReportTag(args), 'manual');
});

test('assessment, assistant and retrieval cohorts isolate retained holds without enlarging the synthetic budget', () => {
  for (const args of [
    [],
    ['--grep', 'owned progress'],
    ['tests/browser/assessment-table-assistance-batches.spec.ts'],
  ]) {
    const original = [...args];
    assert.deepEqual(
      browserCohorts(parseBrowserArguments(['--assessment-fixture', ...args])),
      [
        'built',
        'vite',
        'forwarded',
        'batch-built',
        'batch-vite',
        'assistant-built',
        'assistant-vite',
        'assistant-forwarded',
        'retrieval-built',
        'retrieval-vite',
        'retrieval-forwarded',
        'conversation-built',
        'conversation-vite',
        'conversation-forwarded',
        'conversation-notes-built',
        'conversation-notes-vite',
        'conversation-notes-forwarded',
      ].map((surface) => ['--assessment-fixture', `--project=${surface}-chromium`, ...args]),
    );
    assert.deepEqual(args, original);
  }
  for (const args of [
    ['--project=built-chromium'],
    ['--project', 'vite-chromium', '--grep', 'owned progress'],
    ['--project=built-chromium', '--project=vite-chromium'],
    ['--project=batch-built-chromium'],
    ['--project=retrieval-built-chromium'],
    ['--project=conversation-built-chromium'],
    ['--project', 'conversation-forwarded-chromium'],
    ['--project', 'retrieval-vite-chromium', '--grep', 'exact preview'],
    [
      '--project',
      'batch-vite-chromium',
      'tests/browser/assessment-table-assistance-batches.spec.ts',
    ],
  ])
    assert.deepEqual(browserCohorts(parseBrowserArguments(['--assessment-fixture', ...args])), [
      ['--assessment-fixture', ...args],
    ]);
});

test('cohort scheduling awaits complete cleanup, preserves the plan and stops on any nonzero outcome', async () => {
  const plan = browserCohorts(parseBrowserArguments([]));
  const original = globalThis.structuredClone(plan);
  const events = [];
  assert.equal(
    await runBrowserCohorts(plan, async (args) => {
      const name = args.join(' ');
      events.push(`start:${name}`);
      args.push('--owned-stand-in-only');
      try {
        return 0;
      } finally {
        await Promise.resolve();
        events.push(`clean:${name}`);
      }
    }),
    0,
  );
  assert.deepEqual(
    events,
    original.flatMap((args) => [`start:${args.join(' ')}`, `clean:${args.join(' ')}`]),
  );
  assert.deepEqual(plan, original);
  for (const status of [1, 7, 130, 143]) {
    const seen = [];
    assert.equal(
      await runBrowserCohorts(plan, async (args) => {
        seen.push(args[0]);
        return seen.length === 2 ? status : 0;
      }),
      status,
    );
    assert.deepEqual(
      seen,
      original.slice(0, 2).map(([name]) => name),
    );
  }
});

test('a lifecycle or cleanup rejection prevents later private fixture startup', async () => {
  for (const phase of ['run', 'cleanup']) {
    const seen = [];
    await assert.rejects(
      runBrowserCohorts(browserCohorts(parseBrowserArguments([])), async (args) => {
        seen.push(args[0]);
        const cleanup = async () => {
          await Promise.resolve();
          seen.push('cleanup');
          if (phase === 'cleanup') throw new Error('Owned cleanup refusal');
        };
        try {
          if (phase === 'run') throw new Error('Owned lifecycle refusal');
          return 0;
        } finally {
          await cleanup();
        }
      }),
      /Owned (?:lifecycle|cleanup) refusal/,
    );
    assert.deepEqual(seen, ['--project=built-chromium', 'cleanup']);
  }
});

test('report namespaces derive only from one exact known project, never arbitrary CLI paths', () => {
  for (const [project, tag] of [
    ['built-chromium', 'manual-built'],
    ['vite-chromium', 'manual-vite'],
    ['forwarded-chromium', 'manual-forwarded'],
  ]) {
    assert.equal(manualBrowserReportTag([`--project=${project}`]), tag);
    assert.equal(manualBrowserReportTag(['--project', project]), tag);
    assert.equal(
      assessmentBrowserReportTag([`--project=${project}`]),
      tag.replace('manual', 'assessments'),
    );
  }
  for (const surface of ['built', 'vite']) {
    const selector = `--project=batch-${surface}-chromium`;
    assert.equal(assessmentBrowserReportTag([selector]), `assessments-batches-${surface}`);
    assert.equal(
      assessmentBrowserReportTag(['--project', `batch-${surface}-chromium`]),
      `assessments-batches-${surface}`,
    );
    assert.equal(manualBrowserReportTag([selector]), 'manual');
  }
  for (const surface of ['built', 'vite', 'forwarded']) {
    const project = `assistant-${surface}-chromium`;
    assert.equal(assessmentBrowserReportTag([`--project=${project}`]), `assistant-${surface}`);
    assert.equal(assessmentBrowserReportTag(['--project', project]), `assistant-${surface}`);
    assert.equal(manualBrowserReportTag([`--project=${project}`]), 'manual');
    const retrievalProject = `retrieval-${surface}-chromium`;
    assert.equal(
      assessmentBrowserReportTag([`--project=${retrievalProject}`]),
      `retrieval-${surface}`,
    );
    assert.equal(
      assessmentBrowserReportTag(['--project', retrievalProject]),
      `retrieval-${surface}`,
    );
    assert.equal(manualBrowserReportTag([`--project=${retrievalProject}`]), 'manual');
    const conversationProject = `conversation-${surface}-chromium`;
    assert.equal(
      assessmentBrowserReportTag([`--project=${conversationProject}`]),
      `conversation-${surface}`,
    );
    assert.equal(
      assessmentBrowserReportTag(['--project', conversationProject]),
      `conversation-${surface}`,
    );
    assert.equal(manualBrowserReportTag([`--project=${conversationProject}`]), 'manual');
    const noteProject = `conversation-notes-${surface}-chromium`;
    assert.equal(
      assessmentBrowserReportTag([`--project=${noteProject}`]),
      `conversation-notes-${surface}`,
    );
    assert.equal(
      assessmentBrowserReportTag(['--project', noteProject]),
      `conversation-notes-${surface}`,
    );
    assert.equal(manualBrowserReportTag([`--project=${noteProject}`]), 'manual');
  }
  for (const args of [
    [],
    ['--grep', 'exact'],
    ['--project'],
    ['--project=../../elsewhere'],
    ['--project=*-chromium'],
    ['--project=__proto__'],
    ['--project=constructor'],
    ['--project=built-chromium', '--project=vite-chromium'],
  ]) {
    assert.equal(manualBrowserReportTag(args), 'manual');
    assert.equal(assessmentBrowserReportTag(args), 'assessments');
  }
});

test(
  'actual config partitions assessment batches with independent reports, stable worker outputs and unchanged limits',
  { timeout: 10_000 },
  async (t) => {
    const config = new URL('../playwright.config.ts', import.meta.url).href;
    const cases = [
      { kind: 'built', project: 'built-chromium', tag: 'manual-built' },
      { kind: 'vite', project: 'vite-chromium', tag: 'manual-vite' },
      { kind: 'forwarded', project: 'forwarded-chromium', tag: 'manual-forwarded' },
      {
        kind: 'assessments',
        assessment: true,
        project: 'built-chromium',
        tag: 'assessments-built',
      },
      {
        kind: 'batch-built',
        assessment: true,
        project: 'batch-built-chromium',
        tag: 'assessments-batches-built',
      },
      {
        kind: 'batch-vite',
        assessment: true,
        project: 'batch-vite-chromium',
        tag: 'assessments-batches-vite',
      },
      ...['built', 'vite', 'forwarded'].map((surface) => ({
        kind: `assistant-${surface}`,
        assessment: true,
        project: `assistant-${surface}-chromium`,
        tag: `assistant-${surface}`,
      })),
      ...['built', 'vite', 'forwarded'].map((surface) => ({
        kind: `retrieval-${surface}`,
        assessment: true,
        project: `retrieval-${surface}-chromium`,
        tag: `retrieval-${surface}`,
      })),
      ...['built', 'vite', 'forwarded'].map((surface) => ({
        kind: `conversation-${surface}`,
        assessment: true,
        project: `conversation-${surface}-chromium`,
        tag: `conversation-${surface}`,
      })),
      ...['built', 'vite', 'forwarded'].map((surface) => ({
        kind: `conversation-notes-${surface}`,
        assessment: true,
        project: `conversation-notes-${surface}-chromium`,
        tag: `conversation-notes-${surface}`,
      })),
      { kind: 'candidates', candidate: true, project: 'built-chromium', tag: 'candidates' },
      { kind: 'worker-manual', tag: 'manual' },
      { kind: 'worker-assessments', assessment: true, tag: 'assessments' },
    ];
    const source = [
      "process.env.LEGAL_BROWSER_WS_ENDPOINT = 'ws://127.0.0.1:32123/owned-config';",
      `const url = ${JSON.stringify(config)};`,
      `const cases = ${JSON.stringify(cases)};`,
      'const results = [];',
      'for (const [index,entry] of cases.entries()) {',
      ' delete process.env.LEGAL_BROWSER_ASSESSMENT_FIXTURE;',
      ' delete process.env.LEGAL_BROWSER_CANDIDATE_FIXTURE;',
      " if (entry.assessment) process.env.LEGAL_BROWSER_ASSESSMENT_FIXTURE = '1';",
      " if (entry.candidate) process.env.LEGAL_BROWSER_CANDIDATE_FIXTURE = '1';",
      " process.argv = [process.execPath, 'owned-config', ...(entry.project ? ['--project=' + entry.project] : [])];",
      " const { default: value } = await import(url + '?owned-case=' + index);",
      ' results.push({ ...entry, timeout: value.globalTimeout, workers: value.workers, retries: value.retries, output: value.outputDir, reporters: value.reporter.slice(1), projectOutputs: value.projects.map(project => ({ name: project.name, output: project.outputDir ?? value.outputDir })), projects:value.projects.map(project=>({name:project.name,match:project.testMatch,ignore:project.testIgnore})) });',
      '}',
      'process.stdout.write(JSON.stringify(results));',
    ].join('\n');
    const record = own(t, source);
    let output = '';
    record.child.stdout.on('data', (chunk) => {
      output += chunk.toString('utf8');
    });
    assert.deepEqual(await bounded(record.exited, 'Config-only fixture did not exit'), {
      code: 0,
      signal: null,
    });
    const results = JSON.parse(output);
    assert.equal(results.length, cases.length);
    for (const result of results) {
      const manual = !result.assessment && !result.candidate;
      assert.equal(result.timeout, (manual ? 12 : 8) * 60_000);
      assert.equal(result.workers, 1);
      assert.equal(result.retries, 0);
      assert.equal(result.output, `./test-results/browser-${result.tag}`);
      assert.deepEqual(result.reporters, [
        ['html', { outputFolder: `./playwright-report/${result.tag}`, open: 'never' }],
        ['json', { outputFile: `./test-results/browser-${result.tag}-summary.json` }],
      ]);
      const expectedOutputs = ['built', 'vite'].map((surface) => ({
        name: `${surface}-chromium`,
        output:
          manual || result.assessment
            ? `./test-results/browser-${manual ? 'manual' : 'assessments'}-${surface}`
            : `./test-results/browser-${result.tag}`,
      }));
      if (result.assessment)
        expectedOutputs.push(
          ...['built', 'vite'].map((surface) => ({
            name: `batch-${surface}-chromium`,
            output: `./test-results/browser-assessments-batches-${surface}`,
          })),
        );
      if (result.assessment)
        expectedOutputs.push(
          ...['built', 'vite', 'forwarded'].map((surface) => ({
            name: `assistant-${surface}-chromium`,
            output: `./test-results/browser-assistant-${surface}`,
          })),
        );
      if (result.assessment)
        expectedOutputs.push(
          ...['built', 'vite', 'forwarded'].map((surface) => ({
            name: `retrieval-${surface}-chromium`,
            output: `./test-results/browser-retrieval-${surface}`,
          })),
        );
      if (result.assessment)
        expectedOutputs.push(
          ...['built', 'vite', 'forwarded'].map((surface) => ({
            name: `conversation-${surface}-chromium`,
            output: `./test-results/browser-conversation-${surface}`,
          })),
        );
      if (result.assessment)
        expectedOutputs.push(
          ...['built', 'vite', 'forwarded'].map((surface) => ({
            name: `conversation-notes-${surface}-chromium`,
            output: `./test-results/browser-conversation-notes-${surface}`,
          })),
        );
      expectedOutputs.push({
        name: 'forwarded-chromium',
        output:
          manual || result.assessment
            ? `./test-results/browser-${manual ? 'manual' : 'assessments'}-forwarded`
            : `./test-results/browser-${result.tag}`,
      });
      assert.deepEqual(result.projectOutputs, expectedOutputs);
      if (result.assessment) {
        for (const surface of ['built', 'vite']) {
          const regular = result.projects.find((project) => project.name === `${surface}-chromium`);
          assert.equal(regular.match, '**/assessment*.spec.ts');
          assert.deepEqual(regular.ignore, [
            '**/assessment-forwarded.spec.ts',
            '**/assessment-table-assistance-batches.spec.ts',
          ]);
          const batch = result.projects.find(
            (project) => project.name === `batch-${surface}-chromium`,
          );
          assert.equal(batch.match, '**/assessment-table-assistance-batches.spec.ts');
          assert.equal(batch.ignore, undefined);
        }
        assert.equal(
          result.projects.find((project) => project.name === 'forwarded-chromium').match,
          '**/assessment-forwarded.spec.ts',
        );
        for (const surface of ['built', 'vite', 'forwarded']) {
          assert.equal(
            result.projects.find((project) => project.name === `assistant-${surface}-chromium`)
              .match,
            surface === 'forwarded' ? '**/assistant-forwarded.spec.ts' : '**/assistant.spec.ts',
          );
          assert.equal(
            result.projects.find((project) => project.name === `retrieval-${surface}-chromium`)
              .match,
            surface === 'forwarded'
              ? '**/assistant-retrieval-forwarded.spec.ts'
              : '**/assistant-retrieval.spec.ts',
          );
        }
        for (const surface of ['built', 'vite', 'forwarded']) {
          assert.equal(
            result.projects.find((project) => project.name === `conversation-${surface}-chromium`)
              .match,
            surface === 'forwarded'
              ? '**/assistant-conversations-forwarded.spec.ts'
              : '**/assistant-conversations.spec.ts',
          );
        }
        for (const surface of ['built', 'vite', 'forwarded']) {
          assert.equal(
            result.projects.find(
              (project) => project.name === `conversation-notes-${surface}-chromium`,
            ).match,
            surface === 'forwarded'
              ? '**/assistant-conversation-notes-forwarded.spec.ts'
              : '**/assistant-conversation-notes.spec.ts',
          );
        }
        assert.equal(result.projects.length, 17);
      } else {
        assert.equal(result.projects.length, 3);
        assert.equal(
          result.projects.some((project) => project.name.startsWith('batch-')),
          false,
        );
      }
    }
    // Workers reload without master CLI selectors; every project still owns the same output.
    for (const master of results.filter((result) => !result.assessment && !result.candidate))
      assert.deepEqual(
        master.projectOutputs,
        results.find((result) => result.kind === 'worker-manual').projectOutputs,
      );
    for (const master of results.filter((result) => result.assessment))
      assert.deepEqual(
        master.projectOutputs,
        results.find((result) => result.kind === 'worker-assessments').projectOutputs,
      );
  },
);

test('package-script separators preserve exact candidate and assessment Playwright filters', () => {
  const filters = ['--project=built-chromium', '--grep', 'queued progress'];
  for (const flag of ['--candidate-fixture', '--assessment-fixture']) {
    for (const input of [
      [flag, '--', ...filters],
      ['--', flag, ...filters],
      [flag, ...filters],
    ]) {
      const original = [...input];
      assert.deepEqual(parseBrowserArguments(input), {
        args: filters,
        candidateFixture: flag === '--candidate-fixture',
        assessmentFixture: flag === '--assessment-fixture',
      });
      assert.deepEqual(input, original);
    }
  }
  assert.deepEqual(parseBrowserArguments(['--', ...filters]), {
    args: filters,
    candidateFixture: false,
    assessmentFixture: false,
  });
});

test('a fixture separator cannot bypass committed headless configuration or fixture exclusivity', () => {
  for (const flag of ['--candidate-fixture', '--assessment-fixture']) {
    for (const forbidden of ['-c', '--config=other.ts', '--headed', '--debug', '--ui'])
      assert.throws(
        () => parseBrowserArguments([flag, '--', '--project=built-chromium', forbidden]),
        /committed headless configuration/,
      );
    assert.throws(
      () => parseBrowserArguments([flag, '--', flag]),
      /only one owned browser fixture/,
    );
  }
  assert.throws(
    () => parseBrowserArguments(['--candidate-fixture', '--', '--assessment-fixture']),
    /only one owned browser fixture/,
  );
});

async function bounded(promise, label, timeoutMs = 5000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function ready(record) {
  return bounded(
    new Promise((accept, reject) => {
      let output = '';
      assert.ok(record.child.stdout, 'Owned fixture needs captured stdout');
      record.child.stdout.on('data', (bytes) => {
        output += bytes.toString('utf8');
        if (output.includes('fixture-ready')) accept();
      });
      void record.exited.then(
        () => reject(new Error('Owned fixture exited before readiness')),
        reject,
      );
    }),
    'Owned fixture did not become ready',
  );
}

async function running(pid) {
  try {
    process.kill(pid, 0);
    if (process.platform === 'linux') {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
      const state = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0];
      return state !== 'Z' && state !== 'X';
    }
    return true;
  } catch (error) {
    if (error.code === 'ESRCH' || error.code === 'ENOENT') return false;
    throw error;
  }
}

async function stopped(pid) {
  const deadline = Date.now() + 2000;
  while (await running(pid)) {
    assert.ok(Date.now() < deadline, 'An owned fixture process remained running');
    await delay(10);
  }
}

function own(t, source) {
  const record = spawnOwnedProcess(process.execPath, ['--input-type=module', '-e', source], {
    stdio: 'pipe',
  });
  t.after(async () => {
    try {
      await stopOwnedProcess(record, { graceMs: 100, killMs: 1500 });
    } catch (error) {
      // A lifecycle implementation failure must still remove only this fixture's owned group.
      const pid = record.child.pid;
      if (pid && pid > 1) {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch (signalError) {
          if (signalError.code !== 'ESRCH') throw signalError;
        }
      }
      throw error;
    }
  });
  return record;
}

test(
  'browser controller import does not initialize a database, listener or browser',
  { timeout: 10_000 },
  async (t) => {
    const record = own(
      t,
      `await import(${JSON.stringify(new URL('./browser-tests.mjs', import.meta.url).href)});`,
    );
    assert.deepEqual(await bounded(record.exited, 'Import started unexpected runtime work'), {
      code: 0,
      signal: null,
    });
  },
);

test(
  'owned process exits retain nonzero status and repeated cleanup is harmless',
  { timeout: 10_000 },
  async (t) => {
    for (const code of [0, 7]) {
      const record = own(t, `process.exit(${code});`);
      assert.deepEqual(await bounded(record.exited, 'Owned fixture did not exit'), {
        code,
        signal: null,
      });
      await stopOwnedProcess(record);
      await stopOwnedProcess(record);
    }
  },
);

test(
  'failed executable startup rejects and never authorizes a process-group signal',
  { timeout: 10_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'legal-browser-lifecycle-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const record = spawnOwnedProcess(join(directory, 'does-not-exist'), []);
    await assert.rejects(bounded(record.exited, 'Missing executable did not reject'), Error);
    assert.equal(record.child.pid, undefined);
    await stopOwnedProcess(record);
  },
);

test(
  'group cleanup reaches descendants and escalates a TERM-resistant leader',
  { timeout: 10_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), 'legal-browser-lifecycle-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const pidsPath = join(directory, 'owned-pids.json');
    const terminatedPath = join(directory, 'descendant-terminated');
    const descendant = [
      "import { writeFileSync } from 'node:fs';",
      `process.on('SIGTERM', () => { writeFileSync(${JSON.stringify(terminatedPath)}, 'stopped'); process.exit(0); });`,
      'process.send({ ready: true });',
      'setInterval(() => {}, 1000);',
    ].join('\n');
    const leader = [
      "import { spawn } from 'node:child_process';",
      "import { writeFileSync } from 'node:fs';",
      "process.on('SIGTERM', () => {});",
      `const child = spawn(process.execPath, ['--input-type=module', '-e', ${JSON.stringify(descendant)}], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });`,
      `child.once('message', () => { writeFileSync(${JSON.stringify(pidsPath)}, JSON.stringify({ parent: process.pid, child: child.pid })); process.stdout.write('fixture-ready'); });`,
      'setInterval(() => {}, 1000);',
    ].join('\n');
    const record = own(t, leader);
    await ready(record);
    const pids = JSON.parse(await readFile(pidsPath, 'utf8'));
    assert.ok(pids.parent === record.child.pid, 'Fixture parent must match its owned process');
    assert.ok(Number.isSafeInteger(pids.child) && pids.child > 1);
    assert.ok(await running(pids.parent));
    assert.ok(await running(pids.child));
    await stopOwnedProcess(record, { graceMs: 250, killMs: 1500 });
    assert.equal(
      await readFile(terminatedPath, 'utf8'),
      'stopped',
      'SIGTERM must reach the descendant group member',
    );
    const exit = await bounded(record.exited, 'TERM-resistant fixture leader remained alive');
    assert.equal(exit.signal, 'SIGKILL');
    await stopped(pids.parent);
    await stopped(pids.child);
  },
);

test(
  'fabricated records cannot signal another group and cleanup does not affect unrelated owned work',
  { timeout: 10_000 },
  async (t) => {
    const source = "process.stdout.write('fixture-ready'); setInterval(() => {}, 1000);";
    const target = own(t, source);
    const unrelated = own(t, source);
    await Promise.all([ready(target), ready(unrelated)]);
    assert.ok(unrelated.child.pid && unrelated.child.pid > 1);
    const fabricated = { child: unrelated.child, exited: unrelated.exited };
    await assert.rejects(stopOwnedProcess(fabricated), Error);
    assert.ok(await running(unrelated.child.pid));
    await stopOwnedProcess(target);
    assert.ok(
      await running(unrelated.child.pid),
      'Stopping one group must leave the other group running',
    );
    await stopOwnedProcess(unrelated);
  },
);

/** Runs in a separate owned Node process, so real signals never target the test runner. */
async function controllerFixture({ controllerUrl, directory, mode }) {
  const { spawnOwnedProcess, stopOwnedProcess, runOwnedBrowserController } = await import(
    controllerUrl
  );
  const { writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const resources = {};
  const records = [];
  const events = [];
  const report = { cleanupCalls: 0, failures: [], cleanup: undefined };
  const fixtureReady = (record) =>
    new Promise((accept, reject) => {
      let output = '';
      record.child.stdout.on('data', (bytes) => {
        output += bytes.toString('utf8');
        if (output.includes('stand-in-ready')) accept();
      });
      void record.exited.then(() => reject(new Error('Stand-in exited early')), reject);
    });
  function assertStopped(pid) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return;
      throw error;
    }
    throw new Error('Credential-bearing fixture child is still alive');
  }
  function startStandIn(label, resistant = false) {
    const source = [
      `const fixtureMarker = ${JSON.stringify(directory)};`,
      ...(resistant ? ["process.on('SIGTERM', () => {});"] : []),
      "process.stdout.write('stand-in-ready');",
      'setInterval(() => {}, 1000);',
    ].join('\n');
    const record = spawnOwnedProcess(process.execPath, ['--input-type=module', '-e', source], {
      stdio: 'pipe',
    });
    records.push({ label, record });
    writeFileSync(
      join(directory, 'resource-pids.json'),
      JSON.stringify(records.map((item) => item.record.child.pid)),
    );
    return record;
  }
  const exitCode = await runOwnedBrowserController({
    resources,
    async start(check) {
      resources.worker = startStandIn('worker', true);
      const assessmentWorker = startStandIn('assessment-worker', true);
      resources.assessmentWorker =
        mode === 'uncertain-assessment-cleanup'
          ? { child: assessmentWorker.child, exited: assessmentWorker.exited }
          : assessmentWorker;
      resources.assessmentFixture = {
        async close({ removePrivateState }) {
          report.privateStateRemoved = removePrivateState;
          // The private provider/catalog must remain available until its credential-bearing child stops.
          for (const { label, record } of records) {
            if (label !== 'assessment-worker' || !removePrivateState) continue;
            assertStopped(record.child.pid);
          }
          events.push('assessment-fixture-close');
        },
      };
      resources.candidateFixture = {
        async close() {
          events.push('candidate-fixture-close');
          if (mode === 'uncertain-candidate-cleanup')
            throw new Error('Synthetic candidate close refusal');
        },
      };
      const browserProcess = startStandIn('browser');
      resources.browser = {
        async close() {
          events.push('browser-close');
          if (mode === 'uncertain-cleanup') throw new Error('Synthetic close refusal');
          await stopOwnedProcess(browserProcess);
        },
        async kill() {
          events.push('browser-kill');
          if (mode === 'uncertain-cleanup') throw new Error('Synthetic kill refusal');
          await stopOwnedProcess(browserProcess, { graceMs: 0 });
        },
      };
      await Promise.all(records.map((item) => fixtureReady(item.record)));
      check();
      if (mode === 'startup-failure') throw new Error('Synthetic startup refusal');
      if (mode === 'signal') {
        resources.cli = startStandIn('cli', true);
        await fixtureReady(resources.cli);
      } else {
        resources.cli = spawnOwnedProcess(process.execPath, ['-e', 'process.exit(7)']);
        records.push({ label: 'cli', record: resources.cli });
      }
      writeFileSync(
        join(directory, 'resource-pids.json'),
        JSON.stringify(records.map((item) => item.record.child.pid)),
      );
      process.stdout.write('fixture-ready');
    },
    async run() {
      const result = await resources.cli.exited;
      return result.code ?? 1;
    },
    async cleanupDatabase({ removeDatabase }) {
      report.cleanupCalls++;
      const stillRunning = records.filter(({ record }) => {
        try {
          process.kill(record.child.pid, 0);
          return true;
        } catch (error) {
          if (error.code === 'ESRCH') return false;
          throw error;
        }
      });
      report.cleanup = {
        removeDatabase,
        allResourcesStopped: stillRunning.length === 0,
        runningLabels: stillRunning.map((item) => item.label),
      };
      events.push('database-cleanup');
    },
    onFailure(interrupted) {
      report.failures.push(interrupted);
    },
  });
  // Even intentional close-refusal cases must remove their private fixture processes afterward.
  for (const { record } of records) await stopOwnedProcess(record);
  writeFileSync(join(directory, 'report.json'), JSON.stringify({ ...report, events, exitCode }));
  process.exitCode = exitCode;
}

async function orchestrationFixture(t, mode) {
  const directory = await mkdtemp(join(tmpdir(), 'legal-browser-lifecycle-'));
  const source = `(${controllerFixture.toString()})(${JSON.stringify({
    controllerUrl: new URL('./browser-tests.mjs', import.meta.url).href,
    directory,
    mode,
  })}).catch(() => { process.exitCode = 99; });`;
  const record = own(t, source);
  t.after(async () => {
    // Emergency cleanup is restricted to this fixture's private PID manifest and command marker.
    try {
      const pids = JSON.parse(await readFile(join(directory, 'resource-pids.json'), 'utf8'));
      for (const pid of pids) {
        if (!Number.isSafeInteger(pid) || pid <= 1 || !(await running(pid))) continue;
        const command = await readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '');
        if (!command.includes(directory)) continue;
        try {
          process.kill(-pid, 'SIGKILL');
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
        await stopped(pid);
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
  return {
    record,
    async report() {
      await bounded(record.exited, 'Owned controller did not finish cleanup', 12_000);
      return JSON.parse(await readFile(join(directory, 'report.json'), 'utf8'));
    },
  };
}

test(
  'controller startup failure stops acquired processes before database cleanup',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await orchestrationFixture(t, 'startup-failure');
    const report = await fixture.report();
    assert.equal(report.exitCode, 1);
    assert.equal(report.cleanupCalls, 1);
    assert.deepEqual(report.cleanup, {
      removeDatabase: true,
      allResourcesStopped: true,
      runningLabels: [],
    });
    assert.deepEqual(report.failures, [false]);
    assert.ok(report.events.indexOf('browser-close') < report.events.indexOf('database-cleanup'));
    assert.ok(
      report.events.indexOf('assessment-fixture-close') < report.events.indexOf('database-cleanup'),
    );
    assert.ok(
      report.events.indexOf('candidate-fixture-close') < report.events.indexOf('database-cleanup'),
    );
  },
);

test(
  'controller preserves a failed test exit after confirmed browser and worker shutdown',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await orchestrationFixture(t, 'test-failure');
    const report = await fixture.report();
    assert.equal(report.exitCode, 7);
    assert.equal((await fixture.record.exited).code, 7);
    assert.equal(report.cleanupCalls, 1);
    assert.deepEqual(report.cleanup, {
      removeDatabase: true,
      allResourcesStopped: true,
      runningLabels: [],
    });
  },
);

test(
  'SIGTERM interrupts a TERM-resistant test process and cleans resources before the database',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await orchestrationFixture(t, 'signal');
    await ready(fixture.record);
    process.kill(fixture.record.child.pid, 'SIGTERM');
    const report = await fixture.report();
    assert.equal(report.exitCode, 143);
    assert.equal((await fixture.record.exited).code, 143);
    assert.equal(report.cleanupCalls, 1);
    assert.deepEqual(report.cleanup, {
      removeDatabase: true,
      allResourcesStopped: true,
      runningLabels: [],
    });
  },
);

test(
  'unconfirmed browser cleanup prevents database deletion and still returns failure',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await orchestrationFixture(t, 'uncertain-cleanup');
    const report = await fixture.report();
    assert.equal(report.exitCode, 1);
    assert.equal(report.cleanupCalls, 1);
    assert.deepEqual(report.cleanup, {
      removeDatabase: false,
      allResourcesStopped: false,
      runningLabels: ['browser'],
    });
    assert.deepEqual(report.events, [
      'browser-close',
      'browser-kill',
      'assessment-fixture-close',
      'candidate-fixture-close',
      'database-cleanup',
    ]);
  },
);

test(
  'unconfirmed candidate worker shutdown refuses database deletion',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await orchestrationFixture(t, 'uncertain-candidate-cleanup');
    const report = await fixture.report();
    assert.equal(report.exitCode, 1);
    assert.equal(report.cleanup.removeDatabase, false);
    assert.ok(
      report.events.indexOf('candidate-fixture-close') < report.events.indexOf('database-cleanup'),
    );
  },
);

test(
  'unconfirmed assessment worker shutdown preserves private fixture state and refuses database deletion',
  { timeout: 20_000 },
  async (t) => {
    const fixture = await orchestrationFixture(t, 'uncertain-assessment-cleanup');
    const report = await fixture.report();
    assert.equal(report.exitCode, 1);
    assert.equal(report.privateStateRemoved, false);
    assert.deepEqual(report.cleanup, {
      removeDatabase: false,
      allResourcesStopped: false,
      runningLabels: ['assessment-worker'],
    });
    assert.ok(report.events.includes('assessment-fixture-close'));
  },
);
