import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  canonicalValidation,
  probeCandidateValidation,
  CandidateValidationError,
  decodeValidationResponse,
  encodeValidationRequest,
} from './validation.mjs';
import {
  MAX_VALIDATION_INPUT,
  MAX_VALIDATION_OUTPUT,
  validationInvocation,
  validationSeccompFilter,
} from './validation_policy.mjs';

// Generate a decoder fixture from owned synthetic bytes only. This unit helper is not the
// confined adapter or adoption evidence; actual validation uses validateCandidate exclusively.
const source = fileURLToPath(new URL('./', import.meta.url));
const fixture = spawnSync(
  '/usr/bin/python3',
  [
    '-B',
    '-c',
    `import sys,json;sys.path.insert(0,sys.argv[1]);from test_validation_worker import *;original=fixtures.fixture_bytes('unicode-split-runs');value=request(original,lower_labels(original));print(json.dumps({'request':value,'response':worker.process(value)},ensure_ascii=False))`,
    source,
  ],
  { encoding: 'utf8', maxBuffer: MAX_VALIDATION_OUTPUT, timeout: 5000 },
);
assert.equal(fixture.status, 0);
const { request, response } = JSON.parse(fixture.stdout);
const frame = (value) => Buffer.from(`${canonicalValidation(value)}\n`);

test('closed Python response accepts only exact raw-transform-final authority and fresh final projection', () => {
  const result = decodeValidationResponse(frame(response), request);
  assert.equal(result.status, 'validated');
  assert.equal(result.finalValidation.outputSha256, result.binding.finalCandidateSha256);
  assert.equal(result.projection.inputSha256, result.binding.finalCandidateSha256);
  assert.notEqual(result.projection.inputVersionId, request.originalVersionId);
  assert.equal(result.rawValidation.reason, 'xml_document_metadata_changed');
});

test('canonical response refuses duplicate frames, keys, invalid UTF8 and output overflow', () => {
  for (const bytes of [
    Buffer.concat([frame(response), frame(response)]),
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), frame(response)]),
    Buffer.from('{"schemaVersion":1,"schemaVersion":1}\n'),
    Buffer.from([0xff, 10]),
    Buffer.alloc(MAX_VALIDATION_OUTPUT + 1),
  ])
    assert.throws(() => decodeValidationResponse(bytes, request), CandidateValidationError);
});

test('decoder refuses forged byte hashes, receipts, profiles, old projection and independent refusal', () => {
  assert.equal(new CandidateValidationError(['forged_reason']).reason, 'unavailable');
  assert.throws(
    () =>
      decodeValidationResponse(
        frame({
          schemaVersion: 1,
          profileId: request.profileId,
          status: 'refused',
          reason: ['forged_reason'],
        }),
        request,
      ),
    (error) => error.reason === 'invalid_response',
  );
  const changes = [
    (v) => {
      v.rawValidation.reason = ['forged_reason'];
    },
    (v) => {
      v.extra = true;
    },
    (v) => {
      v.profileId = 'another';
    },
    (v) => {
      v.binding.rawCandidateSha256 = '0'.repeat(64);
    },
    (v) => {
      v.binding.sourceProjectionPayloadSha256 = '0'.repeat(64);
    },
    (v) => {
      v.binding.finalCandidateByteLength++;
    },
    (v) => {
      v.finalCandidateBase64 += '\n';
    },
    (v) => {
      v.transform.substantiveValidationPerformed = true;
    },
    (v) => {
      v.transform.derivedCandidateSha256 = '0'.repeat(64);
    },
    (v) => {
      v.receiptOrder.reverse();
    },
    (v) => {
      v.finalValidation.status = 'refused';
    },
    (v) => {
      v.finalValidation.extra = true;
    },
    (v) => {
      v.projection.inputVersionId = request.originalVersionId;
    },
    (v) => {
      v.projection.anchors[0].text += 'forged';
    },
    (v) => {
      v.projection.anchors[0].anchorId = request.originalProjection.anchors[0].anchorId;
    },
    (v) => {
      v.productCandidateCommitted = true;
    },
  ];
  for (const change of changes) {
    const value = globalThis.structuredClone(response);
    change(value);
    assert.throws(() => decodeValidationResponse(frame(value), request), CandidateValidationError);
  }
  assert.throws(
    () =>
      decodeValidationResponse(
        frame({
          schemaVersion: 1,
          profileId: request.profileId,
          status: 'refused',
          reason: 'outside_target_changed',
        }),
        request,
      ),
    (error) => error.reason === 'outside_target_changed',
  );
});

