import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import {
  createPdfDocumentExtractor,
  PdfExtractionError,
} from '../apps/server/dist/infrastructure/documents/pdf-extractor.js';
import { loadPdfRuntime } from '../apps/server/dist/infrastructure/documents/pdf-runtime.js';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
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
    throw new Error('Invalid original-view control arguments.');
  options[args[i]] = args[i + 1];
}
if (
  !isAbsolute(options['--runtime'] ?? '') ||
  !isAbsolute(options['--report'] ?? '') ||
  !/^[a-f0-9]{64}$/.test(options['--configuration'] ?? '') ||
  !['native', 'container'].includes(options['--profile'])
)
  throw new Error('Invalid original-view control arguments.');
const profile =
  options['--profile'] === 'native' ? 'linux-bubblewrap-v1' : 'linux-container-bubblewrap-v1';
const report = {
  schemaVersion: 1,
  scope: 'Separate actual product factory original-view controls; no production control dispatch',
  profile,
  configurationSha256: options['--configuration'],
  results: [],
  failures: [],
};
try {
  const fixture = JSON.parse(
    await readFile(new URL('../services/documents/pdf/self-test.json', import.meta.url), 'utf8'),
  );
  const original = Buffer.from(fixture.base64, 'base64');
  assert.equal(original.length, 22574);
  assert.equal(hash(original), '3dca1315b709e69318d2324342632e08ef145b61fc7a7b2d343f72caaf1500e1');
  const runtime = await loadPdfRuntime(
    options['--runtime'],
    options['--configuration'],
    profile,
    options['--trusted-bootstrap'],
  );
  const extract = createPdfDocumentExtractor(runtime);
  report.factoryModuleSha256 = hash(
    await readFile(
      new URL('../apps/server/dist/infrastructure/documents/pdf-extractor.js', import.meta.url),
    ),
  );
  for (const kind of ['Uint8Array', 'Buffer', 'offset-view', 'empty', 'oversized']) {
    const raw =
      kind === 'Buffer'
        ? Buffer.from(original)
        : kind === 'offset-view'
          ? new Uint8Array(new ArrayBuffer(6 * 1024 * 1024), 17, original.length)
          : kind === 'empty'
            ? new Uint8Array()
            : kind === 'oversized'
              ? new Uint8Array(5 * 1024 * 1024 + 1)
              : new Uint8Array(original);
    if (kind === 'offset-view') raw.set(original);
    let reads = 0;
    for (const key of [
      'length',
      'byteLength',
      'byteOffset',
      'buffer',
      'constructor',
      Symbol.iterator,
    ])
      Object.defineProperty(raw, key, {
        get() {
          reads++;
          throw new Error('Owned caller-property control executed.');
        },
      });
    const row = { kind };
    try {
      if (kind === 'empty' || kind === 'oversized') {
        let code;
        try {
          await extract(raw);
        } catch (error) {
          if (error instanceof PdfExtractionError) code = error.code;
          else throw error;
        }
        assert.equal(code, kind === 'empty' ? 'PDF_INVALID_INPUT' : 'PDF_INPUT_TOO_LARGE');
        row.error = code;
      } else {
        const pending = extract(raw);
        Uint8Array.prototype.fill.call(raw, 0);
        const value = await pending;
        assert.equal(value.inputSha256, hash(original));
        assert.equal(
          value.textSha256,
          '872f841138ea6e843a39c67b662543fb66ce05f622ff86399b59e2d862c22b61',
        );
        assert.equal(value.pages.length, 1);
        assert.equal(value.pages[0].startByte, 0);
        assert.equal(value.pages[0].endByte, 60);
        row.inputSha256 = value.inputSha256;
        row.textSha256 = value.textSha256;
        row.sourceMutatedImmediatelyAfterCall = true;
      }
      assert.equal(reads, 0);
      row.accepted = true;
    } catch {
      row.accepted = false;
      report.failures.push(kind);
    }
    row.callerPropertyReads = reads;
    report.results.push(row);
  }
} catch {
  report.failures.push('setup');
}
await writeFile(options['--report'], JSON.stringify(report, null, 2) + '\n', {
  flag: 'wx',
  mode: 0o600,
});
console.log(
  JSON.stringify({ originalViewControls: report.results.length, failures: report.failures }),
);
if (report.failures.length) process.exitCode = 1;
