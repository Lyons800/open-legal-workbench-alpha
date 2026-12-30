// Original Apache-2.0 excluded synthetic experiment. No product approval or artifact operation.
import assert from 'node:assert/strict';
import { bindStructuralSnapshot } from '../live-session-proof/bindings.mjs';
import { sha256 } from '../live-session-proof/controls.mjs';
import { validateReplacementRequest } from '../saved-candidate-proof/engine.mjs';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
export const revisionAuthor = 'Workbench Proof Reviewer';
const dateWarning =
  'Tracked-revision date attributes may use the execution clock; compare revision ids, authors, types, text, and anchors across separate executions.';
const settings = Object.freeze({
  persistAnchorIds: false,
  smartQuotes: false,
  trackedChanges: 'render_inline',
  revisionAuthor,
  emitMarkdownPatch: false,
});
const copied = (value) => JSON.parse(JSON.stringify(value));
const nativeKey = (row) => JSON.stringify([row.partUri, row.kind, row.nativeId]);
const engineKey = (row) => {
  assert.ok(
    ['content_insert', 'content_delete'].includes(row.family),
    'unsupported_revision_family',
  );
  const kind = row.family === 'content_insert' ? 'ins' : 'del';
  assert.equal(row.type, kind === 'ins' ? 'insert' : 'delete');
  assert.equal(row.resolutionStatus, 'supported', 'unsupported_revision_resolution');
  assert.equal(row.constituentIds.length, 1, 'revision_group_unsupported');
  assert.deepEqual(
    row.constituentKeys,
    [`kind=Content:${W}:${kind}:${row.constituentIds[0]}`],
    'native_revision_key_mismatch',
  );
  return JSON.stringify([row.partUri, kind, row.constituentIds[0]]);
};
function verifiedInventory(bytes, inventory) {
  assert.equal(inventory?.schemaVersion, 1, 'inventory_schema_mismatch');
  assert.equal(inventory.inputSha256, sha256(bytes), 'inventory_binary_mismatch');
  assert.ok(
    Array.isArray(inventory.carriers) && inventory.carriers.length <= 1000,
    'inventory_limit',
  );
  assert.ok(Array.isArray(inventory.protection), 'protection_inventory_missing');
  assert.equal(inventory.protection.length, 0, 'protected_document_unsupported');
  assert.ok(
    inventory.tracking && ['absent', 'on', 'off'].includes(inventory.tracking.state),
    'tracking_inventory_missing',
  );
  const keys = new Set();
  for (const row of inventory.carriers) {
    assert.ok(['ins', 'del'].includes(row.kind), 'unsupported_native_revision');
    assert.deepEqual(
      row.qname,
      { namespace: W, localName: row.kind },
      'native_revision_qname_mismatch',
    );
    assert.ok(
      typeof row.nativeId === 'string' && /^\d{1,10}$/.test(row.nativeId),
      'unsupported_native_revision_id',
    );
    assert.ok(Array.isArray(row.path) && row.path.length > 0, 'native_revision_path_missing');
    assert.ok(/^[a-f0-9]{64}$/.test(row.nodeSha256), 'native_revision_hash_missing');
    assert.equal(row.textSha256, sha256(row.text), 'native_revision_text_mismatch');
    const key = nativeKey(row);
    assert.ok(!keys.has(key), 'ambiguous_native_revision');
    keys.add(key);
  }
  return inventory;
}
function crosscheckRegistry(rows, inventory) {
  assert.ok(
    Array.isArray(rows) && rows.length === inventory.carriers.length,
    'registry_inventory_mismatch',
  );
  const carriers = new Map(inventory.carriers.map((row) => [nativeKey(row), row]));
  const seen = new Set();
  for (const row of rows) {
    const key = engineKey(row);
    const carrier = carriers.get(key);
    assert.ok(carrier && !seen.has(key), 'registry_inventory_mismatch');
    assert.equal(row.text, carrier.text, 'registry_text_mismatch');
    assert.equal(row.author, carrier.author, 'registry_author_mismatch');
    assert.equal(row.date ?? null, carrier.date ?? null, 'registry_date_mismatch');
    seen.add(key);
  }
}
function safeRow(row) {
  return {
    partUri: row.partUri,
    family: row.family,
    type: row.type,
    nativeIds: [...row.constituentIds],
    nativeKeys: [...row.constituentKeys],
    textSha256: sha256(row.text),
    authorSha256: sha256(row.author),
    date: row.date ?? null,
    resolutionStatus: row.resolutionStatus,
  };
}
function checkBatch(batch, before, after, expectedSuccess = true) {
  assert.equal(batch.mode, 'atomic');
  assert.equal(batch.success, expectedSuccess);
  assert.equal(batch.status, expectedSuccess ? 'ok' : 'failed');
  assert.equal(batch.rolledBack, !expectedSuccess);
  assert.equal(batch.baseVersion, 0);
  assert.equal(batch.resultVersion, expectedSuccess ? 1 : 0);
  assert.ok(
    typeof batch.packageHash === 'string' && /^[a-f0-9]{64}$/.test(batch.packageHash),
    'batch_package_hash_unavailable',
  );
  assert.ok(
    batch.warnings.every((warning) => warning === dateWarning),
    'unknown_batch_warning',
  );
  assert.deepEqual(batch.commentChanges, { added: [], removed: [], modified: [] });
  assert.deepEqual(batch.annotationChanges, { added: [], removed: [], modified: [] });
  const ids = new Set(before.map((row) => row.id));
  const added = after.filter((row) => !ids.has(row.id));
  assert.deepEqual(batch.revisionChanges.added, added, 'batch_added_receipt_mismatch');
  assert.deepEqual(batch.revisionChanges.removed, []);
  assert.deepEqual(batch.revisionChanges.modified, []);
  assert.deepEqual(
    after.filter((row) => ids.has(row.id)),
    before,
    'inherited_revision_changed',
  );
}
function openBound(engine, control, request) {
  verifiedInventory(control.bytes, control.inventory);
  const validated = validateReplacementRequest(control, request);
  const session = engine.openDocxSession(control.bytes, settings);
  try {
    const snapshot = session.getStructuralParagraphs(0);
    const { bindings } = bindStructuralSnapshot({
      bytes: control.bytes,
      projection: control.projection,
      snapshot,
      expectedVersion: 0,
    });
    const binding = bindings.find((row) => row.sourceAnchorId === request.sourceAnchorId);
    assert.ok(binding, 'target_binding_missing');
    assert.equal(
      session.getAnchorInfo(binding.sessionHandle).contentHash,
      binding.sessionContentHash,
    );
    const before = session.listRevisions();
    crosscheckRegistry(before, control.inventory);
    return { ...validated, session, binding, before };
  } catch (error) {
    session.close();
    throw error;
  }
}
function replaceStep(session, binding, target, range, request) {
  return {
    tool: 'tracked-proof',
    action: 'literal-replacement',
    args: {
      sourceAnchorId: target.anchorId,
      sourceRangeUtf8: request.range,
      replacementSha256: sha256(request.replacement),
    },
    mutation: () =>
      session.replaceTextRange(binding.sessionHandle, range.text, request.replacement, {
        expectedMatchCount: 1,
        maxReplacements: 1,
        ignoreCase: false,
        preconditions: {
          expectedVersion: 0,
          expectedContentHash: binding.sessionContentHash,
          expectedText: target.text,
          expectedKind: 'p',
          expectedTextRange: range,
        },
      }),
  };
}

