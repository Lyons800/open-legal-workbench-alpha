import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { CreatePublishedReviewTableInput } from '@open-legal-workbench/contracts';
import { normalizeCreatePublishedReviewTableInput, ReviewTableError } from './index.js';

const source = () => ({
  documentVersionId: randomUUID(),
  extractionVersionId: randomUUID(),
  documentContentSha256: 'a'.repeat(64),
  extractionTextSha256: 'b'.repeat(64),
});
const command = (): CreatePublishedReviewTableInput => ({
  operationId: randomUUID(),
  adoptionOperationId: randomUUID(),
  tableId: randomUUID(),
  criteriaSetId: randomUUID(),
  itemId: randomUUID(),
  itemVersion: 1,
  itemSha256: 'c'.repeat(64),
  title: ' Éire review 😀 ',
  inputDocuments: [source(), source()],
});
test('published review requests freeze canonical exact inputs without modifying the caller', () => {
  const raw = command();
  raw.operationId = raw.operationId.toUpperCase();
  raw.inputDocuments.reverse();
  const result = normalizeCreatePublishedReviewTableInput(raw);
  assert.equal(result.title, 'Éire review 😀');
  assert.equal(raw.title, ' Éire review 😀 ');
  assert.equal(result.operationId, raw.operationId.toLowerCase());
  assert.deepEqual(
    result.inputDocuments.map((entry) => entry.documentVersionId),
    raw.inputDocuments.map((entry) => entry.documentVersionId).sort(),
  );
  raw.inputDocuments[0]!.extractionTextSha256 = 'd'.repeat(64);
  assert.ok(result.inputDocuments.every((entry) => entry.extractionTextSha256 === 'b'.repeat(64)));
});
test('one source with competing extraction bindings and overlapping receipt identities are refused', () => {
  const raw = command();
  assert.throws(
    () =>
      normalizeCreatePublishedReviewTableInput({
        ...raw,
        adoptionOperationId: raw.operationId.toUpperCase(),
      }),
    ReviewTableError,
  );
  assert.throws(
    () =>
      normalizeCreatePublishedReviewTableInput({
        ...raw,
        inputDocuments: [
          raw.inputDocuments[0]!,
          {
            ...raw.inputDocuments[0]!,
            extractionVersionId: randomUUID(),
          },
        ],
      }),
    ReviewTableError,
  );
});
