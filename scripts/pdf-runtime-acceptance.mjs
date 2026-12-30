import assert from 'node:assert/strict';
import { TextDecoder } from 'node:util';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import {
  createPdfDocumentExtractor,
  PdfExtractionError,
} from '../apps/server/dist/infrastructure/documents/pdf-extractor.js';
import { loadPdfRuntime } from '../apps/server/dist/infrastructure/documents/pdf-runtime.js';
import { inspectPdfRuntimeCapability } from '../apps/server/dist/infrastructure/documents/pdf-capability.js';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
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
    throw new Error('Invalid PDF acceptance arguments.');
  options[args[i]] = args[i + 1];
}
if (
  !isAbsolute(options['--runtime'] ?? '') ||
  !isAbsolute(options['--report'] ?? '') ||
  !/^[a-f0-9]{64}$/.test(options['--configuration'] ?? '') ||
  !['native', 'container'].includes(options['--profile'])
)
  throw new Error('Invalid PDF acceptance arguments.');
const profile =
  options['--profile'] === 'native' ? 'linux-bubblewrap-v1' : 'linux-container-bubblewrap-v1';
const directory = await mkdtemp(join(tmpdir(), 'owned-product-pdf-corpus-'));
const report = {
  schemaVersion: 1,
  scope: 'Actual product PDF factory equality to frozen proof; not product intake/adoption',
  profile,
  configurationSha256: options['--configuration'],
  results: [],
  failures: [],
  independentUnderlyingProofControls:
    'The prior 4 constructor and 6 resource checks are not counted as factory cases.',
};
try {
  execFileSync(
    '/usr/bin/python3',
    ['-I', '-S', '-B', join(repo, 'scripts/pdf-runtime-corpus.py'), directory],
    { env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const goldenBytes = await readFile(join(repo, 'services/documents/pdf/acceptance-golden.json'));
  const golden = JSON.parse(goldenBytes);
  assert.equal(golden.cases.length, 28);
  report.goldenSha256 = hash(goldenBytes);
  report.referenceCommit = golden.referenceCommit;
  report.capability = await inspectPdfRuntimeCapability(
    options['--runtime'],
    options['--configuration'],
    profile,
    options['--trusted-bootstrap'],
  );
  assert.equal(report.capability.available, true);
  const runtime = await loadPdfRuntime(
    options['--runtime'],
    options['--configuration'],
    profile,
    options['--trusted-bootstrap'],
  );
  const extract = createPdfDocumentExtractor(runtime);
  for (const item of golden.cases) {
    const started = Date.now();
    const result = { id: item.id, corpus: item.corpus, inputSha256: item.inputSha256 };
    try {
      const original = await readFile(join(directory, item.corpus + '--' + item.id + '.pdf'));
      assert.equal(hash(original), item.inputSha256);
      let actual;
      try {
        const value = await extract(original),
          text = Buffer.from(value.normalizedText, 'utf8');
        const spans = value.pages.map((page) => {
          let end = Math.min(page.startByte + 48, page.endByte);
          while (end > page.startByte) {
            try {
              new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
                text.subarray(page.startByte, end),
              );
              break;
            } catch {
              end--;
            }
          }
          return {
            page: page.page,
            startByte: page.startByte,
            endByte: end,
            textSha256: hash(text.subarray(page.startByte, end)),
          };
        });
        actual = {
          textSha256: value.textSha256,
          textBytes: text.length,
          pages: value.pages,
          warnings: value.warnings,
          resolvedPageSpans: spans,
        };
      } catch (error) {
        if (!(error instanceof PdfExtractionError)) throw error;
        actual = { error: error.code };
      }
      result.actual = actual;
      assert.deepEqual(actual, item.expected);
      result.accepted = true;
    } catch {
      result.accepted = false;
      report.failures.push(item.id);
    }
    result.elapsedMs = Date.now() - started;
    report.results.push(result);
  }
  // 7.4.2 emits no terminal LF for this fixture. The frozen 'over' case now sits at
  // exactly 2 MiB. Move one padding byte into its text operand without shifting xref.
  const boundary = await readFile(join(directory, 'shared--text-over-2mib.pdf'));
  const suffix = 'A) Tj T* ET\n \nendstream';
  const position = boundary.indexOf(suffix);
  assert.ok(position > 0);
  assert.equal(boundary.lastIndexOf(suffix), position);
  boundary.write('AA) Tj T* ET\n\nendstream', position, 'ascii');
  await assert.rejects(extract(boundary), { code: 'PDF_TEXT_LIMIT' });
  report.textLimitControl = 'refused-2097153-bytes';
} catch {
  report.failures.push('setup-or-capability');
} finally {
  await rm(directory, { recursive: true, force: true });
  await writeFile(options['--report'], JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
}
console.log(
  JSON.stringify({
    cases: report.results.length,
    failures: report.failures,
    capabilityAvailable: report.capability?.available === true,
    configurationSha256: report.configurationSha256,
  }),
);
if (report.failures.length) process.exitCode = 1;
