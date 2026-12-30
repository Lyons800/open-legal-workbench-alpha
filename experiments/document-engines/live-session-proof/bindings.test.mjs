import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { bindStructuralSnapshot } from './bindings.mjs';
const hash = (value) => createHash('sha256').update(value).digest('hex');
const bytes = new Uint8Array(
  Buffer.from('Owned binding control; source resolution tested separately.'),
);
const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
function fixture() {
  const text = 'Café é 🧾 repeated paragraph.';
  const anchors = [1, 2].map((index) => ({
    anchorId: `source-${index}`,
    partUri: '/word/document.xml',
    path: [
      { namespace, localName: 'document', index: 1 },
      { namespace, localName: 'body', index: 1 },
      { namespace, localName: 'p', index },
    ],
    text,
    textSha256: hash(text),
    nodeSha256: hash(`source-node-${index}`),
  }));
  const paragraphs = anchors.map((anchor, index) => ({
    anchorId: `private-${index}`,
    partUri: anchor.partUri,
    nodeKind: 'paragraph',
    path: anchor.path.map((step) => ({
      namespaceUri: step.namespace,
      localName: step.localName,
      sameNameIndex: step.index,
    })),
    visibleText: text,
    textSha256: hash(text),
    contentHash: 'engine-subtree-content',
  }));
  return {
    bytes,
    projection: {
      schemaVersion: 1,
      inputVersionId: '3ad76214-5b2c-567f-b169-70060825e04f',
      projectionSha256: hash('owned projection profile'),
      inputSha256: hash(bytes),
      anchors,
    },
    snapshot: {
      schemaVersion: 1,
      profile: 'main-plain-paragraph-v1',
      version: 0,
      paragraphs,
      refusals: [],
    },
    expectedVersion: 0,
  };
}
const refused = (value) =>
  assert.throws(() => bindStructuralSnapshot(value), /structural_snapshot_mismatch/);
test('explicit paths bind identical literals even when transport order is reversed', () => {
  const value = fixture();
  value.snapshot.paragraphs.reverse();
  const result = bindStructuralSnapshot(value);
  assert.deepEqual(
    result.bindings.map((item) => item.sourceAnchorId),
    ['source-2', 'source-1'],
  );
  assert.equal(new Set(result.bindings.map((item) => item.sessionHandle)).size, 2);
  assert.equal(result.bindings[0].sessionVersion, 0);
  assert.equal(result.bindings[0].inputSha256, hash(bytes));
  assert.equal(result.bindings[0].inputVersionId, value.projection.inputVersionId);
});
test('wrong binary, stale session and changed text cannot be replaced by a matching literal elsewhere', () => {
  for (const change of [
    (v) => {
      v.projection.inputSha256 = 'f'.repeat(64);
    },
    (v) => {
      v.snapshot.version = 1;
    },
    (v) => {
      v.snapshot.paragraphs[0].visibleText += ' ';
    },
    (v) => {
      v.snapshot.paragraphs[0].textSha256 = 'f'.repeat(64);
    },
    (v) => {
      v.snapshot.paragraphs[0].path[2].sameNameIndex = 3;
    },
    (v) => {
      v.snapshot.paragraphs[0].path[1].namespaceUri = 'urn:wrong';
    },
  ]) {
    const value = fixture();
    change(value);
    refused(value);
  }
});
test('missing, duplicate or additional live rows and reused handles refuse the whole snapshot', () => {
  for (const change of [
    (v) => {
      v.snapshot.paragraphs.pop();
    },
    (v) => {
      v.snapshot.paragraphs.push(globalThis.structuredClone(v.snapshot.paragraphs[0]));
    },
    (v) => {
      v.snapshot.paragraphs[1].anchorId = v.snapshot.paragraphs[0].anchorId;
    },
    (v) => {
      v.projection.anchors[1].path = globalThis.structuredClone(v.projection.anchors[0].path);
    },
    (v) => {
      v.snapshot.refusals.push({ anchorId: 'private-0', reason: 'unsupported_part' });
    },
  ]) {
    const value = fixture();
    change(value);
    refused(value);
  }
});
test('headers remain explicitly outside the main-part proof profile', () => {
  const value = fixture();
  value.projection.anchors.push({
    ...globalThis.structuredClone(value.projection.anchors[0]),
    anchorId: 'header-source',
    partUri: '/word/header1.xml',
  });
  value.snapshot.refusals.push({ anchorId: 'private-header', reason: 'unsupported_part' });
  const result = bindStructuralSnapshot(value);
  assert.equal(result.bindings.length, 2);
  assert.deepEqual(result.outOfProfile, ['header-source']);
  value.snapshot.paragraphs[0].partUri = '/word/header1.xml';
  refused(value);
});
test('ill-formed Unicode and ambiguous path units cannot be normalized into a source binding', () => {
  const value = fixture();
  value.snapshot.paragraphs[0].visibleText = '\ud800';
  value.snapshot.paragraphs[0].textSha256 = hash('\ud800');
  refused(value);
  const units = fixture();
  units.snapshot.paragraphs[0].path[2].sameNameIndex = 0;
  refused(units);
});
