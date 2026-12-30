// Closed experimental wire protocol. It conveys observations, never an editing capability.
import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';
export const PROFILE_ID = 'linux-docx-node-wasm-v1';
export const MAX_INPUT_BYTES = 12 * 1024 * 1024;
export const MAX_OUTPUT_BYTES = 1024 * 1024;
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
// Private diagnostic vocabulary. No exception-derived strings or document values are permitted.
export const FAILURE_CHECKPOINTS = Object.freeze({
  candidate: Object.freeze({
    'request-validated': 'operation-incomplete',
    'engine-initialization': 'operation-incomplete',
    'source-open': 'operation-incomplete',
    'source-structural-read': 'structural-read-failed',
    'source-structural-bind': 'structural-binding-failed',
    'target-crosscheck': 'target-crosscheck-failed',
    'literal-replacement': 'operation-incomplete',
    'replacement-result': 'replacement-result-invalid',
    'live-reprojection': 'operation-incomplete',
    'live-text-inventory': 'text-inventory-mismatch',
    'candidate-save': 'operation-incomplete',
    'in-process-reopen': 'operation-incomplete',
    'reopened-text-inventory': 'text-inventory-mismatch',
    'original-integrity': 'input-integrity-failed',
    'response-framing': 'response-invalid',
    'session-close': 'operation-incomplete',
  }),
  project: Object.freeze({
    'request-validated': 'operation-incomplete',
    'engine-initialization': 'operation-incomplete',
    'fresh-open': 'operation-incomplete',
    'fresh-version': 'version-mismatch',
    'fresh-manifest-read': 'operation-incomplete',
    'fresh-structural-read': 'structural-read-failed',
    'fresh-structural-stability': 'structural-read-changed',
    'fresh-structural-bind': 'structural-binding-failed',
    'fresh-anchor-crosscheck': 'target-crosscheck-failed',
    'fresh-manifest-equality': 'manifest-changed',
    'fresh-original-integrity': 'input-integrity-failed',
    'fresh-refusal-policy': 'refusal-policy-failed',
    'response-framing': 'response-invalid',
    'session-close': 'operation-incomplete',
  }),
});
export const MAX_FAILURE_BYTES = 1024;
const fail = () => {
  throw new Error('confined_protocol_invalid');
};
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const keys = (value, expected) =>
  object(value) && Object.keys(value).sort().join('|') === [...expected].sort().join('|');
const sha = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
export function failureIdentity(requestBytes, manifestSha256, program, inputSha256) {
  if (
    !(requestBytes instanceof Uint8Array) ||
    !requestBytes.length ||
    requestBytes.length > MAX_INPUT_BYTES ||
    typeof program !== 'string' ||
    !Object.hasOwn(FAILURE_CHECKPOINTS, program) ||
    !sha(manifestSha256) ||
    !sha(inputSha256)
  )
    fail();
  return Object.freeze({
    program,
    runtimeManifestSha256: manifestSha256,
    requestSha256: sha256(requestBytes),
    inputSha256,
  });
}
export function validateFailureDiagnostic(value, expected) {
  if (
    !keys(value, [
      'schemaVersion',
      'kind',
      'profileId',
      'program',
      'runtimeManifestSha256',
      'requestSha256',
      'inputSha256',
      'checkpoint',
      'invariant',
    ]) ||
    value.schemaVersion !== 1 ||
    value.kind !== 'docx-runtime-failure-v1' ||
    value.profileId !== PROFILE_ID ||
    typeof value.program !== 'string' ||
    !Object.hasOwn(FAILURE_CHECKPOINTS, value.program) ||
    !['runtimeManifestSha256', 'requestSha256', 'inputSha256'].every(
      (key) => sha(value[key]) && value[key] === expected?.[key],
    ) ||
    value.program !== expected?.program ||
    typeof value.checkpoint !== 'string' ||
    !Object.hasOwn(FAILURE_CHECKPOINTS[value.program], value.checkpoint) ||
    value.invariant !== FAILURE_CHECKPOINTS[value.program][value.checkpoint] ||
    Buffer.byteLength(JSON.stringify(value) + '\n') > MAX_FAILURE_BYTES
  )
    fail();
  return Object.freeze({ ...value });
}
export function encodeFailureDiagnostic(identity, checkpoint) {
  const value = {
    schemaVersion: 1,
    kind: 'docx-runtime-failure-v1',
    profileId: PROFILE_ID,
    ...identity,
    checkpoint,
    invariant: FAILURE_CHECKPOINTS[identity.program]?.[checkpoint],
  };
  validateFailureDiagnostic(value, identity);
  const bytes = Buffer.from(JSON.stringify(value) + '\n');
  if (bytes.length > MAX_FAILURE_BYTES) fail();
  return bytes;
}
export function decodeFailureDiagnostic(bytes, expected) {
  return validateFailureDiagnostic(parse(bytes, MAX_FAILURE_BYTES), expected);
}
function parse(bytes, max) {
  if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > max) fail();
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const value = JSON.parse(text);
    if (JSON.stringify(value) + '\n' !== text) fail();
    return value;
  } catch {
    return fail();
  }
}