test('request captures immutable byte hashes, full projection payload and canonical operation identity', () => {
  const options = {
    originalBytes: Buffer.from(request.originalBase64, 'base64'),
    rawCandidateBytes: Buffer.from(request.rawCandidateBase64, 'base64'),
    operation: globalThis.structuredClone(request.operation),
    originalVersionId: request.originalVersionId,
    originalProjection: globalThis.structuredClone(request.originalProjection),
  };
  const encoded = encodeValidationRequest(options);
  assert.deepEqual(encoded.request, request);
  const originalFrame = Buffer.from(encoded.input);
  options.operation.operation = 'mutated-after-capture';
  options.originalProjection.anchors[0].text = 'mutated-after-capture';
  assert.equal(encoded.request.operation.operation, 'noop');
  assert.notEqual(encoded.request.originalProjection.anchors[0].text, 'mutated-after-capture');
  assert.deepEqual(encoded.input, originalFrame);
  assert.ok(encoded.input.length <= MAX_VALIDATION_INPUT);
  for (const changed of [
    { rawCandidateBytes: Buffer.alloc(512 * 1024 + 1) },
    { originalBytes: Buffer.alloc(8 * 1024 * 1024 + 1) },
    { originalVersionId: 'invalid' },
    { operation: { operation: 'skip-validation' } },
  ])
    assert.throws(
      () => encodeValidationRequest({ ...options, ...changed }),
      CandidateValidationError,
    );
});

test('dedicated Python policy has fixed resources, fixed scripts and no thread or socket allowances', () => {
  const invocation = validationInvocation();
  assert.equal(invocation.command, '/usr/bin/prlimit');
  for (const value of [
    '--cpu=3:3',
    '--as=268435456:268435456',
    '--nofile=32:32',
    '--unshare-all',
    '--disable-userns',
    '/bootstrap.py',
  ])
    assert.ok(invocation.arguments.includes(value));
  assert.ok(
    invocation.arguments.includes('/proof/document-candidates/saved-candidate-proof/validation.py'),
  );
  assert.ok(!invocation.arguments.some((value) => value.includes('/apps/')));
  const filter = validationSeccompFilter();
  const allowed = [];
  for (let offset = 0; offset + 16 <= filter.length; offset += 8)
    if (
      filter.readUInt16LE(offset) === 0x15 &&
      filter.readUInt16LE(offset + 8) === 0x06 &&
      filter.readUInt32LE(offset + 12) === 0x7fff0000
    )
      allowed.push(filter.readUInt32LE(offset + 4));
  for (const denied of [41, 56, 57, 58, 435]) assert.ok(!allowed.includes(denied));
});

test(
  'explicit Python abort after trusted entry reaps the confined process group before rejection',
  { timeout: 10_000 },
  async () => {
    const controller = new globalThis.AbortController();
    let entered = false;
    await assert.rejects(
      probeCandidateValidation({
        mode: 'early-success-hang',
        signal: controller.signal,
        onStarted: () => {
          entered = true;
          controller.abort();
        },
      }),
      (error) => {
        assert.ok(error instanceof CandidateValidationError);
        assert.equal(entered, true);
        assert.equal(error.confinement.started, true);
        assert.equal(error.confinement.reaped, true);
        assert.equal(error.confinement.timedOut, false);
        assert.equal(error.confinement.signal, 'SIGKILL');
        return true;
      },
    );
  },
);
