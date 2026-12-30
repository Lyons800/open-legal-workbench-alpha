import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import type {
  PublishedReviewTableMutation,
  ReviewTableInputList,
} from '@open-legal-workbench/contracts';
import { canonical } from './tables/model.ts';
import {
  selectedInputsAvailable,
  validatePublishedTable,
  validateTableInputs,
  type PublishedTableCommand,
} from './library/published-table-model.ts';

const id = (n: number) => `10000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const hash = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
const firm = id(1),
  actor = id(2),
  matter = id(3),
  createdAt = '2026-11-02T10:00:00.000Z';
function fixture() {
  const inputs = [7, 8].map((n) => ({
    documentVersionId: id(n),
    documentContentSha256: `${n}`.repeat(64),
    extractionVersionId: id(n + 10),
    extractionTextSha256: 'b'.repeat(64),
  }));
  const source = {
    schemaVersion: 1 as const,
    itemId: id(4),
    firmId: firm,
    version: 1,
    title: 'Notice periods',
    instructions: 'Inspect the notice terms.',
    provenance: 'Owned synthetic questions.',
    permissionStatement: 'Owned test reuse.',
    criteria: [{ id: id(9), question: 'Is notice required?', answerType: 'boolean' as const }],
    authorship: 'independently-authored-source-free' as const,
    sourceDocuments: [] as [],
    sha256: 'a'.repeat(64),
    createdBy: actor,
    createdAt,
  };
  source.sha256 = hash({
    schemaVersion: source.schemaVersion,
    itemId: source.itemId,
    firmId: source.firmId,
    version: source.version,
    title: source.title,
    instructions: source.instructions,
    provenance: source.provenance,
    permissionStatement: source.permissionStatement,
    criteria: source.criteria,
    authorship: source.authorship,
    sourceDocuments: source.sourceDocuments,
  });
  const command: PublishedTableCommand = {
    kind: 'published-table',
    matterId: matter,
    source,
    input: {
      operationId: id(20),
      adoptionOperationId: id(21),
      tableId: id(5),
      criteriaSetId: id(6),
      title: 'Notice review',
      itemId: source.itemId,
      itemVersion: 1,
      itemSha256: source.sha256,
      inputDocuments: inputs,
    },
  };
  const content = {
    schemaVersion: 1 as const,
    setId: id(6),
    matterId: matter,
    version: 1,
    title: source.title,
    instructions: source.instructions,
    provenance: source.provenance,
    criteria: source.criteria,
    sourceDocuments: [],
  };
  const local = { ...content, sha256: hash(content), createdBy: actor, createdAt };
  const manifest = {
    schemaVersion: 1 as const,
    matterId: matter,
    inputDocuments: inputs,
    criteriaSetId: id(6),
    criteriaVersion: 1,
    criteriaSha256: local.sha256,
  };
  const result: PublishedReviewTableMutation = {
    table: {
      table: {
        ...manifest,
        id: id(5),
        title: command.input.title,
        inputSetSha256: hash(manifest),
        revision: 0,
        createdBy: actor,
        createdAt,
      },
      criteriaVersion: local,
      cells: inputs.map((row) => ({
        rowDocumentVersionId: row.documentVersionId,
        criterionId: id(9),
        revision: 0,
        answerVersion: 0,
        answer: { state: 'unanswered' },
        decision: null,
        locked: false,
        updatedBy: null,
        updatedAt: null,
      })),
    },
    origin: {
      schemaVersion: 1,
      firmId: firm,
      matterId: matter,
      criteriaSetId: id(6),
      criteriaVersion: 1,
      criteriaSha256: local.sha256,
      itemId: source.itemId,
      itemVersion: 1,
      itemSha256: source.sha256,
      adoptedBy: actor,
      adoptedAt: createdAt,
    },
    criteriaReceipt: {
      kind: 'criteria',
      operationId: id(21),
      resourceId: id(6),
      appliedRevision: 1,
    },
    receipt: { kind: 'table', operationId: id(20), resourceId: id(5), appliedRevision: 0 },
    replay: false,
  };
  const list: ReviewTableInputList = {
    matterId: matter,
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
    items: inputs.map((input, index) => ({
      input,
      document: {
        id: input.documentVersionId,
        matterId: matter,
        filename: `Notice ${index + 1}.txt`,
        mediaType: 'text/plain',
        byteLength: 100,
        createdAt,
        status: 'ready',
        warnings: [],
      },
    })),
  };
  return { command, result, list };
}

test('a complete acknowledgement binds published content, both operations and exact input hashes', async () => {
  const { result, command } = fixture();
  await validatePublishedTable(result, command, firm, actor);
  const reversed = structuredClone(command);
  reversed.input.inputDocuments.reverse();
  await validatePublishedTable(result, reversed, firm, actor);
});

test('foreign identities or either substituted receipt refuse an otherwise schema-valid acknowledgement', async () => {
  const edits = [
    (r: PublishedReviewTableMutation) => {
      r.receipt.operationId = id(90);
    },
    (r: PublishedReviewTableMutation) => {
      r.criteriaReceipt.operationId = id(90);
    },
    (r: PublishedReviewTableMutation) => {
      r.origin.itemVersion = 2;
    },
    (r: PublishedReviewTableMutation) => {
      r.origin.adoptedBy = id(90);
    },
    (r: PublishedReviewTableMutation) => {
      r.table.table.id = id(90);
    },
    (r: PublishedReviewTableMutation) => {
      r.table.table.title = 'Different requested work';
    },
    (r: PublishedReviewTableMutation) => {
      r.table.table.createdAt = '2026-11-02T10:00:01.000Z';
    },
    (r: PublishedReviewTableMutation) => {
      r.origin.criteriaSha256 = 'f'.repeat(64);
    },
  ];
  for (const edit of edits) {
    const { result, command } = fixture();
    edit(result);
    await assert.rejects(validatePublishedTable(result, command, firm, actor));
  }
});

test('a different document, extraction or original/text digest cannot satisfy the frozen selection', async () => {
  for (const field of [
    'documentVersionId',
    'extractionVersionId',
    'documentContentSha256',
    'extractionTextSha256',
  ] as const) {
    const { result, command } = fixture();
    command.input.inputDocuments[0]![field] = field.endsWith('Id') ? id(90) : 'f'.repeat(64);
    await assert.rejects(validatePublishedTable(result, command, firm, actor));
  }
});

test('content and manifest digests are recomputed even when their cross-object labels agree', async () => {
  const { result, command } = fixture();
  result.table.criteriaVersion.sha256 = 'f'.repeat(64);
  result.table.table.criteriaSha256 = 'f'.repeat(64);
  result.origin.criteriaSha256 = 'f'.repeat(64);
  await assert.rejects(validatePublishedTable(result, command, firm, actor));
  const another = fixture();
  another.result.table.table.inputSetSha256 = 'f'.repeat(64);
  await assert.rejects(validatePublishedTable(another.result, another.command, firm, actor));
  const forged = fixture();
  forged.command.source.sha256 = 'f'.repeat(64);
  forged.command.input.itemSha256 = 'f'.repeat(64);
  forged.result.origin.itemSha256 = 'f'.repeat(64);
  await assert.rejects(validatePublishedTable(forged.result, forged.command, firm, actor));
});

test('changed adopted questions or provenance cannot impersonate the selected publication', async () => {
  for (const field of ['title', 'instructions', 'provenance'] as const) {
    const { result, command } = fixture();
    result.table.criteriaVersion[field] = 'Different authored content';
    await assert.rejects(validatePublishedTable(result, command, firm, actor));
  }
});

test('replay allows later human cells while preserving creation receipts and immutable bindings', async () => {
  const { result, command } = fixture();
  const cell = result.table.cells[0]!;
  cell.revision = 1;
  cell.answerVersion = 1;
  cell.answer = { state: 'not-found', rationale: 'Owned reviewer observation.' };
  cell.updatedBy = actor;
  cell.updatedAt = createdAt;
  result.table.table.revision = 1;
  await assert.rejects(validatePublishedTable(result, command, firm, actor));
  result.replay = true;
  await validatePublishedTable(result, command, firm, actor);
});

test('input metadata rejects wrong scope, foreign rows and duplicated document/extraction identities', () => {
  const { list } = fixture();
  validateTableInputs(list, matter);
  assert.throws(() => validateTableInputs(list, id(90)));
  for (const edit of [
    (r: ReviewTableInputList) => {
      r.items[0]!.document.matterId = id(90);
    },
    (r: ReviewTableInputList) => {
      r.items[0]!.input.documentVersionId = id(90);
    },
    (r: ReviewTableInputList) => {
      r.items[1]!.input.extractionVersionId = r.items[0]!.input.extractionVersionId;
    },
    (r: ReviewTableInputList) => {
      r.items.push(structuredClone(r.items[0]!));
    },
    (r: ReviewTableInputList) => {
      r.hasMore = true;
    },
  ]) {
    const value = structuredClone(list);
    edit(value);
    assert.throws(() => validateTableInputs(value, matter));
  }
});

test('fresh metadata preserves only an exact selection, without accepting a replacement extraction', () => {
  const { list, command } = fixture();
  assert.equal(selectedInputsAvailable(command.input.inputDocuments, list), true);
  const changed = structuredClone(list);
  changed.items[0]!.input.extractionVersionId = id(90);
  assert.equal(selectedInputsAvailable(command.input.inputDocuments, changed), false);
  assert.equal(
    selectedInputsAvailable(command.input.inputDocuments, { ...list, items: list.items.slice(1) }),
    false,
  );
});
