import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  PROFILE,
  aggregate,
  canonicalJson,
  identity,
  scoreCase,
  sha256,
  validateCorpus,
} from '../experiments/matter-retrieval/evaluation.mjs';
const corpus = JSON.parse(
  await readFile(new URL('../experiments/matter-retrieval/corpus.json', import.meta.url), 'utf8'),
);
const clone = () => JSON.parse(JSON.stringify(corpus));
const hit = (source, startByte = 0, endByte = Buffer.byteLength(source.text)) => {
  const quote = Buffer.from(source.text).subarray(startByte, endByte).toString('utf8');
  return {
    sourceId: source.id,
    startByte,
    endByte,
    quote,
    quoteSha256: sha256(Buffer.from(quote)),
  };
};

test('frozen owned corpus has exact labels, separate partitions and unique repeated occurrences', () => {
  assert.equal(validateCorpus(corpus), corpus);
  assert.equal(
    identity(corpus.cases.filter((item) => item.partition === 'evaluation')),
    'f4d326cc3d3510531d910c92afea2d58e2a397d4d3ddd20988423297a1b43fb2',
  );
  assert.equal(corpus.cases.filter((item) => item.partition === 'development').length, 6);
  assert.equal(corpus.cases.filter((item) => item.partition === 'evaluation').length, 6);
  const repeated = corpus.cases.find((item) => item.id === 'repeated-occurrences');
  assert.equal(repeated.relevantSpans.length, 2);
  assert.equal(repeated.relevantSpans[0].quote, repeated.relevantSpans[1].quote);
  assert.notEqual(repeated.relevantSpans[0].startByte, repeated.relevantSpans[1].startByte);
});
test('corpus validation rejects changed bytes, wrong UTF-8 offsets, duplicate targets and denied relevance', () => {
  let changed = clone();
  changed.cases[0].sources[0].text += '!';
  assert.throws(() => validateCorpus(changed));
  changed = clone();
  changed.cases.find((item) => item.id === 'unicode-composed').relevantSpans[0].startByte = 1;
  assert.throws(() => validateCorpus(changed));
  changed = clone();
  changed.cases[0].relevantSpans.push(changed.cases[0].relevantSpans[0]);
  assert.throws(() => validateCorpus(changed), /Duplicate relevance/);
  changed = clone();
  changed.cases[0].sources[0].allowed = false;
  assert.throws(() => validateCorpus(changed), /denied source/);
});
test('recall requires the complete target occurrence, and overlapping hits never double count it', () => {
  const item = corpus.cases.find((item) => item.id === 'unicode-composed');
  const source = item.sources[0];
  const complete = scoreCase(item, [hit(source)]);
  assert.equal(complete.contextRecall, 1);
  const partial = scoreCase(item, [hit(source, 0, Buffer.byteLength(source.text) - 1)]);
  assert.equal(partial.contextRecall, 0);
  const overlapping = scoreCase(item, [hit(source), hit(source, 5)]);
  assert.equal(overlapping.contextTargets, 1);
  assert.equal(overlapping.contextRecall, 1);
});
test('same wording at another occurrence or source cannot replace an exact target', () => {
  const item = corpus.cases.find((item) => item.id === 'repeated-occurrences');
  const first = item.relevantSpans[0];
  const result = scoreCase(item, [hit(item.sources[0], first.startByte, first.endByte)]);
  assert.equal(result.contextTargets, 1);
  assert.equal(result.contextRecall, 0.5);
  assert.equal(result.missedTargets[0].startByte, item.relevantSpans[1].startByte);
  const notice = corpus.cases[0];
  assert.equal(scoreCase(notice, [hit(notice.sources[1])]).contextRecall, 0);
});
test('whole-passage prefix obeys exact byte and hit budgets without selecting by relevance', () => {
  const item = corpus.cases[0];
  const distractor = hit(item.sources[1]),
    target = hit(item.sources[0]);
  const byteLimited = scoreCase(item, [distractor, target], {
    ...PROFILE,
    contextByteLimit: distractor.endByte,
  });
  assert.equal(byteLimited.searchRecall, 1);
  assert.equal(byteLimited.contextRecall, 0);
  assert.equal(byteLimited.contextBytes, distractor.endByte);
  assert.equal(byteLimited.stoppedBy, 'byte-limit');
  const hitLimited = scoreCase(item, [distractor, target], { ...PROFILE, contextHitLimit: 1 });
  assert.equal(hitLimited.contextRecall, 0);
  assert.equal(hitLimited.stoppedBy, 'hit-limit');
  const tooSmall = scoreCase(item, [target], { ...PROFILE, contextByteLimit: target.endByte - 1 });
  assert.equal(tooSmall.context.length, 0);
  assert.equal(tooSmall.contextBytes, 0);
});
test('unanswerable cases have undefined recall and explicit retrieved-hit diagnostics', () => {
  const item = corpus.cases.find((item) => item.id === 'missing-with-matches');
  const empty = scoreCase(item, []),
    matched = scoreCase(item, [hit(item.sources[2])]);
  assert.equal(empty.contextRecall, null);
  assert.equal(empty.noTargetCaseReturnedHits, false);
  assert.equal(matched.noTargetCaseReturnedHits, true);
  assert.deepEqual(aggregate([empty, matched]), {
    cases: 2,
    targetCount: 0,
    retrievedTargets: 0,
    contextTargets: 0,
    microSearchRecall: null,
    microContextRecall: null,
    noTargetCases: 2,
    noTargetCasesReturningHits: 1,
  });
});
test('scoring refuses denied, foreign, duplicate or corrupt search disclosures', () => {
  const item = corpus.cases.find((item) => item.id === 'restricted-source');
  assert.throws(() => scoreCase(item, [hit(item.sources[1])]), /denied or foreign/);
  assert.throws(
    () => scoreCase(item, [{ ...hit(item.sources[0]), sourceId: 'foreign' }]),
    /denied or foreign/,
  );
  const valid = hit(item.sources[0]);
  assert.throws(() => scoreCase(item, [valid, valid]), /Duplicate search hit/);
  assert.throws(() => scoreCase(item, [{ ...valid, quoteSha256: '0'.repeat(64) }]));
  assert.throws(() => scoreCase(item, [{ ...valid, quote: 'different text' }]));
});
test('deterministic identities ignore object insertion order, preserve arrays and change with labels/budgets', () => {
  assert.equal(canonicalJson({ b: 2, a: 1 }), canonicalJson({ a: 1, b: 2 }));
  assert.equal(identity(corpus), identity(clone()));
  assert.notEqual(identity([1, 2]), identity([2, 1]));
  assert.notEqual(identity(PROFILE), identity({ ...PROFILE, contextByteLimit: 4096 }));
  const changed = clone();
  changed.cases[0].relevantSpans = [];
  assert.notEqual(identity(corpus), identity(changed));
});
