import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { DOCX_MEDIA_TYPE, extractDocument, MAX_DOCUMENT_BYTES } from './extractor.js';
import { inspectProposalDocument, ProposalDocumentInspectionError } from './proposal-binding.js';

const fixture = new URL(
  '../../../../../experiments/document-engines/fixtures/01-plain.docx',
  import.meta.url,
);
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

test('actual isolated inspector reproduces ingestion and binds the original paragraph without mutating input', async () => {
  const source = await readFile(fixture);
  const input = new Uint8Array(source);
  const extraction = await extractDocument(input, DOCX_MEDIA_TYPE);
  const pending = inspectProposalDocument(input, 0, 5);
  input.fill(0);
  const observed = await pending;
  assert.equal(observed.inputSha256, sha256(source));
  assert.deepEqual(observed.extraction, extraction);
  assert.equal(observed.selection.status, 'resolved');
  if (observed.selection.status !== 'resolved')
    throw new Error('Owned plain fixture was not resolved.');
  assert.equal(observed.selection.target.path[2]?.sameNameIndex, 1);
  assert.equal(observed.selection.target.startByte, 0);
  assert.equal(observed.selection.target.endByte, 5);
  assert.equal(
    observed.selection.target.paragraphTextSha256,
    sha256(Buffer.from(observed.selection.paragraphText)),
  );
  assert.equal(source.equals(await readFile(fixture)), true);
});

test('invalid input, ranges and unsafe packages expose only a fixed safe failure', async () => {
  const source = await readFile(fixture);
  for (const [bytes, start, end] of [
    [new Uint8Array(), 0, 1],
    [new Uint8Array(MAX_DOCUMENT_BYTES + 1), 0, 1],
    [source, -1, 3],
    [source, 0.5, 3],
    [source, 2, 2],
    [source, 0, 2_097_153],
    [Buffer.from('PRIVATE UNTRUSTED INPUT'), 0, 5],
    [source, 0, 2_097_152],
  ] as const) {
    await assert.rejects(inspectProposalDocument(bytes, start, end), (error: unknown) => {
      assert.ok(error instanceof ProposalDocumentInspectionError);
      assert.equal(error.message, 'SOURCE_BINDING_UNAVAILABLE');
      assert.equal(JSON.stringify(error).includes('PRIVATE'), false);
      return true;
    });
  }
});

test('the process owner refuses excess concurrent work and releases capacity after close', async () => {
  const source = await readFile(fixture);
  const first = inspectProposalDocument(source, 0, 5);
  const second = inspectProposalDocument(source, 0, 5);
  await assert.rejects(inspectProposalDocument(source, 0, 5), ProposalDocumentInspectionError);
  await Promise.all([first, second]);
  assert.equal((await inspectProposalDocument(source, 0, 5)).selection.status, 'resolved');
});
