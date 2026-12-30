/** Synthetic note adoption only. Never imported by a shipped service or given provider credentials. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type {
  CreateMatterConversationNoteInput,
  MatterNoteDetailV3,
  ReviseMatterNoteInput,
} from '@open-legal-workbench/contracts';
import type { MatterConversationNotes } from '../application/matter-conversation-notes.js';
import type { MatterConversationProof } from './matter-conversation-recovery.js';

export interface MatterConversationNoteProof {
  readonly actorId: string;
  readonly matterId: string;
  readonly conversationId: string;
  readonly turnId: string;
  readonly create: CreateMatterConversationNoteInput;
  readonly revise: ReviseMatterNoteInput;
  readonly noteSha256: string;
  readonly originSha256: string;
  readonly sourceCount: number;
  readonly spanIds: readonly string[];
}

export async function exerciseMatterConversationNote(
  service: MatterConversationNotes,
  conversation: MatterConversationProof,
): Promise<MatterConversationNoteProof> {
  const { actorId, matterId, conversationId } = conversation;
  const turnId = conversation.turnCommands[1]!.turnId;
  const create: CreateMatterConversationNoteInput = {
    noteId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned synthetic conversation working note',
    body: 'Human-selected working prose; the saved original answer and its quotations remain separate.',
    expectedConversationRevision: conversation.turnCommands.length,
    expectedHeadTurnId: conversation.turnCommands.at(-1)!.turnId,
    resultId: conversation.resultIds[1]!,
    resultContentSha256: conversation.resultSha256s[1]!,
  };
  const saved = await service.create(actorId, matterId, conversationId, turnId, create);
  assert.equal(saved.replay, false);
  assert.equal(saved.receipt.appliedVersion, 1);
  const original = saved.note.versions[0]!;
  assert.equal(original.schemaVersion, 3);
  const revise: ReviseMatterNoteInput = {
    operationId: randomUUID(),
    expectedVersion: 1,
    title: 'Owned synthetic revised conversation working note',
    body: 'Human revision with Unicode 😀 and e\u0301; the original citations do not validate these edits.',
  };
  const revised = await service.revise(actorId, matterId, create.noteId, revise);
  assert.equal(revised.replay, false);
  assert.equal(revised.receipt.appliedVersion, 2);
  const digest = (value: unknown) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const proof: MatterConversationNoteProof = {
    actorId,
    matterId,
    conversationId,
    turnId,
    create,
    revise,
    noteSha256: digest(revised.note),
    originSha256: digest(original.origin),
    sourceCount: original.sources.length,
    spanIds: original.origin.spans.map((span) => span.id),
  };
  await verifyMatterConversationNote(service, proof);
  return proof;
}

export async function verifyMatterConversationNote(
  service: MatterConversationNotes,
  proof: MatterConversationNoteProof,
): Promise<void> {
  const { actorId, matterId, conversationId, turnId, create, revise } = proof;
  const digest = (value: unknown) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const detail: MatterNoteDetailV3 = await service.detail(actorId, matterId, create.noteId);
  assert.equal(detail.latestVersion, 2);
  assert.equal(digest(detail), proof.noteSha256);
  const first = detail.versions[0]!,
    latest = detail.versions[1]!;
  assert.equal(first.schemaVersion, 3);
  assert.equal(latest.schemaVersion, 3);
  assert.equal(digest(first.origin), proof.originSha256);
  assert.deepEqual(latest.origin, first.origin);
  assert.deepEqual(latest.sources, first.sources);
  assert.equal(first.origin.savedRevision, create.expectedConversationRevision);
  assert.equal(first.origin.savedHeadTurnId, create.expectedHeadTurnId);
  assert.equal(first.origin.turnId, turnId);
  assert.equal(first.origin.resultId, create.resultId);
  assert.equal(first.origin.resultContentSha256, create.resultContentSha256);
  assert.equal(first.sources.length, proof.sourceCount);
  assert.deepEqual(
    first.origin.spans.map((span) => span.id),
    proof.spanIds,
  );
  const replay = await service.create(actorId, matterId, conversationId, turnId, create);
  assert.equal(replay.replay, true);
  assert.equal(replay.receipt.appliedVersion, 1);
  assert.equal(replay.receipt.contentSha256, first.contentSha256);
  const revision = await service.revise(actorId, matterId, create.noteId, revise);
  assert.equal(revision.replay, true);
  assert.equal(revision.receipt.appliedVersion, 2);
  assert.equal(revision.receipt.contentSha256, latest.contentSha256);
  const summary = (await service.list(actorId, matterId)).notes.find(
    (note) => note.noteId === create.noteId,
  );
  assert.ok(summary);
  assert.equal(summary.schemaVersion, 3);
  assert.equal(summary.version, 2);
  assert.equal(summary.sourceCount, proof.sourceCount);
  assert.equal(Object.hasOwn(summary, 'body'), false);
  assert.equal(Object.hasOwn(summary, 'origin'), false);
  for (const span of first.origin.spans) {
    const source = await service.source(actorId, matterId, create.noteId, span.documentVersionId);
    assert.deepEqual(source.sources, first.sources);
    assert.equal(source.document.contentSha256, span.documentContentSha256);
    assert.equal(source.extraction.id, span.extractionVersionId);
    assert.equal(source.extraction.textSha256, span.extractionTextSha256);
    const bytes = Buffer.from(source.extraction.normalizedText, 'utf8').subarray(
      span.startByte,
      span.endByte,
    );
    assert.equal(
      new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
      span.quote,
    );
    assert.equal(createHash('sha256').update(bytes).digest('hex'), span.quoteSha256);
  }
  await assert.rejects(
    service.create(actorId, matterId, conversationId, turnId, {
      ...create,
      body: 'Changed replay intent must conflict.',
    }),
  );
  await assert.rejects(
    service.revise(actorId, matterId, create.noteId, {
      ...revise,
      operationId: randomUUID(),
      body: 'Stale revision must conflict.',
    }),
  );
}
