import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareControls, sha256 } from '../live-session-proof/controls.mjs';
import { loadBuiltEngine } from '../live-session-proof/runtime.mjs';
import {
  createCandidate,
  saveOnly,
  utf8RangeToUtf16,
  validateReplacementRequest,
} from './engine.mjs';

const controls = prepareControls();
const { engine } = await loadBuiltEngine();
function requestFor(control, target, needle = '30', replacement = '60') {
  const start = target.text.indexOf(needle);
  assert.ok(start >= 0);
  return {
    inputSha256: control.fixture.sha256,
    inputVersionId: control.projection.inputVersionId,
    projectionSha256: control.projection.projectionSha256,
    sessionVersion: 0,
    sourceAnchorId: target.anchorId,
    fullTextSha256: target.textSha256,
    range: {
      start: Buffer.byteLength(target.text.slice(0, start)),
      end: Buffer.byteLength(target.text.slice(0, start + needle.length)),
    },
    expectedText: needle,
    replacement,
  };
}
function targetFor(control) {
  return control.projection.anchors.find((anchor) =>
    control.fixture.id === '42-repeated-cells'
      ? anchor.path.some((step) => step.localName === 'tc' && step.index === 2)
      : anchor.path.at(-1).localName === 'p' &&
        anchor.path.at(-1).index === (control.fixture.id === '41-repeated-body' ? 3 : 2),
  );
}

