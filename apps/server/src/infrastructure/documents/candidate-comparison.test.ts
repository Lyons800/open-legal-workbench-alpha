import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createCandidateDocx } from '../../test-support/candidate-docx.js';
import { candidateComparisonConfigurationSha256 } from '../../modules/candidate-comparisons/index.js';
import {
  CandidateComparisonExtractionError,
  extractCandidateComparisonDocument,
} from './candidate-comparison.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

test('actual Python comparison independently reads copied final DOCX bytes and retains omission warnings', async () => {
  const text = '\ufeffÉire 😀 e\u0301\nSecond paragraph';
  const source = createCandidateDocx(text, { omittedHeader: true }),
    input = new Uint8Array(source);
  const pending = extractCandidateComparisonDocument(input, sha256(source), source.length);
  input.fill(0);
  const result = await pending;
  assert.equal(result.normalizedText, text);
  assert.ok(result.warnings.includes('HEADERS_AND_FOOTERS_OMITTED'));
  assert.ok(result.warnings.includes('TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'));
  assert.equal(result.configurationSha256, candidateComparisonConfigurationSha256(sha256));
  assert.equal(
    result.sourceSha256,
    sha256(
      await readFile(new URL('../../../../../services/documents/extract.py', import.meta.url)),
    ),
  );
  assert.equal(result.extractorId, 'open-legal-workbench-stdlib-text');
  assert.equal(Object.isFrozen(result), true);
});

test('independent comparison refuses malformed packages and byte-identity drift with generic errors', async () => {
  const good = createCandidateDocx('Owned synthetic text.');
  for (const [bytes, hash, length] of [
    [Buffer.from('PRIVATE MALFORMED BYTES'), sha256(Buffer.from('PRIVATE MALFORMED BYTES')), 23],
    [good, 'a'.repeat(64), good.length],
    [good, sha256(good), good.length + 1],
    [Buffer.alloc(524_289), sha256(Buffer.alloc(524_289)), 524_289],
  ] as const) {
    await assert.rejects(
      extractCandidateComparisonDocument(bytes, hash, length),
      (error: unknown) => {
        assert.ok(error instanceof CandidateComparisonExtractionError);
        assert.equal(error.message, 'CANDIDATE_COMPARISON_UNAVAILABLE');
        assert.equal(JSON.stringify(error).includes('PRIVATE'), false);
        return true;
      },
    );
  }
});

test('bounded concurrent comparison extraction refuses excess work and restores capacity', async () => {
  const bytes = createCandidateDocx('Owned bounded document.');
  const first = extractCandidateComparisonDocument(bytes, sha256(bytes), bytes.length);
  const second = extractCandidateComparisonDocument(bytes, sha256(bytes), bytes.length);
  await assert.rejects(
    extractCandidateComparisonDocument(bytes, sha256(bytes), bytes.length),
    CandidateComparisonExtractionError,
  );
  await Promise.all([first, second]);
  assert.equal(
    (await extractCandidateComparisonDocument(bytes, sha256(bytes), bytes.length)).normalizedText,
    'Owned bounded document.',
  );
});

test('an unavailable parser source does not prevent API adapter composition and cannot silently repin', async () => {
  const bytes = createCandidateDocx('Owned unavailable-parser fixture.');
  const script = `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const original = fs.readFileSync;
    fs.readFileSync = function(path, ...args) {
      if (String(path).endsWith('/services/documents/extract.py')) throw new Error('Synthetic unavailable parser');
      return original.call(this, path, ...args);
    };
    syncBuiltinESMExports();
    const adapter = await import(process.argv[1]);
    fs.readFileSync = original;
    syncBuiltinESMExports();
    const input = Buffer.from(process.argv[2], 'base64');
    await assert.rejects(
      adapter.extractCandidateComparisonDocument(input, process.argv[3], input.length),
      adapter.CandidateComparisonExtractionError,
    );
    // Source restoration in this process does not mutate the failed startup pin or consume capacity.
    await assert.rejects(
      adapter.extractCandidateComparisonDocument(input, process.argv[3], input.length),
      adapter.CandidateComparisonExtractionError,
    );
  `;
  const result = await promisify(execFile)(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      script,
      new URL('./candidate-comparison.js', import.meta.url).href,
      bytes.toString('base64'),
      sha256(bytes),
    ],
    { timeout: 5_000, maxBuffer: 4_096 },
  );
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});
