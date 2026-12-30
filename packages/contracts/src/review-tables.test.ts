import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract, type ChangeReviewTableCellInput } from './index.js';
import { parseContract as browserParse } from './browser.js';

const id = '10000000-0000-4000-8000-000000000001';
const common = { operationId: id, expectedRevision: 0 };
const create = {
  setId: id,
  operationId: id,
  title: 'Synthetic criteria',
  instructions: 'Preserve e\u0301 and 👩🏽‍⚖️.\r\n',
  provenance: 'Owned synthetic instructions; no client documents.',
  criteria: [{ id, question: 'What date applies?', answerType: 'date' }],
  sourceDocumentIds: [],
};
const dateAnswer = (date: string) => ({
  ...common,
  kind: 'answer',
  answer: { state: 'answered', value: { type: 'date', date }, spanIds: [id], rationale: '' },
});

test('review tables retain distinct bounded answer states and closed command discriminants', () => {
  const valid: ChangeReviewTableCellInput[] = [
    { ...common, kind: 'clear' },
    { ...common, kind: 'lock', locked: true },
    { ...common, kind: 'decision', expectedAnswerVersion: 1, disposition: 'accepted', note: '' },
    {
      ...common,
      kind: 'answer',
      answer: { state: 'not-found', rationale: 'Read the entire row.' },
    },
    {
      ...common,
      kind: 'answer',
      answer: { state: 'interpretation', rationale: 'Unverified interpretation.' },
    },
    {
      ...common,
      kind: 'answer',
      answer: {
        state: 'answered',
        value: { type: 'boolean', boolean: false },
        spanIds: [id],
        rationale: '',
      },
    },
  ];
  for (const parse of [parseContract, browserParse]) {
    for (const input of valid)
      assert.deepEqual(parse('change-review-table-cell-input', input), input);
    for (const input of [
      { ...common, kind: 'answer', answer: { state: 'unanswered' } },
      { ...common, kind: 'answer', answer: { state: 'not-found', rationale: ' ' } },
      {
        ...common,
        kind: 'answer',
        answer: { state: 'interpretation', rationale: 'Read it', spanIds: [id] },
      },
      {
        ...common,
        kind: 'answer',
        answer: {
          state: 'answered',
          value: { type: 'text', text: ' ' },
          spanIds: [id],
          rationale: '',
        },
      },
      {
        ...common,
        kind: 'answer',
        answer: {
          state: 'answered',
          value: { type: 'boolean', boolean: 'false' },
          spanIds: [id],
          rationale: '',
        },
      },
      {
        ...common,
        kind: 'answer',
        answer: {
          state: 'answered',
          value: { type: 'boolean', boolean: true },
          spanIds: [],
          rationale: '',
        },
      },
      { ...valid[0], answer: { state: 'unanswered' } },
      { ...valid[1], expectedRevision: -1 },
      { ...valid[2], expectedAnswerVersion: 0 },
    ])
      assert.throws(() => parse('change-review-table-cell-input', input));
  }
});

test('review table dates, Unicode text, choice variants and capacities match under CSP', () => {
  for (const parse of [parseContract, browserParse]) {
    for (const date of ['2028-02-29', '2000-02-29', '2026-10-31'])
      parse('change-review-table-cell-input', dateAnswer(date));
    for (const date of ['2026-02-29', '1900-02-29', '2026-04-31', '2026-10-31T00:00:00Z'])
      assert.throws(() => parse('change-review-table-cell-input', dateAnswer(date)));
    assert.equal(parse('create-review-criteria-input', create).instructions, create.instructions);
    parse('create-review-criteria-input', {
      ...create,
      title: '😀'.repeat(200),
      instructions: '😀'.repeat(4_000),
    });
    for (const title of [' ', '\0', '\ud800', '\udc00', '😀'.repeat(201)])
      assert.throws(() => parse('create-review-criteria-input', { ...create, title }));
    for (const instructions of ['\0', '\ud800', '\udc00', '😀'.repeat(4_001)])
      assert.throws(() => parse('create-review-criteria-input', { ...create, instructions }));
    const criterion = { id, question: 'Which applies?', answerType: 'choice', choices: ['A', 'B'] };
    parse('review-table-criterion', criterion);
    for (const invalid of [
      { ...criterion, choices: ['A'] },
      { ...criterion, choices: ['A', 'A'] },
      { id, question: 'Which applies?', answerType: 'text', choices: ['A', 'B'] },
      { id, question: 'Which applies?', answerType: 'choice' },
    ])
      assert.throws(() => parse('review-table-criterion', invalid));
    for (const sourceDocumentIds of [Array(9).fill(id), [id, id]])
      assert.throws(() => parse('create-review-criteria-input', { ...create, sourceDocumentIds }));
  }
});

test('cell stored revisions and command counters cannot exceed the event capacity', () => {
  const cell = {
    rowDocumentVersionId: id,
    criterionId: id,
    revision: 0,
    answerVersion: 0,
    answer: { state: 'unanswered' },
    decision: null,
    locked: false,
    updatedBy: null,
    updatedAt: null,
  };
  for (const parse of [parseContract, browserParse]) {
    parse('review-table-cell', cell);
    assert.throws(() => parse('review-table-cell', { ...cell, revision: 101 }));
    assert.throws(() => parse('review-table-cell', { ...cell, answerVersion: 101 }));
    assert.throws(() =>
      parse('change-review-table-cell-input', { ...common, expectedRevision: 101, kind: 'clear' }),
    );
  }
});
