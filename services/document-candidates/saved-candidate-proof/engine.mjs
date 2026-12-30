// Original Apache-2.0 bounded saved-candidate experiment. No product Apply or durable handles.
import assert from 'node:assert/strict';
import { bindStructuralSnapshot } from '../live-session-proof/bindings.mjs';
import { sha256 } from '../live-session-proof/controls.mjs';

const settings = Object.freeze({
  persistAnchorIds: false,
  smartQuotes: false,
  trackedChanges: 'accept',
  emitMarkdownPatch: false,
});
function validText(text) {
  if (typeof text !== 'string' || !text.isWellFormed()) return false;
  for (const scalar of text) {
    const point = scalar.codePointAt(0);
    if ((point < 32 && point !== 9 && point !== 10 && point !== 13) || point === 127) return false;
  }
  return true;
}
const location = (row) => JSON.stringify([row.partUri, row.path]);
const sourceLocation = (anchor) =>
  location({
    partUri: anchor.partUri,
    path: anchor.path.map(({ namespace, localName, index }) => ({
      namespaceUri: namespace,
      localName,
      sameNameIndex: index,
    })),
  });
const textInventory = (snapshot) =>
  snapshot.paragraphs
    .map((row) => [location(row), row.visibleText])
    .sort(([a], [b]) => a.localeCompare(b, 'en'));

/** Translate half-open UTF-8 evidence offsets only at complete Unicode scalar boundaries. */
export function utf8RangeToUtf16(text, range) {
  assert.ok(validText(text), 'invalid_source_text');
  assert.ok(
    range &&
      Number.isSafeInteger(range.start) &&
      Number.isSafeInteger(range.end) &&
      range.start >= 0 &&
      range.end > range.start &&
      range.end <= Buffer.byteLength(text),
    'invalid_utf8_range',
  );
  const boundaries = new Map([[0, 0]]);
  let utf8 = 0;
  let utf16 = 0;
  for (const scalar of text) {
    utf8 += Buffer.byteLength(scalar);
    utf16 += scalar.length;
    boundaries.set(utf8, utf16);
  }
  assert.ok(boundaries.has(range.start) && boundaries.has(range.end), 'split_utf8_scalar');
  const start = boundaries.get(range.start);
  const end = boundaries.get(range.end);
  return Object.freeze({ start, length: end - start, text: text.slice(start, end) });
}

/** Validate immutable source authority before opening or mutating the engine. */
export function validateReplacementRequest(control, request) {
  const { fixture, bytes, projection } = control;
  assert.ok(bytes instanceof Uint8Array && bytes.length > 0, 'input_bytes_missing');
  const inputSha256 = sha256(bytes);
  assert.equal(fixture.sha256, inputSha256, 'fixture_binary_mismatch');
  assert.equal(projection.inputSha256, inputSha256, 'projection_binary_mismatch');
  assert.equal(request.inputSha256, inputSha256, 'stale_request_binary');
  assert.equal(request.inputVersionId, projection.inputVersionId, 'stale_request_source_version');
  assert.equal(request.projectionSha256, projection.projectionSha256, 'stale_request_projection');
  assert.equal(request.sessionVersion, 0, 'stale_request_session_version');
  const matches = projection.anchors.filter((anchor) => anchor.anchorId === request.sourceAnchorId);
  assert.equal(matches.length, 1, 'ambiguous_source_anchor');
  const target = matches[0];
  assert.equal(target.partUri, '/word/document.xml', 'unsupported_target_part');
  assert.ok(validText(target.text), 'invalid_source_text');
  assert.equal(target.textSha256, sha256(target.text), 'source_text_hash_mismatch');
  assert.equal(request.fullTextSha256, target.textSha256, 'stale_request_text');
  assert.ok(
    validText(request.replacement) && !/[\r\n\t]/u.test(request.replacement),
    'unsupported_replacement',
  );
  assert.ok(Buffer.byteLength(request.replacement) <= 16_384, 'replacement_limit');
  const range = utf8RangeToUtf16(target.text, request.range);
  assert.equal(request.expectedText, range.text, 'range_text_mismatch');
  assert.notEqual(request.replacement, range.text, 'no_op_replacement');
  // ReplaceTextRange addresses a literal needle, not an offset. Refuse duplicate occurrences,
  // including overlapping ones, before translating this uniquely identified range to that API.
  assert.equal(target.text.indexOf(range.text), range.start, 'range_not_unique');
  assert.equal(target.text.indexOf(range.text, range.start + 1), -1, 'range_not_unique');
  return Object.freeze({ target, range });
}