/** Full receipt is local diagnostic evidence and contains private handles. Never publish it. */
export function createTrackedCandidate(engine, control, request) {
  const { session, target, range, binding, before } = openBound(engine, control, request);
  try {
    const batch = session.executeBatch(
      [replaceStep(session, binding, target, range, request)],
      'atomic',
    );
    const after = session.listRevisions();
    checkBatch(batch, before, after);
    assert.equal(
      batch.revisionChanges.added.length,
      request.replacement ? 2 : 1,
      'unexpected_added_revisions',
    );
    assert.equal(batch.steps.length, 1);
    assert.equal(batch.steps[0].results.length, 1);
    const candidateBytes = new Uint8Array(session.save());
    assert.equal(session.getVersion(), 1);
    const receipt = {
      schemaVersion: 1,
      source: {
        inputVersionId: control.projection.inputVersionId,
        inputSha256: control.fixture.sha256,
        projectionSha256: control.projection.projectionSha256,
        sourceAnchorId: target.anchorId,
        targetPath: target.path,
        nodeSha256: target.nodeSha256,
        fullTextSha256: target.textSha256,
        sourceRangeUtf8: request.range,
        expectedTextSha256: sha256(range.text),
        replacementSha256: sha256(request.replacement),
      },
      sourceInventory: copied(control.inventory),
      rawCandidateSha256: sha256(candidateBytes),
      beforeRevisions: copied(before),
      afterRevisions: copied(after),
      batch: copied(batch),
    };
    assert.equal(sha256(control.bytes), control.fixture.sha256, 'original_mutated');
    return {
      candidateBytes,
      receipt,
      measurements: {
        inputSha256: control.fixture.sha256,
        rawCandidateSha256: receipt.rawCandidateSha256,
        rawReceiptSha256: sha256(JSON.stringify(receipt)),
        beforeRevisionCount: before.length,
        afterRevisionCount: after.length,
        addedNativeRevisions: batch.revisionChanges.added.map(safeRow),
        inheritedNativeRevisionCount: before.length,
        revisionChangesComplete: true,
        warnings: [...batch.warnings],
        packageHash: batch.packageHash,
        atomicVersionBefore: batch.baseVersion,
        atomicVersionAfter: batch.resultVersion,
        originalUnchanged: true,
        trackedTargetPlainRebindSupported: false,
        privateHandlesPublished: false,
        preservationVerified: false,
      },
    };
  } finally {
    session.close();
  }
}

