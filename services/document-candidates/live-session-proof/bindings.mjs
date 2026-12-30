// Original Apache-2.0 proof boundary. Engine handles never become durable source identities.
import { createHash } from 'node:crypto';

const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const refuse = () => {
  throw new Error('structural_snapshot_mismatch');
};
const object = (value) => value && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value, keys) =>
  object(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');
function locator(partUri, path, engine = false) {
  if (partUri !== '/word/document.xml' || !Array.isArray(path) || !path.length || path.length > 64)
    refuse();
  return JSON.stringify([
    partUri,
    path.map((step) => {
      const keys = engine
        ? ['namespaceUri', 'localName', 'sameNameIndex']
        : ['namespace', 'localName', 'index'];
      if (!exactKeys(step, keys)) refuse();
      const namespace = step[engine ? 'namespaceUri' : 'namespace'];
      const index = step[engine ? 'sameNameIndex' : 'index'];
      if (
        typeof namespace !== 'string' ||
        namespace.length > 256 ||
        typeof step.localName !== 'string' ||
        !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(step.localName) ||
        !Number.isSafeInteger(index) ||
        index < 1 ||
        index > 100_000
      )
        refuse();
      return [namespace, step.localName, index];
    }),
  ]);
}

/** Source coordinates must already be independently resolved by the Python OPC verifier. */
export function bindStructuralSnapshot({ bytes, projection, snapshot, expectedVersion }) {
  if (
    !(bytes instanceof Uint8Array) ||
    !Number.isSafeInteger(expectedVersion) ||
    expectedVersion < 0 ||
    !object(projection) ||
    projection.schemaVersion !== 1 ||
    typeof projection.inputVersionId !== 'string' ||
    !/^[a-f0-9-]{36}$/.test(projection.inputVersionId) ||
    !/^[a-f0-9]{64}$/.test(projection.projectionSha256) ||
    projection.inputSha256 !== sha256(bytes) ||
    !Array.isArray(projection.anchors) ||
    projection.anchors.length > 10_000 ||
    !object(snapshot) ||
    snapshot.schemaVersion !== 1 ||
    snapshot.profile !== 'main-plain-paragraph-v1' ||
    snapshot.version !== expectedVersion ||
    !Array.isArray(snapshot.paragraphs) ||
    snapshot.paragraphs.length > 10_000 ||
    !Array.isArray(snapshot.refusals) ||
    snapshot.refusals.length > 10_000
  )
    refuse();
  const expected = new Map();
  const identities = new Set();
  const outOfProfile = [];
  for (const anchor of projection.anchors) {
    if (
      !object(anchor) ||
      typeof anchor.anchorId !== 'string' ||
      !anchor.anchorId ||
      identities.has(anchor.anchorId) ||
      typeof anchor.text !== 'string' ||
      !anchor.text.isWellFormed() ||
      anchor.text.includes('\0') ||
      !/^[a-f0-9]{64}$/.test(anchor.nodeSha256) ||
      anchor.textSha256 !== sha256(anchor.text)
    )
      refuse();
    identities.add(anchor.anchorId);
    if (anchor.partUri !== '/word/document.xml') {
      outOfProfile.push(anchor.anchorId);
      continue;
    }
    const key = locator(anchor.partUri, anchor.path);
    if (expected.has(key)) refuse();
    expected.set(key, anchor);
  }
  const bindings = [];
  const handles = new Set();
  const locations = new Set();
  let textBytes = 0;
  for (const row of snapshot.paragraphs) {
    if (
      !object(row) ||
      row.nodeKind !== 'paragraph' ||
      typeof row.anchorId !== 'string' ||
      !row.anchorId ||
      row.anchorId.length > 256 ||
      handles.has(row.anchorId) ||
      typeof row.visibleText !== 'string' ||
      !row.visibleText.isWellFormed() ||
      row.visibleText.includes('\0') ||
      typeof row.contentHash !== 'string' ||
      !row.contentHash ||
      row.contentHash.length > 256 ||
      row.textSha256 !== sha256(row.visibleText)
    )
      refuse();
    const key = locator(row.partUri, row.path, true);
    const anchor = expected.get(key);
    if (
      !anchor ||
      locations.has(key) ||
      row.visibleText !== anchor.text ||
      row.textSha256 !== anchor.textSha256
    )
      refuse();
    textBytes += Buffer.byteLength(row.visibleText, 'utf8');
    if (textBytes > 1_048_576) refuse();
    handles.add(row.anchorId);
    locations.add(key);
    bindings.push(
      Object.freeze({
        sourceAnchorId: anchor.anchorId,
        inputVersionId: projection.inputVersionId,
        inputSha256: projection.inputSha256,
        projectionSha256: projection.projectionSha256,
        nodeSha256: anchor.nodeSha256,
        partUri: anchor.partUri,
        path: Object.freeze(anchor.path.map((step) => Object.freeze({ ...step }))),
        textSha256: anchor.textSha256,
        sessionHandle: row.anchorId,
        sessionContentHash: row.contentHash,
        sessionVersion: expectedVersion,
      }),
    );
  }
  if (locations.size !== expected.size) refuse();
  for (const item of snapshot.refusals) {
    if (
      !exactKeys(item, ['anchorId', 'reason']) ||
      typeof item.anchorId !== 'string' ||
      !item.anchorId ||
      handles.has(item.anchorId) ||
      !['unsupported_part', 'unsupported_ancestry', 'unsupported_content'].includes(item.reason)
    )
      refuse();
    handles.add(item.anchorId);
  }
  return Object.freeze({
    bindings: Object.freeze(bindings),
    outOfProfile: Object.freeze(outOfProfile),
  });
}
