import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { pdfParserInvocation } from '../apps/server/dist/infrastructure/documents/pdf-parser-sandbox.js';
import { loadPdfRuntime } from '../apps/server/dist/infrastructure/documents/pdf-runtime.js';
import {
  runPdfProcess,
  PdfProcessError,
} from '../apps/server/dist/infrastructure/documents/pdf-process.js';

const repo = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2),
  options = {};
for (let i = 0; i < args.length; i += 2) {
  if (
    !['--runtime', '--configuration', '--profile', '--report', '--trusted-bootstrap'].includes(
      args[i],
    ) ||
    !args[i + 1] ||
    Object.hasOwn(options, args[i])
  )
    throw new Error('Invalid PDF control arguments.');
  options[args[i]] = args[i + 1];
}
if (
  !isAbsolute(options['--runtime'] ?? '') ||
  !isAbsolute(options['--report'] ?? '') ||
  !/^[a-f0-9]{64}$/.test(options['--configuration'] ?? '') ||
  !['native', 'container'].includes(options['--profile'])
)
  throw new Error('Invalid PDF control arguments.');
const profile =
  options['--profile'] === 'native' ? 'linux-bubblewrap-v1' : 'linux-container-bubblewrap-v1';
const directory = await mkdtemp(join(tmpdir(), 'owned-product-pdf-controls-'));
const report = {
  schemaVersion: 1,
  scope:
    'Separate confined actual-product-source constructor/resource controls; not factory operation dispatch',
  configurationSha256: options['--configuration'],
  profile,
  results: [],
  failures: [],
};
try {
  execFileSync(
    '/usr/bin/python3',
    ['-I', '-S', '-B', join(repo, 'scripts/pdf-runtime-corpus.py'), directory],
    { env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const runtime = await loadPdfRuntime(
    options['--runtime'],
    options['--configuration'],
    profile,
    options['--trusted-bootstrap'],
  );
  const configuration = runtime.configuration.configuration;
  const source = join(repo, 'scripts/pdf-runtime-controls.py');
  report.testCompositionSha256 = createHash('sha256')
    .update(await readFile(source))
    .digest('hex');
  report.productWorkerSha256 = configuration.closure.find((file) => file.role === 'worker').sha256;
  const constructorCases = [
    ['plain', 'original', false],
    ['password', 'original', true],
    ['aes256-password', 'shared', true],
    ['aes256-empty-password', 'shared', true],
  ];
  const cases = [
    ...constructorCases.map(([id, corpus, encrypted]) => ({
      id: 'constructor:' + id,
      operation: 'constructor',
      fixture: join(directory, corpus + '--' + id + '.pdf'),
      encrypted,
    })),
    ...['runtime', 'delay', 'cpu', 'memory', 'stdout', 'stderr'].map((operation) => ({
      id: 'resource:' + operation,
      operation,
    })),
  ];
  for (const item of cases) {
    const started = Date.now(),
      result = { id: item.id };
    try {
      const originalInvocation = await pdfParserInvocation(runtime);
      const tail = profile === 'linux-bubblewrap-v1' ? 6 : 3;
      const argv = originalInvocation.arguments.slice(0, -tail);
      const index = argv.indexOf('--remount-ro');
      assert.ok(index > 0);
      argv.splice(index, 0, '--ro-bind', source, '/pdf-runtime-control.py');
      const minor = configuration.python.version.split('.').slice(0, 2).join('.');
      argv.push(
        '/usr/bin/python' + minor,
        '-I',
        '-S',
        '-B',
        '/pdf-runtime-control.py',
        item.operation,
        runtime.configuration.sha256,
      );
      let outcome;
      try {
        const value = await runPdfProcess(
          { ...originalInvocation, arguments: argv },
          item.fixture ? await readFile(item.fixture) : new Uint8Array(),
        );
        outcome = {
          code: value.code,
          stderrBytes: value.errors.length,
          value: value.output.length ? JSON.parse(value.output.toString('utf8')) : null,
        };
      } catch (error) {
        if (!(error instanceof PdfProcessError)) throw error;
        outcome = { error: error.code };
      }
      result.outcome = outcome;
      if (item.operation === 'delay') assert.equal(outcome.error, 'PDF_TIMEOUT');
      else if (item.operation === 'stdout' || item.operation === 'stderr')
        assert.equal(outcome.error, 'PDF_OUTPUT_LIMIT');
      else if (item.operation === 'cpu') {
        assert.ok(outcome.code === 137 || outcome.code === 152);
        assert.equal(outcome.stderrBytes, 0);
        assert.ok(Date.now() - started >= 2500 && Date.now() - started < 5000);
      } else {
        assert.equal(outcome.code, 0);
        assert.equal(outcome.stderrBytes, 0);
        if (item.operation === 'constructor')
          assert.deepEqual(outcome.value, {
            classification: item.encrypted
              ? 'declared-encrypted-before-verification'
              : 'unencrypted',
            verificationCalls: 0,
          });
        else if (item.operation === 'memory')
          assert.deepEqual(outcome.value, { resource: 'memory-limit' });
        else
          assert.deepEqual(outcome.value, {
            checks: {
              writeDenied: true,
              socketDenied: true,
              forkDenied: true,
              hostHomeAbsent: true,
              procPolicy: true,
            },
          });
      }
      result.accepted = true;
    } catch {
      result.accepted = false;
      report.failures.push(item.id);
    }
    result.elapsedMs = Date.now() - started;
    report.results.push(result);
  }
} catch {
  report.failures.push('setup');
} finally {
  await rm(directory, { recursive: true, force: true });
  await writeFile(options['--report'], JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
}
console.log(JSON.stringify({ controls: report.results.length, failures: report.failures }));
if (report.failures.length) process.exitCode = 1;
