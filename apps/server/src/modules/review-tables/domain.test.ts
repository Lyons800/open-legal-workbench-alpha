import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type {
  ChangeReviewTableCellInput,
  CreateReviewCriteriaInput,
  ReviewInputDocument,
  ReviewTableCell,
  ReviewTableCriterion,
} from '@open-legal-workbench/contracts';
import {
  canonicalReviewTableJson,
  changeReviewTableCell,
  createCriteriaSet,
  createReviewTable,
  createReviewTableCellEvent,
  emptyReviewTableCells,
  normalizeCreateReviewCriteriaInput,
  reviseCriteriaSet,
  ReviewTableError,
  validateReviewTableCell,
  validateReviewTableDetail,
} from './index.js';

const id = '10000000-0000-4000-8000-000000000001';
const second = '10000000-0000-4000-8000-000000000002';
const timestamp = '2026-10-31T12:00:00.000Z';
const later = '2026-10-31T12:01:00.000Z';
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const source: ReviewInputDocument = {
  documentVersionId: id,
  documentContentSha256: 'a'.repeat(64),
  extractionVersionId: second,
  extractionTextSha256: 'b'.repeat(64),
};
const criterion: ReviewTableCriterion = {
  id,
  question: 'Is notice required?',
  answerType: 'boolean',
};
const request: CreateReviewCriteriaInput = {
  setId: id,
  operationId: second,
  title: ' Synthetic criteria ',
  instructions: 'Exact e\u0301 👩🏽‍⚖️\r\n',
  provenance: 'Owned synthetic questions.',
  criteria: [criterion],
  sourceDocumentIds: [id],
};
const criteriaContext = {
  matterId: id,
  principalId: second,
  createdAt: timestamp,
  sourceDocuments: [source],
  sha256,
};
const criteria = createCriteriaSet(request, criteriaContext);
const tableRequest = {
  tableId: second,
  operationId: id,
  title: 'Synthetic table',
  criteriaSetId: id,
  criteriaVersion: 1,
  documentIds: [id],
};
const table = createReviewTable(tableRequest, {
  matterId: id,
  principalId: second,
  createdAt: timestamp,
  inputDocuments: [source],
  criteriaVersion: criteria.versions[0]!,
  sha256,
});
const empty = emptyReviewTableCells(table, criteria.versions[0]!)[0]!;
const context = { principalId: second, createdAt: later };
const answer: ChangeReviewTableCellInput = {
  operationId: id,
  expectedRevision: 0,
  kind: 'answer',
  answer: {
    state: 'answered',
    value: { type: 'boolean', boolean: false },
    spanIds: [id],
    rationale: '',
  },
};
const code = (expected: string) => (error: unknown) =>
  error instanceof ReviewTableError && error.code === expected;

test('criteria versions preserve fixed lineage, ordered questions and exact authored bodies', () => {
  assert.equal(criteria.set.title, 'Synthetic criteria');
  assert.equal(criteria.versions[0]!.instructions, request.instructions);
  const updated = reviseCriteriaSet(
    criteria,
    {
      operationId: second,
      expectedVersion: 1,
      title: 'Revised',
      instructions: '',
      provenance: 'Revised owned question.',
      criteria: [{ ...criterion, question: 'Different question?' }],
    },
    { principalId: id, createdAt: later, sha256 },
  );
  assert.equal(updated.set.latestVersion, 2);
  assert.deepEqual(updated.versions[0], criteria.versions[0]);
  assert.deepEqual(updated.versions[1]!.sourceDocuments, criteria.versions[0]!.sourceDocuments);
  assert.notEqual(updated.versions[1]!.sha256, criteria.versions[0]!.sha256);
  assert.equal(table.criteriaSha256, criteria.versions[0]!.sha256);
  assert.throws(
    () =>
      reviseCriteriaSet(
        updated,
        {
          operationId: second,
          expectedVersion: 1,
          title: 'Stale',
          instructions: '',
          provenance: 'Owned',
          criteria: [criterion],
        },
        { principalId: id, createdAt: later, sha256 },
      ),
    code('CRITERIA_VERSION_CONFLICT'),
  );
  assert.equal(canonicalReviewTableJson({ b: 1, a: ['É', 'e\u0301'] }), '{"a":["É","é"],"b":1}');
});

