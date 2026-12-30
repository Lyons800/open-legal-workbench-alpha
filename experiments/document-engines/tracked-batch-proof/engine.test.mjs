import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sha256 } from '../live-session-proof/controls.mjs';
import { loadBuiltEngine } from '../live-session-proof/runtime.mjs';
import {
  createTrackedCandidate,
  probeAtomicRollback,
  resolveCandidateRevisions,
  revisionAuthor,
} from './engine.mjs';

const here = new URL('./', import.meta.url);
const output = new URL('../../../.artifacts/docx-tracked-batch-proof/', here);
mkdirSync(output, { recursive: true });
const directory = pathToFileURL(`${mkdtempSync(fileURLToPath(new URL('engine-tests-', output)))}/`);
const manifest = JSON.parse(
  execFileSync(
    'python3',
    [fileURLToPath(new URL('fixtures.py', here)), '--out', fileURLToPath(directory)],
    { encoding: 'utf8', timeout: 15_000, maxBuffer: 1_048_576 },
  ),
);
assert.deepEqual(
  manifest,
  JSON.parse(readFileSync(new URL('fixture-manifest.json', here), 'utf8')),
);
const controls = manifest.fixtures.map((fixture) => ({
  fixture,
  bytes: new Uint8Array(readFileSync(new URL(fixture.file, directory))),
  projection: JSON.parse(readFileSync(new URL(fixture.projectionFile, directory), 'utf8')),
  inventory: JSON.parse(readFileSync(new URL(fixture.inventoryFile, directory), 'utf8')),
}));
const { engine } = await loadBuiltEngine();
function requestFor(control) {
  const target = control.projection.anchors.find(
    (anchor) => anchor.anchorId === control.fixture.targetSourceAnchorId,
  );
  const start = target.text.indexOf('30');
  return {
    inputSha256: control.fixture.sha256,
    inputVersionId: control.projection.inputVersionId,
    projectionSha256: control.projection.projectionSha256,
    sessionVersion: 0,
    sourceAnchorId: target.anchorId,
    fullTextSha256: target.textSha256,
    range: {
      start: Buffer.byteLength(target.text.slice(0, start)),
      end: Buffer.byteLength(target.text.slice(0, start + 2)),
    },
    expectedText: '30',
    replacement: '60',
  };
}
function inspect(bytes, name) {
  const path = new URL(name, directory);
  writeFileSync(path, bytes);
  return JSON.parse(
    execFileSync(
      'python3',
      [fileURLToPath(new URL('opc.py', here)), '--input', fileURLToPath(path)],
      { encoding: 'utf8', timeout: 15_000, maxBuffer: 2_097_152 },
    ),
  );
}
for (const control of controls.filter((control) => !control.fixture.protected)) {
  test(`compiled atomic tracked batch adds exact receipts with same-author inherited revisions: ${control.fixture.id}`, () => {
    const produced = createTrackedCandidate(engine, control, requestFor(control));
    const native = inspect(produced.candidateBytes, `${control.fixture.id}.raw.docx`);
    assert.equal(produced.receipt.beforeRevisions.length, 2);
    assert.equal(produced.receipt.batch.revisionChanges.added.length, 2);
    assert.equal(native.carriers.length, 4);
    assert.ok(produced.receipt.afterRevisions.every((row) => row.author === revisionAuthor));
    assert.equal(produced.measurements.atomicVersionAfter, 1);
    assert.equal(produced.measurements.trackedTargetPlainRebindSupported, false);
    writeFileSync(
      new URL(`${control.fixture.id}.receipt.json`, directory),
      JSON.stringify(produced.receipt, null, 2),
    );
    // An already enabled setting stays on; absent/off may be changed by the raw engine.
    assert.ok(['absent', 'on', 'off'].includes(native.tracking.state));
    for (const decision of ['accept', 'reject']) {
      const resolved = resolveCandidateRevisions(engine, {
        bytes: produced.candidateBytes,
        receipt: produced.receipt,
        independentInventory: native,
        decision,
      });
      const final = inspect(resolved.candidateBytes, `${control.fixture.id}.${decision}.raw.docx`);
      assert.equal(final.carriers.length, 2);
      assert.deepEqual(
        final.carriers.map(
          ({ partUri, path, nativeId, author, date, kind, nodeSha256, textSha256 }) => ({
            partUri,
            path,
            nativeId,
            author,
            date,
            kind,
            nodeSha256,
            textSha256,
          }),
        ),
        control.inventory.carriers.map(
          ({ partUri, path, nativeId, author, date, kind, nodeSha256, textSha256 }) => ({
            partUri,
            path,
            nativeId,
            author,
            date,
            kind,
            nodeSha256,
            textSha256,
          }),
        ),
      );
      assert.equal(resolved.measurements.inheritedRevisionsUnchanged, true);
      assert.equal(resolved.measurements.versionAfter, 1);
      assert.equal(resolved.measurements.inputRawCandidateSha256, sha256(produced.candidateBytes));
    }
  });
}
for (const control of controls.filter((control) => control.fixture.protected)) {
  test(`protected source refuses before opening the engine: ${control.fixture.id}`, () => {
    const unopened = {
      openDocxSession() {
        assert.fail('protected document must not open');
      },
    };
    assert.throws(
      () => createTrackedCandidate(unopened, control, requestFor(control)),
      /protected_document_unsupported/,
    );
    assert.throws(
      () => probeAtomicRollback(unopened, control, requestFor(control)),
      /protected_document_unsupported/,
    );
  });
}
test('compiled failed second batch step restores package, revision inventory and version', () => {
  const result = probeAtomicRollback(engine, controls[0], requestFor(controls[0]));
  assert.equal(result.atomicFailureRolledBack, true);
  assert.equal(result.failedStepIndex, 1);
});
test('stale input, source, inventory and invalid ranges refuse before engine open', () => {
  const control = controls[0];
  const request = requestFor(control);
  const unopened = {
    openDocxSession() {
      assert.fail('invalid request must not open');
    },
  };
  for (const change of [
    { inputSha256: '0'.repeat(64) },
    { inputVersionId: 'other' },
    { sessionVersion: 1 },
    { fullTextSha256: '0'.repeat(64) },
    { range: { start: 0, end: 0 } },
  ])
    assert.throws(() => createTrackedCandidate(unopened, control, { ...request, ...change }));
  assert.throws(
    () =>
      createTrackedCandidate(
        unopened,
        { ...control, inventory: { ...control.inventory, inputSha256: '0'.repeat(64) } },
        request,
      ),
    /inventory_binary_mismatch/,
  );
});
test('saved revision resolution refuses stale bytes, inventory, inherited selections and unknown receipt warnings', () => {
  const control = controls[0];
  const produced = createTrackedCandidate(engine, control, requestFor(control));
  const native = inspect(produced.candidateBytes, 'refusal.raw.docx');
  const unopened = {
    openDocxSession() {
      assert.fail('invalid resolution must not open');
    },
  };
  const args = {
    bytes: produced.candidateBytes,
    receipt: produced.receipt,
    independentInventory: native,
    decision: 'accept',
  };
  assert.throws(
    () => resolveCandidateRevisions(unopened, { ...args, bytes: control.bytes }),
    /stale_raw_candidate/,
  );
  assert.throws(
    () => resolveCandidateRevisions(unopened, { ...args, decision: 'all' }),
    /invalid_resolution_decision/,
  );
  assert.throws(
    () => resolveCandidateRevisions(unopened, { ...args, independentInventory: control.inventory }),
    /inventory_binary_mismatch/,
  );
  const forged = globalThis.structuredClone(produced.receipt);
  for (const mutate of [
    (value) => {
      value.batch.warnings.push('Revision inspection unavailable');
    },
    (value) => {
      value.batch.packageHash = null;
    },
    (value) => {
      value.batch.revisionChanges.added[0].constituentKeys.push('duplicate');
    },
    (value) => {
      value.batch.revisionChanges.added.push(value.batch.revisionChanges.added[0]);
    },
    (value) => {
      value.batch.revisionChanges.modified.push(value.beforeRevisions[0]);
    },
    (value) => {
      value.afterRevisions = [];
    },
  ]) {
    const invalid = globalThis.structuredClone(produced.receipt);
    mutate(invalid);
    assert.throws(() => resolveCandidateRevisions(unopened, { ...args, receipt: invalid }));
  }
  const duplicateInventory = globalThis.structuredClone(native);
  duplicateInventory.carriers.push(duplicateInventory.carriers[0]);
  assert.throws(
    () =>
      resolveCandidateRevisions(unopened, { ...args, independentInventory: duplicateInventory }),
    /ambiguous_native_revision/,
  );
  forged.batch.revisionChanges.added = [forged.beforeRevisions[0]];
  assert.throws(
    () => resolveCandidateRevisions(unopened, { ...args, receipt: forged }),
    /batch_added_receipt_mismatch|inherited_revision_selected/,
  );
});