export function parseProjectRequest(bytes, manifestSha256) {
  const value = parse(bytes, MAX_INPUT_BYTES);
  if (
    !keys(value, [
      'schemaVersion',
      'operation',
      'profileId',
      'runtimeManifestSha256',
      'inputSha256',
      'inputByteLength',
      'contentBase64',
      'projection',
      'fixture',
    ]) ||
    value.schemaVersion !== 1 ||
    value.operation !== 'project' ||
    value.profileId !== PROFILE_ID ||
    !sha(value.runtimeManifestSha256) ||
    value.runtimeManifestSha256 !== manifestSha256 ||
    !sha(value.inputSha256) ||
    !Number.isSafeInteger(value.inputByteLength) ||
    value.inputByteLength <= 0 ||
    value.inputByteLength > 8 * 1024 * 1024 ||
    typeof value.contentBase64 !== 'string' ||
    value.contentBase64.length > 11_184_812 ||
    !keys(value.fixture, ['id', 'sha256']) ||
    typeof value.fixture.id !== 'string' ||
    !/^[0-9a-z-]{1,128}$/.test(value.fixture.id) ||
    value.fixture.sha256 !== value.inputSha256 ||
    !object(value.projection) ||
    value.projection.schemaVersion !== 1 ||
    value.projection.inputSha256 !== value.inputSha256 ||
    !Array.isArray(value.projection.anchors) ||
    value.projection.anchors.length > 10_000
  )
    fail();
  const original = new Uint8Array(Buffer.from(value.contentBase64, 'base64'));
  if (
    Buffer.from(original).toString('base64') !== value.contentBase64 ||
    original.length !== value.inputByteLength ||
    sha256(original) !== value.inputSha256
  )
    fail();
  return { request: value, original };
}

export function encodeProjectRequest(control, bundle) {
  const request = {
    schemaVersion: 1,
    operation: 'project',
    profileId: PROFILE_ID,
    runtimeManifestSha256: bundle.manifestSha256,
    inputSha256: control.fixture.sha256,
    inputByteLength: control.bytes.length,
    contentBase64: Buffer.from(control.bytes).toString('base64'),
    projection: control.projection,
    fixture: { id: control.fixture.id, sha256: control.fixture.sha256 },
  };
  const bytes = Buffer.from(JSON.stringify(request) + '\n');
  parseProjectRequest(bytes, bundle.manifestSha256);
  return bytes;
}

export function encodeProjectResponse(request, record) {
  const response = {
    schemaVersion: 1,
    operation: 'project',
    profileId: PROFILE_ID,
    runtimeManifestSha256: request.runtimeManifestSha256,
    inputSha256: request.inputSha256,
    record,
    candidateProduced: false,
    saveAttempted: false,
  };
  const bytes = Buffer.from(JSON.stringify(response) + '\n');
  if (bytes.length > MAX_OUTPUT_BYTES) fail();
  return bytes;
}

