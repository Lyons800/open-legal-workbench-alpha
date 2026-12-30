// These authority/lifecycle controls do not import or initialize the compiled engine.
import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareControls, sha256 } from '../live-session-proof/controls.mjs';
import {
  createCandidate,
  saveOnly,
  utf8RangeToUtf16,
  validateReplacementRequest,
} from '../saved-candidate-proof/engine.mjs';

const controls = prepareControls();
const targetFor = (control) =>
  control.projection.anchors.find(
    (anchor) =>
      anchor.partUri === '/word/document.xml' &&
      (control.fixture.id === '42-repeated-cells'
        ? anchor.path.some((step) => step.localName === 'tc' && step.index === 2)
        : anchor.path.at(-1).localName === 'p' &&
          anchor.path.at(-1).index === (control.fixture.id === '41-repeated-body' ? 3 : 2)),
  );
function requestFor(control, target = targetFor(control), needle = '30', replacement = '60') {
  assert.ok(target);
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

test('all seven bounded literal requests pass source guards without opening the engine', () => {
  const examples = controls.map((control) => ({ control, request: requestFor(control) }));
  const unicode = controls.find((control) => control.fixture.id === '44-unicode-split-runs');
  for (const [needle, replacement] of [
    ['is 30', 'is **60** "days"'],
    ['30', ''],
    ['🧾', '📄'],
  ])
    examples.push({
      control: unicode,
      request: requestFor(unicode, targetFor(unicode), needle, replacement),
    });
  assert.equal(examples.length, 7);
  for (const { control, request } of examples) {
    const { target, range } = validateReplacementRequest(control, request);
    assert.equal(target.anchorId, request.sourceAnchorId);
    assert.equal(range.text, request.expectedText);
    assert.equal(sha256(control.bytes), control.fixture.sha256);
  }
});

test('stale authority, unsupported text and invalid ranges refuse before engine open', () => {
  const control = controls[0];
  const request = requestFor(control);
  let opened = 0;
  const unopened = {
    openDocxSession() {
      opened += 1;
      throw new Error('engine_opened');
    },
  };
  for (const changes of [
    { inputSha256: '0'.repeat(64) },
    { inputVersionId: '00000000-0000-4000-8000-000000000000' },
    { projectionSha256: '0'.repeat(64) },
    { sessionVersion: 1 },
    { sourceAnchorId: 'missing' },
    { fullTextSha256: '0'.repeat(64) },
    { expectedText: 'wrong' },
    { replacement: request.expectedText },
    { replacement: '\ud800' },
    { replacement: 'line\nchange' },
    { replacement: '\u0001' },
    { replacement: 'x'.repeat(16_385) },
    { range: { start: -1, end: 2 } },
    { range: { start: request.range.start, end: request.range.start } },
    { range: { start: request.range.start + 0.5, end: request.range.end } },
  ])
    assert.throws(
      () => createCandidate(unopened, control, { ...request, ...changes }),
      (error) => error.message !== 'engine_opened',
    );
  assert.equal(opened, 0);
});

test('changed source bytes, ambiguous identity and unsupported story refuse before open', () => {
  const control = controls[0];
  const request = requestFor(control);
  let opened = 0;
  const unopened = {
    openDocxSession() {
      opened += 1;
      throw new Error('engine_opened');
    },
  };
  const changed = globalThis.structuredClone(control);
  changed.bytes[0] ^= 1;
  assert.throws(() => createCandidate(unopened, changed, request), /fixture_binary_mismatch/);
  const ambiguous = globalThis.structuredClone(control);
  ambiguous.projection.anchors.push(globalThis.structuredClone(targetFor(control)));
  assert.throws(() => createCandidate(unopened, ambiguous, request), /ambiguous_source_anchor/);
  const unsupported = globalThis.structuredClone(control);
  targetFor(unsupported).partUri = '/word/header1.xml';
  assert.throws(() => createCandidate(unopened, unsupported, request), /unsupported_target_part/);
  assert.equal(opened, 0);
});

test('duplicate and overlapping literals refuse within the already selected source paragraph', () => {
  for (const [text, needle] of [
    ['30 and 30', '30'],
    ['aaa', 'aa'],
  ]) {
    const control = globalThis.structuredClone(controls[0]);
    const target = targetFor(control);
    target.text = text;
    target.textSha256 = sha256(text);
    assert.throws(
      () => validateReplacementRequest(control, requestFor(control, target, needle, 'x')),
      /range_not_unique/,
    );
  }
});

test('UTF8 coordinates reject scalar splits and preserve supplementary and combining sequences', () => {
  const text = 'Café é 🧾: 30';
  const prefix = 'Café é ';
  const start = Buffer.byteLength(prefix);
  assert.deepEqual(utf8RangeToUtf16(text, { start, end: start + 4 }), {
    start: prefix.length,
    length: 2,
    text: '🧾',
  });
  for (const range of [
    { start: start + 1, end: start + 4 },
    { start, end: start + 2 },
  ])
    assert.throws(() => utf8RangeToUtf16(text, range), /split_utf8_scalar/);
  const combiningStart = Buffer.byteLength('Café ');
  assert.equal(
    utf8RangeToUtf16(text, { start: combiningStart, end: combiningStart + 3 }).text,
    'é',
  );
});

test('opened sessions close when source binding fails for save-only or literal-edit', () => {
  for (const operation of ['save-only', 'literal-edit']) {
    let opened = 0;
    let closed = 0;
    const engine = {
      openDocxSession() {
        opened += 1;
        return {
          getStructuralParagraphs() {
            throw new Error('source_binding_failed');
          },
          close() {
            closed += 1;
          },
        };
      },
    };
    assert.throws(
      () =>
        operation === 'save-only'
          ? saveOnly(engine, controls[0])
          : createCandidate(engine, controls[0], requestFor(controls[0])),
      /source_binding_failed/,
    );
    assert.equal(opened, 1);
    assert.equal(closed, 1);
  }
});
