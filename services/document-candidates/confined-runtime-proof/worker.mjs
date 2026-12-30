// Fixed read-only worker. Engine initialization and every source read happen inside confinement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindStructuralSnapshot } from './bindings.mjs';
import {
  MAX_INPUT_BYTES,
  parseProjectRequest,
  encodeProjectResponse,
  sha256,
  failureIdentity,
  encodeFailureDiagnostic,
} from './protocol.mjs';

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
let identity;
let checkpoint = 'request-validated';
const mark = (value) => {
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
  const { request, original } = parseProjectRequest(requestBytes, manifestSha256);
  identity = failureIdentity(requestBytes, manifestSha256, 'project', request.inputSha256);
  mark('engine-initialization');
  const engine = await import('/runtime/core.js');
  await engine.initialize('/runtime/wasm/');
  mark('fresh-open');
  const session = engine.openDocxSession(original, {
    persistAnchorIds: false,
    trackedChanges: 'accept',
  });
  let record;
  let failed = true;
  try {
    mark('fresh-version');
    const version = session.getVersion();
    assert.equal(version, 0);
    mark('fresh-manifest-read');
    const before = session.getPackageManifest();
    mark('fresh-structural-read');
    const snapshot = session.getStructuralParagraphs(version);
    mark('fresh-structural-stability');
    assert.deepEqual(session.getStructuralParagraphs(version), snapshot);
    mark('fresh-structural-bind');
    const { bindings, outOfProfile } = bindStructuralSnapshot({
      bytes: original,
      projection: request.projection,
      snapshot,
      expectedVersion: version,
    });
    mark('fresh-anchor-crosscheck');
    for (const binding of bindings) {
      const info = session.getAnchorInfo(binding.sessionHandle);
      assert.equal(info.contentHash, binding.sessionContentHash);
      assert.equal(sha256(info.visibleText), binding.textSha256);
    }
    mark('fresh-manifest-equality');
    const after = session.getPackageManifest();
    assert.deepEqual(after, before);
    mark('fresh-version');
    assert.equal(session.getVersion(), 0);
    mark('fresh-original-integrity');
    assert.equal(sha256(original), request.inputSha256);
    mark('fresh-refusal-policy');
    assert.ok(snapshot.refusals.every((item) => item.reason === 'unsupported_part'));
    record = {
      fixture: request.fixture.id,
      inputVersionId: request.projection.inputVersionId,
      inputSha256: request.inputSha256,
      projectionSha256: request.projection.projectionSha256,
      sourceProjectionVerified: true,
      sameSessionInfoCrosscheck: true,
      repeatedReadManifestUnchanged: true,
      manifestBeforeSha256: sha256(JSON.stringify(before)),
      manifestAfterSha256: sha256(JSON.stringify(after)),
      versionBefore: version,
      versionAfter: session.getVersion(),
      sourceAnchorCount: request.projection.anchors.length,
      resolvedBindings: bindings.length,
      sourceOutOfProfile: [...outOfProfile],
      engineRefusalReasons: snapshot.refusals.map((item) => item.reason),
      bindings: bindings.map((binding) => ({
        sourceAnchorId: binding.sourceAnchorId,
        inputVersionId: binding.inputVersionId,
        inputSha256: binding.inputSha256,
        projectionSha256: binding.projectionSha256,
        nodeSha256: binding.nodeSha256,
        partUri: binding.partUri,
        path: binding.path,
        textSha256: binding.textSha256,
        sessionVersion: binding.sessionVersion,
      })),
      candidateProduced: false,
      saveAttempted: false,
    };
    failed = false;
  } finally {
    // A successful close must not replace the checkpoint of an already failing operation.
    if (!failed) mark('session-close');
    session.close();
  }
  mark('response-framing');
  output(encodeProjectResponse(request, record));
} catch {
  if (identity) output(encodeFailureDiagnostic(identity, checkpoint));
  errorOutput('{"error":"DOCX_RUNTIME_UNAVAILABLE"}\n');
  process.exitCode = 1;
}