/** Bind current raw bytes and independent native coordinates before selective resolution. */
export function resolveCandidateRevisions(
  engine,
  { bytes, receipt, independentInventory, decision },
) {
  assert.ok(['accept', 'reject'].includes(decision), 'invalid_resolution_decision');
  assert.equal(receipt?.schemaVersion, 1, 'receipt_schema_mismatch');
  assert.equal(sha256(bytes), receipt.rawCandidateSha256, 'stale_raw_candidate');
  verifiedInventory(bytes, independentInventory);
  assert.equal(
    receipt.source.inputSha256,
    receipt.sourceInventory.inputSha256,
    'source_receipt_mismatch',
  );
  checkBatch(receipt.batch, receipt.beforeRevisions, receipt.afterRevisions);
  crosscheckRegistry(receipt.beforeRevisions, receipt.sourceInventory);
  const added = receipt.batch.revisionChanges.added;
  assert.ok(added.length > 0 && added.length <= 2, 'unsupported_added_revision_receipt');
  const originalKeys = new Set(receipt.sourceInventory.carriers.map(nativeKey));
  const selected = added.map(engineKey);
  assert.equal(new Set(selected).size, selected.length, 'duplicate_added_revision');
  const carriers = new Map(independentInventory.carriers.map((row) => [nativeKey(row), row]));
  const targetPath = receipt.source.targetPath;
  for (const key of selected) {
    assert.ok(!originalKeys.has(key), 'inherited_revision_selected');
    const row = carriers.get(key);
    assert.ok(row, 'added_native_revision_missing');
    assert.equal(row.partUri, '/word/document.xml');
    assert.ok(
      row.path.length > targetPath.length &&
        targetPath.every((step, index) => JSON.stringify(step) === JSON.stringify(row.path[index])),
      'added_revision_outside_target',
    );
  }
  assert.deepEqual(
    [...carriers.keys()].filter((key) => !originalKeys.has(key)).sort(),
    [...selected].sort(),
    'unexpected_added_native_revision',
  );
  const session = engine.openDocxSession(bytes, settings);
  try {
    const before = session.listRevisions();
    crosscheckRegistry(before, independentInventory);
    for (const entry of added) {
      const current = before.find((row) => engineKey(row) === engineKey(entry));
      assert.ok(current, 'added_registry_revision_missing');
      assert.deepEqual(safeRow(current), safeRow(entry), 'saved_revision_receipt_changed');
    }
    const batch = session.executeBatch(
      selected.map((key) => ({
        tool: 'tracked-proof',
        action: `${decision}-native-revision`,
        args: { nativeKey: key },
        mutation: () => {
          const rows = session.listRevisions().filter((row) => engineKey(row) === key);
          assert.equal(rows.length, 1, 'ambiguous_current_revision');
          return session.runWithPreconditions({ expectedVersion: session.getVersion() }, () =>
            decision === 'accept'
              ? session.acceptRevision(rows[0].id)
              : session.rejectRevision(rows[0].id),
          );
        },
      })),
      'atomic',
    );
    assert.equal(batch.success, true, 'resolution_batch_failed');
    assert.equal(batch.status, 'ok');
    assert.equal(batch.rolledBack, false);
    assert.equal(batch.baseVersion, 0);
    assert.equal(batch.resultVersion, 1);
    assert.ok(batch.packageHash && /^[a-f0-9]{64}$/.test(batch.packageHash));
    assert.ok(
      batch.warnings.every((warning) => warning === dateWarning),
      'unknown_batch_warning',
    );
    const after = session.listRevisions();
    assert.deepEqual(
      after.map(safeRow),
      before.filter((row) => !selected.includes(engineKey(row))).map(safeRow),
      'inherited_revision_changed',
    );
    assert.deepEqual(batch.revisionChanges.added, []);
    assert.deepEqual(batch.revisionChanges.modified, []);
    assert.deepEqual(batch.revisionChanges.removed.map(engineKey).sort(), [...selected].sort());
    const candidateBytes = new Uint8Array(session.save());
    return {
      candidateBytes,
      receipt: {
        schemaVersion: 1,
        decision,
        inputRawCandidateSha256: sha256(bytes),
        outputRawCandidateSha256: sha256(candidateBytes),
        selectedNativeKeys: selected,
        beforeRevisions: copied(before),
        afterRevisions: copied(after),
        batch: copied(batch),
      },
      measurements: {
        decision,
        inputRawCandidateSha256: sha256(bytes),
        outputRawCandidateSha256: sha256(candidateBytes),
        resolvedNativeKeys: selected,
        inheritedRevisionCount: after.length,
        inheritedRevisionsUnchanged: true,
        versionBefore: 0,
        versionAfter: 1,
        privateHandlesPublished: false,
        preservationVerified: false,
      },
    };
  } finally {
    session.close();
  }
}

