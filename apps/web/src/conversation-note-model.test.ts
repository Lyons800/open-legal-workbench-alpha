import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  MatterConversationNoteVersion,
  MatterConversationResult,
  MatterNoteMutationV3,
  CreateMatterConversationNoteInput,
} from '@open-legal-workbench/contracts';
import { canonical } from './tables/model.ts';
import { textDigest, validateNote, validateNoteVersion } from './assistant/model.ts';
import { validateConversationNoteMutation } from './assistant/conversations/note-model.ts';
import type { ConversationTurnSnapshot } from './assistant/conversations/model.ts';
const id = (value: number) => `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const matterId = id(1),
  principalId = id(2),
  conversationId = id(3),
  stamp = '2026-11-04T12:00:00.000Z',
  hash = 'a'.repeat(64);
const source = (n: number) => ({
  documentVersionId: id(n),
  documentContentSha256: hash,
  extractionVersionId: id(n + 100),
  extractionTextSha256: hash,
});
async function seal(note: MatterConversationNoteVersion) {
  const { contentSha256: _, ...content } = note;
  void _;
  return { ...note, contentSha256: await textDigest(canonical(content)) };
}
async function fixture() {
  const sources = [source(10), source(11), source(12), source(13), source(14), source(15)],
    quote = '\uFEFFNotice in Éire 😀 is 30 days.',
    span = {
      schemaVersion: 1 as const,
      id: id(20),
      ...sources[0]!,
      offsetUnit: 'utf8-byte' as const,
      startByte: 0,
      endByte: new TextEncoder().encode(quote).length,
      quote,
      quoteSha256: await textDigest(quote),
      createdAt: stamp,
    };
  const result: MatterConversationResult = {
    schemaVersion: 1,
    id: id(21),
    runId: id(22),
    matterId,
    question: 'And what does that mean?',
    sources: [sources[0]!],
    manifestSha256: hash,
    contextSha256: hash,
    invocationId: id(23),
    responseSha256: hash,
    providerResponseId: 'synthetic',
    providerRequestId: null,
    usage: null,
    processor: {
      profileId: 'synthetic',
      configurationSha256: hash,
      requestedModel: 'synthetic',
      returnedModel: 'synthetic',
      adapterVersion: 'test/1',
    },
    outcome: 'answered',
    answer: 'Inspect the original notice clause.',
    explanation: 'Synthetic engineering check.',
    limitations: ['Not legal quality evidence.'],
    warnings: ['Owned source warning.'],
    spans: [span],
    createdAt: stamp,
    contentSha256: hash,
  };
  const turn = {
    turn: {
      id: id(24),
      conversationId,
      number: 2,
      runId: result.runId,
      planId: id(25),
      planSha256: hash,
      createdBy: principalId,
      createdAt: stamp,
    },
    result,
  } as ConversationTurnSnapshot;
  // Only run identity is read by the acknowledgement validator; the HTTP conversation model owns its full validation.
  turn.run = { id: result.runId } as ConversationTurnSnapshot['run'];
  const input: CreateMatterConversationNoteInput = {
    noteId: id(30),
    operationId: id(31),
    title: 'Reviewed notice',
    body: 'My human revision after inspecting the source.',
    expectedConversationRevision: 3,
    expectedHeadTurnId: id(32),
    resultId: result.id,
    resultContentSha256: result.contentSha256,
  };
  const version = await seal({
    schemaVersion: 3,
    noteId: input.noteId,
    matterId,
    version: 1,
    title: input.title,
    body: input.body,
    sources,
    createdBy: principalId,
    createdAt: stamp,
    contentSha256: hash,
    origin: {
      kind: 'conversation-answer',
      conversationId,
      savedRevision: input.expectedConversationRevision,
      savedHeadTurnId: input.expectedHeadTurnId,
      turnId: turn.turn.id,
      turnNumber: turn.turn.number,
      runId: result.runId,
      resultId: result.id,
      resultContentSha256: result.contentSha256,
      planSha256: hash,
      manifestSha256: hash,
      contextSha256: hash,
      question: result.question,
      answer: result.answer,
      explanation: result.explanation,
      limitations: result.limitations,
      warnings: result.warnings,
      processor: result.processor,
      spans: result.spans,
      contextSources: result.sources,
    },
  });
  const mutation: MatterNoteMutationV3 = {
    note: { id: input.noteId, matterId, latestVersion: 1, versions: [version] },
    receipt: {
      operationId: input.operationId,
      noteId: input.noteId,
      appliedVersion: 1,
      contentSha256: version.contentSha256,
    },
    replay: false,
  };
  return {
    command: { matterId, principalId, conversationId, turn, input, sources },
    version,
    mutation,
  };
}

test('a conversation note acknowledges edited prose, six inherited sources and the exact original Unicode citation', async () => {
  const { command, mutation } = await fixture();
  await validateConversationNoteMutation(mutation, command);
  const second = await seal({
    ...(mutation.note.versions[0] as MatterConversationNoteVersion),
    version: 2,
    title: 'Revised reviewed notice',
    body: 'Later human revision.',
    createdBy: id(99),
  });
  await validateNote(
    { ...mutation.note, latestVersion: 2, versions: [...mutation.note.versions, second] },
    matterId,
    command.input.noteId,
  );
});

test('a save acknowledgement cannot narrow an uncited source, change the target or claim a different binding', async () => {
  for (const field of [
    'source-union',
    'result',
    'head',
    'revision',
    'processor',
    'warning',
    'body',
  ] as const) {
    const { command, mutation, version } = await fixture();
    const changed = structuredClone(version);
    if (field === 'source-union') changed.sources.pop();
    if (field === 'result') changed.origin.resultId = id(90);
    if (field === 'head') changed.origin.savedHeadTurnId = id(91);
    if (field === 'revision') changed.origin.savedRevision = 2;
    if (field === 'processor') changed.origin.processor.returnedModel = 'substituted';
    if (field === 'warning') changed.origin.warnings = [];
    if (field === 'body') changed.body = 'Substituted prose.';
    const sealed = await seal(changed);
    mutation.note.versions = [sealed];
    mutation.receipt.contentSha256 = sealed.contentSha256;
    await assert.rejects(
      validateConversationNoteMutation(mutation, command),
      /could not be verified/u,
      field,
    );
  }
});

test('revisions cannot change frozen conversation provenance even after resealing a valid note digest', async () => {
  const { mutation, version } = await fixture();
  const revised = await seal({
    ...version,
    version: 2,
    origin: { ...version.origin, savedRevision: 4 },
  });
  await assert.rejects(
    validateNote(
      { ...mutation.note, latestVersion: 2, versions: [version, revised] },
      matterId,
      version.noteId,
    ),
  );
});

test('quotation metadata refuses UTF-16 offsets, swapped context tuples and invalid scalar text before lazy inspection', async () => {
  for (const field of ['offset', 'tuple', 'scalar', 'order'] as const) {
    const { version } = await fixture();
    const changed = structuredClone(version);
    if (field === 'offset')
      changed.origin.spans[0]!.endByte = changed.origin.spans[0]!.quote.length;
    if (field === 'tuple') changed.origin.contextSources[0]!.extractionTextSha256 = 'b'.repeat(64);
    if (field === 'scalar') {
      const span = changed.origin.spans[0]!;
      span.quote = '\ud800';
      span.endByte = 3;
      span.quoteSha256 = await textDigest(span.quote);
    }
    if (field === 'order') changed.sources.reverse();
    await assert.rejects(
      validateNoteVersion(await seal(changed), matterId),
      /could not be verified/u,
      field,
    );
  }
});
