import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  FAILURE_CHECKPOINTS,
  encodeFailureDiagnostic,
  decodeFailureDiagnostic,
  failureIdentity,
  sha256,
} from '../../../services/document-candidates/confined-runtime-proof/protocol.mjs';
import {
  ConfinedRuntimeError,
  verifyFailureObservation,
} from '../../../services/document-candidates/confined-runtime-proof/linux.mjs';
import { saveOnly } from '../../../services/document-candidates/saved-candidate-proof/engine.mjs';

const request = Buffer.from('Owned synthetic request; no client material.\n');
const identity = (program = 'candidate') =>
  failureIdentity(request, sha256('Owned manifest'), program, sha256('Owned original'));
function fixture(program = 'candidate') {
  const expected = identity(program);
  const checkpoint = program === 'candidate' ? 'source-structural-bind' : 'fresh-refusal-policy';
  const bytes = encodeFailureDiagnostic(expected, checkpoint);
  const diagnostic = decodeFailureDiagnostic(bytes, expected);
  const observed = {
    started: true,
    empty: true,
    reaped: true,
    scopeStopped: true,
    exitCode: 1,
    signal: null,
    timedOut: false,
    outputLimit: false,
    manifestSha256: expected.runtimeManifestSha256,
    candidateStarted: program === 'candidate',
    probeStarted: false,
    memoryEvents: { low: 0, high: 0, max: 0, oom: 0, oom_kill: 0, oom_group_kill: 0 },
    pidsEvents: { max: 0 },
  };
  return {
    expected,
    bytes,
    diagnostic,
    observed,
    result: {
      schemaVersion: 1,
      status: 'unavailable',
      stdoutBase64: '',
      inheritedDescriptorReceipts: [],
      failureDiagnostic: diagnostic,
    },
  };
}

test('all closed checkpoint/invariant pairs bind the exact request, input, program and runtime', () => {
  for (const [program, checkpoints] of Object.entries(FAILURE_CHECKPOINTS))
    for (const [checkpoint, invariant] of Object.entries(checkpoints)) {
      const expected = identity(program);
      const bytes = encodeFailureDiagnostic(expected, checkpoint);
      assert.ok(bytes.length <= 1024);
      const observed = decodeFailureDiagnostic(bytes, expected);
      assert.equal(observed.checkpoint, checkpoint);
      assert.equal(observed.invariant, invariant);
      assert.equal(observed.requestSha256, sha256(request));
      assert.equal(bytes.includes(Buffer.from('Owned synthetic request')), false);
      assert.equal(bytes.includes(Buffer.from('stack')), false);
    }
});

test('unknown fields, forged identities, free-form messages and success claims never become observations', () => {
  const { bytes, expected } = fixture();
  for (const change of [
    { schemaVersion: true },
    { schemaVersion: 2 },
    { kind: 'completed' },
    { profileId: 'unconfined' },
    { runtimeManifestSha256: 'a'.repeat(64) },
    { requestSha256: 'b'.repeat(64) },
    { inputSha256: 'c'.repeat(64) },
    { program: 'project' },
    { checkpoint: 'fresh-refusal-policy' },
    { checkpoint: '__proto__' },
    { program: ['candidate'] },
    { checkpoint: ['source-structural-bind'] },
    { invariant: 'constructor' },
    { invariant: 'raw exception message' },
    { path: '/private/owned.docx' },
    { sessionHandle: 'private' },
    { success: true },
    { text: 'Owned synthetic text' },
    { stack: 'Owned private stack' },
  ])
    assert.throws(
      () =>
        decodeFailureDiagnostic(
          Buffer.from(JSON.stringify({ ...JSON.parse(bytes), ...change }) + '\n'),
          expected,
        ),
      /confined_protocol_invalid/,
    );
  for (const value of [
    Buffer.concat([bytes, bytes]),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]),
    bytes.subarray(0, bytes.length - 1),
    Buffer.from([0xff]),
    Buffer.alloc(1025),
    Buffer.from(
      bytes.toString().replace('"schemaVersion":1', '"schemaVersion":1,"schemaVersion":1'),
    ),
  ])
    assert.throws(() => decodeFailureDiagnostic(value, expected), /confined_protocol_invalid/);
});

