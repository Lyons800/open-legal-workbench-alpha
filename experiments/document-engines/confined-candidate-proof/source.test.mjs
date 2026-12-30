// Actual fixed Python profile, using literal expectations from the owned 01-plain generator.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CandidateValidationError, reproduceCandidateSource } from './validation.mjs';
import { sha256 } from './protocol.mjs';

const originalBytes = new Uint8Array(
  await readFile(new URL('../fixtures/01-plain.docx', import.meta.url)),
);
const normalized =
  'SYNTHETIC ENGINE FIXTURE 01: plain. Not a legal agreement.\nThe notice period is 30 days.\nAn untouched provision remains unchanged. Its anchor and text must survive.';
const mediaType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const input = {
  originalBytes,
  originalVersionId: 'd856652d-d60e-4ebc-a2a6-33fc7287ed54',
  extractionTextSha256: sha256(normalized),
  extractorId: 'open-legal-workbench-stdlib-text',
  extractorVersion: '1.0.0',
  extractionConfigurationSha256: sha256(
    JSON.stringify({
      schemaVersion: 1,
      mediaType,
      representation: 'accepted-main-body-text',
      lineEndings: 'lf',
    }),
  ),
  warnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
  startByte: 0,
  endByte: 5,
  selectedTextSha256: sha256('SYNTH'),
  replacement: 'Owned replacement 😀',
};
test('actual confined source preparation independently resolves exact source inventory and range', async () => {
  const result = await reproduceCandidateSource(input);
  assert.equal(result.status, 'prepared');
  assert.equal(result.edit.expectedText, 'SYNTH');
  assert.equal(result.confinement.started, true);
  assert.equal(result.confinement.completed, true);
  assert.equal(result.confinement.reaped, true);
  assert.equal(result.confinement.timedOut, false);
  assert.equal(result.projection.inputSha256, sha256(originalBytes));
});
test('actual confined source preparation refuses stale extraction/selection/configuration, unsupported range and replacement', async () => {
  for (const override of [
    { extractionTextSha256: '0'.repeat(64) },
    { selectedTextSha256: '0'.repeat(64) },
    { extractionConfigurationSha256: '0'.repeat(64) },
    { extractorId: 'unknown' },
    { warnings: [] },
    { startByte: 54, endByte: 57 },
    { replacement: '' },
    { replacement: '\ufffe' },
    { replacement: 'x'.repeat(16_385) },
  ])
    await assert.rejects(reproduceCandidateSource({ ...input, ...override }), (error) => {
      assert.ok(error instanceof CandidateValidationError);
      assert.equal(error.reason, 'source_binding_refused');
      assert.equal(error.confinement.started, true);
      assert.equal(error.confinement.reaped, true);
      assert.equal(error.confinement.timedOut, false);
      return true;
    });
});
