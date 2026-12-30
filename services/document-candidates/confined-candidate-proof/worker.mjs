// Fixed experimental worker. Raw saved bytes have no independent preservation or approval claim.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCandidate, saveOnly, validateReplacementRequest } from '/literal-engine.mjs';
import { encodeFailureDiagnostic, failureIdentity, FAILURE_CHECKPOINTS } from '/protocol.mjs';
import {
  MAX_INPUT_BYTES,
  MAX_CANDIDATE_BYTES,
  parseCandidateRequest,
  encodeCandidateResponse,
  sha256,
} from '/candidate-protocol.mjs';

const output = process.stdout.write.bind(process.stdout);
const errorOutput = process.stderr.write.bind(process.stderr);
let diagnosticBytes = 0;
const discard = (chunk, encoding, callback) => {
  diagnosticBytes += typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.byteLength;
  if (diagnosticBytes > 4096) process.exit(1);
  const done = typeof encoding === 'function' ? encoding : callback;
  if (done) globalThis.queueMicrotask(done);
  return true;
};
process.stdout.write = discard;
process.stderr.write = discard;
errorOutput('DOCX_CANDIDATE_STARTED\n');
let identity;
let checkpoint = 'request-validated';
const mark = (value) => {
  assert.ok(Object.hasOwn(FAILURE_CHECKPOINTS.candidate, value));
  checkpoint = value;
};

try {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) throw new Error('input_limit');
    chunks.push(chunk);
  }
  const manifestSha256 = sha256(readFileSync('/manifest.json'));
  const requestBytes = Buffer.concat(chunks);
  const { request, original } = parseCandidateRequest(requestBytes, manifestSha256);
  const control = { fixture: request.fixture, bytes: original, projection: request.projection };
  // Reject stale/ambiguous edit authority before importing or initializing the compiled engine.
  if (request.operation === 'literal-edit') validateReplacementRequest(control, request.edit);
  identity = failureIdentity(requestBytes, manifestSha256, 'candidate', request.inputSha256);
  mark('engine-initialization');
  const engine = await import('/runtime/core.js');
  await engine.initialize('/runtime/wasm/');
  // Both existing operations save/reopen and close every opened session on success or refusal.
  const { candidateBytes, measurements } =
    request.operation === 'save-only'
      ? saveOnly(engine, control, mark)
      : createCandidate(engine, control, request.edit, mark);
  mark('response-framing');
  assert.ok(candidateBytes instanceof Uint8Array);
  assert.ok(candidateBytes.length > 0 && candidateBytes.length <= MAX_CANDIDATE_BYTES);
  assert.equal(sha256(original), request.inputSha256, 'original_mutated');
  assert.equal(measurements.candidateSha256, sha256(candidateBytes));
  assert.equal(measurements.candidateByteLength, candidateBytes.length);
  output(encodeCandidateResponse(request, candidateBytes, measurements));
} catch {
  if (identity) output(encodeFailureDiagnostic(identity, checkpoint));
  errorOutput('{"error":"DOCX_RUNTIME_UNAVAILABLE"}\n');
  process.exitCode = 1;
}
