import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { MatterAssistantOutput, ReviewInputDocument } from '@open-legal-workbench/contracts';
import {
  createMatterAssistantManifest,
  createMatterAssistantContext,
  createMatterAssistantRequest,
  createMatterAssistantResult,
  createMatterNoteVersion,
  normalizeMatterAssistantSources,
  type MatterAssistantSource,
  type CreateMatterAssistantManifest,
} from './index.js';
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const matter = randomUUID(),
  actor = randomUUID(),
  now = '2026-11-03T12:00:00.000Z';
function source(text: string): MatterAssistantSource {
  const document = {
    schemaVersion: 1 as const,
    id: randomUUID(),
    matterId: matter,
    contentSha256: sha(Buffer.from(text)),
    mediaType: 'text/plain',
    byteLength: Buffer.byteLength(text),
    createdAt: now,
  };
  return {
    document,
    extraction: {
      schemaVersion: 1,
      id: randomUUID(),
      documentVersionId: document.id,
      documentContentSha256: document.contentSha256,
      normalizedText: text,
      textSha256: sha(Buffer.from(text)),
      textEncoding: 'utf-8',
      extractorId: 'owned',
      extractorVersion: '1',
      configurationSha256: 'a'.repeat(64),
      createdAt: now,
    },
    warnings: ['Owned warning'],
  };
}
const ref = (s: MatterAssistantSource): ReviewInputDocument => ({
  documentVersionId: s.document.id,
  documentContentSha256: s.document.contentSha256,
  extractionVersionId: s.extraction.id,
  extractionTextSha256: s.extraction.textSha256,
});
function fixture(
  texts = ['\ufeffÉire 👩🏽‍⚖️: notice is thirty days.\r\ne\u0301', 'A second uncited source.'],
) {
  const sources = texts.map(source).sort((a, b) => a.document.id.localeCompare(b.document.id));
  const input: CreateMatterAssistantManifest = {
    id: randomUUID(),
    firmId: randomUUID(),
    matterId: matter,
    principalId: actor,
    question: 'What is the notice period?',
    sources: sources.map(ref),
    policyRevision: 1,
    processor: { profileId: 'owned', configurationSha256: 'b'.repeat(64) },
    budget: {
      currency: 'EUR',
      reservationMicros: 10,
      maxOutstandingMicros: 100,
      maxConcurrentInvocations: 2,
    },
  };
  const manifest = createMatterAssistantManifest(input, sha),
    context = createMatterAssistantContext(manifest, sources, sha);
  return { sources, input, manifest, context };
}
function author() {
  return {
    id: randomUUID(),
    invocationId: randomUUID(),
    responseSha256: 'c'.repeat(64),
    createdAt: now,
    processor: {
      profileId: 'owned',
      configurationSha256: 'b'.repeat(64),
      adapterVersion: 'owned',
      requestedModel: 'owned',
      returnedModel: 'owned',
    },
    providerResponseId: 'owned-response',
    newSpanId: randomUUID,
  };
}
test('matter contexts cover every UTF8 byte across all selected sources, preserving BOM and warnings', () => {
  const f = fixture(['\ufeff' + 'Éire 👩🏽‍⚖️\r\ne\u0301 '.repeat(350), 'Second source.']);
  for (const source of f.sources) {
    const segments = f.context.segments.filter((s) => s.documentVersionId === source.document.id);
    assert.equal(segments[0]!.startByte, 0);
    assert.equal(segments.at(-1)!.endByte, Buffer.byteLength(source.extraction.normalizedText));
    assert.equal(segments.map((s) => s.text).join(''), source.extraction.normalizedText);
    segments.forEach((s, i) => {
      assert.ok(Buffer.byteLength(s.text) <= 4096);
      assert.equal(s.startByte, i === 0 ? 0 : segments[i - 1]!.endByte);
    });
  }
  assert.equal(f.context.warnings.length, 2);
  assert.ok(Object.isFrozen(f.context.segments));
  const prepared = createMatterAssistantRequest(f.manifest, f.sources, sha);
  assert.equal(
    prepared.inputBytes,
    f.sources.reduce((n, s) => n + Buffer.byteLength(s.extraction.normalizedText), 0),
  );
  assert.equal((JSON.parse(prepared.body) as { question: string }).question, f.manifest.question);
});
test('literal evidence resolves against its own exact extraction with canonical UTF8 offsets', () => {
  const f = fixture(),
    segment = f.context.segments.find((s) => s.text.includes('Éire'))!;
  const output: MatterAssistantOutput = {
    schemaVersion: 1,
    outcome: 'answered',
    answer: 'The contract states thirty days.',
    explanation: 'Only supplied sources inspected.',
    limitations: ['No external research.'],
    citations: [{ segmentId: segment.id, quote: 'Éire 👩🏽‍⚖️' }],
  };
  const result = createMatterAssistantResult(
    f.manifest,
    f.context,
    f.sources,
    output,
    author(),
    sha,
  );
  assert.equal(result.spans[0]!.startByte, 3);
  assert.equal(result.spans[0]!.endByte, 3 + Buffer.byteLength('Éire 👩🏽‍⚖️'));
  assert.deepEqual(result.sources, f.manifest.sources);
  assert.equal(result.sources.length, 2);
  assert.equal(result.spans.length, 1);
});
test('fabricated, foreign, ambiguous and duplicate citations cannot invent evidence', () => {
  const f = fixture(['same same', 'Other.']),
    segment = f.context.segments.find((s) => s.text === 'same same')!;
  const base = {
    schemaVersion: 1,
    outcome: 'answered',
    answer: 'Owned answer',
    explanation: 'Owned',
    limitations: [],
  };
  for (const citation of [
    { segmentId: segment.id, quote: 'missing' },
    { segmentId: segment.id, quote: 'same' },
    { segmentId: 'seg-' + '0'.repeat(64), quote: 'Other.' },
  ])
    assert.throws(
      () =>
        createMatterAssistantResult(
          f.manifest,
          f.context,
          f.sources,
          { ...base, citations: [citation] },
          author(),
          sha,
        ),
      /INVALID_EVIDENCE/,
    );
  const result = createMatterAssistantResult(
    f.manifest,
    f.context,
    f.sources,
    { ...base, citations: [{ segmentId: segment.id, quote: 'same same' }] },
    author(),
    sha,
  );
  assert.equal(result.spans.length, 1);
});
test('wrong or incomplete source sets, digest tampering and oversized context are rejected without truncation', () => {
  const f = fixture();
  for (const sources of [
    f.sources.slice(0, 1),
    [...f.sources].reverse(),
    [
      { ...f.sources[0]!, extraction: { ...f.sources[0]!.extraction, normalizedText: 'forged' } },
      f.sources[1]!,
    ],
  ])
    assert.throws(() => createMatterAssistantContext(f.manifest, sources, sha), /INVALID_CONTEXT/);
  assert.throws(() => fixture(['x'.repeat(65537)]), /INVALID_CONTEXT/);
  assert.doesNotThrow(() => fixture(['x'.repeat(65536)]));
  assert.throws(
    () => createMatterAssistantContext({ ...f.manifest, question: 'changed' }, f.sources, sha),
    /INVALID_MANIFEST/,
  );
  assert.throws(() =>
    normalizeMatterAssistantSources([f.manifest.sources[0]!, f.manifest.sources[0]!]),
  );
});
test('unassessed is distinct from an answer and admits no citations or invented value', () => {
  const f = fixture();
  const output = {
    schemaVersion: 1,
    outcome: 'unassessed',
    reason: 'not-found',
    answer: null,
    explanation: 'No evidence found in selected sources.',
    limitations: [],
    citations: [],
  };
  const result = createMatterAssistantResult(
    f.manifest,
    f.context,
    f.sources,
    output,
    author(),
    sha,
  );
  assert.equal(result.outcome, 'unassessed');
  assert.equal(result.answer, null);
  assert.deepEqual(result.spans, []);
  assert.throws(() =>
    createMatterAssistantResult(
      f.manifest,
      f.context,
      f.sources,
      { ...output, answer: 'invented' },
      author(),
      sha,
    ),
  );
});
test('notes bind edited plain text independently from immutable machine answer and source union', () => {
  const f = fixture();
  const origin = {
    runId: f.manifest.id,
    resultId: randomUUID(),
    resultContentSha256: 'd'.repeat(64),
    question: f.manifest.question,
    answer: 'Machine original',
    spans: [
      createMatterAssistantResult(
        f.manifest,
        f.context,
        f.sources,
        {
          schemaVersion: 1,
          outcome: 'answered',
          answer: 'Owned',
          explanation: 'Owned',
          limitations: [],
          citations: [{ segmentId: f.context.segments[0]!.id, quote: f.context.segments[0]!.text }],
        },
        author(),
        sha,
      ).spans[0]!,
    ],
  };
  const input = {
    noteId: randomUUID(),
    matterId: matter,
    version: 1,
    title: 'Human note',
    body: 'Edited human interpretation',
    sources: f.manifest.sources,
    origin,
    createdBy: actor,
    createdAt: now,
  };
  const first = createMatterNoteVersion(input, sha),
    second = createMatterNoteVersion(
      { ...input, version: 2, body: 'A different human observation' },
      sha,
    );
  assert.deepEqual(first.origin, second.origin);
  assert.deepEqual(first.sources, second.sources);
  assert.notEqual(first.contentSha256, second.contentSha256);
  assert.equal(first.origin?.answer, 'Machine original');
  assert.ok(Object.isFrozen(first.origin));
  const manual = createMatterNoteVersion({ ...input, sources: [], origin: null }, sha);
  assert.deepEqual(manual.sources, []);
  assert.equal(manual.origin, null);
});