for (const control of controls) {
  test(`compiled engine saves/reopens without text mutations: ${control.fixture.id}`, () => {
    const { candidateBytes, measurements } = saveOnly(engine, control);
    assert.equal(measurements.candidateSha256, sha256(candidateBytes));
    assert.equal(measurements.reopenedTextsUnchanged, true);
    assert.equal(measurements.sessionVersion, 0);
    assert.equal(sha256(control.bytes), control.fixture.sha256);
  });
}
for (const control of controls.filter((item) => item.fixture.id !== '43-repeated-stories')) {
  test(`compiled literal candidate changes exact path and reopens: ${control.fixture.id}`, () => {
    const { measurements } = createCandidate(
      engine,
      control,
      requestFor(control, targetFor(control)),
    );
    assert.equal(measurements.exactOneLiteralReplacement, true);
    assert.equal(measurements.liveAndReopenedTextChangesExact, true);
    assert.equal(measurements.sessionVersionAfter, 1);
    assert.equal(measurements.candidateReopenedVersion, 0);
    if (control.fixture.id === '44-unicode-split-runs') {
      assert.ok(measurements.sourceRangeUtf8.start > measurements.translatedRangeUtf16.start);
    }
  });
}
test('compiled cross-run replacement retains quotes and Markdown characters as literal text', () => {
  const control = controls.find((item) => item.fixture.id === '44-unicode-split-runs');
  const request = requestFor(control, targetFor(control), 'is 30', 'is **60** "days"');
  const { measurements } = createCandidate(engine, control, request);
  assert.equal(measurements.liveAndReopenedTextChangesExact, true);
  assert.equal(measurements.expectedTextSha256, sha256('is 30'));
  assert.equal(measurements.replacementSha256, sha256('is **60** "days"'));
});
test('compiled exact deletion reopens with only the selected UTF8 range removed', () => {
  const control = controls.find((item) => item.fixture.id === '44-unicode-split-runs');
  const { measurements } = createCandidate(
    engine,
    control,
    requestFor(control, targetFor(control), '30', ''),
  );
  assert.equal(measurements.liveAndReopenedTextChangesExact, true);
  assert.equal(measurements.replacementSha256, sha256(''));
});
test('compiled supplementary replacement reopens with the exact Unicode scalar', () => {
  const control = controls.find((item) => item.fixture.id === '44-unicode-split-runs');
  const { measurements } = createCandidate(
    engine,
    control,
    requestFor(control, targetFor(control), '30', '🧾'),
  );
  assert.equal(measurements.liveAndReopenedTextChangesExact, true);
  assert.equal(measurements.replacementSha256, sha256('🧾'));
});
test('UTF8 ranges preserve supplementary scalars and combining marks without normalization', () => {
  const text = 'Café é 🧾: 30 days';
  const start = Buffer.byteLength('Café é 🧾: ');
  assert.deepEqual(utf8RangeToUtf16(text, { start, end: start + 2 }), {
    start: 'Café é 🧾: '.length,
    length: 2,
    text: '30',
  });
  const receiptStart = Buffer.byteLength('Café é ');
  assert.deepEqual(utf8RangeToUtf16(text, { start: receiptStart, end: receiptStart + 4 }), {
    start: 'Café é '.length,
    length: 2,
    text: '🧾',
  });
  for (const range of [
    { start: -1, end: 1 },
    { start: 0, end: 0 },
    { start: 0.5, end: 1 },
    { start: 0, end: 1000 },
    { start: receiptStart + 1, end: receiptStart + 4 },
    { start: receiptStart, end: receiptStart + 2 },
  ])
    assert.throws(() => utf8RangeToUtf16(text, range));
  assert.throws(() => utf8RangeToUtf16('\ud800', { start: 0, end: 1 }), /invalid_source_text/);
});
test('stale binary/version/projection/text, no-op and invalid ranges refuse before engine open', () => {
  const control = controls[0];
  const request = requestFor(control, targetFor(control));
  const unopened = {
    openDocxSession() {
      assert.fail('engine must not open for an invalid request');
    },
  };
  for (const change of [
    { inputSha256: '0'.repeat(64) },
    { inputVersionId: 'other' },
    { projectionSha256: '0'.repeat(64) },
    { sessionVersion: 1 },
    { fullTextSha256: '0'.repeat(64) },
    { sourceAnchorId: 'missing' },
    { expectedText: 'wrong' },
    { replacement: request.expectedText },
    { range: { start: -1, end: 2 } },
    { replacement: '\ud800' },
    { replacement: 'new\nparagraph' },
    { replacement: 'x'.repeat(16_385) },
  ])
    assert.throws(() => createCandidate(unopened, control, { ...request, ...change }));
});
test('duplicate literal occurrences inside the selected paragraph refuse even with exact offsets', () => {
  const control = globalThis.structuredClone(controls[0]);
  const target = targetFor(control);
  target.text = '30 then 30';
  target.textSha256 = sha256(target.text);
  const request = requestFor(control, target);
  assert.throws(() => validateReplacementRequest(control, request), /range_not_unique/);
  // Overlapping occurrences also refuse; splitting on the needle would miss this ambiguity.
  target.text = 'aaa';
  target.textSha256 = sha256(target.text);
  assert.throws(
    () => validateReplacementRequest(control, requestFor(control, target, 'aa', 'b')),
    /range_not_unique/,
  );
});
test('compiled bridge refuses stale version, hash, full text, range and match count without mutation', () => {
  const control = controls[0];
  const target = targetFor(control);
  const session = engine.openDocxSession(control.bytes, {
    persistAnchorIds: false,
    smartQuotes: false,
    trackedChanges: 'accept',
    emitMarkdownPatch: false,
  });
  try {
    const snapshot = session.getStructuralParagraphs(0);
    const targetRow = snapshot.paragraphs.find((row) => row.path.at(-1).sameNameIndex === 3);
    assert.ok(targetRow);
    const start = target.text.indexOf('30');
    const guards = {
      expectedVersion: 0,
      expectedContentHash: targetRow.contentHash,
      expectedText: target.text,
      expectedKind: 'p',
      expectedTextRange: { start, length: 2, text: '30' },
    };
    const before = session.getPackageManifest();
    for (const change of [
      { expectedVersion: 1 },
      { expectedContentHash: 'wrong' },
      { expectedText: 'wrong' },
      { expectedKind: 'h' },
      { expectedTextRange: { start: start + 1, length: 2, text: '30' } },
    ]) {
      const results = session.replaceTextRange(targetRow.anchorId, '30', '60', {
        expectedMatchCount: 1,
        preconditions: { ...guards, ...change },
      });
      assert.equal(results.length, 1);
      assert.equal(results[0].success, false);
      assert.equal(session.getVersion(), 0);
      assert.deepEqual(session.getPackageManifest(), before);
    }
    const results = session.replaceTextRange(targetRow.anchorId, '30', '60', {
      expectedMatchCount: 2,
      preconditions: guards,
    });
    assert.equal(results[0].success, false);
    assert.equal(session.getVersion(), 0);
    assert.deepEqual(session.getPackageManifest(), before);
  } finally {
    session.close();
  }
});
