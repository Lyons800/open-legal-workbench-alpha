import { OPENAI_PREVIEW, QWEN_PREVIEW } from '@open-legal-workbench/contracts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import {
  LocalQuestion,
  resolveClaims,
  type LocalInput,
  type LocalHistory,
} from './local-question.js';
import { LocalThreads } from './local-threads.js';

const actor = randomUUID(),
  matter = randomUUID();
const live = () => Promise.resolve(true);
const signal = new AbortController().signal;
const envelope = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1' } as const;
function fixture(filename: string, normalizedText: string) {
  const id = randomUUID(),
    contentSha256 = createHash('sha256').update(normalizedText).digest('hex');
  const createdAt = new Date().toISOString();
  const original = {
    kind: 'committed' as const,
    documentVersion: {
      schemaVersion: 1 as const,
      createdAt,
      byteLength: Buffer.byteLength(normalizedText),
      id,
      matterId: matter,
      contentSha256,
      mediaType: 'text/plain' as const,
    },
  };
  const extractionVersion = {
    schemaVersion: 1 as const,
    createdAt,
    textEncoding: 'utf-8' as const,
    extractorId: 'synthetic',
    extractorVersion: '1',
    configurationSha256: contentSha256,
    id: randomUUID(),
    documentVersionId: id,
    documentContentSha256: contentSha256,
    textSha256: contentSha256,
    normalizedText,
  };
  const summary = {
    schemaVersion: 2 as const,
    kind: 'committed' as const,
    filename,
    original,
    representation: {
      state: 'canonical-text' as const,
      warnings: [],
      textState: 'text-present' as const,
      extractionVersionId: extractionVersion.id,
      extractionTextSha256: contentSha256,
    },
  };
  const document = {
    ...summary,
    representation: {
      state: summary.representation.state,
      textState: summary.representation.textState,
      warnings: [],
      extractionVersion,
    },
  };
  return { id, summary, document };
}
const base = fixture('Agreement.txt', 'Éire 😀. The buyer must give 30 days of notice.');
const additional = fixture(
  'Amendment.txt',
  'Clause 4 is replaced. Termination now requires 14 days in writing.',
);
const crowded = fixture(
  'Appendix.txt',
  Array.from(
    { length: 40 },
    (_, i) => 'Example ' + i + ' lists periods when advance notice is required.',
  ).join('\n'),
);
function setup(
  files: ReturnType<typeof fixture>[],
  question: string,
  processor: LocalInput['processor'] = QWEN_PREVIEW,
) {
  const sent: string[][] = [];
  const id = randomUUID();
  const input: LocalInput = {
    ...envelope,
    processor: 'local-qwen-synthetic-v1',
    question,
    documents: files.map((f) => f.id),
    turnId: id,
    threadId: id,
    parentId: null,
  };
  const service = new LocalQuestion(
    {
      questionScope: () =>
        Promise.resolve({
          ...envelope,
          matterId: matter,
          nextCursor: null,
          documents: files.map((f) => f.summary),
        }),
      detail: (_actor, _matter, ref) =>
        Promise.resolve({
          ...envelope,
          document: files.find((f) => f.id === ref.id)!.document,
        }),
    },
    (_q, passages) => {
      sent.push(passages);
      return Promise.resolve([{ source: 1 }]);
    },
    processor,
  );
  return { service, input, sent, ask: () => service.prepare(actor, matter, input, live, signal) };
}
test('a repetitive appendix cannot displace the base or the amendment from notice retrieval', async () => {
  const { ask, sent } = setup(
    [base, crowded, additional],
    'What notice periods apply, and does any amendment change them?',
  );
  const { answer, coverage } = await ask();
  assert.equal(answer.supplied, 32);
  assert.equal(coverage.filter((f) => f.status === 'included').length, 3);
  assert.ok(sent[0]!.slice(0, 3).some((s) => s.includes('30 days')));
  assert.ok(sent[0]!.some((s) => s.includes('14 days')));
  assert.ok(sent[0]!.some((s) => s.includes('Clause 4 is replaced')));
});
test('only verbatim source statements can be published, including the correct UTF-8 start', async () => {
  const { answer } = await setup([base], 'notice').ask();
  const citation = answer.claims[0]!.citation;
  assert.equal(citation.startByte, Buffer.byteLength('Éire 😀. '));
  assert.equal(citation.quote, 'The buyer must give 30 days of notice.');
  for (const text of [
    'The seller must give 30 days of notice.',
    'The buyer need not give 30 days of notice.',
    'The buyer must give 75 days of notice.',
    'The buyer must give 30 days',
  ]) {
    assert.throws(() => resolveClaims([{ source: 1, text }], [citation]), /verify its citations/);
  }
  assert.throws(() => resolveClaims([{ source: 2 }], [citation]), /verify its citations/);
  assert.deepEqual(resolveClaims([{ source: 1 }, { source: 1 }], [citation]), answer.claims);
});
test('no match and overlong clauses abstain without sending an arbitrary fragment', async () => {
  for (const [doc, status] of [
    [base, 'no-match'],
    [
      fixture(
        'Conditions.txt',
        'Subletting is allowed ' + 'on these terms '.repeat(350) + 'unless the owner refuses.',
      ),
      'limit',
    ],
  ] as const) {
    const { ask, sent } = setup([doc], 'Is subletting prohibited?');
    const result = await ask();
    assert.equal(result.coverage[0]?.status, status);
    assert.deepEqual(result.answer.claims, []);
    assert.equal(sent.length, 0);
  }
});
test('prior question cannot be disclosed after parent evidence becomes unavailable during preparation', async () => {
  const { service, input, sent } = setup([base], 'Who gives notice?');
  const journal: LocalHistory = { ...envelope, matterId: matter, threads: [], current: null };
  const saved = new LocalThreads(
    {
      history: () => Promise.resolve(journal),
      append: (_actor, _matter, command, turn) => {
        journal.current = { id: command.threadId, turns: [turn] };
        return Promise.resolve(journal);
      },
    },
    service,
  );
  await saved.ask(actor, matter, input, live, signal);
  let checks = 0;
  const changed = new LocalThreads(
    {
      history: (_actor, _matter, _thread, expected) => {
        checks++;
        if (expected) return Promise.resolve({ ...journal, current: null });
        return Promise.resolve(journal);
      },
      append: () => assert.fail('stale thread was written'),
    },
    service,
  );
  await assert.rejects(
    changed.ask(
      actor,
      matter,
      { ...input, parentId: input.turnId, turnId: randomUUID(), question: 'And that?' },
      live,
      signal,
    ),
    /conversation/,
  );
  assert.equal(checks, 2);
  assert.equal(sent.length, 1);
});