test('host accepts metadata only for the matching clean failed execution and never a forged success', () => {
  for (const program of ['candidate', 'project']) {
    const { expected, diagnostic, observed, result } = fixture(program);
    assert.deepEqual(verifyFailureObservation(result, expected, 1, observed), diagnostic);
    for (const change of [
      { started: false },
      { empty: false },
      { reaped: false },
      { scopeStopped: false },
      { exitCode: 0 },
      { exitCode: null },
      { signal: 9 },
      { timedOut: true },
      { outputLimit: true },
      { manifestSha256: 'd'.repeat(64) },
      { probeStarted: true },
      { candidateStarted: program !== 'candidate' },
      { memoryEvents: {} },
      { pidsEvents: {} },
      { memoryEvents: { ...observed.memoryEvents, oom: 1 } },
      { pidsEvents: { max: 1 } },
    ])
      assert.throws(
        () => verifyFailureObservation(result, expected, 1, { ...observed, ...change }),
        ConfinedRuntimeError,
      );
    for (const exit of [0, 2, null])
      assert.throws(
        () => verifyFailureObservation(result, expected, exit, observed),
        ConfinedRuntimeError,
      );
    assert.throws(
      () => verifyFailureObservation({ ...result, status: 'completed' }, expected, 1, observed),
      ConfinedRuntimeError,
    );
    for (const change of [
      { schemaVersion: 2 },
      { stdoutBase64: 'U3ludGhldGlj' },
      { inheritedDescriptorReceipts: [{ kind: 'file', descriptor: 31 }] },
    ])
      assert.throws(
        () => verifyFailureObservation({ ...result, ...change }, expected, 1, observed),
        ConfinedRuntimeError,
      );
    assert.throws(
      () => verifyFailureObservation(result, undefined, 1, observed),
      ConfinedRuntimeError,
    );
    assert.equal(
      verifyFailureObservation({ status: 'unavailable' }, expected, 1, observed),
      undefined,
    );
    const error = new ConfinedRuntimeError(observed, diagnostic);
    assert.equal(error.message, 'DOCX_RUNTIME_UNAVAILABLE');
    assert.equal(error.failureDiagnostic, diagnostic);
    assert.equal(JSON.stringify(error).includes('failureDiagnostic'), false);
    assert.equal(JSON.stringify(error).includes('checkpoint'), false);
  }
});

test('supervisor and worker diagnostic vocabularies are identical across runtimes', () => {
  const path = fileURLToPath(
    new URL(
      '../../../services/document-candidates/confined-runtime-proof/policy.py',
      import.meta.url,
    ),
  );
  const output = execFileSync(
    '/usr/bin/python3',
    [
      '-I',
      '-B',
      '-c',
      'import importlib.util,json,sys; s=importlib.util.spec_from_file_location("policy",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); print(json.dumps(m.FAILURE_CHECKPOINTS))',
      path,
    ],
    {
      encoding: 'utf8',
      env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
      timeout: 5000,
      maxBuffer: 16384,
    },
  );
  assert.deepEqual(JSON.parse(output), FAILURE_CHECKPOINTS);
});

test('cleanup preserves the first failing marked operation and no exception string enters metadata', () => {
  for (const closeFails of [false, true]) {
    const marks = [];
    let closed = 0;
    const bytes = Buffer.from('Owned opaque synthetic input');
    const engine = {
      openDocxSession() {
        return {
          getStructuralParagraphs() {
            throw new Error('Owned confidential exception: /private/source.docx');
          },
          close() {
            closed++;
            if (closeFails) throw new Error('Owned confidential cleanup error');
          },
        };
      },
    };
    assert.throws(() =>
      saveOnly(engine, { bytes, fixture: { sha256: sha256(bytes) } }, (checkpoint) =>
        marks.push(checkpoint),
      ),
    );
    assert.equal(closed, 1);
    assert.equal(marks.at(-1), 'source-structural-read');
    const diagnostic = encodeFailureDiagnostic(identity(), marks.at(-1));
    assert.equal(diagnostic.includes(Buffer.from('confidential')), false);
    assert.equal(diagnostic.includes(Buffer.from('/private')), false);
  }
});
