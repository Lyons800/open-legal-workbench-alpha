import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContract } from './index.js';
import { parseContract as browserParse } from './browser.js';

const id = '40000000-0000-4000-8000-000000000001';
const input = {
  batchId: id,
  operationId: id,
  profileId: 'owned',
  configurationSha256: 'a'.repeat(64),
  cells: [{ rowDocumentVersionId: id, criterionId: id, expectedCellRevision: 0 }],
};
test('batch admission is bounded, explicit and closed in compiled and CSP-safe validators', () => {
  for (const parse of [parseContract, browserParse]) {
    parse('create-table-assistance-batch-input', input);
    for (const change of [
      { cells: [] },
      {
        cells: Array.from({ length: 9 }, (_, n) => ({
          ...input.cells[0],
          expectedCellRevision: n,
        })),
      },
      { cells: [input.cells[0], input.cells[0]] },
      { cells: [{ ...input.cells[0], expectedCellRevision: -1 }] },
      { cells: [{ ...input.cells[0], runId: id }] },
      { sourceText: 'Untrusted caller context' },
      { autoSave: true },
      { selectedAll: true },
      { configurationSha256: 'changed' },
      { profileId: '../destination' },
    ])
      assert.throws(() => parse('create-table-assistance-batch-input', { ...input, ...change }));
    parse('cancel-table-assistance-batch-input', { operationId: id });
    assert.throws(() =>
      parse('cancel-table-assistance-batch-input', { operationId: id, childIds: [id] }),
    );
  }
});