test('compiled failed atomic batch restores an existing redo history and real stale guards refuse', () => {
  const control = controls[0];
  const request = requestFor(control);
  const target = control.projection.anchors.find(
    (anchor) => anchor.anchorId === request.sourceAnchorId,
  );
  const session = engine.openDocxSession(control.bytes, {
    persistAnchorIds: false,
    smartQuotes: false,
    trackedChanges: 'render_inline',
    revisionAuthor,
    emitMarkdownPatch: false,
  });
  try {
    const row = session
      .getStructuralParagraphs(0)
      .paragraphs.find((row) => row.path.at(-1).sameNameIndex === 2);
    const range = { start: target.text.indexOf('30'), length: 2, text: '30' };
    const guards = {
      expectedVersion: 0,
      expectedContentHash: row.contentHash,
      expectedText: target.text,
      expectedKind: 'p',
      expectedTextRange: range,
    };
    const originalManifest = session.getPackageManifest();
    const originalRevisions = session.listRevisions();
    for (const change of [
      { expectedVersion: 1 },
      { expectedContentHash: 'wrong' },
      { expectedText: 'wrong' },
      { expectedTextRange: { ...range, start: range.start + 1 } },
    ]) {
      const result = session.replaceTextRange(row.anchorId, '30', '60', {
        expectedMatchCount: 1,
        preconditions: { ...guards, ...change },
      });
      assert.equal(result[0].success, false);
      assert.equal(session.getVersion(), 0);
      assert.deepEqual(session.getPackageManifest(), originalManifest);
      assert.deepEqual(session.listRevisions(), originalRevisions);
    }
    assert.equal(
      session.replaceTextRange(row.anchorId, '30', '60', {
        expectedMatchCount: 1,
        preconditions: guards,
      })[0].success,
      true,
    );
    const redoRevisions = session.listRevisions();
    const redoManifest = session.getPackageManifest();
    assert.equal(session.undo(), true);
    session.project();
    const baseVersion = session.getVersion();
    const rebound = session
      .getStructuralParagraphs(baseVersion)
      .paragraphs.find((row) => row.path.at(-1).sameNameIndex === 2);
    const beforeManifest = session.getPackageManifest();
    const beforeRevisions = session.listRevisions();
    const batch = session.executeBatch(
      [
        {
          tool: 'tracked-proof',
          action: 'first-real-edit',
          mutation: () =>
            session.replaceTextRange(rebound.anchorId, '30', '90', {
              expectedMatchCount: 1,
              preconditions: {
                ...guards,
                expectedVersion: baseVersion,
                expectedContentHash: rebound.contentHash,
              },
            }),
        },
        {
          tool: 'tracked-proof',
          action: 'stale-second-edit',
          mutation: () =>
            session.runWithPreconditions({ expectedVersion: Number.MAX_SAFE_INTEGER }, () =>
              assert.fail('stale callback must not execute'),
            ),
        },
      ],
      'atomic',
    );
    assert.equal(batch.success, false);
    assert.equal(batch.rolledBack, true);
    assert.equal(batch.steps[0].success, true);
    assert.equal(batch.steps[1].success, false);
    assert.equal(session.getVersion(), baseVersion);
    assert.deepEqual(session.getPackageManifest(), beforeManifest);
    assert.deepEqual(session.listRevisions(), beforeRevisions);
    assert.equal(
      session.redo(),
      true,
      'atomic rollback must restore the pre-existing redo operation',
    );
    assert.deepEqual(session.listRevisions(), redoRevisions);
    const afterRedo = session.getPackageManifest();
    // The failed batch restores its exact checkpoint and the existing redo operation.
    // Redo serialization is a separate observation, not a certified package-preservation gate.
    writeFileSync(
      new URL('redo-package-observation.json', directory),
      JSON.stringify(
        {
          before: redoManifest,
          after: afterRedo,
          revisionInventoryUnchanged: true,
          rawPackageDigestEqual:
            JSON.stringify(afterRedo.rawPackageBytesDigest) ===
            JSON.stringify(redoManifest.rawPackageBytesDigest),
          engineSemanticDigestEqual:
            JSON.stringify(afterRedo.normalizedSemanticDigest) ===
            JSON.stringify(redoManifest.normalizedSemanticDigest),
          packagePreservationVerified: false,
        },
        null,
        2,
      ),
    );
  } finally {
    session.close();
  }
});

