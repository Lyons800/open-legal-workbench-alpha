import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  CreateMatterConversationNoteInput,
  MatterConversationNoteVersion,
  MatterNoteDetailV3,
  MatterNoteMutationV3,
} from '@open-legal-workbench/contracts';
import { MatterConversationNotes } from './matter-conversation-notes.js';
import type { MatterConversationNoteStore } from './matter-conversation-noteports.js';
import { ApplicationError } from './workbench.js';

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const actor = id(1),
  matter = id(2),
  conversation = id(3),
  turn = id(4),
  hash = 'a'.repeat(64),
  now = '2026-11-04T12:00:00.000Z';
const source = {
  documentVersionId: id(5),
  documentContentSha256: hash,
  extractionVersionId: id(6),
  extractionTextSha256: hash,
};
function fixture() {
  const note: MatterConversationNoteVersion = {
    schemaVersion: 3,
    noteId: id(7),
    matterId: matter,
    version: 1,
    title: 'Human note',
    body: 'Edited opinion',
    sources: [source],
    createdBy: actor,
    createdAt: now,
    contentSha256: hash,
    origin: {
      kind: 'conversation-answer',
      conversationId: conversation,
      savedRevision: 2,
      savedHeadTurnId: turn,
      turnId: turn,
      turnNumber: 2,
      runId: id(8),
      resultId: id(9),
      resultContentSha256: hash,
      planSha256: hash,
      manifestSha256: hash,
      contextSha256: hash,
      question: 'Owned question?',
      answer: 'Original answer',
      explanation: 'Owned explanation',
      limitations: ['Synthetic only'],
      warnings: [],
      processor: {
        profileId: 'owned',
        configurationSha256: hash,
        adapterVersion: 'owned',
        requestedModel: 'owned',
        returnedModel: 'owned',
      },
      contextSources: [source],
      spans: [
        {
          schemaVersion: 1,
          id: id(10),
          ...source,
          offsetUnit: 'utf8-byte',
          startByte: 0,
          endByte: 6,
          quote: 'notice',
          quoteSha256: hash,
          createdAt: now,
        },
      ],
    },
  };
  const input: CreateMatterConversationNoteInput = {
    noteId: note.noteId,
    operationId: id(11),
    title: note.title,
    body: note.body,
    expectedConversationRevision: 2,
    expectedHeadTurnId: turn,
    resultId: note.origin.resultId,
    resultContentSha256: hash,
  };
  const detail: MatterNoteDetailV3 = {
    id: note.noteId,
    matterId: matter,
    latestVersion: 1,
    versions: [note],
  };
  const mutation: MatterNoteMutationV3 = {
    note: detail,
    receipt: {
      noteId: note.noteId,
      operationId: input.operationId,
      appliedVersion: 1,
      contentSha256: note.contentSha256,
    },
    replay: false,
  };
  return { note, input, detail, mutation };
}
const store = (
  overrides: Partial<MatterConversationNoteStore> = {},
): MatterConversationNoteStore => ({
  create: () => Promise.resolve(null),
  list: () => Promise.resolve(null),
  detail: () => Promise.resolve(null),
  revise: () => Promise.resolve(null),
  source: () => Promise.resolve(null),
  ...overrides,
});
const isUnavailable = (error: unknown) => error instanceof ApplicationError && error.status === 404;

test('saving an answer validates the closed command before invoking the authorized store', async () => {
  const f = fixture();
  let calls = 0;
  const service = new MatterConversationNotes({
    store: store({
      create: (_actor, _matter, _conversation, _turn, input) => {
        calls++;
        assert.deepEqual(input, f.input);
        return Promise.resolve(f.mutation);
      },
    }),
  });
  await assert.rejects(
    service.create(actor, matter, conversation, turn, {
      ...f.input,
      sources: [source],
    } as CreateMatterConversationNoteInput),
  );
  assert.equal(calls, 0);
  assert.deepEqual(await service.create(actor, matter, conversation, turn, f.input), f.mutation);
  assert.equal(calls, 1);
});

test('an original save receipt replays after later note revisions without rebinding the selected answer', async () => {
  const f = fixture();
  const later = {
    ...f.note,
    version: 2,
    title: 'Later title',
    body: 'Later human prose',
    contentSha256: 'b'.repeat(64),
  };
  const value = {
    ...f.mutation,
    note: { ...f.detail, latestVersion: 2, versions: [f.note, later] },
    replay: true,
  };
  const service = new MatterConversationNotes({
    store: store({ create: () => Promise.resolve(value) }),
  });
  const replay = await service.create(actor, matter, conversation, turn, f.input);
  assert.equal(replay.receipt.appliedVersion, 1);
  assert.equal(replay.note.latestVersion, 2);
  assert.equal(replay.note.versions[0]!.body, f.input.body);
});

test('the application refuses a response for another answer, creator, note or revision/head', async () => {
  const f = fixture();
  for (const change of [
    { origin: { ...f.note.origin, conversationId: id(99) } },
    { origin: { ...f.note.origin, turnId: id(99) } },
    { origin: { ...f.note.origin, resultContentSha256: 'b'.repeat(64) } },
    { origin: { ...f.note.origin, savedRevision: 1 } },
    { origin: { ...f.note.origin, savedHeadTurnId: id(99) } },
    { createdBy: id(99) },
    { body: 'Other applied prose' },
  ]) {
    const value = { ...f.mutation, note: { ...f.detail, versions: [{ ...f.note, ...change }] } };
    const service = new MatterConversationNotes({
      store: store({ create: () => Promise.resolve(value) }),
    });
    await assert.rejects(service.create(actor, matter, conversation, turn, f.input), isUnavailable);
  }
});