test('criteria reject duplicate logical IDs and trimmed duplicate choices', () => {
  assert.throws(
    () =>
      normalizeCreateReviewCriteriaInput({
        ...request,
        criteria: [criterion, { ...criterion, id: id.toUpperCase(), question: 'Other' }],
      }),
    code('INVALID_CRITERIA'),
  );
  assert.throws(
    () =>
      createCriteriaSet(
        {
          ...request,
          criteria: [{ id, question: 'Choose', answerType: 'choice', choices: ['A', ' A '] }],
        },
        criteriaContext,
      ),
    code('INVALID_CRITERIA'),
  );
  assert.throws(
    () => createCriteriaSet(request, { ...criteriaContext, sourceDocuments: [] }),
    code('INVALID_CRITERIA'),
  );
  assert.throws(
    () =>
      createReviewTable(tableRequest, {
        matterId: second,
        principalId: second,
        createdAt: timestamp,
        inputDocuments: [source],
        criteriaVersion: criteria.versions[0]!,
        sha256,
      }),
    code('INVALID_REVIEW_TABLE'),
  );
  assert.throws(
    () =>
      createReviewTable(tableRequest, {
        matterId: id,
        principalId: second,
        createdAt: timestamp,
        inputDocuments: [source],
        criteriaVersion: { ...criteria.versions[0]!, instructions: 'Forged' },
        sha256,
      }),
    code('INVALID_CRITERIA'),
  );
});

test('cells retain manual answer versions, exact decisions and explicit clear without fallback', () => {
  assert.equal(empty.revision, 0);
  const answered = changeReviewTableCell(empty, criterion, answer, context);
  assert.equal(answered.answerVersion, 1);
  assert.equal(answered.revision, 1);
  const decided = changeReviewTableCell(
    answered,
    criterion,
    {
      operationId: id,
      expectedRevision: 1,
      kind: 'decision',
      expectedAnswerVersion: 1,
      disposition: 'accepted',
      note: 'Synthetic human check.',
    },
    context,
  );
  assert.equal(decided.answerVersion, 1);
  assert.equal(decided.decision?.answerVersion, 1);
  const corrected = changeReviewTableCell(
    decided,
    criterion,
    {
      ...answer,
      expectedRevision: 2,
      answer: { state: 'interpretation', rationale: 'Needs further review.' },
    },
    context,
  );
  assert.equal(corrected.answerVersion, 2);
  assert.equal(corrected.decision, null);
  const cleared = changeReviewTableCell(
    corrected,
    criterion,
    { operationId: id, expectedRevision: 3, kind: 'clear' },
    context,
  );
  assert.deepEqual(cleared.answer, { state: 'unanswered' });
  assert.equal(cleared.answerVersion, 3);
  assert.equal(answered.answer.state, 'answered');
  assert.throws(
    () =>
      changeReviewTableCell(
        cleared,
        criterion,
        {
          operationId: id,
          expectedRevision: 4,
          kind: 'decision',
          expectedAnswerVersion: 3,
          disposition: 'accepted',
          note: '',
        },
        context,
      ),
    code('ANSWER_VERSION_CONFLICT'),
  );
  const event = createReviewTableCellEvent(table.id, id, 'clear', cleared, context);
  assert.deepEqual(event.cell, cleared);
  assert.notEqual(event.cell, cleared);
});

test('locks prevent answer, clear and decision until an explicit unlock; revisions are per cell', () => {
  const answered = changeReviewTableCell(empty, criterion, answer, context);
  const locked = changeReviewTableCell(
    answered,
    criterion,
    { operationId: id, expectedRevision: 1, kind: 'lock', locked: true },
    context,
  );
  assert.equal(locked.answerVersion, 1);
  for (const change of [
    { ...answer, expectedRevision: 2 },
    { operationId: id, expectedRevision: 2, kind: 'clear' as const },
    {
      operationId: id,
      expectedRevision: 2,
      kind: 'decision' as const,
      expectedAnswerVersion: 1,
      disposition: 'accepted' as const,
      note: '',
    },
  ])
    assert.throws(
      () => changeReviewTableCell(locked, criterion, change, context),
      code('CELL_LOCKED'),
    );
  const unlocked = changeReviewTableCell(
    locked,
    criterion,
    { operationId: id, expectedRevision: 2, kind: 'lock', locked: false },
    context,
  );
  assert.equal(unlocked.answerVersion, 1);
  assert.throws(
    () => changeReviewTableCell(unlocked, criterion, { ...answer, expectedRevision: 2 }, context),
    code('REVISION_CONFLICT'),
  );
  assert.equal(
    changeReviewTableCell({ ...empty, rowDocumentVersionId: second }, criterion, answer, context)
      .revision,
    1,
  );
});

