// Owned corpus preparation only; no engine, network, application data or profile changes.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDecoder } from 'node:util';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Reproduce the entire retained manifest before exposing any case to a runtime consumer. */
export async function prepareCorpus(outputDirectory) {
  const directory = resolve(outputDirectory);
  const retained = JSON.parse(await readFile(new URL('./manifest.json', import.meta.url), 'utf8'));
  const generated = JSON.parse(
    execFileSync(
      '/usr/bin/python3',
      ['-I', '-B', fileURLToPath(new URL('./generate.py', import.meta.url)), '--out', directory],
      {
        encoding: 'utf8',
        timeout: 15_000,
        maxBuffer: 2_097_152,
        env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
      },
    ),
  );
  assert.deepEqual(generated, retained, 'Owned acceptance corpus drift requires explicit review');
  assert.equal(retained.fixtures.length, 52);
  assert.equal(retained.cases.length, 65);
  const files = new Map();
  for (const fixture of retained.fixtures) {
    assert.match(fixture.file, /^[0-9]{2}-[a-z-]+\.docx$/u);
    assert.equal(fixture.extractionFile, `${fixture.id}.extraction.json`);
    const bytes = new Uint8Array(await readFile(join(directory, fixture.file)));
    assert.equal(sha256(bytes), fixture.sha256);
    assert.equal(bytes.byteLength, fixture.byteLength);
    const extraction = JSON.parse(await readFile(join(directory, fixture.extractionFile), 'utf8'));
    for (const example of retained.cases.filter((row) => row.fixtureId === fixture.id)) {
      assert.equal(example.originalVersionId, fixture.originalVersionId);
      assert.equal(sha256(extraction.normalizedText), example.extraction.normalizedTextSha256);
      assert.deepEqual(extraction.warnings, example.extraction.warnings);
      assert.equal(extraction.extractorId, example.extraction.extractorId);
      assert.equal(extraction.extractorVersion, example.extraction.extractorVersion);
      const encoded = Buffer.from(extraction.normalizedText);
      const selected = new TextDecoder('utf-8', { fatal: true }).decode(
        encoded.subarray(example.selection.startByte, example.selection.endByte),
      );
      assert.equal(selected, example.selection.selectedText);
      assert.equal(sha256(selected), example.selection.selectedTextSha256);
    }
    files.set(fixture.id, { bytes, extraction });
  }
  return { manifest: retained, directory, files };
}