/** Save without edits; root independently validates the returned package, not merely these texts. */
export function saveOnly(engine, control, mark = () => {}) {
  const { bytes, fixture, projection } = control;
  assert.equal(sha256(bytes), fixture.sha256, 'fixture_binary_mismatch');
  mark('source-open');
  const session = engine.openDocxSession(bytes, settings);
  let failed = true;
  try {
    mark('source-structural-read');
    const before = session.getStructuralParagraphs(0);
    mark('source-structural-bind');
    const bound = bindStructuralSnapshot({
      bytes,
      projection,
      snapshot: before,
      expectedVersion: 0,
    });
    mark('candidate-save');
    const candidateBytes = new Uint8Array(session.save());
    assert.equal(session.getVersion(), 0, 'save_changed_session_version');
    mark('live-reprojection');
    session.project();
    mark('live-text-inventory');
    assert.deepEqual(textInventory(session.getStructuralParagraphs(0)), textInventory(before));
    mark('in-process-reopen');
    const reopened = engine.openDocxSession(candidateBytes, settings);
    let reopenFailed = true;
    try {
      mark('reopened-text-inventory');
      assert.equal(reopened.getVersion(), 0);
      assert.deepEqual(textInventory(reopened.getStructuralParagraphs(0)), textInventory(before));
      reopenFailed = false;
    } finally {
      if (!reopenFailed) mark('session-close');
      reopened.close();
    }
    mark('original-integrity');
    assert.equal(sha256(bytes), fixture.sha256, 'original_mutated');
    failed = false;
    return {
      candidateBytes,
      measurements: {
        inputSha256: fixture.sha256,
        candidateSha256: sha256(candidateBytes),
        inputByteLength: bytes.length,
        candidateByteLength: candidateBytes.length,
        inputUnchanged: true,
        boundOriginalParagraphs: bound.bindings.length,
        liveTextsUnchanged: true,
        reopenedTextsUnchanged: true,
        sessionVersion: 0,
      },
    };
  } finally {
    if (!failed) mark('session-close');
    session.close();
  }
}

