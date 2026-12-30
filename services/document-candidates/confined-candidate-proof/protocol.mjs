// Original experimental contract. Raw engine bytes never constitute validation or approval.
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

export const PROFILE_ID = 'linux-docx-node-wasm-v1';
export const MAX_INPUT_BYTES = 12 * 1024 * 1024;
export const MAX_OUTPUT_BYTES = 1024 * 1024;
export const MAX_CANDIDATE_BYTES = 512 * 1024;
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, names) =>
  object(value) && Object.keys(value).sort().join('|') === [...names].sort().join('|');
const hash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const uuid = (value) =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const refuse = () => {
  throw new Error('confined_candidate_protocol_invalid');
};
const sorted = (value) =>
  Array.isArray(value)
    ? value.map(sorted)
    : object(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, sorted(value[key])]),
        )
      : value;
export const canonicalJson = (value) => JSON.stringify(sorted(value));
export const canonicalSha = (value) => sha256(canonicalJson(value));
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
const profile = {
  schemaVersion: 1,
  name: 'exact-ooxml-paragraph-v1',
  textView: 'final-visible-v1',
  pathUnit: 'expanded-qname-sibling-index-one-based',
  offsetUnit: 'utf8-byte-in-block',
};

function text(value, maximum = 65_536) {
  if (typeof value !== 'string' || !value.isWellFormed() || Buffer.byteLength(value) > maximum)
    return false;
  for (const scalar of value) {
    const point = scalar.codePointAt(0);
    if (
      (point < 32 && ![9, 10, 13].includes(point)) ||
      point === 127 ||
      point === 0xfffe ||
      point === 0xffff
    )
      return false;
  }
  return true;
}
function path(value) {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 64 &&
    value.every(
      (step) =>
        keys(step, ['namespace', 'localName', 'index']) &&
        typeof step.namespace === 'string' &&
        step.namespace.length <= 256 &&
        typeof step.localName === 'string' &&
        /^[A-Za-z_][A-Za-z0-9_.-]{0,127}$/.test(step.localName) &&
        Number.isSafeInteger(step.index) &&
        step.index > 0 &&
        step.index <= 100_000,
    )
  );
}
function projection(value, inputSha256) {
  if (
    !keys(value, [
      'schemaVersion',
      'inputVersionId',
      'inputSha256',
      'projection',
      'projectionSha256',
      'anchors',
      'excluded',
    ]) ||
    value.schemaVersion !== 1 ||
    !uuid(value.inputVersionId) ||
    value.inputSha256 !== inputSha256 ||
    !same(value.projection, profile) ||
    value.projectionSha256 !== canonicalSha(profile) ||
    !Array.isArray(value.anchors) ||
    !value.anchors.length ||
    value.anchors.length > 10_000 ||
    !Array.isArray(value.excluded) ||
    value.excluded.length > 10_000
  )
    refuse();
  const ids = new Set(),
    locations = new Set();
  let textBytes = 0;
  for (const anchor of value.anchors) {
    if (
      !keys(anchor, ['anchorId', 'partUri', 'path', 'text', 'textSha256', 'nodeSha256']) ||
      !uuid(anchor.anchorId) ||
      ids.has(anchor.anchorId) ||
      !text(anchor.partUri, 512) ||
      !anchor.partUri.startsWith('/') ||
      !path(anchor.path) ||
      !text(anchor.text) ||
      anchor.textSha256 !== sha256(anchor.text) ||
      !hash(anchor.nodeSha256)
    )
      refuse();
    const location = canonicalJson([anchor.partUri, anchor.path]);
    if (locations.has(location)) refuse();
    locations.add(location);
    ids.add(anchor.anchorId);
    textBytes += Buffer.byteLength(anchor.text);
    if (textBytes > 1024 * 1024) refuse();
  }
  for (const excluded of value.excluded) {
    if (
      !keys(excluded, ['partUri', 'path', 'reason']) ||
      !text(excluded.partUri, 512) ||
      !excluded.partUri.startsWith('/') ||
      !path(excluded.path) ||
      typeof excluded.reason !== 'string' ||
      !/^[a-z_]{1,128}$/.test(excluded.reason)
    )
      refuse();
  }
}
function rangeInUtf16(source, range) {
  if (
    !keys(range, ['start', 'end']) ||
    !Number.isSafeInteger(range.start) ||
    !Number.isSafeInteger(range.end) ||
    range.start < 0 ||
    range.start >= range.end ||
    range.end > Buffer.byteLength(source)
  )
    refuse();
  const boundaries = new Map([[0, 0]]);
  let byte = 0,
    unit = 0;
  for (const scalar of source) {
    byte += Buffer.byteLength(scalar);
    unit += scalar.length;
    boundaries.set(byte, unit);
  }
  if (!boundaries.has(range.start) || !boundaries.has(range.end)) refuse();
  return {
    start: boundaries.get(range.start),
    length: boundaries.get(range.end) - boundaries.get(range.start),
  };
}
function edit(request) {
  if (request.operation === 'save-only') {
    if (request.edit !== null || request.targetNodeSha256 !== null) refuse();
    return null;
  }
  const e = request.edit;
  if (
    !keys(e, [
      'inputSha256',
      'inputVersionId',
      'projectionSha256',
      'sessionVersion',
      'sourceAnchorId',
      'fullTextSha256',
      'range',
      'expectedText',
      'replacement',
    ]) ||
    e.inputSha256 !== request.inputSha256 ||
    e.inputVersionId !== request.projection.inputVersionId ||
    e.projectionSha256 !== request.projection.projectionSha256 ||
    e.sessionVersion !== 0 ||
    !text(e.expectedText) ||
    !text(e.replacement, 16_384) ||
    /[\r\n\t]/u.test(e.replacement)
  )
    refuse();
  const target = request.projection.anchors.find((row) => row.anchorId === e.sourceAnchorId);
  if (
    !target ||
    target.partUri !== '/word/document.xml' ||
    e.fullTextSha256 !== target.textSha256 ||
    request.targetNodeSha256 !== target.nodeSha256
  )
    refuse();
  const range = rangeInUtf16(target.text, e.range);
  if (
    target.text.slice(range.start, range.start + range.length) !== e.expectedText ||
    e.expectedText === e.replacement ||
    target.text.indexOf(e.expectedText) !== range.start ||
    target.text.indexOf(e.expectedText, range.start + 1) !== -1
  )
    refuse();
  return { target, range };
}
function parse(bytes, maximum) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > maximum) refuse();
  try {
    const encoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      value = JSON.parse(encoded);
    if (canonicalJson(value) + '\n' !== encoded) refuse();
    return value;
  } catch {
    return refuse();
  }
}
function binary(encoded, length, digest, maximum) {
  if (
    typeof encoded !== 'string' ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    length > maximum ||
    !hash(digest) ||
    encoded.length > Math.ceil(maximum / 3) * 4
  )
    refuse();
  const bytes = new Uint8Array(Buffer.from(encoded, 'base64'));
  if (
    Buffer.from(bytes).toString('base64') !== encoded ||
    bytes.length !== length ||
    sha256(bytes) !== digest
  )
    refuse();
  return bytes;
}
export function parseCandidateRequest(bytes, manifestSha256) {
  const r = parse(bytes, MAX_INPUT_BYTES);
  if (
    !keys(r, [
      'schemaVersion',
      'operation',
      'profileId',
      'runtimeManifestSha256',
      'inputSha256',
      'inputByteLength',
      'contentBase64',
      'projection',
      'projectionPayloadSha256',
      'fixture',
      'edit',
      'targetNodeSha256',
      'requestSha256',
    ]) ||
    r.schemaVersion !== 1 ||
    !['save-only', 'literal-edit'].includes(r.operation) ||
    r.profileId !== PROFILE_ID ||
    !hash(manifestSha256) ||
    r.runtimeManifestSha256 !== manifestSha256 ||
    !hash(r.requestSha256) ||
    !keys(r.fixture, ['id', 'sha256']) ||
    typeof r.fixture.id !== 'string' ||
    !/^[0-9a-z-]{1,128}$/.test(r.fixture.id) ||
    r.fixture.sha256 !== r.inputSha256
  )
    refuse();
  const original = binary(r.contentBase64, r.inputByteLength, r.inputSha256, 8 * 1024 * 1024);
  projection(r.projection, r.inputSha256);
  if (r.projectionPayloadSha256 !== canonicalSha(r.projection)) refuse();
  const { requestSha256, ...unsigned } = r;
  if (requestSha256 !== canonicalSha(unsigned)) refuse();
  edit(r);
  return { request: r, original };
}
export function encodeCandidateRequest(control, bundle, operation, proposedEdit = null) {
  if (!control || !(control.bytes instanceof Uint8Array)) refuse();
  const target =
    proposedEdit &&
    control.projection.anchors.find((row) => row.anchorId === proposedEdit.sourceAnchorId);
  const unsigned = {
    schemaVersion: 1,
    operation,
    profileId: PROFILE_ID,
    runtimeManifestSha256: bundle.manifestSha256,
    inputSha256: control.fixture.sha256,
    inputByteLength: control.bytes.length,
    contentBase64: Buffer.from(control.bytes).toString('base64'),
    projection: control.projection,
    projectionPayloadSha256: canonicalSha(control.projection),
    fixture: { id: control.fixture.id, sha256: control.fixture.sha256 },
    edit: proposedEdit,
    targetNodeSha256: target?.nodeSha256 ?? null,
  };
  const bytes = Buffer.from(
    canonicalJson({ ...unsigned, requestSha256: canonicalSha(unsigned) }) + '\n',
  );
  parseCandidateRequest(bytes, bundle.manifestSha256);
  return bytes;
}
function measurements(request, raw, value) {
  const common =
    value &&
    value.inputSha256 === request.inputSha256 &&
    value.candidateSha256 === sha256(raw) &&
    value.candidateByteLength === raw.length &&
    value.inputUnchanged === true;
  if (!common) refuse();
  if (request.operation === 'save-only') {
    if (
      !keys(value, [
        'inputSha256',
        'candidateSha256',
        'inputByteLength',
        'candidateByteLength',
        'inputUnchanged',
        'boundOriginalParagraphs',
        'liveTextsUnchanged',
        'reopenedTextsUnchanged',
        'sessionVersion',
      ]) ||
      value.inputByteLength !== request.inputByteLength ||
      value.boundOriginalParagraphs !==
        request.projection.anchors.filter((row) => row.partUri === '/word/document.xml').length ||
      value.liveTextsUnchanged !== true ||
      value.reopenedTextsUnchanged !== true ||
      value.sessionVersion !== 0
    )
      refuse();
  } else {
    const { target, range } = edit(request);
    if (
      !keys(value, [
        'inputVersionId',
        'inputSha256',
        'projectionSha256',
        'targetSourceAnchorId',
        'targetPath',
        'sourceTextSha256',
        'sourceRangeUtf8',
        'translatedRangeUtf16',
        'expectedTextSha256',
        'replacementSha256',
        'candidateSha256',
        'candidateByteLength',
        'exactOneLiteralReplacement',
        'liveAndReopenedTextChangesExact',
        'inputUnchanged',
        'sessionVersionBefore',
        'sessionVersionAfter',
        'candidateReopenedVersion',
      ]) ||
      value.inputVersionId !== request.projection.inputVersionId ||
      value.projectionSha256 !== request.projection.projectionSha256 ||
      value.targetSourceAnchorId !== target.anchorId ||
      !same(value.targetPath, target.path) ||
      value.sourceTextSha256 !== target.textSha256 ||
      !same(value.sourceRangeUtf8, request.edit.range) ||
      !same(value.translatedRangeUtf16, range) ||
      value.expectedTextSha256 !== sha256(request.edit.expectedText) ||
      value.replacementSha256 !== sha256(request.edit.replacement) ||
      value.exactOneLiteralReplacement !== true ||
      value.liveAndReopenedTextChangesExact !== true ||
      value.sessionVersionBefore !== 0 ||
      value.sessionVersionAfter !== 1 ||
      value.candidateReopenedVersion !== 0
    )
      refuse();
  }
}
export function encodeCandidateResponse(request, raw, observations) {
  if (!(raw instanceof Uint8Array) || !raw.length || raw.length > MAX_CANDIDATE_BYTES) refuse();
  measurements(request, raw, observations);
  const response = {
    schemaVersion: 1,
    operation: request.operation,
    profileId: PROFILE_ID,
    runtimeManifestSha256: request.runtimeManifestSha256,
    requestSha256: request.requestSha256,
    inputSha256: request.inputSha256,
    projectionPayloadSha256: request.projectionPayloadSha256,
    rawCandidateSha256: sha256(raw),
    rawCandidateByteLength: raw.length,
    rawContentBase64: Buffer.from(raw).toString('base64'),
    measurements: observations,
    candidateStatus: 'unvalidated-raw',
    independentValidationPerformed: false,
  };
  const bytes = Buffer.from(canonicalJson(response) + '\n');
  if (bytes.length > MAX_OUTPUT_BYTES) refuse();
  return bytes;
}
export function decodeCandidateResponse(bytes, control, bundle, operation, proposedEdit = null) {
  const { request } = parseCandidateRequest(
    encodeCandidateRequest(control, bundle, operation, proposedEdit),
    bundle.manifestSha256,
  );
  const r = parse(bytes, MAX_OUTPUT_BYTES);
  if (
    !keys(r, [
      'schemaVersion',
      'operation',
      'profileId',
      'runtimeManifestSha256',
      'requestSha256',
      'inputSha256',
      'projectionPayloadSha256',
      'rawCandidateSha256',
      'rawCandidateByteLength',
      'rawContentBase64',
      'measurements',
      'candidateStatus',
      'independentValidationPerformed',
    ]) ||
    r.schemaVersion !== 1 ||
    r.operation !== request.operation ||
    r.profileId !== PROFILE_ID ||
    r.runtimeManifestSha256 !== request.runtimeManifestSha256 ||
    r.requestSha256 !== request.requestSha256 ||
    r.inputSha256 !== request.inputSha256 ||
    r.projectionPayloadSha256 !== request.projectionPayloadSha256 ||
    r.candidateStatus !== 'unvalidated-raw' ||
    r.independentValidationPerformed !== false
  )
    refuse();
  const raw = binary(
    r.rawContentBase64,
    r.rawCandidateByteLength,
    r.rawCandidateSha256,
    MAX_CANDIDATE_BYTES,
  );
  measurements(request, raw, r.measurements);
  return {
    rawCandidateBytes: raw,
    measurements: r.measurements,
    requestSha256: r.requestSha256,
    projectionPayloadSha256: r.projectionPayloadSha256,
  };
}
