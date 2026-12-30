import assert from 'node:assert/strict';
import test from 'node:test';
import type { ReviewTableCell } from '@open-legal-workbench/contracts';
import { answerDraftChanged, cellDraft, sameCellDraftIdentity } from './tables/cell-draft.ts';
import type { CellDraftIdentity } from './tables/cell-draft.ts';
const identity: CellDraftIdentity = {
  identityKey: 'firm:principal',
  matterId: 'matter',
  tableId: 'table',
  inputSetSha256: 'manifest',
  rowDocumentVersionId: 'row',
  criterionId: 'question',
  revision: 3,
};
const saved: ReviewTableCell = {
  rowDocumentVersionId: 'row',
  criterionId: 'question',
  revision: 3,
  answerVersion: 1,
  answer: {
    state: 'answered',
    value: { type: 'text', text: '30 days' },
    rationale: 'Exact source inspection.',
    spanIds: ['span'],
  },
  decision: null,
  locked: false,
  updatedBy: 'principal',
  updatedAt: '2026-10-31T12:00:00Z',
};
test('answer drafts bind principal, matter, manifest, cell and original cell revision', () => {
  assert.equal(sameCellDraftIdentity(identity, { ...identity }), true);
  for (const key of [
    'identityKey',
    'matterId',
    'tableId',
    'inputSetSha256',
    'rowDocumentVersionId',
    'criterionId',
  ] as const)
    assert.equal(sameCellDraftIdentity(identity, { ...identity, [key]: 'different' }), false);
  assert.equal(sameCellDraftIdentity(identity, { ...identity, revision: 4 }), false);
  // Other cells can advance the aggregate table revision without changing this identity.
  const retained = {
    identity,
    draft: { ...cellDraft(saved), value: '60 days', note: 'Review after checking.' },
  };
  assert.equal(sameCellDraftIdentity(retained.identity, { ...identity }), true);
  assert.equal(retained.draft.value, '60 days');
  assert.equal(retained.draft.note, 'Review after checking.');
});
test('review decisions distinguish saved answer from any semantically changed answer draft', () => {
  const initial = cellDraft(saved);
  assert.equal(answerDraftChanged(initial, saved), false);
  assert.equal(answerDraftChanged({ ...initial, value: '60 days' }, saved), true);
  assert.equal(answerDraftChanged({ ...initial, rationale: 'Changed inspection.' }, saved), true);
  assert.equal(answerDraftChanged({ ...initial, spanIds: ['different-span'] }, saved), true);
  assert.equal(answerDraftChanged({ ...initial, basis: 'not-found' }, saved), true);
  assert.equal(
    answerDraftChanged({ ...initial, disposition: 'accepted', note: 'Reviewed.' }, saved),
    false,
  );
  const absence: ReviewTableCell = {
    ...saved,
    answer: { state: 'not-found', rationale: 'Read the whole source.' },
  };
  const absentDraft = cellDraft(absence);
  assert.equal(
    answerDraftChanged(
      { ...absentDraft, value: 'Hidden stale value', spanIds: ['hidden-span'] },
      absence,
    ),
    false,
  );
  assert.equal(
    answerDraftChanged({ ...absentDraft, rationale: 'Different scope.' }, absence),
    true,
  );
});