const coordinates = (path) => path.map((step) => [step.namespace, step.localName, step.index]);
export function decodeProjectResponse(bytes, control, bundle) {
  const response = parse(bytes, MAX_OUTPUT_BYTES);
  if (
    !keys(response, [
      'schemaVersion',
      'operation',
      'profileId',
      'runtimeManifestSha256',
      'inputSha256',
      'record',
      'candidateProduced',
      'saveAttempted',
    ]) ||
    response.schemaVersion !== 1 ||
    response.operation !== 'project' ||
    response.profileId !== PROFILE_ID ||
    response.runtimeManifestSha256 !== bundle.manifestSha256 ||
    response.inputSha256 !== control.fixture.sha256 ||
    response.candidateProduced !== false ||
    response.saveAttempted !== false
  )
    fail();
  const r = response.record;
  const projection = control.projection;
  if (
    !keys(r, [
      'fixture',
      'inputVersionId',
      'inputSha256',
      'projectionSha256',
      'sourceProjectionVerified',
      'sameSessionInfoCrosscheck',
      'repeatedReadManifestUnchanged',
      'manifestBeforeSha256',
      'manifestAfterSha256',
      'versionBefore',
      'versionAfter',
      'sourceAnchorCount',
      'resolvedBindings',
      'sourceOutOfProfile',
      'engineRefusalReasons',
      'bindings',
      'candidateProduced',
      'saveAttempted',
    ]) ||
    r.fixture !== control.fixture.id ||
    r.inputVersionId !== projection.inputVersionId ||
    r.inputSha256 !== projection.inputSha256 ||
    r.projectionSha256 !== projection.projectionSha256 ||
    r.sourceProjectionVerified !== true ||
    r.sameSessionInfoCrosscheck !== true ||
    r.repeatedReadManifestUnchanged !== true ||
    !sha(r.manifestBeforeSha256) ||
    r.manifestBeforeSha256 !== r.manifestAfterSha256 ||
    r.versionBefore !== 0 ||
    r.versionAfter !== 0 ||
    r.sourceAnchorCount !== projection.anchors.length ||
    r.candidateProduced !== false ||
    r.saveAttempted !== false ||
    !Array.isArray(r.bindings) ||
    r.resolvedBindings !== r.bindings.length ||
    !Array.isArray(r.sourceOutOfProfile) ||
    !Array.isArray(r.engineRefusalReasons) ||
    r.engineRefusalReasons.some((reason) => reason !== 'unsupported_part')
  )
    fail();
  const expected = projection.anchors.filter((anchor) => anchor.partUri === '/word/document.xml');
  const excluded = projection.anchors
    .filter((anchor) => anchor.partUri !== '/word/document.xml')
    .map((anchor) => anchor.anchorId);
  if (
    r.bindings.length !== expected.length ||
    JSON.stringify(r.sourceOutOfProfile) !== JSON.stringify(excluded)
  )
    fail();
  const ids = new Set();
  for (const binding of r.bindings) {
    if (
      !keys(binding, [
        'sourceAnchorId',
        'inputVersionId',
        'inputSha256',
        'projectionSha256',
        'nodeSha256',
        'partUri',
        'path',
        'textSha256',
        'sessionVersion',
      ]) ||
      ids.has(binding.sourceAnchorId) ||
      !Array.isArray(binding.path)
    )
      fail();
    for (const step of binding.path) if (!keys(step, ['namespace', 'localName', 'index'])) fail();
    const source = expected.find((anchor) => anchor.anchorId === binding.sourceAnchorId);
    if (
      !source ||
      binding.inputVersionId !== projection.inputVersionId ||
      binding.inputSha256 !== projection.inputSha256 ||
      binding.projectionSha256 !== projection.projectionSha256 ||
      binding.nodeSha256 !== source.nodeSha256 ||
      binding.partUri !== source.partUri ||
      binding.textSha256 !== source.textSha256 ||
      binding.sessionVersion !== 0 ||
      JSON.stringify(coordinates(binding.path)) !== JSON.stringify(coordinates(source.path))
    )
      fail();
    ids.add(binding.sourceAnchorId);
  }
  return r;
}
