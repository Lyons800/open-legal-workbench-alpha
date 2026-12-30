import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalJson,
  canonicalSha,
  sha256,
  MAX_CANDIDATE_BYTES,
  MAX_OUTPUT_BYTES,
  encodeCandidateRequest,
  parseCandidateRequest,
  encodeCandidateResponse,
  decodeCandidateResponse,
} from './protocol.mjs';

const manifestSha256 = 'a'.repeat(64),
  bundle = { manifestSha256 };
const frame = (value) => Buffer.from(canonicalJson(value) + '\n');
function control() {
  const bytes = new Uint8Array(Buffer.from('OWNED SYNTHETIC PROTOCOL BYTES'));
  const profile = {
    schemaVersion: 1,
    name: 'exact-ooxml-paragraph-v1',
    textView: 'final-visible-v1',
    pathUnit: 'expanded-qname-sibling-index-one-based',
    offsetUnit: 'utf8-byte-in-block',
  };
  const text = 'Notice 😀 e\u0301 is 30 days.';
  const anchor = {
    anchorId: '11111111-1111-5111-8111-111111111111',
    partUri: '/word/document.xml',
    path: [
      {
        namespace: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        localName: 'document',
        index: 1,
      },
      {
        namespace: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        localName: 'body',
        index: 1,
      },
      {
        namespace: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
        localName: 'p',
        index: 1,
      },
    ],
    text,
    textSha256: sha256(text),
    nodeSha256: 'b'.repeat(64),
  };
  return {
    bytes,
    fixture: { id: 'owned-protocol', sha256: sha256(bytes) },
    projection: {
      schemaVersion: 1,
      inputVersionId: '22222222-2222-5222-8222-222222222222',
      inputSha256: sha256(bytes),
      projection: profile,
      projectionSha256: canonicalSha(profile),
      anchors: [anchor],
      excluded: [],
    },
  };
}
function editFor(c, needle = '30', replacement = '60') {
  const t = c.projection.anchors[0],
    start = t.text.indexOf(needle);
  return {
    inputSha256: c.fixture.sha256,
    inputVersionId: c.projection.inputVersionId,
    projectionSha256: c.projection.projectionSha256,
    sessionVersion: 0,
    sourceAnchorId: t.anchorId,
    fullTextSha256: t.textSha256,
    range: {
      start: Buffer.byteLength(t.text.slice(0, start)),
      end: Buffer.byteLength(t.text.slice(0, start + needle.length)),
    },
    expectedText: needle,
    replacement,
  };
}
function observations(c, raw, e = null) {
  const base = {
    inputSha256: c.fixture.sha256,
    candidateSha256: sha256(raw),
    candidateByteLength: raw.length,
    inputUnchanged: true,
  };
  if (!e)
    return {
      ...base,
      inputByteLength: c.bytes.length,
      boundOriginalParagraphs: 1,
      liveTextsUnchanged: true,
      reopenedTextsUnchanged: true,
      sessionVersion: 0,
    };
  return {
    ...base,
    inputVersionId: c.projection.inputVersionId,
    projectionSha256: c.projection.projectionSha256,
    targetSourceAnchorId: e.sourceAnchorId,
    targetPath: c.projection.anchors[0].path,
    sourceTextSha256: e.fullTextSha256,
    sourceRangeUtf8: e.range,
    translatedRangeUtf16: {
      start: c.projection.anchors[0].text.indexOf(e.expectedText),
      length: e.expectedText.length,
    },
    expectedTextSha256: sha256(e.expectedText),
    replacementSha256: sha256(e.replacement),
    exactOneLiteralReplacement: true,
    liveAndReopenedTextChangesExact: true,
    sessionVersionBefore: 0,
    sessionVersionAfter: 1,
    candidateReopenedVersion: 0,
  };
}
function signed(value) {
  const unsigned = { ...value };
  delete unsigned.requestSha256;
  return { ...unsigned, requestSha256: canonicalSha(unsigned) };
}
const invalid = (fn) => assert.throws(fn, { message: 'confined_candidate_protocol_invalid' });

