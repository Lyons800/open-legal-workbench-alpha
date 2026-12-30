import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  LibraryCriteriaItem,
  LibraryCriteriaList,
  LibraryCriteriaResponse,
} from '@open-legal-workbench/contracts';
import { validateLibraryDetail, validateLibraryList } from './library/model.ts';

const id = '10000000-0000-4000-8000-000000000001';
const other = '20000000-0000-4000-8000-000000000002';
const createdAt = '2026-11-01T12:00:00.000Z';
const item: LibraryCriteriaItem = {
  matterId: id,
  matterTitle: 'Owned synthetic matter',
  criteriaSetId: id,
  title: 'Owned criteria',
  version: 1,
  sha256: 'a'.repeat(64),
  questionCount: 1,
  sourceCount: 0,
  updatedAt: createdAt,
};
const list: LibraryCriteriaList = {
  items: [item],
  scope: 'current-principal-authorized',
  limit: 100,
  hasMore: false,
  observedAt: createdAt,
};
const detail: LibraryCriteriaResponse = {
  matterId: id,
  matterTitle: item.matterTitle,
  criteria: {
    set: {
      schemaVersion: 1,
      id,
      matterId: id,
      title: item.title,
      sourceDocuments: [],
      latestVersion: 1,
      createdBy: id,
      createdAt,
    },
    versions: [
      {
        schemaVersion: 1,
        setId: id,
        matterId: id,
        version: 1,
        title: item.title,
        instructions: 'Owned synthetic text.',
        provenance: 'Independently authored synthetic instructions.',
        criteria: [{ id, question: 'Is notice required?', answerType: 'boolean' }],
        sourceDocuments: [],
        sha256: item.sha256,
        createdBy: id,
        createdAt,
      },
    ],
  },
};

test('Library lists reject repeated criteria identities and inconsistent matter labels', () => {
  validateLibraryList(list);
  assert.throws(() =>
    validateLibraryList({ ...list, items: [item, { ...item, matterId: other }] }),
  );
  assert.throws(() =>
    validateLibraryList({
      ...list,
      items: [item, { ...item, criteriaSetId: other, matterTitle: 'Different identity' }],
    }),
  );
});

test('Library inspection rejects foreign lineage, missing versions and mismatched list identities', () => {
  validateLibraryDetail(detail, id, 1, item);
  assert.throws(() => validateLibraryDetail(detail, other, 1));
  assert.throws(() => validateLibraryDetail(detail, id, 2));
  assert.throws(() => validateLibraryDetail({ ...detail, matterId: other }, id, 1));
  for (const changed of [
    { ...item, matterId: other },
    { ...item, sha256: 'b'.repeat(64) },
    { ...item, questionCount: 2 },
    { ...item, sourceCount: 1 },
    { ...item, title: 'Changed' },
    { ...item, updatedAt: '2026-11-01T13:00:00.000Z' },
  ])
    assert.throws(() => validateLibraryDetail(detail, id, 1, changed));
});

test('a newer criteria version does not silently replace an exact historical Library selection', () => {
  const newer = structuredClone(detail);
  newer.criteria.set.latestVersion = 2;
  newer.criteria.set.title = 'Revised questions';
  newer.criteria.versions.push({
    ...newer.criteria.versions[0]!,
    version: 2,
    title: newer.criteria.set.title,
    sha256: 'b'.repeat(64),
    instructions: 'New instructions.',
  });
  validateLibraryDetail(newer, id, 1, item);
  validateLibraryDetail(newer, id, 1, {
    ...item,
    version: 2,
    title: 'Revised questions',
    sha256: 'b'.repeat(64),
  });
  assert.throws(() =>
    validateLibraryDetail(newer, id, 1, {
      ...item,
      version: 2,
      title: 'Revised questions',
      sha256: 'c'.repeat(64),
    }),
  );
  assert.equal(
    newer.criteria.versions.find((version) => version.version === 1)?.instructions,
    detail.criteria.versions[0]!.instructions,
  );
  const changedLineage = structuredClone(newer);
  changedLineage.criteria.versions[1]!.sourceDocuments = [
    {
      documentVersionId: other,
      documentContentSha256: 'a'.repeat(64),
      extractionVersionId: id,
      extractionTextSha256: 'b'.repeat(64),
    },
  ];
  assert.throws(() => validateLibraryDetail(changedLineage, id, 1));
});
