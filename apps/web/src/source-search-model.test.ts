import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  DocumentDetail,
  SourceSearchHit,
  SourceSearchResponse,
} from '@open-legal-workbench/contracts';
import {
  confirmedEvidence,
  digest,
  queryProblem,
  validateHitSource,
  validatePage,
  passageFromBytes,
  validateInspectionSource,
} from './source-search/model.ts';
import { inspectionTarget } from './source-search/inspection.ts';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const matter = id(1),
  documentId = id(2),
  extractionId = id(3),
  hash = 'a'.repeat(64),
  stamp = '2026-11-03T10:00:00.000Z';
async function fixture() {
  const quote = '\uFEFFNotice e\u0301 € 😀 <script>literal</script>\n',
    text = `Earlier\n${quote}\nRepeated\n${quote}`,
    startByte = new TextEncoder().encode(text.slice(0, text.lastIndexOf(quote))).byteLength,
    textHash = await digest(text);
  const hit: SourceSearchHit = {
    documentVersionId: documentId,
    documentContentSha256: hash,
    extractionVersionId: extractionId,
    extractionTextSha256: textHash,
    filename: 'Duplicate.txt',
    startByte,
    endByte: startByte + new TextEncoder().encode(quote).byteLength,
    quote,
    quoteSha256: await digest(quote),
  };
  const source: DocumentDetail = {
    id: documentId,
    matterId: matter,
    filename: hit.filename,
    mediaType: 'text/plain',
    byteLength: 200,
    createdAt: stamp,
    status: 'ready',
    warnings: [],
    documentVersion: {
      schemaVersion: 1,
      id: documentId,
      matterId: matter,
      contentSha256: hash,
      mediaType: 'text/plain',
      byteLength: 200,
      createdAt: stamp,
    },
    extractionVersion: {
      schemaVersion: 1,
      id: extractionId,
      documentVersionId: documentId,
      documentContentSha256: hash,
      normalizedText: text,
      textSha256: textHash,
      textEncoding: 'utf-8',
      extractorId: 'test',
      extractorVersion: '1',
      configurationSha256: hash,
      createdAt: stamp,
    },
  };
  const page: SourceSearchResponse = {
    schemaVersion: 1,
    matterId: matter,
    query: 'Notice',
    profile: 'pg-simple-words-v1',
    scope: 'current-principal-authorized-ready-sources',
    observedAt: stamp,
    coverage: { total: 7, ready: 5, pending: 1, failed: 1, capped: false },
    items: [hit],
    limit: 20,
    next: null,
  };
  return { source, hit, page };
}
test('search independently resolves the intended repeated raw UTF-8 passage including BOM and literal markup', async () => {
  const { source, hit } = await fixture();
  const passage = await validateHitSource(source, hit, matter);
  assert.equal(passage.startByte, hit.startByte);
  assert.equal(passage.quote, hit.quote);
  assert.notEqual(passage.startByte, new TextEncoder().encode('Earlier\n').byteLength);
});
test('search rejects changed source identity, text, quote, boundaries and fractional anchors', async () => {
  const { source, hit } = await fixture();
  for (const modified of [
    { ...hit, extractionVersionId: id(4) },
    { ...hit, documentVersionId: id(4) },
    { ...hit, documentContentSha256: 'b'.repeat(64) },
    { ...hit, extractionTextSha256: 'b'.repeat(64) },
    { ...hit, quote: hit.quote.normalize('NFC') },
    { ...hit, startByte: hit.startByte + 1 },
    { ...hit, endByte: hit.endByte - 1 },
    { ...hit, startByte: 0.5 },
  ])
    await assert.rejects(validateHitSource(source, modified, matter));
  await assert.rejects(validateHitSource(source, hit, id(9)));
  await assert.rejects(
    validateHitSource(
      {
        ...source,
        extractionVersion: {
          ...source.extractionVersion,
          normalizedText: `${source.extractionVersion.normalizedText}changed`,
        },
      },
      hit,
      matter,
    ),
  );
});
test('search page verification binds scope, query, authorized coverage and advancing cursors', async () => {
  const { page, hit } = await fixture();
  await validatePage(page, matter, { query: 'Notice' });
  for (const modified of [
    { ...page, matterId: id(8) },
    { ...page, query: 'other' },
    { ...page, coverage: { ...page.coverage, total: 8 } },
    { ...page, items: [hit, hit] },
    { ...page, next: { documentVersionId: hit.documentVersionId, startByte: hit.startByte + 1 } },
  ])
    await assert.rejects(validatePage(modified, matter, { query: 'Notice' }));
  await assert.rejects(
    validatePage(page, matter, {
      query: 'Notice',
      after: { documentVersionId: hit.documentVersionId, startByte: hit.startByte },
    }),
  );
});
test('query validation distinguishes invalid syntax and bounds from no matches', () => {
  assert.equal(queryProblem('notice e\u0301 😀'), null);
  assert.ok(queryProblem('   '));
  assert.ok(queryProblem('"?!'));
  assert.ok(queryProblem('a'.repeat(201)));
  assert.ok(queryProblem('界'.repeat(180)));
});

test('ordinary evidence recognition requires the exact occurrence, immutable identity and quote digest', async () => {
  const { source, hit } = await fixture();
  const span = {
    ...hit,
    schemaVersion: 1 as const,
    id: id(9),
    offsetUnit: 'utf8-byte' as const,
    createdAt: stamp,
  };
  assert.equal((await confirmedEvidence(source, hit, [span]))?.id, span.id);
  for (const changed of [
    { ...span, startByte: 0 },
    { ...span, endByte: span.endByte + 1 },
    { ...span, quoteSha256: hash },
    { ...span, extractionVersionId: id(10) },
    { ...span, extractionTextSha256: hash },
    { ...span, documentContentSha256: 'b'.repeat(64) },
  ])
    assert.equal(await confirmedEvidence(source, hit, [changed]), undefined);
});

test('inspection intent contains only exact coordinates and fresh reads verify the original full source and quote', async () => {
  const { source, hit } = await fixture();
  const target = inspectionTarget(hit);
  assert.equal('quote' in target, false);
  assert.equal('filename' in target, false);
  assert.deepEqual(await validateInspectionSource(source, target, matter), {
    startByte: hit.startByte,
    endByte: hit.endByte,
    quote: hit.quote,
  });
  for (const changed of [
    { ...target, quoteSha256: 'b'.repeat(64) },
    { ...target, extractionTextSha256: 'b'.repeat(64) },
    { ...target, extractionVersionId: id(40) },
    { ...target, startByte: target.startByte + 1 },
  ])
    await assert.rejects(validateInspectionSource(source, changed, matter));
  await assert.rejects(
    validateInspectionSource(
      {
        ...source,
        extractionVersion: {
          ...source.extractionVersion,
          normalizedText: source.extractionVersion.normalizedText.normalize('NFC'),
        },
      },
      target,
      matter,
    ),
  );
});

test('verified canonical bytes reconstruct a changed draft span without normalization or surrogate/UTF8 splitting', () => {
  const text = '\ufeffCafé e\u0301 👩🏽‍⚖️.\nRepeated\nRepeated';
  const startByte = new TextEncoder().encode(text.slice(0, text.lastIndexOf('Repeated'))).length;
  assert.deepEqual(passageFromBytes(text, { startByte, endByte: startByte + 8 }), {
    startByte,
    endByte: startByte + 8,
    quote: 'Repeated',
  });
  assert.throws(() => passageFromBytes(text, { startByte: 1, endByte: 3 }));
  assert.throws(() => passageFromBytes(text, { startByte: 0, endByte: 999 }));
});
