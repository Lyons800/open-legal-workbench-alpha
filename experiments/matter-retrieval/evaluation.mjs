/** Offline experiment scoring only. This module never chooses product/model context. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

export const PROFILE = Object.freeze({
  id: 'existing-search-prefix-v1',
  searchProfile: 'pg-simple-words-v1',
  order: 'document-version-uuid-then-start-byte',
  searchHitLimit: 20,
  contextHitLimit: 4,
  contextByteLimit: 8192,
  selection: 'ordered-prefix-of-whole-passages-stop-before-first-excess',
});
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
      .join(',')}}`;
  return JSON.stringify(value);
}
export const identity = (value) => sha256(canonicalJson(value));
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const id = /^[a-z][a-z0-9-]{0,63}$/;
function assertSpan(source, span) {
  const bytes = Buffer.from(source.text);
  assert.ok(Number.isSafeInteger(span.startByte) && Number.isSafeInteger(span.endByte));
  assert.ok(span.startByte >= 0 && span.endByte > span.startByte && span.endByte <= bytes.length);
  const quote = decoder.decode(bytes.subarray(span.startByte, span.endByte));
  assert.equal(quote, span.quote, 'Span must resolve at its exact UTF-8 occurrence.');
  assert.equal(sha256(Buffer.from(quote)), span.quoteSha256);
}
export function validateCorpus(corpus) {
  assert.equal(corpus.schemaVersion, 1);
  assert.equal(corpus.id, 'owned-matter-retrieval-v1');
  assert.ok(corpus.provenance && corpus.partitionPolicy);
  assert.ok(Array.isArray(corpus.cases) && corpus.cases.length > 0 && corpus.cases.length <= 100);
  const caseIds = new Set();
  for (const item of corpus.cases) {
    assert.match(item.id, id);
    assert.ok(!caseIds.has(item.id), 'Duplicate case identity.');
    caseIds.add(item.id);
    assert.ok(['development', 'evaluation'].includes(item.partition));
    assert.ok(typeof item.query === 'string' && item.query.length > 0);
    assert.ok(Array.isArray(item.sources) && item.sources.length > 0 && item.sources.length <= 100);
    const sources = new Map();
    for (const source of item.sources) {
      assert.match(source.id, id);
      assert.ok(!sources.has(source.id), 'Duplicate source identity.');
      assert.ok(typeof source.text === 'string' && source.text.isWellFormed());
      assert.ok(!source.text.includes('\0') && Buffer.byteLength(source.text) <= 5_242_880);
      assert.equal(sha256(Buffer.from(source.text)), source.textSha256);
      assert.equal(typeof source.allowed, 'boolean');
      sources.set(source.id, source);
    }
    assert.ok(Array.isArray(item.relevantSpans));
    const spans = new Set();
    for (const span of item.relevantSpans) {
      const source = sources.get(span.sourceId);
      assert.ok(source?.allowed, 'Targets cannot include a denied source.');
      assertSpan(source, span);
      const key = `${span.sourceId}:${span.startByte}:${span.endByte}`;
      assert.ok(!spans.has(key), 'Duplicate relevance span.');
      spans.add(key);
    }
  }
  assert.ok(corpus.cases.some((item) => item.partition === 'development'));
  assert.ok(corpus.cases.some((item) => item.partition === 'evaluation'));
  return corpus;
}

/** Byte budget counts complete passage bytes, including overlap. No label-aware selection. */
export function scoreCase(item, hits, profile = PROFILE) {
  assert.ok(Number.isSafeInteger(profile.contextHitLimit) && profile.contextHitLimit > 0);
  assert.ok(Number.isSafeInteger(profile.contextByteLimit) && profile.contextByteLimit > 0);
  assert.ok(hits.length <= profile.searchHitLimit);
  const sources = new Map(item.sources.map((source) => [source.id, source]));
  const unique = new Set();
  for (const hit of hits) {
    const source = sources.get(hit.sourceId);
    assert.ok(source?.allowed, 'A denied or foreign hit is never scoreable.');
    assertSpan(source, hit);
    assert.ok(hit.endByte - hit.startByte <= 4096);
    const key = `${hit.sourceId}:${hit.startByte}:${hit.endByte}`;
    assert.ok(!unique.has(key), 'Duplicate search hit.');
    unique.add(key);
  }
  let contextBytes = 0;
  const context = [];
  let stoppedBy = null;
  for (const hit of hits) {
    if (context.length === profile.contextHitLimit) {
      stoppedBy = 'hit-limit';
      break;
    }
    const bytes = hit.endByte - hit.startByte;
    if (contextBytes + bytes > profile.contextByteLimit) {
      stoppedBy = 'byte-limit';
      break;
    }
    context.push(hit);
    contextBytes += bytes;
  }
  const covered = (span, selected) =>
    selected.some(
      (hit) =>
        hit.sourceId === span.sourceId &&
        hit.startByte <= span.startByte &&
        hit.endByte >= span.endByte,
    );
  const targetCount = item.relevantSpans.length;
  const retrievedTargets = item.relevantSpans.filter((span) => covered(span, hits)).length;
  const contextTargets = item.relevantSpans.filter((span) => covered(span, context)).length;
  const summary = (hit) => ({
    sourceId: hit.sourceId,
    startByte: hit.startByte,
    endByte: hit.endByte,
    quoteSha256: hit.quoteSha256,
  });
  return {
    id: item.id,
    partition: item.partition,
    tags: item.tags,
    targetCount,
    retrievedTargets,
    contextTargets,
    searchRecall: targetCount ? retrievedTargets / targetCount : null,
    contextRecall: targetCount ? contextTargets / targetCount : null,
    noTargetCaseReturnedHits: targetCount === 0 ? hits.length > 0 : null,
    contextBytes,
    stoppedBy,
    hits: hits.map(summary),
    context: context.map(summary),
    missedTargets: item.relevantSpans.filter((span) => !covered(span, context)).map(summary),
  };
}
export function aggregate(cases) {
  const targetCount = cases.reduce((sum, item) => sum + item.targetCount, 0);
  const contextTargets = cases.reduce((sum, item) => sum + item.contextTargets, 0);
  const retrievedTargets = cases.reduce((sum, item) => sum + item.retrievedTargets, 0);
  return {
    cases: cases.length,
    targetCount,
    retrievedTargets,
    contextTargets,
    microSearchRecall: targetCount ? retrievedTargets / targetCount : null,
    microContextRecall: targetCount ? contextTargets / targetCount : null,
    noTargetCases: cases.filter((item) => item.targetCount === 0).length,
    noTargetCasesReturningHits: cases.filter((item) => item.noTargetCaseReturnedHits).length,
  };
}