test('history keeps exact immutable sources and provenance across attributed human revisions', async () => {
  const f = fixture();
  for (const change of [
    { origin: { ...f.note.origin, answer: 'Changed origin' } },
    { sources: [{ ...source, extractionVersionId: id(99) }] },
    { noteId: id(99) },
    { matterId: id(99) },
    { version: 3 },
  ]) {
    const detail = {
      ...f.detail,
      latestVersion: 2,
      versions: [f.note, { ...f.note, version: 2, ...change }],
    };
    const service = new MatterConversationNotes({
      store: store({ detail: () => Promise.resolve(detail) }),
    });
    await assert.rejects(service.detail(actor, matter, f.note.noteId), isUnavailable);
  }
});

test('compact note discovery rejects a foreign matter or repeated identity without loading detail', async () => {
  const f = fixture();
  const summary = {
    noteId: f.note.noteId,
    matterId: matter,
    version: 1,
    schemaVersion: 3 as const,
    title: f.note.title,
    sourceCount: 1,
    createdBy: actor,
    createdAt: now,
    contentSha256: hash,
  };
  for (const notes of [[{ ...summary, matterId: id(99) }], [summary, summary]]) {
    const service = new MatterConversationNotes({
      store: store({ list: () => Promise.resolve(notes) }),
    });
    await assert.rejects(service.list(actor, matter), isUnavailable);
  }
  const service = new MatterConversationNotes({
    store: store({ list: () => Promise.resolve([summary]) }),
  });
  assert.deepEqual(await service.list(actor, matter), { matterId: matter, notes: [summary] });
});

test('revising a note binds the original applied version even after another human revision', async () => {
  const f = fixture();
  const command = {
    operationId: id(12),
    expectedVersion: 1,
    title: 'Revised',
    body: 'Human revision',
  };
  const revised = {
    ...f.note,
    version: 2,
    title: command.title,
    body: command.body,
    contentSha256: 'b'.repeat(64),
  };
  const later = {
    ...revised,
    version: 3,
    title: 'Latest',
    body: 'Later human change',
    contentSha256: 'c'.repeat(64),
  };
  const value = {
    note: { ...f.detail, latestVersion: 3, versions: [f.note, revised, later] },
    receipt: {
      noteId: f.note.noteId,
      operationId: command.operationId,
      appliedVersion: 2,
      contentSha256: revised.contentSha256,
    },
    replay: true,
  };
  const service = new MatterConversationNotes({
    store: store({ revise: () => Promise.resolve(value) }),
  });
  const replay = await service.revise(actor, matter, f.note.noteId, command);
  assert.equal(replay.receipt.appliedVersion, 2);
  assert.equal(replay.note.latestVersion, 3);
  await assert.rejects(
    service.revise(actor, matter, f.note.noteId, { ...command, expectedVersion: 2 }),
    isUnavailable,
  );
});

test('lazy source disclosure still binds its owner, matter and exact canonical version', async () => {
  const f = fixture();
  const document = {
    schemaVersion: 1 as const,
    id: source.documentVersionId,
    matterId: matter,
    contentSha256: source.documentContentSha256,
    mediaType: 'text/plain',
    byteLength: 6,
    createdAt: now,
  };
  const extraction = {
    schemaVersion: 1 as const,
    id: source.extractionVersionId,
    documentVersionId: document.id,
    documentContentSha256: document.contentSha256,
    normalizedText: 'notice',
    textSha256: source.extractionTextSha256,
    textEncoding: 'utf-8' as const,
    extractorId: 'owned',
    extractorVersion: '1',
    configurationSha256: hash,
    createdAt: now,
  };
  const response = {
    matterId: matter,
    ownerId: f.note.noteId,
    sources: [source],
    document,
    extraction,
    warnings: [],
  };
  const service = new MatterConversationNotes({
    store: store({ source: () => Promise.resolve(response) }),
  });
  assert.deepEqual(await service.source(actor, matter, f.note.noteId, document.id), response);
  for (const change of [
    { ownerId: id(99) },
    { matterId: id(99) },
    { extraction: { ...extraction, id: id(99) } },
    { document: { ...document, contentSha256: 'b'.repeat(64) } },
    { sources: [{ ...source, extractionTextSha256: 'b'.repeat(64) }] },
  ]) {
    const other = new MatterConversationNotes({
      store: store({ source: () => Promise.resolve({ ...response, ...change }) }),
    });
    await assert.rejects(other.source(actor, matter, f.note.noteId, document.id), isUnavailable);
  }
});

test('null authority results remain unavailable for creation, discovery, reads, revisions and sources', async () => {
  const f = fixture();
  const service = new MatterConversationNotes({ store: store() });
  for (const response of [
    service.create(actor, matter, conversation, turn, f.input),
    service.list(actor, matter),
    service.detail(actor, matter, f.note.noteId),
    service.source(actor, matter, f.note.noteId, source.documentVersionId),
    service.revise(actor, matter, f.note.noteId, {
      operationId: id(12),
      expectedVersion: 1,
      title: 'Later',
      body: 'Later prose',
    }),
  ])
    await assert.rejects(response, isUnavailable);
});