test('compiled exhausted revision id space refuses without returning a candidate', () => {
  const file = new URL('revision-limit.docx', directory);
  const generated = JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `
import io,json,sys,uuid
from pathlib import Path
from zipfile import ZipFile
sys.path.insert(0,sys.argv[1])
from fixtures import fixture_bytes,package_bytes
from opc import base,inspect_native
with ZipFile(io.BytesIO(fixture_bytes('tracking-absent'))) as z:
 parts={name:z.read(name) for name in z.namelist()}
parts['word/document.xml']=parts['word/document.xml'].replace(b'w:id="1"',b'w:id="2147483647"')
data=package_bytes(parts)
Path(sys.argv[2]).write_bytes(data)
projection=base.inspect(data,str(uuid.UUID('30000000-0000-4000-8000-000000000001')))
print(json.dumps({'projection':projection,'inventory':inspect_native(data)}))
`,
        fileURLToPath(here),
        fileURLToPath(file),
      ],
      { encoding: 'utf8', timeout: 15_000, maxBuffer: 2_097_152 },
    ),
  );
  const bytes = new Uint8Array(readFileSync(file));
  const control = {
    ...generated,
    bytes,
    fixture: {
      ...controls[0].fixture,
      sha256: sha256(bytes),
      targetSourceAnchorId: generated.projection.anchors.find(
        (anchor) => anchor.path.at(-1).index === 2,
      ).anchorId,
    },
  };
  assert.throws(() => createTrackedCandidate(engine, control, requestFor(control)));
  assert.equal(sha256(bytes), control.fixture.sha256);
});