test('canonical payload identity binds the complete projection independently of its profile identity', () => {
  assert.equal(
    canonicalSha({ z: ['😀', 1], a: { c: 2, b: 1 } }),
    canonicalSha({ a: { b: 1, c: 2 }, z: ['😀', 1] }),
  );
  const c = control(),
    wire = encodeCandidateRequest(c, bundle, 'save-only');
  const { request, original } = parseCandidateRequest(wire, manifestSha256);
  assert.deepEqual(original, c.bytes);
  assert.equal(request.projectionPayloadSha256, canonicalSha(c.projection));
  const changed = globalThis.structuredClone(c);
  changed.projection.anchors[0].nodeSha256 = 'c'.repeat(64);
  const next = parseCandidateRequest(
    encodeCandidateRequest(changed, bundle, 'save-only'),
    manifestSha256,
  ).request;
  assert.equal(request.projection.projectionSha256, next.projection.projectionSha256);
  assert.notEqual(request.projectionPayloadSha256, next.projectionPayloadSha256);
  assert.notEqual(request.requestSha256, next.requestSha256);
});
test('request framing refuses BOM, duplicates, invalid UTF-8, extra output and noncanonical whitespace', () => {
  const wire = encodeCandidateRequest(control(), bundle, 'save-only');
  for (const bad of [
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), wire]),
    wire.subarray(0, wire.length - 1),
    Buffer.concat([wire, wire]),
    Buffer.concat([Buffer.from([0xff]), wire]),
    Buffer.from(' ' + wire),
    Buffer.from(wire.toString().replace('{', '{"schemaVersion":1,')),
  ])
    invalid(() => parseCandidateRequest(bad, manifestSha256));
});
test('signed stale source, version, node, profile and unsupported operation changes refuse before execution', () => {
  const c = control(),
    e = editFor(c),
    r = JSON.parse(encodeCandidateRequest(c, bundle, 'literal-edit', e));
  const mutations = [
    (r) => (r.operation = 'tracked-edit'),
    (r) => (r.profileId = 'other'),
    (r) => (r.runtimeManifestSha256 = 'c'.repeat(64)),
    (r) => r.inputByteLength++,
    (r) => (r.contentBase64 += '='),
    (r) => (r.targetNodeSha256 = 'c'.repeat(64)),
    (r) => (r.edit.inputVersionId = '33333333-3333-5333-8333-333333333333'),
    (r) => (r.edit.sessionVersion = 1),
    (r) => (r.edit.fullTextSha256 = 'c'.repeat(64)),
    (r) => (r.projectionPayloadSha256 = 'c'.repeat(64)),
    (r) => (r.projection.projectionSha256 = 'c'.repeat(64)),
    (r) => (r.extra = true),
  ];
  for (const mutate of mutations) {
    const next = globalThis.structuredClone(r);
    mutate(next);
    invalid(() => parseCandidateRequest(frame(signed(next)), manifestSha256));
  }
  const tampered = globalThis.structuredClone(r);
  tampered.edit.replacement = '90';
  invalid(() => parseCandidateRequest(frame(tampered), manifestSha256));
});
test('literal range guards preserve scalar boundaries, combining content and empty replacement', () => {
  const c = control();
  for (const [needle, replacement] of [
    ['😀', '🧑‍⚖️'],
    ['e\u0301', 'é'],
    ['30', ''],
  ]) {
    const e = editFor(c, needle, replacement);
    assert.equal(
      parseCandidateRequest(encodeCandidateRequest(c, bundle, 'literal-edit', e), manifestSha256)
        .request.edit.replacement,
      replacement,
    );
  }
  for (const mutate of [
    (e) => e.range.start++,
    (e) => e.range.end--,
    (e) => (e.replacement = '\ud800'),
    (e) => (e.replacement = '\u0000'),
    (e) => (e.replacement = '\ufffe'),
    (e) => (e.replacement = '\n'),
    (e) => (e.replacement = e.expectedText),
  ]) {
    const e = editFor(c, '😀');
    mutate(e);
    invalid(() => encodeCandidateRequest(c, bundle, 'literal-edit', e));
  }
});
test('repeated paragraphs keep distinct exact targets while duplicated identities and ambiguous needles refuse', () => {
  const c = control(),
    other = globalThis.structuredClone(c.projection.anchors[0]);
  other.anchorId = '33333333-3333-5333-8333-333333333333';
  other.path.at(-1).index = 2;
  c.projection.anchors.push(other);
  const e = editFor(c);
  e.sourceAnchorId = other.anchorId;
  assert.equal(
    parseCandidateRequest(encodeCandidateRequest(c, bundle, 'literal-edit', e), manifestSha256)
      .request.edit.sourceAnchorId,
    other.anchorId,
  );
  const duplicate = globalThis.structuredClone(c);
  duplicate.projection.anchors[1].anchorId = duplicate.projection.anchors[0].anchorId;
  invalid(() => encodeCandidateRequest(duplicate, bundle, 'literal-edit', e));
  const ambiguous = control();
  ambiguous.projection.anchors[0].text = '3030';
  ambiguous.projection.anchors[0].textSha256 = sha256('3030');
  invalid(() => encodeCandidateRequest(ambiguous, bundle, 'literal-edit', editFor(ambiguous)));
});
test('raw responses round-trip exact bytes and bind every source observation without validation authority', () => {
  const c = control(),
    raw = new Uint8Array([0, 255, 1, 42]);
  for (const e of [null, editFor(c)]) {
    const op = e ? 'literal-edit' : 'save-only',
      r = parseCandidateRequest(encodeCandidateRequest(c, bundle, op, e), manifestSha256).request;
    const response = encodeCandidateResponse(r, raw, observations(c, raw, e));
    assert.deepEqual(decodeCandidateResponse(response, c, bundle, op, e).rawCandidateBytes, raw);
    const mutations = [
      (v) => (v.requestSha256 = 'c'.repeat(64)),
      (v) => (v.rawCandidateSha256 = 'c'.repeat(64)),
      (v) => v.rawCandidateByteLength++,
      (v) => (v.rawContentBase64 += '='),
      (v) => (v.candidateStatus = 'validated'),
      (v) => (v.independentValidationPerformed = true),
      (v) => (v.privateHandle = 'opaque'),
      (v) => (v.measurements.inputUnchanged = false),
      (v) => (v.measurements.sessionHandle = 'opaque'),
    ];
    if (e) mutations.push((v) => v.measurements.translatedRangeUtf16.start++);
    for (const mutate of mutations) {
      const changed = JSON.parse(response);
      mutate(changed);
      invalid(() => decodeCandidateResponse(frame(changed), c, bundle, op, e));
    }
    for (const bad of [
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), response]),
      Buffer.concat([response, response]),
      response.subarray(0, response.length - 1),
      Buffer.from([0xff]),
    ])
      invalid(() => decodeCandidateResponse(bad, c, bundle, op, e));
  }
});
test('candidate binary cap fits the unchanged output budget and oversized bytes refuse', () => {
  const c = control(),
    r = parseCandidateRequest(
      encodeCandidateRequest(c, bundle, 'save-only'),
      manifestSha256,
    ).request;
  const maximum = new Uint8Array(MAX_CANDIDATE_BYTES),
    wire = encodeCandidateResponse(r, maximum, observations(c, maximum));
  assert.ok(wire.length < MAX_OUTPUT_BYTES);
  assert.equal(
    decodeCandidateResponse(wire, c, bundle, 'save-only').rawCandidateBytes.length,
    MAX_CANDIDATE_BYTES,
  );
  const excess = new Uint8Array(MAX_CANDIDATE_BYTES + 1);
  invalid(() => encodeCandidateResponse(r, excess, observations(c, excess)));
});
