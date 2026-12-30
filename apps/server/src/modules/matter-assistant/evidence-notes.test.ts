import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import { assertContract } from '@open-legal-workbench/contracts';
import { createSourceSpan } from '../evidence/index.js';
import { createMatterEvidenceNoteVersion } from './evidence-notes.js';
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const text = '\uFEFFÉire 😀 e\u0301 notice; notice';
const now = '2026-11-03T00:00:00.000Z';
function fixture() {
  const document = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    matterId: randomUUID(),
    contentSha256: sha(Buffer.from(text)),
    mediaType: 'text/plain',
    byteLength: Buffer.byteLength(text),
    createdAt: now,
  };
  const extraction = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    documentVersionId: document.id,
    documentContentSha256: document.contentSha256,
    normalizedText: text,
    textSha256: document.contentSha256,
    textEncoding: 'utf-8' as const,
    extractorId: 'owned',
    extractorVersion: '1',
    configurationSha256: sha(Buffer.from('{}')),
    createdAt: now,
  };
  const startByte = Buffer.byteLength(text.slice(0, text.lastIndexOf('notice')));
  const span = createSourceSpan(
    {
      documentVersion: document,
      extractionVersion: extraction,
      id: randomUUID(),
      startByte,
      endByte: startByte + 6,
      createdAt: now,
    },
    sha,
  );
  const source = {
    documentVersionId: document.id,
    documentContentSha256: document.contentSha256,
    extractionVersionId: extraction.id,
    extractionTextSha256: extraction.textSha256,
  };
  return {
    span,
    input: {
      noteId: randomUUID(),
      matterId: document.matterId,
      version: 1,
      title: 'Human note',
      body: 'Independent opinion 😀 e\u0301',
      sources: [source],
      evidence: [span],
      createdBy: randomUUID(),
      createdAt: now,
    },
  };
}
test('human evidence note freezes exact repeated Unicode occurrence without machine origin', () => {
  const { input, span } = fixture(),
    made = createMatterEvidenceNoteVersion(input, sha);
  assert.equal(made.schemaVersion, 2);
  assert.equal(made.origin, null);
  assert.deepEqual(made.evidence, [span]);
  assert.equal(made.body, input.body);
  const changed = createMatterEvidenceNoteVersion({ ...input, body: 'Changed human view' }, sha);
  assert.notEqual(changed.contentSha256, made.contentSha256);
  assert.deepEqual(changed.evidence, made.evidence);
  assert.throws(() => assertContract('matter-note-version', made));
  assertContract('matter-note-version-v2', made);
});
test('human attachment digest includes exact coordinates and complete uncited source union', () => {
  const { input } = fixture();
  const first = createMatterEvidenceNoteVersion(input, sha);
  const other = fixture().input.sources[0]!;
  const more = createMatterEvidenceNoteVersion(
    { ...input, sources: [...input.sources, other] },
    sha,
  );
  assert.notEqual(more.contentSha256, first.contentSha256);
  assert.throws(() =>
    createMatterEvidenceNoteVersion(
      { ...input, evidence: [input.evidence[0]!, input.evidence[0]!] },
      sha,
    ),
  );
  assert.throws(() =>
    createMatterEvidenceNoteVersion(
      { ...input, sources: [{ ...input.sources[0]!, extractionVersionId: randomUUID() }] },
      sha,
    ),
  );
  assert.throws(() =>
    createMatterEvidenceNoteVersion(
      {
        ...input,
        sources: [
          ...input.sources,
          ...Array.from({ length: 4 }, () => fixture().input.sources[0]!),
        ],
      },
      sha,
    ),
  );
});

test('immutable accepted note owns nested snapshots without freezing caller inputs', () => {
  const { input } = fixture();
  const mutable = structuredClone(input);
  const made = createMatterEvidenceNoteVersion(mutable, sha),
    before = structuredClone(made);
  Object.assign(mutable.evidence[0]!, { quote: 'Mutated caller' });
  mutable.sources[0]!.extractionTextSha256 = 'f'.repeat(64);
  assert.deepEqual(made, before);
  assert.ok(Object.isFrozen(made.evidence));
  assert.ok(Object.isFrozen(made.evidence[0]));
  assert.ok(Object.isFrozen(made.sources[0]));
  assert.throws(() => Object.assign(made.evidence[0]!, { quote: 'Mutated returned' }));
});

test('human quote byte ceiling counts UTF8 rather than JavaScript characters without truncation', () => {
  const { input } = fixture();
  const quote = '😀'.repeat(16384),
    evidence = [{ ...input.evidence[0]!, quote }];
  assert.equal(
    createMatterEvidenceNoteVersion({ ...input, evidence }, sha).evidence[0]?.quote,
    quote,
  );
  assert.throws(() =>
    createMatterEvidenceNoteVersion(
      { ...input, evidence: [{ ...evidence[0]!, quote: quote + 'a' }] },
      sha,
    ),
  );
});