test('stale preview clients and cross-provider follow-ups cannot disclose questions', async () => {
  const local = setup([base], 'Who gives notice?');
  const cloud = setup([base], 'How long?', OPENAI_PREVIEW);
  const journal: LocalHistory = { ...envelope, matterId: matter, threads: [], current: null };
  function threads(service: LocalQuestion) {
    return new LocalThreads(
      {
        history: () => Promise.resolve(journal),
        append: (_actor, _matter, input, turn) => {
          journal.current = { id: input.threadId, turns: [turn] };
          return Promise.resolve(journal);
        },
      },
      service,
    );
  }
  await assert.rejects(cloud.ask(), /provider changed/);
  const approved: LocalInput = { ...local.input, processor: OPENAI_PREVIEW, sendToOpenAI: true };
  await assert.rejects(
    threads(local.service).ask(actor, matter, approved, live, signal),
    /provider changed/,
  );
  await threads(local.service).ask(actor, matter, local.input, live, signal);
  delete journal.current!.turns[0]!.processor; // Legacy local turn.
  const worker = threads(cloud.service);
  await assert.rejects(worker.ask(actor, matter, approved, live, signal), /conversation/);
  await assert.rejects(
    worker.ask(
      actor,
      matter,
      {
        ...approved,
        turnId: randomUUID(),
        parentId: approved.turnId,
        question: 'And that?',
      },
      live,
      signal,
    ),
    /conversation/,
  );
  assert.equal(cloud.sent.length, 0);
  journal.current = null;
  const saved = await worker.ask(actor, matter, approved, live, signal);
  assert.equal(saved.current?.turns[0]?.processor, OPENAI_PREVIEW);
  await worker.ask(actor, matter, approved, live, signal);
  assert.equal(cloud.sent.length, 1);
});

test('only local retrieval supplies bounded body context for a matching email subject', async () => {
  const subject = 'Subject: Visible damage';
  const delivery = 'We received the units yesterday.';
  const damage = 'Two units had cracked door seals.';
  const prefix = 'From: Dépôt\n';
  const excerpt = subject + '\n\n' + delivery + ' ' + damage;
  const email = fixture('Receipt.txt', prefix + excerpt + '\nUnrelated billing details.');
  const question = 'What damage did the buyer report?';
  const passage = (quote: string) => JSON.stringify({ file: 'Receipt.txt', page: null, quote });
  const local = setup([email], question);
  const { answer } = await local.ask();
  assert.deepEqual(local.sent[0], [passage(excerpt)]);
  const citation = answer.claims[0]!.citation;
  assert.equal(citation.quote, excerpt);
  assert.equal(citation.startByte, Buffer.byteLength(prefix));
  assert.equal(citation.endByte, Buffer.byteLength(prefix + excerpt));

  const cloud = setup([email], question, OPENAI_PREVIEW);
  await cloud.service.prepare(
    actor,
    matter,
    { ...cloud.input, processor: OPENAI_PREVIEW, sendToOpenAI: true },
    live,
    signal,
  );
  assert.deepEqual(cloud.sent[0], [passage(subject)]);
  const unrelated = setup([email], 'Is parking included?');
  await unrelated.ask();
  assert.equal(unrelated.sent.length, 0);
});

test('subject context never clips an oversized body or extends a mid-line marker', async () => {
  for (const text of [
    'Subject: Damage\n' + 'x'.repeat(600),
    'Reference. Subject: Damage\nOther text.',
  ]) {
    const { ask } = setup([fixture('Email.txt', text)], 'What damage?');
    assert.equal((await ask()).answer.claims[0]?.text, 'Subject: Damage');
  }
});
