import assert from 'node:assert/strict';
import test from 'node:test';
import { parseContract } from './index.js';
import { parseContract as browserParse } from './browser.js';

const id = (number: number) => `40000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const hash = 'a'.repeat(64),
  now = '2026-11-04T12:00:00.000Z';
const source = {
  documentVersionId: id(1),
  documentContentSha256: hash,
  extractionVersionId: id(2),
  extractionTextSha256: hash,
};
const span = {
  schemaVersion: 1 as const,
  id: id(3),
  ...source,
  offsetUnit: 'utf8-byte',
  startByte: 0,
  endByte: 4,
  quote: '😀',
  quoteSha256: hash,
  createdAt: now,
};
const origin = {
  kind: 'conversation-answer',
  conversationId: id(4),
  savedRevision: 2,
  savedHeadTurnId: id(5),
  turnId: id(5),
  turnNumber: 2,
  runId: id(6),
  resultId: id(7),
  resultContentSha256: hash,
  planSha256: hash,
  manifestSha256: hash,
  contextSha256: hash,
  question: 'Owned question?',
  answer: 'Owned answer 😀 e\u0301',
  explanation: 'Owned explanation',
  limitations: ['Synthetic proof only'],
  warnings: ['Owned source limitation'],
  processor: {
    profileId: 'owned',
    configurationSha256: hash,
    adapterVersion: 'owned',
    requestedModel: 'owned',
    returnedModel: 'owned',
  },
  contextSources: [source],
  spans: [span],
};
const note = {
  schemaVersion: 3,
  noteId: id(8),
  matterId: id(9),
  version: 1,
  title: 'Human opinion 😀',
  body: 'Edited prose 😀 e\u0301',
  sources: [source],
  origin,
  createdBy: id(10),
  createdAt: now,
  contentSha256: hash,
};
const command = {
  noteId: note.noteId,
  operationId: id(11),
  title: note.title,
  body: note.body,
  expectedConversationRevision: 2,
  expectedHeadTurnId: origin.savedHeadTurnId,
  resultId: origin.resultId,
  resultContentSha256: origin.resultContentSha256,
};

test('conversation note commands contain only edited prose and exact opaque target bindings', () => {
  for (const parse of [parseContract, browserParse]) {
    parse('create-matter-conversation-note-input', command);
    for (const change of [
      { sources: [source] },
      { origin },
      { spans: [span] },
      { history: [] },
      { expectedConversationRevision: 0 },
      { expectedConversationRevision: 9 },
      { expectedHeadTurnId: null },
      { resultContentSha256: 'unknown' },
      { title: ' ' },
      { body: 'x'.repeat(12001) },
      { body: '\ud800' },
      { body: '\udfff' },
      { body: 'NUL\u0000' },
    ])
      assert.throws(() =>
        parse('create-matter-conversation-note-input', { ...command, ...change }),
      );
  }
});

test('v3 readers preserve legacy versions while old readers refuse conversation origin', () => {
  for (const parse of [parseContract, browserParse]) {
    parse('matter-note-version-v3', note);
    const manual = { ...note, schemaVersion: 1, sources: [], origin: null };
    parse('matter-note-version', manual);
    parse('matter-note-version-v2', manual);
    parse('matter-note-version-v3', manual);
    const evidence = { ...note, schemaVersion: 2, origin: null, evidence: [span] };
    parse('matter-note-version-v2', evidence);
    parse('matter-note-version-v3', evidence);
    assert.throws(() => parse('matter-note-version', note));
    assert.throws(() => parse('matter-note-version-v2', note));
    assert.throws(() => parse('matter-conversation-note-version', { ...note, evidence: [span] }));
    assert.throws(() => parse('matter-conversation-note-origin', { ...origin, history: [] }));
  }
});

test('full disclosure union has explicit 500 bound separate from target context32 and citations16', () => {
  const sources = Array.from({ length: 500 }, (_, n) => ({
    ...source,
    documentVersionId: id(n + 100),
  }));
  for (const parse of [parseContract, browserParse]) {
    parse('matter-conversation-note-version', { ...note, sources });
    assert.throws(() =>
      parse('matter-conversation-note-version', { ...note, sources: [...sources, source] }),
    );
    assert.throws(() =>
      parse('matter-conversation-note-version', { ...note, sources: [source, source] }),
    );
    assert.throws(() =>
      parse('matter-conversation-note-version', {
        ...note,
        origin: { ...origin, contextSources: sources.slice(0, 33) },
      }),
    );
    assert.throws(() =>
      parse('matter-conversation-note-version', {
        ...note,
        origin: {
          ...origin,
          spans: Array.from({ length: 17 }, (_, n) => ({ ...span, id: id(n + 700) })),
        },
      }),
    );
  }
});

test('v3 note list projects compact identity and revision metadata without prose or disclosure unions', () => {
  const summary = {
    noteId: note.noteId,
    matterId: note.matterId,
    version: 1,
    schemaVersion: 3,
    title: note.title,
    sourceCount: 500,
    createdBy: note.createdBy,
    createdAt: now,
    contentSha256: hash,
  };
  for (const parse of [parseContract, browserParse]) {
    parse('matter-note-list-v3', { matterId: note.matterId, notes: [summary] });
    for (const extra of [
      { body: note.body },
      { sources: [source] },
      { origin },
      { sourceCount: 501 },
    ])
      assert.throws(() => parse('matter-note-summary-v3', { ...summary, ...extra }));
    assert.throws(() =>
      parse('matter-note-list-v3', {
        matterId: note.matterId,
        notes: Array.from({ length: 101 }, () => summary),
      }),
    );
  }
});
