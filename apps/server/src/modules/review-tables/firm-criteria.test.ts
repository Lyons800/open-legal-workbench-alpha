import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  createFirmCriteriaVersion,
  firmCriteriaVersionDigest,
  validateFirmCriteriaDetail,
  validateFirmCriteriaVersion,
} from './index.js';
import type { FirmCriteriaDetail, PublishFirmCriteriaInput } from '@open-legal-workbench/contracts';
const id = '10000000-0000-4000-8000-000000000001';
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const authored: PublishFirmCriteriaInput = {
  itemId: id,
  operationId: id,
  title: ' Owned questions ',
  instructions: 'Éire 😀\r\nExact instructions',
  provenance: 'Original synthetic material',
  permissionStatement: 'Original synthetic reuse permission statement',
  authorshipAttested: true,
  criteria: [{ id, question: ' Notice? ', answerType: 'boolean' }],
};
const context = {
  itemId: id,
  firmId: id,
  version: 1,
  principalId: id,
  createdAt: '2026-11-01T12:00:00.000Z',
  sha256: digest,
};
const version = createFirmCriteriaVersion(authored, context);
const event = {
  version: 1,
  sha256: version.sha256,
  status: 'published' as const,
  revision: 1,
  note: '',
  createdBy: id,
  createdAt: context.createdAt,
};
const detail: FirmCriteriaDetail = {
  item: {
    schemaVersion: 1,
    id,
    firmId: id,
    revision: 1,
    createdBy: id,
    createdAt: context.createdAt,
  },
  versions: [version],
  publications: [event],
  history: [event],
  canPublish: true,
};
test('firm content identity normalizes authored labels and binds exact source-free permission content', () => {
  assert.equal(version.title, 'Owned questions');
  assert.equal(version.criteria[0]!.question, 'Notice?');
  assert.equal(version.instructions, authored.instructions);
  assert.deepEqual(version.sourceDocuments, []);
  assert.equal(validateFirmCriteriaVersion(version, digest), version);
  assert.notEqual(
    firmCriteriaVersionDigest({ ...version, permissionStatement: 'Different permission' }, digest),
    version.sha256,
  );
  assert.notEqual(
    firmCriteriaVersionDigest({ ...version, instructions: 'Éire 😀\nExact instructions' }, digest),
    version.sha256,
  );
  assert.equal(
    firmCriteriaVersionDigest(
      {
        ...version,
        createdBy: '20000000-0000-4000-8000-000000000002',
        createdAt: '2026-11-02T12:00:00.000Z',
      },
      digest,
    ),
    version.sha256,
  );
});
test('source claims, omitted permission attestation and forged digests fail before publication', () => {
  assert.throws(() =>
    createFirmCriteriaVersion(
      { ...authored, authorshipAttested: false } as unknown as PublishFirmCriteriaInput,
      context,
    ),
  );
  assert.throws(() =>
    createFirmCriteriaVersion(
      { ...authored, sourceDocumentIds: [id] } as unknown as PublishFirmCriteriaInput,
      context,
    ),
  );
  assert.throws(() =>
    validateFirmCriteriaVersion(
      { ...version, sourceDocuments: [id] } as unknown as typeof version,
      digest,
    ),
  );
  assert.throws(() => validateFirmCriteriaVersion({ ...version, sha256: 'a'.repeat(64) }, digest));
});
test('publication history has sequential immutable births, one withdrawal and exact latest state', () => {
  validateFirmCriteriaDetail(detail, digest);
  const withdrawn = {
    ...event,
    status: 'withdrawn' as const,
    revision: 2,
    note: 'Owned withdrawal reason',
    createdAt: '2026-11-01T13:00:00.000Z',
  };
  const next = {
    ...detail,
    item: { ...detail.item, revision: 2 },
    publications: [withdrawn],
    history: [event, withdrawn],
  };
  validateFirmCriteriaDetail(next, digest);
  for (const invalid of [
    { ...next, publications: [event] },
    { ...next, history: [withdrawn, event] },
    { ...next, history: [event, { ...withdrawn, note: '' }] },
    { ...detail, item: { ...detail.item, revision: 2 } },
    {
      ...next,
      item: { ...next.item, revision: 3 },
      history: [event, withdrawn, { ...withdrawn, revision: 3 }],
    },
  ])
    assert.throws(() => validateFirmCriteriaDetail(invalid, digest));
});
