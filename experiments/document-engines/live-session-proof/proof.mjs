// Original Apache-2.0 diagnostic. No save, candidate, product adapter or durable engine handle.
import assert from 'node:assert/strict';
import { bindStructuralSnapshot } from './bindings.mjs';
import { sha256 } from './controls.mjs';

export function inspectLiveBindings(engine, { fixture, bytes, projection }) {
  const session = engine.openDocxSession(bytes, {
    persistAnchorIds: false,
    trackedChanges: 'accept',
  });
  try {
    const version = session.getVersion();
    assert.equal(version, 0);
    const before = session.getPackageManifest();
    const snapshot = session.getStructuralParagraphs(version);
    assert.deepEqual(session.getStructuralParagraphs(version), snapshot);
    assert.deepEqual(session.getPackageManifest(), before);
    assert.equal(session.getVersion(), version);
    const result = bindStructuralSnapshot({
      bytes,
      projection,
      snapshot,
      expectedVersion: version,
    });
    for (const binding of result.bindings) {
      const info = session.getAnchorInfo(binding.sessionHandle);
      assert.equal(info.contentHash, binding.sessionContentHash);
      assert.equal(sha256(info.visibleText), binding.textSha256);
    }
    assert.equal(snapshot.refusals.length, fixture.id === '43-repeated-stories' ? 1 : 0);
    assert.ok(snapshot.refusals.every((item) => item.reason === 'unsupported_part'));
    assert.equal(sha256(bytes), fixture.sha256);
    return {
      fixture: fixture.id,
      inputVersionId: projection.inputVersionId,
      inputSha256: projection.inputSha256,
      projectionSha256: projection.projectionSha256,
      sourceProjectionVerified: true,
      sameSessionInfoCrosscheck: true,
      repeatedReadManifestUnchanged: true,
      versionBefore: version,
      versionAfter: session.getVersion(),
      sourceAnchorCount: projection.anchors.length,
      resolvedBindings: result.bindings.length,
      // Source inventory scope and engine refusals are separate observations: no fabricated
      // correspondence is claimed between a header's source identity and an opaque refusal.
      sourceOutOfProfile: [...result.outOfProfile],
      engineRefusalReasons: snapshot.refusals.map((item) => item.reason),
      bindings: result.bindings.map((binding) => ({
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
  } finally {
    session.close();
  }
}

/** Select the owned fixture's explicit second repeated location, never discover targets by text. */
export function exerciseRepeatedTarget(engine, control) {
  const { fixture, bytes, projection } = control;
  const table = fixture.id === '42-repeated-cells';
  assert.ok(table || fixture.id === '41-repeated-body');
  const target = projection.anchors.find((anchor) =>
    table
      ? anchor.path.some((step) => step.localName === 'tc' && step.index === 2)
      : anchor.path.length === 3 && anchor.path[2].localName === 'p' && anchor.path[2].index === 3,
  );
  assert.ok(target);
  const original = 'Repeated identical clause: notice is 30 days.';
  const replacement = 'Repeated identical clause: notice is 60 days.';
  assert.equal(target.text, original);
  const session = engine.openDocxSession(bytes, {
    persistAnchorIds: false,
    trackedChanges: 'accept',
    emitMarkdownPatch: false,
  });
  try {
    const snapshot = session.getStructuralParagraphs(0);
    const { bindings } = bindStructuralSnapshot({
      bytes,
      projection,
      snapshot,
      expectedVersion: 0,
    });
    const binding = bindings.find((item) => item.sourceAnchorId === target.anchorId);
    assert.ok(binding);
    const before = session.getPackageManifest();
    const refused = session.replaceText(binding.sessionHandle, replacement, {
      expectedVersion: 0,
      expectedContentHash: 'deliberately-wrong',
      expectedText: original,
    });
    assert.equal(refused.success, false);
    assert.equal(session.getVersion(), 0);
    assert.deepEqual(session.getPackageManifest(), before);
    const applied = session.replaceText(binding.sessionHandle, replacement, {
      expectedVersion: binding.sessionVersion,
      expectedContentHash: binding.sessionContentHash,
      expectedText: original,
      expectedKind: 'p',
    });
    assert.equal(applied.success, true);
    assert.equal(session.getVersion(), 1);
    assert.throws(() => session.getStructuralParagraphs(0), /structural_version_mismatch/);
    assert.throws(() => session.getStructuralParagraphs(1), /structural_index_not_ready/);
    session.project();
    const after = session.getStructuralParagraphs(1);
    const key = (row) => JSON.stringify([row.partUri, row.path]);
    const initial = new Map(snapshot.paragraphs.map((row) => [key(row), row]));
    const targetKey = key(
      snapshot.paragraphs.find((row) => row.anchorId === binding.sessionHandle),
    );
    assert.equal(after.paragraphs.length, snapshot.paragraphs.length);
    for (const row of after.paragraphs) {
      assert.ok(initial.has(key(row)));
      assert.equal(
        row.visibleText,
        key(row) === targetKey ? replacement : initial.get(key(row)).visibleText,
      );
    }
    assert.equal(session.undo(), true);
    session.project();
    const undoManifest = session.getPackageManifest();
    session.getStructuralParagraphs(session.getVersion());
    assert.deepEqual(session.getPackageManifest(), undoManifest);
    assert.equal(session.redo(), true, 'Structural reads must preserve a real redo operation.');
    session.project();
    assert.equal(
      session
        .getStructuralParagraphs(session.getVersion())
        .paragraphs.find((row) => key(row) === targetKey).visibleText,
      replacement,
    );
    assert.equal(sha256(bytes), fixture.sha256);
    return {
      fixture: fixture.id,
      targetSourceAnchorId: target.anchorId,
      targetPath: target.path,
      wrongContentGuardRefused: true,
      secondTargetOnlyChanged: true,
      staleVersionRefused: true,
      unpreparedIndexRefused: true,
      redoPreserved: true,
      inMemoryOnly: true,
      candidateProduced: false,
      saveAttempted: false,
    };
  } finally {
    session.close();
  }
}
