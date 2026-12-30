import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  ReviewTableDetail,
  ReviewCriteriaDetail,
  ReviewTableMutation,
  SourceSpan,
  DocumentDetail,
} from '@open-legal-workbench/contracts';
import {
  answerLabel,
  exactSpans,
  validateCriteria,
  validateMutation,
  validateTable,
  validateSource,
  equalJson,
} from './tables/model.ts';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(64),
  otherSha = 'b'.repeat(64),
  at = '2026-10-31T12:00:00.000Z';
function criteria(): ReviewCriteriaDetail {
  const set = {
    schemaVersion: 1 as const,
    id: id(2),
    matterId: id(1),
    title: 'Questions',
    sourceDocuments: [],
    latestVersion: 1,
    createdBy: id(8),
    createdAt: at,
  };
  return {
    set,
    versions: [
      {
        schemaVersion: 1,
        setId: set.id,
        matterId: set.matterId,
        version: 1,
        title: set.title,
        instructions: '',
        provenance: 'Authored for synthetic review',
        criteria: [{ id: id(3), question: 'Consent required?', answerType: 'boolean' }],
        sourceDocuments: [],
        sha256: sha,
        createdBy: id(8),
        createdAt: at,
      },
    ],
  };
}
function table(): ReviewTableDetail {
  return {
    table: {
      schemaVersion: 1,
      id: id(4),
      matterId: id(1),
      title: 'Review',
      inputDocuments: [
        {
          documentVersionId: id(5),
          documentContentSha256: sha,
          extractionVersionId: id(6),
          extractionTextSha256: sha,
        },
      ],
      criteriaSetId: id(2),
      criteriaVersion: 1,
      criteriaSha256: sha,
      inputSetSha256: sha,
      revision: 0,
      createdBy: id(8),
      createdAt: at,
    },
    criteriaVersion: criteria().versions[0]!,
    cells: [
      {
        rowDocumentVersionId: id(5),
        criterionId: id(3),
        revision: 0,
        answerVersion: 0,
        answer: { state: 'unanswered' },
        decision: null,
        locked: false,
        updatedBy: null,
        updatedAt: null,
      },
    ],
  };
}
test('review table validation binds exact matter, selected criteria and every cell coordinate', () => {
  const good = table();
  validateTable(good, id(1), id(4));
  assert.throws(() => validateTable(good, id(9), id(4)));
  assert.throws(() =>
    validateTable(
      { ...good, criteriaVersion: { ...good.criteriaVersion, sha256: otherSha } },
      id(1),
    ),
  );
  assert.throws(() =>
    validateTable({ ...good, cells: [{ ...good.cells[0]!, rowDocumentVersionId: id(7) }] }, id(1)),
  );
  assert.throws(() => validateTable({ ...good, cells: [good.cells[0]!, good.cells[0]!] }, id(1)));
  assert.throws(() =>
    validateTable(
      { ...good, table: { ...good.table, inputSetSha256: otherSha } },
      id(1),
      id(4),
      good.table,
    ),
  );
});
test('criteria history stays contiguous with fixed complete source dependencies', () => {
  const good = criteria();
  validateCriteria(good, id(1), id(2));
  assert.throws(() =>
    validateCriteria({ ...good, versions: [{ ...good.versions[0]!, version: 2 }] }, id(1)),
  );
  assert.throws(() =>
    validateCriteria(
      {
        ...good,
        versions: [{ ...good.versions[0]!, sourceDocuments: table().table.inputDocuments }],
      },
      id(1),
    ),
  );
});
test('cell mutation acknowledgement binds operation, exact coordinates and original applied revision', () => {
  const detail = table();
  detail.cells[0] = {
    ...detail.cells[0]!,
    revision: 1,
    locked: true,
    updatedAt: at,
    updatedBy: id(8),
  };
  detail.table.revision = 1;
  const command = {
    kind: 'cell' as const,
    tableId: id(4),
    inputSetSha256: sha,
    rowId: id(5),
    criterionId: id(3),
    input: { kind: 'lock' as const, operationId: id(10), expectedRevision: 0, locked: true },
  };
  const result: ReviewTableMutation = {
    table: detail,
    receipt: {
      kind: 'cell',
      operationId: id(10),
      resourceId: id(4),
      rowDocumentVersionId: id(5),
      criterionId: id(3),
      appliedRevision: 1,
    },
    replay: false,
  };
  validateMutation(result, command, id(1));
  assert.throws(() =>
    validateMutation(
      { ...result, receipt: { ...result.receipt, operationId: id(11) } },
      command,
      id(1),
    ),
  );
  assert.throws(() =>
    validateMutation(
      {
        ...result,
        receipt: {
          ...result.receipt,
          kind: 'cell',
          rowDocumentVersionId: id(5),
          criterionId: id(12),
        },
      },
      command,
      id(1),
    ),
  );
  assert.throws(() =>
    validateMutation(
      {
        ...result,
        receipt: {
          kind: 'cell',
          operationId: id(10),
          resourceId: id(4),
          rowDocumentVersionId: id(5),
          criterionId: id(3),
          appliedRevision: 2,
        },
      },
      command,
      id(1),
    ),
  );
  validateMutation(
    {
      ...result,
      replay: true,
      table: {
        ...detail,
        table: { ...detail.table, revision: 3 },
        cells: [{ ...detail.cells[0], revision: 3 }],
      },
    },
    command,
    id(1),
  );
});
test('false, unanswered and observed absence have distinct labels; evidence never crosses an extraction', () => {
  assert.equal(
    answerLabel({
      state: 'answered',
      value: { type: 'boolean', boolean: false },
      spanIds: [id(7)],
      rationale: '',
    }),
    'No',
  );
  assert.equal(answerLabel({ state: 'unanswered' }), 'Unanswered');
  assert.equal(
    answerLabel({ state: 'not-found', rationale: 'Inspected full source.' }),
    'Not found',
  );
  const row = table().table.inputDocuments[0]!;
  const span: SourceSpan = {
    schemaVersion: 1,
    id: id(7),
    ...row,
    offsetUnit: 'utf8-byte',
    startByte: 0,
    endByte: 3,
    quote: 'Yes',
    quoteSha256: sha,
    createdAt: at,
  };
  assert.deepEqual(exactSpans([span, { ...span, id: id(9), extractionVersionId: id(10) }], row), [
    span,
  ]);
});