/** One literal, untracked edit in a fresh exact-binary session. No Markdown interpretation. */
export function createCandidate(engine, control, request, mark = () => {}) {
  const { target, range } = validateReplacementRequest(control, request);
  const { bytes, projection, fixture } = control;
  mark('source-open');
  const session = engine.openDocxSession(bytes, settings);
  let failed = true;
  try {
    mark('source-structural-read');
    const snapshot = session.getStructuralParagraphs(0);
    mark('source-structural-bind');
    const { bindings } = bindStructuralSnapshot({
      bytes,
      projection,
      snapshot,
      expectedVersion: 0,
    });
    mark('target-crosscheck');
    const binding = bindings.find((item) => item.sourceAnchorId === request.sourceAnchorId);
    assert.ok(binding, 'target_binding_missing');
    const info = session.getAnchorInfo(binding.sessionHandle);
    assert.equal(info.visibleText, target.text);
    assert.equal(info.contentHash, binding.sessionContentHash);
    mark('literal-replacement');
    const results = session.replaceTextRange(
      binding.sessionHandle,
      range.text,
      request.replacement,
      {
        ignoreCase: false,
        expectedMatchCount: 1,
        maxReplacements: 1,
        preconditions: {
          expectedVersion: binding.sessionVersion,
          expectedContentHash: binding.sessionContentHash,
          expectedText: target.text,
          expectedKind: 'p',
          expectedTextRange: range,
        },
      },
    );
    mark('replacement-result');
    assert.equal(results.length, 1, 'unexpected_replacement_count');
    assert.equal(results[0].success, true, 'engine_replacement_refused');
    assert.equal(session.getVersion(), 1);
    mark('live-reprojection');
    session.project();
    mark('live-text-inventory');
    const changed = session.getStructuralParagraphs(1);
    const expected = new Map(textInventory(snapshot));
    const targetKey = sourceLocation(target);
    assert.ok(expected.has(targetKey), 'target_path_missing');
    expected.set(
      targetKey,
      target.text.slice(0, range.start) +
        request.replacement +
        target.text.slice(range.start + range.length),
    );
    const expectedTexts = [...expected].sort(([a], [b]) => a.localeCompare(b, 'en'));
    assert.deepEqual(textInventory(changed), expectedTexts, 'unexpected_live_text_change');
    mark('candidate-save');
    const candidateBytes = new Uint8Array(session.save());
    assert.equal(session.getVersion(), 1);
    mark('in-process-reopen');
    const reopened = engine.openDocxSession(candidateBytes, settings);
    let reopenFailed = true;
    try {
      mark('reopened-text-inventory');
      assert.equal(reopened.getVersion(), 0);
      assert.deepEqual(
        textInventory(reopened.getStructuralParagraphs(0)),
        expectedTexts,
        'unexpected_reopened_text_change',
      );
      reopenFailed = false;
    } finally {
      if (!reopenFailed) mark('session-close');
      reopened.close();
    }
    mark('original-integrity');
    assert.equal(sha256(bytes), fixture.sha256, 'original_mutated');
    failed = false;
    return {
      candidateBytes,
      measurements: {
        inputVersionId: projection.inputVersionId,
        inputSha256: fixture.sha256,
        projectionSha256: projection.projectionSha256,
        targetSourceAnchorId: target.anchorId,
        targetPath: target.path,
        sourceTextSha256: target.textSha256,
        sourceRangeUtf8: { ...request.range },
        translatedRangeUtf16: { start: range.start, length: range.length },
        expectedTextSha256: sha256(range.text),
        replacementSha256: sha256(request.replacement),
        candidateSha256: sha256(candidateBytes),
        candidateByteLength: candidateBytes.length,
        exactOneLiteralReplacement: true,
        liveAndReopenedTextChangesExact: true,
        inputUnchanged: true,
        sessionVersionBefore: 0,
        sessionVersionAfter: 1,
        candidateReopenedVersion: 0,
      },
    };
  } finally {
    if (!failed) mark('session-close');
    session.close();
  }
}

/** Requires a new independent projection of saved bytes; original locators are not reused. */
export function inspectReopened(engine, { bytes, projection }) {
  const session = engine.openDocxSession(bytes, settings);
  try {
    const snapshot = session.getStructuralParagraphs(0);
    const { bindings, outOfProfile } = bindStructuralSnapshot({
      bytes,
      projection,
      snapshot,
      expectedVersion: 0,
    });
    for (const binding of bindings) {
      const info = session.getAnchorInfo(binding.sessionHandle);
      assert.equal(info.contentHash, binding.sessionContentHash);
      assert.equal(sha256(info.visibleText), binding.textSha256);
    }
    return {
      candidateSha256: sha256(bytes),
      candidateInputVersionId: projection.inputVersionId,
      candidateProjectionSha256: projection.projectionSha256,
      reboundParagraphs: bindings.length,
      sourceOutOfProfileCount: outOfProfile.length,
      sameSessionInfoCrosscheck: true,
      privateHandlesRetained: false,
    };
  } finally {
    session.close();
  }
}
