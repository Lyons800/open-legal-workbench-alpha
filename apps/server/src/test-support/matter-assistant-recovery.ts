/** Owned synthetic persistence exercise. Never imported by production or shipped in a release. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { ReviewInputDocument } from '@open-legal-workbench/contracts';
import type {
  MatterAssistantStore,
  MatterAssistantWorkerStore,
  MatterAssistantReceiptDecoder,
  PreparedMatterAssistant,
} from '../application/matter-assistantports.js';
import type { ModelReviewReceipt } from '../application/model-reviewports.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
export interface MatterAssistantProofSubject {
  readonly actorId: string;
  readonly matterId: string;
  readonly sources: readonly ReviewInputDocument[];
}
export interface MatterAssistantProof extends MatterAssistantProofSubject {
  readonly completedRunId: string;
  readonly queuedRunId: string;
  readonly unknownRunId: string;
  readonly cancelledRunId: string;
  readonly resultId: string;
  readonly resultSha256: string;
  readonly derivedNoteId: string;
  readonly manualNoteId: string;
  readonly manualNoteSha256: string;
  readonly noteVersionDigests: readonly string[];
  readonly spanIds: readonly string[];
}
export async function exerciseMatterAssistant(
  options: MatterAssistantProofSubject & {
    readonly store: MatterAssistantStore & MatterAssistantWorkerStore;
    readonly profile: ConfiguredProcessor;
    readonly decodeReceipt: MatterAssistantReceiptDecoder;
    readonly receipt: (
      prepared: PreparedMatterAssistant,
      profile: ConfiguredProcessor,
    ) => ModelReviewReceipt;
  },
): Promise<MatterAssistantProof> {
  const { store, profile, actorId, matterId } = options;
  const sources = [...options.sources].sort((a, b) =>
    a.documentVersionId.localeCompare(b.documentVersionId),
  );
  assert.ok(sources.length >= 1 && sources.length <= 4);
  const input = () => ({
    runId: randomUUID(),
    operationId: randomUUID(),
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    question: 'What does the selected original say?',
    sources,
  });
  const completed = input();
  assert.equal((await store.submit(actorId, matterId, completed, profile))?.run.status, 'queued');
  assert.equal((await store.replaySubmit(actorId, matterId, completed))?.replay, true);
  const lease = await store.claim('owned-packaged-matter-dispatch', 60000, [profile]);
  assert.ok(lease);
  assert.equal(lease.runId, completed.runId);
  const prepared = await store.prepareDispatch(lease, profile);
  assert.ok(prepared);
  assert.equal(await store.prepareDispatch(lease, profile), null);
  assert.equal(await store.storeReceipt(lease, options.receipt(prepared, profile)), true);
  assert.equal(await store.parkResponse(lease), true);
  const validationLease = await store.claimValidation('owned-packaged-matter-validation', 60000, [
    profile,
  ]);
  assert.ok(validationLease);
  assert.equal(validationLease.runId, completed.runId);
  const validation = await store.loadValidation(validationLease, profile);
  assert.ok(validation);
  const result = await store.publish(validationLease, profile, options.decodeReceipt(validation));
  assert.ok(result);
  assert.equal(result.outcome, 'answered');
  assert.ok(result.spans.length > 0);
  const create = {
    noteId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned source-backed matter note',
    body: 'Human-edited interpretation, distinct from the original machine answer.',
    sources,
    origin: {
      runId: completed.runId,
      resultId: result.id,
      resultContentSha256: result.contentSha256,
    },
  };
  const made = await store.createNote(actorId, matterId, create);
  assert.ok(made);
  assert.equal(made.receipt.appliedVersion, 1);
  assert.equal((await store.createNote(actorId, matterId, create))?.replay, true);
  const change = {
    operationId: randomUUID(),
    expectedVersion: 1,
    title: 'Owned source-backed matter note v2',
    body: 'A second human note version preserves the exact original evidence without claiming new support.',
  };
  const changed = await store.reviseNote(actorId, matterId, create.noteId, change);
  assert.ok(changed);
  assert.equal(changed.receipt.appliedVersion, 2);
  assert.equal((await store.reviseNote(actorId, matterId, create.noteId, change))?.replay, true);
  assert.deepEqual(changed.note.versions[0]?.origin, changed.note.versions[1]?.origin);
  const manual = {
    noteId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned manual meeting note',
    body: 'A manually authored note remains usable with execution disabled.',
    sources: [],
    origin: null,
  };
  const manualSaved = await store.createNote(actorId, matterId, manual);
  assert.ok(manualSaved);
  const unknown = input();
  assert.ok(await store.submit(actorId, matterId, unknown, profile));
  const unknownLease = await store.claim('owned-packaged-matter-unknown', 60000, [profile]);
  assert.ok(unknownLease);
  assert.equal(unknownLease.runId, unknown.runId);
  assert.ok(await store.prepareDispatch(unknownLease, profile));
  assert.equal(
    await store.fail(unknownLease, 'DISPATCH_OUTCOME_UNKNOWN', {
      providerRequestId: 'owned-packaged-matter-unknown',
    }),
    true,
  );
  const cancelled = input();
  assert.ok(await store.submit(actorId, matterId, cancelled, profile));
  assert.equal(
    (await store.cancel(actorId, matterId, cancelled.runId, randomUUID()))?.run.status,
    'cancelled',
  );
  const queued = input();
  assert.ok(await store.submit(actorId, matterId, queued, profile));
  const proof = {
    actorId,
    matterId,
    sources,
    completedRunId: completed.runId,
    queuedRunId: queued.runId,
    unknownRunId: unknown.runId,
    cancelledRunId: cancelled.runId,
    resultId: result.id,
    resultSha256: result.contentSha256,
    derivedNoteId: create.noteId,
    manualNoteId: manual.noteId,
    manualNoteSha256: manualSaved.note.versions[0]!.contentSha256,
    noteVersionDigests: changed.note.versions.map((v) => v.contentSha256),
    spanIds: result.spans.map((s) => s.id),
  };
  await verifyMatterAssistant(store, proof);
  return proof;
}
export async function verifyMatterAssistant(
  store: MatterAssistantStore,
  proof: MatterAssistantProof,
): Promise<void> {
  const canonical = (value: unknown): string => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`;
  };
  const verifyDigest = (value: { readonly contentSha256: string }) => {
    const { contentSha256, ...body } = value;
    assert.equal(createHash('sha256').update(canonical(body)).digest('hex'), contentSha256);
  };
  const { actorId, matterId } = proof;
  const run = await store.get(actorId, matterId, proof.completedRunId);
  assert.ok(run);
  assert.equal(run.status, 'completed');
  assert.equal(run.phase, 'validated');
  assert.deepEqual(run.sources, proof.sources);
  const result = await store.getResult(actorId, matterId, proof.completedRunId);
  assert.ok(result);
  verifyDigest(result);
  assert.equal(result.id, proof.resultId);
  assert.equal(result.contentSha256, proof.resultSha256);
  assert.equal(result.outcome, 'answered');
  assert.deepEqual(
    result.spans.map((s) => s.id),
    proof.spanIds,
  );
  assert.deepEqual(result.sources, proof.sources);
  const note = await store.getNote(actorId, matterId, proof.derivedNoteId);
  assert.ok(note);
  assert.equal(note.latestVersion, 2);
  assert.deepEqual(
    note.versions.map((v) => v.contentSha256),
    proof.noteVersionDigests,
  );
  for (const version of note.versions) {
    verifyDigest(version);
    assert.deepEqual(version.sources, proof.sources);
    assert.ok(version.origin);
    assert.equal(version.origin.runId, proof.completedRunId);
    assert.equal(version.origin.resultId, proof.resultId);
    assert.equal(version.origin.resultContentSha256, proof.resultSha256);
    assert.equal(version.origin.answer, result.answer);
    assert.deepEqual(version.origin.spans, result.spans);
    assert.notEqual(version.body, version.origin.answer);
  }
  const manual = await store.getNote(actorId, matterId, proof.manualNoteId);
  assert.ok(manual);
  assert.equal(manual.latestVersion, 1);
  for (const version of manual.versions) verifyDigest(version);
  assert.equal(manual.versions[0]?.contentSha256, proof.manualNoteSha256);
  assert.equal(manual.versions[0]?.origin, null);
  assert.deepEqual(manual.versions[0]?.sources, []);
  for (const [id, status, phase] of [
    [proof.queuedRunId, 'queued', 'not-dispatched'],
    [proof.cancelledRunId, 'cancelled', 'not-dispatched'],
    [proof.unknownRunId, 'failed', 'unknown'],
  ] as const) {
    const state = await store.get(actorId, matterId, id);
    assert.ok(state);
    assert.equal(state.status, status);
    assert.equal(state.phase, phase);
    if (id === proof.unknownRunId) assert.equal(state.errorCode, 'DISPATCH_OUTCOME_UNKNOWN');
  }
  for (const span of result.spans) {
    const exact = await store.source(
      actorId,
      matterId,
      proof.derivedNoteId,
      span.documentVersionId,
      true,
    );
    assert.ok(exact);
    assert.equal(exact.extraction.id, span.extractionVersionId);
    assert.deepEqual(exact.sources, proof.sources);
    const bytes = Buffer.from(exact.extraction.normalizedText, 'utf8');
    assert.equal(bytes.subarray(span.startByte, span.endByte).toString('utf8'), span.quote);
  }
}