test('JSONB object key order does not change an authored value or source identity', () => {
  assert.equal(
    equalJson(
      {
        state: 'answered',
        value: { type: 'boolean', boolean: false },
        spanIds: [id(7)],
        rationale: 'Exact',
      },
      {
        rationale: 'Exact',
        spanIds: [id(7)],
        value: { boolean: false, type: 'boolean' },
        state: 'answered',
      },
    ),
    true,
  );
  assert.equal(equalJson(['one', 'two'], ['two', 'one']), false);
  const good = table();
  const criteriaWithReorderedKeys = {
    ...good.criteriaVersion,
    criteria: [{ question: 'Consent required?', answerType: 'boolean' as const, id: id(3) }],
  };
  validateTable({ ...good, criteriaVersion: criteriaWithReorderedKeys }, id(1));
});
test('source inspection rejects wrong-matter and inconsistent extraction lineage', () => {
  const row = table().table.inputDocuments[0]!;
  const document: DocumentDetail = {
    id: id(5),
    matterId: id(1),
    filename: 'source.txt',
    mediaType: 'text/plain',
    byteLength: 3,
    createdAt: at,
    status: 'ready',
    warnings: [],
    documentVersion: {
      schemaVersion: 1,
      id: id(5),
      matterId: id(1),
      contentSha256: sha,
      mediaType: 'text/plain',
      byteLength: 3,
      createdAt: at,
    },
    extractionVersion: {
      schemaVersion: 1,
      id: id(6),
      documentVersionId: id(5),
      documentContentSha256: sha,
      normalizedText: 'Yes',
      textSha256: sha,
      textEncoding: 'utf-8',
      extractorId: 'test',
      extractorVersion: '1',
      configurationSha256: sha,
      createdAt: at,
    },
  };
  validateSource(document, row, id(1));
  assert.throws(() => validateSource({ ...document, matterId: id(9) }, row, id(1)));
  assert.throws(() =>
    validateSource(
      { ...document, documentVersion: { ...document.documentVersion, matterId: id(9) } },
      row,
      id(1),
    ),
  );
  assert.throws(() =>
    validateSource(
      {
        ...document,
        extractionVersion: { ...document.extractionVersion, documentVersionId: id(9) },
      },
      row,
      id(1),
    ),
  );
  assert.throws(() =>
    validateSource(
      {
        ...document,
        extractionVersion: { ...document.extractionVersion, documentContentSha256: otherSha },
      },
      row,
      id(1),
    ),
  );
});

test('typed cells reject undeclared choices, duplicate questions and inconsistent revision totals', () => {
  const good = table();
  assert.throws(() =>
    validateTable(
      {
        ...good,
        criteriaVersion: {
          ...good.criteriaVersion,
          criteria: [good.criteriaVersion.criteria[0]!, good.criteriaVersion.criteria[0]!],
        },
      },
      id(1),
    ),
  );
  assert.throws(() => validateTable({ ...good, table: { ...good.table, revision: 1 } }, id(1)));
  const authored = {
    ...good,
    table: { ...good.table, revision: 1 },
    cells: [
      {
        ...good.cells[0]!,
        revision: 1,
        answerVersion: 1,
        updatedBy: id(8),
        updatedAt: at,
        answer: {
          state: 'answered' as const,
          value: { type: 'text' as const, text: 'Wrong value type' },
          spanIds: [id(7)],
          rationale: '',
        },
      },
    ],
  };
  assert.throws(() => validateTable(authored, id(1)));
  const choice = {
    ...authored,
    criteriaVersion: {
      ...good.criteriaVersion,
      criteria: [
        {
          id: id(3),
          question: 'Consent?',
          answerType: 'choice' as const,
          choices: ['Required', 'Not required'],
        },
      ],
    },
    cells: [
      {
        ...authored.cells[0]!,
        answer: {
          state: 'answered' as const,
          value: { type: 'choice' as const, choice: 'Invented option' },
          spanIds: [id(7)],
          rationale: '',
        },
      },
    ],
  };
  assert.throws(() => validateTable(choice, id(1)));
});