/** A real successful first mutation followed by a stale guard must restore the atomic checkpoint. */
export function probeAtomicRollback(engine, control, request) {
  const { session, target, range, binding, before } = openBound(engine, control, request);
  try {
    const manifest = session.getPackageManifest();
    const first = replaceStep(session, binding, target, range, request);
    const batch = session.executeBatch(
      [
        first,
        {
          tool: 'tracked-proof',
          action: 'deliberate-stale-second-step',
          mutation: () =>
            session.runWithPreconditions({ expectedVersion: Number.MAX_SAFE_INTEGER }, () =>
              assert.fail('stale guard must refuse'),
            ),
        },
      ],
      'atomic',
    );
    const after = session.listRevisions();
    checkBatch(batch, before, after, false);
    assert.deepEqual(session.getPackageManifest(), manifest, 'rollback_package_changed');
    assert.equal(batch.steps.length, 2);
    assert.equal(batch.steps[0].success, true);
    assert.equal(batch.steps[1].success, false);
    assert.ok(batch.steps.every((step) => step.rolledBack));
    assert.equal(session.undo(), false, 'rollback_left_undo_history');
    assert.equal(session.redo(), false, 'rollback_left_redo_history');
    return {
      atomicFailureRolledBack: true,
      emptyUndoRedoHistoryPreserved: true,
      versionUnchanged: true,
      packageManifestUnchanged: true,
      revisionInventoryUnchanged: true,
      failedStepIndex: batch.failure.index,
      receipt: batch,
    };
  } finally {
    session.close();
  }
}
