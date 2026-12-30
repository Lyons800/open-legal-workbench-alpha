// Original Apache-2.0 experiment. Uploaded ZIP/XML is parsed only in fixed confined Python.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { TextDecoder } from 'node:util';
import {
  MAX_VALIDATION_INPUT,
  MAX_VALIDATION_OUTPUT,
  VALIDATION_PROFILE,
  VALIDATION_WALL_MS,
  validationInvocation,
} from './validation_policy.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
export function canonicalValidation(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalValidation).join(',')}]`;
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalValidation(value[key])}`)
      .join(',')}}`;
  const encoded = JSON.stringify(value);
  if (encoded === undefined || (typeof value === 'number' && !Number.isFinite(value)))
    throw new CandidateValidationError('invalid_request');
  return encoded;
}
const wire = (value) => Buffer.from(`${canonicalValidation(value)}\n`, 'utf8');
const exact = (value, keys) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...keys].sort().join(',');
const digest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const SOURCES = [
  './validation.mjs',
  './validation_policy.mjs',
  './validation_worker.py',
  './source_worker.py',
  '../../documents/extract.py',
  '../../documents/inspect_binding.py',
  './validation_bootstrap.py',
  './validation_probe.py',
  '../saved-candidate-proof/validation.py',
  '../saved-candidate-proof/declaration.py',
  '../structural-proof/opc.py',
];

export class CandidateValidationError extends Error {
  constructor(reason = 'unavailable', confinement) {
    super('DOCX_CANDIDATE_VALIDATION_REFUSED');
    this.name = 'CandidateValidationError';
    this.reason =
      typeof reason === 'string' && /^[a-z_0-9]{1,80}$/.test(reason) ? reason : 'unavailable';
    if (confinement) this.confinement = confinement;
  }
}

export async function validationIdentity() {
  const files = await Promise.all(
    SOURCES.map(async (path) => ({
      path,
      sha256: hash(await readFile(new URL(path, import.meta.url))),
    })),
  );
  return { profileId: VALIDATION_PROFILE, files, sourceSha256: hash(canonicalValidation(files)) };
}

export function encodeValidationRequest({
  originalBytes,
  rawCandidateBytes,
  operation,
  originalVersionId,
  originalProjection,
}) {
  if (
    !(originalBytes instanceof Uint8Array) ||
    !originalBytes.length ||
    originalBytes.length > 8 * 1024 * 1024 ||
    !(rawCandidateBytes instanceof Uint8Array) ||
    !rawCandidateBytes.length ||
    rawCandidateBytes.length > 512 * 1024 ||
    typeof originalVersionId !== 'string' ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(originalVersionId) ||
    !originalProjection ||
    typeof originalProjection !== 'object' ||
    !operation ||
    !['noop', 'literal-edit-space-preserve'].includes(operation.operation)
  )
    throw new CandidateValidationError('invalid_request');
  const request = {
    schemaVersion: 1,
    profileId: VALIDATION_PROFILE,
    originalBase64: Buffer.from(originalBytes).toString('base64'),
    rawCandidateBase64: Buffer.from(rawCandidateBytes).toString('base64'),
    originalSha256: hash(originalBytes),
    rawCandidateSha256: hash(rawCandidateBytes),
    originalVersionId,
    operation: JSON.parse(canonicalValidation(operation)),
    operationSha256: hash(canonicalValidation(operation)),
    originalProjection: JSON.parse(canonicalValidation(originalProjection)),
    sourceProjectionPayloadSha256: hash(canonicalValidation(originalProjection)),
  };
  const input = wire(request);
  if (input.length > MAX_VALIDATION_INPUT) throw new CandidateValidationError('input_limit');
  return { input, request, requestSha256: hash(input) };
}

function decodeBase64(value, expected, length) {
  if (
    typeof value !== 'string' ||
    value.length > 699052 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  )
    throw new CandidateValidationError('invalid_response');
  const result = Buffer.from(value, 'base64');
  if (
    !result.length ||
    result.length > 512 * 1024 ||
    result.length !== length ||
    result.toString('base64') !== value ||
    hash(result) !== expected
  )
    throw new CandidateValidationError('invalid_response');
  return new Uint8Array(result);
}

function validationReport(value, expected, outputHash, profile) {
  if (value?.status === 'refused')
    return (
      exact(value, ['schemaVersion', 'status', 'reason']) &&
      value.schemaVersion === 1 &&
      typeof value.reason === 'string' &&
      /^[a-z_0-9]{1,80}$/.test(value.reason)
    );
  const common = [
    'schemaVersion',
    'validator',
    'status',
    'inputSha256',
    'outputSha256',
    'wordCompatibilityVerified',
  ];
  const keys =
    profile === 'whole-package-noop-v1'
      ? [...common, 'partCount', 'wholePackageCompared']
      : [
          ...common,
          'targetPartUri',
          'beforeNodeSha256',
          'afterNodeSha256',
          'afterTextSha256',
          'intraTargetFormattingVerified',
          'scope',
          'formattingPolicy',
          'startUtf8',
          'endUtf8',
          'replacementSha256',
        ];
  if (
    !exact(value, keys) ||
    value.schemaVersion !== 1 ||
    value.status !== 'passed' ||
    value.validator !== profile ||
    value.inputSha256 !== expected.originalSha256 ||
    value.outputSha256 !== outputHash ||
    value.wordCompatibilityVerified !== false
  )
    return false;
  if (profile === 'whole-package-noop-v1')
    return (
      integer(value.partCount) &&
      value.partCount > 0 &&
      value.partCount <= 256 &&
      value.wholePackageCompared === true
    );
  return (
    typeof value.targetPartUri === 'string' &&
    value.targetPartUri === expected.operation.anchor.partUri &&
    value.beforeNodeSha256 === expected.operation.anchor.nodeSha256 &&
    ['afterNodeSha256', 'afterTextSha256', 'replacementSha256'].every((key) =>
      digest(value[key]),
    ) &&
    value.intraTargetFormattingVerified === true &&
    value.startUtf8 === expected.operation.start &&
    value.endUtf8 === expected.operation.end &&
    value.replacementSha256 === hash(Buffer.from(expected.operation.replacement, 'utf8')) &&
    typeof value.scope === 'string' &&
    value.scope.length <= 512 &&
    typeof value.formattingPolicy === 'string' &&
    value.formattingPolicy.length <= 512
  );
}

function uuidV5(namespace, value) {
  const bytes = createHash('sha1')
    .update(Buffer.from(namespace.replaceAll('-', ''), 'hex'))
    .update(value, 'utf8')
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
const uuid = (value) =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const locator = (value) =>
  typeof value.partUri === 'string' &&
  value.partUri.startsWith('/') &&
  value.partUri.length <= 513 &&
  Array.isArray(value.path) &&
  value.path.length > 0 &&
  value.path.length <= 128 &&
  value.path.every(
    (step) =>
      exact(step, ['namespace', 'localName', 'index']) &&
      typeof step.namespace === 'string' &&
      step.namespace.length <= 1024 &&
      typeof step.localName === 'string' &&
      step.localName.length > 0 &&
      step.localName.length <= 256 &&
      integer(step.index) &&
      step.index > 0,
  );

export function decodeValidationResponse(bytes, expected) {
  let value;
  try {
    if (!(bytes instanceof Uint8Array) || bytes.length > MAX_VALIDATION_OUTPUT) throw new Error();
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    value = JSON.parse(text);
    // Exact serialization rejects duplicate keys, trailing frames, invalid scalar encodings and noncanonical values.
    if (wire(value).toString('utf8') !== text) throw new Error();
  } catch {
    throw new CandidateValidationError('invalid_response');
  }
  if (
    exact(value, ['schemaVersion', 'profileId', 'status', 'reason']) &&
    value.schemaVersion === 1 &&
    value.profileId === VALIDATION_PROFILE &&
    value.status === 'refused' &&
    typeof value.reason === 'string' &&
    /^[a-z_0-9]{1,80}$/.test(value.reason)
  )
    throw new CandidateValidationError(value.reason);
  if (
    !exact(value, [
      'schemaVersion',
      'profileId',
      'status',
      'binding',
      'rawValidation',
      'exactAttributeValidation',
      'transform',
      'finalValidation',
      'projection',
      'finalCandidateBase64',
      'receiptOrder',
      'productCandidateCommitted',
    ]) ||
    value.schemaVersion !== 1 ||
    value.profileId !== VALIDATION_PROFILE ||
    value.status !== 'validated' ||
    value.productCandidateCommitted !== false ||
    JSON.stringify(value.receiptOrder) !==
      JSON.stringify([
        'raw-validation',
        'declaration-label-transform',
        'final-byte-validation',
        'final-byte-projection',
      ])
  )
    throw new CandidateValidationError('invalid_response');
  const binding = value.binding;
  if (
    !exact(binding, [
      'originalSha256',
      'rawCandidateSha256',
      'finalCandidateSha256',
      'operationSha256',
      'originalByteLength',
      'rawCandidateByteLength',
      'finalCandidateByteLength',
      'sourceProjectionPayloadSha256',
    ]) ||
    !['originalSha256', 'rawCandidateSha256', 'finalCandidateSha256', 'operationSha256'].every(
      (key) => digest(binding[key]),
    ) ||
    binding.sourceProjectionPayloadSha256 !== expected.sourceProjectionPayloadSha256 ||
    binding.originalSha256 !== expected.originalSha256 ||
    binding.rawCandidateSha256 !== expected.rawCandidateSha256 ||
    binding.operationSha256 !== expected.operationSha256 ||
    !['originalByteLength', 'rawCandidateByteLength', 'finalCandidateByteLength'].every((key) =>
      integer(binding[key]),
    ) ||
    binding.originalByteLength !== Buffer.from(expected.originalBase64, 'base64').length ||
    binding.rawCandidateByteLength !== Buffer.from(expected.rawCandidateBase64, 'base64').length
  )
    throw new CandidateValidationError('invalid_response');
  const finalBytes = decodeBase64(
    value.finalCandidateBase64,
    binding.finalCandidateSha256,
    binding.finalCandidateByteLength,
  );
  const transform = value.transform;
  if (
    !exact(transform, [
      'schemaVersion',
      'adapter',
      'status',
      'originalSha256',
      'rawCandidateSha256',
      'derivedCandidateSha256',
      'changedParts',
      'substantiveValidationPerformed',
    ]) ||
    transform.schemaVersion !== 1 ||
    transform.adapter !== 'utf8-declaration-label-restoration-v1' ||
    transform.status !== 'derived' ||
    transform.substantiveValidationPerformed !== false ||
    transform.originalSha256 !== binding.originalSha256 ||
    transform.rawCandidateSha256 !== binding.rawCandidateSha256 ||
    transform.derivedCandidateSha256 !== binding.finalCandidateSha256 ||
    !Array.isArray(transform.changedParts) ||
    transform.changedParts.length > 256 ||
    !transform.changedParts.every(
      (part) =>
        exact(part, ['partUri', 'rawPartSha256', 'derivedPartSha256']) &&
        typeof part.partUri === 'string' &&
        part.partUri.startsWith('/') &&
        part.partUri.length <= 513 &&
        digest(part.rawPartSha256) &&
        digest(part.derivedPartSha256),
    )
  )
    throw new CandidateValidationError('invalid_response');
  const wantedValidator =
    expected.operation.operation === 'noop'
      ? 'whole-package-noop-v1'
      : 'literal-touched-leaf-space-preserve-v2';
  if (
    !validationReport(
      value.finalValidation,
      expected,
      binding.finalCandidateSha256,
      wantedValidator,
    ) ||
    value.finalValidation.status !== 'passed' ||
    !validationReport(value.rawValidation, expected, binding.rawCandidateSha256, wantedValidator) ||
    !validationReport(
      value.exactAttributeValidation,
      expected,
      binding.finalCandidateSha256,
      expected.operation.operation === 'noop'
        ? 'whole-package-noop-v1'
        : 'literal-first-matched-run-exact-topology-v1',
    )
  )
    throw new CandidateValidationError('invalid_response');
  const projection = value.projection;
  if (
    !exact(projection, [
      'schemaVersion',
      'inputVersionId',
      'inputSha256',
      'projection',
      'projectionSha256',
      'anchors',
      'excluded',
    ]) ||
    projection.schemaVersion !== 1 ||
    projection.inputSha256 !== binding.finalCandidateSha256 ||
    typeof projection.inputVersionId !== 'string' ||
    projection.inputVersionId === expected.originalVersionId ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(projection.inputVersionId) ||
    !digest(projection.projectionSha256) ||
    !Array.isArray(projection.anchors) ||
    projection.anchors.length > 100000 ||
    !Array.isArray(projection.excluded)
  )
    throw new CandidateValidationError('invalid_response');
  if (
    projection.inputVersionId !==
      uuidV5(expected.originalVersionId, 'saved-candidate:' + binding.finalCandidateSha256) ||
    canonicalValidation(projection.projection) !==
      canonicalValidation(expected.originalProjection.projection) ||
    projection.projectionSha256 !== expected.originalProjection.projectionSha256 ||
    !projection.anchors.every(
      (anchor) =>
        exact(anchor, ['anchorId', 'partUri', 'path', 'text', 'textSha256', 'nodeSha256']) &&
        locator(anchor) &&
        uuid(anchor.anchorId) &&
        typeof anchor.text === 'string' &&
        Buffer.byteLength(anchor.text) <= 65536 &&
        hash(Buffer.from(anchor.text, 'utf8')) === anchor.textSha256 &&
        digest(anchor.nodeSha256) &&
        !expected.originalProjection.anchors.some((old) => old.anchorId === anchor.anchorId),
    ) ||
    !projection.excluded.every(
      (item) =>
        exact(item, ['partUri', 'path', 'reason']) &&
        locator(item) &&
        typeof item.reason === 'string' &&
        /^[a-z_0-9]{1,80}$/.test(item.reason),
    )
  )
    throw new CandidateValidationError('invalid_response');
  return { ...value, finalBytes };
}

async function execute(input, program = 'validate', inherited = [], signal, onStarted) {
  if (signal?.aborted) throw new CandidateValidationError('aborted');
  let invocation;
  try {
    invocation = validationInvocation(program);
  } catch {
    throw new CandidateValidationError();
  }
  return await new Promise((resolve, reject) => {
    const child = spawn(invocation.command, invocation.arguments, {
      cwd: '/',
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
      stdio: (() => {
        const fds = ['pipe', 'pipe', 'pipe', 'pipe'];
        for (const row of inherited) {
          while (fds.length <= row.descriptor) fds.push('ignore');
          fds[row.descriptor] = row.fd;
        }
        return fds;
      })(),
      detached: true,
    });
    let output = 0,
      error = 0,
      failed = false,
      timedOut = false,
      outputLimit = false;
    const chunks = [];
    let diagnostic = Buffer.alloc(0);
    let started = false;
    let announced = false;
    const kill = () => {
      failed = true;
      try {
        if (child.pid) process.kill(-child.pid, 'SIGKILL');
      } catch {
        // A naturally closed owned process group has no remaining target to signal.
      }
    };
    signal?.addEventListener('abort', kill, { once: true });
    if (signal?.aborted) kill();
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, VALIDATION_WALL_MS);
    child.once('error', kill);
    child.stdout.on('data', (chunk) => {
      output += chunk.length;
      if (output > MAX_VALIDATION_OUTPUT) {
        outputLimit = true;
        kill();
      } else if (!failed) chunks.push(chunk);
    });
    child.stderr.on('data', (chunk) => {
      error += chunk.length;
      diagnostic = Buffer.concat([diagnostic, chunk]).subarray(0, 4096);
      started = diagnostic.includes(Buffer.from('DOCX_VALIDATION_STARTED\n'));
      if (started && !announced) {
        announced = true;
        try {
          onStarted?.();
        } catch {
          kill();
        }
      }
      if (error > 4096) kill();
    });
    child.stdin.on('error', () => {});
    child.stdio[3].on('error', kill);
    child.once('close', (code, childSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', kill);
      const diagnosticClean = diagnostic.equals(Buffer.from('DOCX_VALIDATION_STARTED\n'));
      const confinement = {
        profileId: VALIDATION_PROFILE,
        completed: code === 0 && !failed && started && diagnosticClean,
        diagnosticClean,
        started,
        reaped: true,
        timedOut,
        outputLimit,
        memoryAddressSpaceMax: 268435456,
        cpuSeconds: 3,
        wallMilliseconds: VALIDATION_WALL_MS,
        descriptorLimit: 32,
        exitCode: code,
        signal: childSignal,
      };
      if (failed || !started || !diagnosticClean || code !== 0 || childSignal !== null)
        reject(new CandidateValidationError('unavailable', confinement));
      else resolve({ bytes: new Uint8Array(Buffer.concat(chunks)), confinement });
    });
    child.stdio[3].end(invocation.filter);
    child.stdin.end(input);
  });
}

export async function validateCandidate(options) {
  const encoded = encodeValidationRequest(options);
  const identity = await validationIdentity();
  const { bytes, confinement } = await execute(encoded.input, 'validate', [], options.signal);
  try {
    return {
      ...decodeValidationResponse(bytes, encoded.request),
      requestSha256: encoded.requestSha256,
      validatorIdentity: identity,
      confinement,
    };
  } catch (error) {
    if (error instanceof CandidateValidationError) error.confinement = confinement;
    throw error;
  }
}

/** Fixed experimental hostile entry; never selected by document or application transport. */
export async function probeCandidateValidation({
  mode,
  deniedPath,
  listenerPort,
  namespaceIDs,
  inherited = [],
  signal,
  onStarted,
}) {
  if (
    ![
      'capabilities',
      'stdout-flood',
      'early-success-hang',
      'memory-limit',
      'stderr-extra',
    ].includes(mode) ||
    !Array.isArray(inherited) ||
    inherited.length > 1 ||
    !inherited.every(
      (row) =>
        [31, 511].includes(row.descriptor) &&
        Number.isInteger(row.fd) &&
        row.fd >= 0 &&
        typeof row.dev === 'string' &&
        /^[0-9]+$/.test(row.dev) &&
        typeof row.ino === 'string' &&
        /^[0-9]+$/.test(row.ino),
    )
  )
    throw new CandidateValidationError('invalid_request');
  const input = wire({
    mode,
    deniedPath: deniedPath ?? '/unmounted',
    listenerPort: listenerPort ?? 1,
    namespaceIDs: namespaceIDs ?? {},
    inherited: inherited[0] ?? { descriptor: 511, dev: '0', ino: '0' },
  });
  return await execute(input, 'probe', inherited, signal, onStarted);
}

/** Confined source preparation; every ZIP/XML and extraction operation remains in Python. */
export async function reproduceCandidateSource(options) {
  const request = {
    schemaVersion: 1,
    profileId: VALIDATION_PROFILE,
    operation: 'prepare-source',
    originalBase64: Buffer.from(options.originalBytes).toString('base64'),
    originalSha256: hash(options.originalBytes),
    originalVersionId: options.originalVersionId,
    extractionTextSha256: options.extractionTextSha256,
    extractorId: options.extractorId,
    extractorVersion: options.extractorVersion,
    extractionConfigurationSha256: options.extractionConfigurationSha256,
    warnings: options.warnings,
    startByte: options.startByte,
    endByte: options.endByte,
    selectedTextSha256: options.selectedTextSha256,
    replacement: options.replacement,
  };
  const input = wire(request);
  if (input.length > MAX_VALIDATION_INPUT) throw new CandidateValidationError('invalid_request');
  const identity = await validationIdentity();
  const { bytes, confinement } = await execute(input, 'prepare', [], options.signal);
  let result;
  try {
    result = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!Buffer.from(bytes).equals(wire(result))) throw new Error();
  } catch {
    throw new CandidateValidationError('invalid_response', confinement);
  }
  if (
    result?.status !== 'prepared' ||
    result?.schemaVersion !== 1 ||
    result.profileId !== VALIDATION_PROFILE ||
    result.originalSha256 !== request.originalSha256 ||
    result.extractionTextSha256 !== request.extractionTextSha256 ||
    result.selectedTextSha256 !== request.selectedTextSha256 ||
    result.projection?.inputVersionId !== request.originalVersionId ||
    result.projection?.inputSha256 !== request.originalSha256 ||
    !result.edit ||
    result.edit.replacement !== request.replacement ||
    result.edit.inputSha256 !== request.originalSha256 ||
    result.edit.inputVersionId !== request.originalVersionId
  )
    throw new CandidateValidationError('source_binding_refused', confinement);
  return { ...result, validatorIdentity: identity, confinement };
}