test('cell typed values, frozen criterion coordinates, answer bindings and history capacities are enforced', () => {
  assert.throws(
    () =>
      changeReviewTableCell(
        empty,
        criterion,
        {
          ...answer,
          answer: {
            state: 'answered',
            value: { type: 'text', text: 'Wrong type' },
            spanIds: [id],
            rationale: '',
          },
        },
        context,
      ),
    code('INVALID_CELL_ANSWER'),
  );
  assert.throws(
    () =>
      changeReviewTableCell(
        empty,
        { id, question: 'Choose', answerType: 'choice', choices: ['A', 'B'] },
        {
          ...answer,
          answer: {
            state: 'answered',
            value: { type: 'choice', choice: 'C' },
            spanIds: [id],
            rationale: '',
          },
        },
        context,
      ),
    code('INVALID_CELL_ANSWER'),
  );
  assert.throws(
    () => changeReviewTableCell(empty, { ...criterion, id: second }, answer, context),
    code('INVALID_REVIEW_TABLE'),
  );
  const full: ReviewTableCell = {
    ...empty,
    revision: 100,
    answerVersion: 1,
    updatedBy: second,
    updatedAt: timestamp,
  };
  assert.throws(
    () =>
      changeReviewTableCell(
        full,
        criterion,
        { operationId: id, expectedRevision: 100, kind: 'lock', locked: true },
        context,
      ),
    code('CELL_HISTORY_LIMIT'),
  );
  assert.throws(
    () =>
      changeReviewTableCell(
        { ...full, revision: 1, answerVersion: 2 },
        criterion,
        { operationId: id, expectedRevision: 1, kind: 'clear' },
        context,
      ),
    code('INVALID_REVIEW_TABLE'),
  );
});

test('criteria version cap preserves the existing immutable sequence', () => {
  let current = criteria;
  for (let version = 2; version <= 30; version++)
    current = reviseCriteriaSet(
      current,
      {
        operationId: second,
        expectedVersion: version - 1,
        title: `Questions ${version}`,
        instructions: '',
        provenance: 'Owned synthetic iteration.',
        criteria: [criterion],
      },
      { principalId: second, createdAt: later, sha256 },
    );
  assert.equal(current.versions.length, 30);
  assert.deepEqual(current.versions[0], criteria.versions[0]);
  assert.throws(
    () =>
      reviseCriteriaSet(
        current,
        {
          operationId: second,
          expectedVersion: 30,
          title: 'Too many',
          instructions: '',
          provenance: 'Owned',
          criteria: [criterion],
        },
        { principalId: second, createdAt: later, sha256 },
      ),
    code('CRITERIA_HISTORY_LIMIT'),
  );
  assert.throws(
    () =>
      reviseCriteriaSet(
        { ...current, versions: current.versions.slice(1) },
        {
          operationId: second,
          expectedVersion: 30,
          title: 'Invalid history',
          instructions: '',
          provenance: 'Owned',
          criteria: [criterion],
        },
        { principalId: second, createdAt: later, sha256 },
      ),
    code('INVALID_CRITERIA'),
  );
});

test('persisted table guards bind complete matrix, exact source digest and aggregate revisions', () => {
  const detail = { table, criteriaVersion: criteria.versions[0]!, cells: [empty] };
  assert.equal(validateReviewTableDetail(detail, sha256), detail);
  assert.throws(
    () =>
      validateReviewTableDetail(
        { ...detail, table: { ...table, inputSetSha256: 'c'.repeat(64) } },
        sha256,
      ),
    code('INVALID_REVIEW_TABLE'),
  );
  assert.throws(
    () => validateReviewTableDetail({ ...detail, table: { ...table, revision: 1 } }, sha256),
    code('INVALID_REVIEW_TABLE'),
  );
  assert.throws(
    () =>
      validateReviewTableDetail(
        { ...detail, cells: [{ ...empty, rowDocumentVersionId: second }] },
        sha256,
      ),
    code('INVALID_REVIEW_TABLE'),
  );
  const answered = changeReviewTableCell(empty, criterion, answer, context);
  assert.equal(validateReviewTableCell(answered, criterion), answered);
  assert.throws(
    () => validateReviewTableCell({ ...answered, answerVersion: 0 }, criterion),
    code('INVALID_REVIEW_TABLE'),
  );
  assert.throws(
    () =>
      validateReviewTableCell(
        {
          ...answered,
          answer: {
            state: 'answered',
            value: { type: 'choice', choice: 'A' },
            spanIds: [id],
            rationale: '',
          },
        },
        criterion,
      ),
    code('INVALID_CELL_ANSWER'),
  );
  assert.throws(
    () => validateReviewTableCell({ ...empty, updatedBy: second }, criterion),
    code('INVALID_REVIEW_TABLE'),
  );
});
