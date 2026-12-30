import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  FirmCriteriaDetail,
  FirmCriteriaMutation,
  FirmCriteriaAdoptionMutation,
} from '@open-legal-workbench/contracts';
import {
  validateFirmAdoption,
  validateFirmDetail,
  validateFirmList,
  validateFirmMutation,
  type FirmCommand,
} from './library/firm-model.ts';
import { validateMatterOrigin } from './library/model.ts';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const firm = id(1),
  actor = id(2),
  item = id(3),
  matter = id(4),
  set = id(5),
  operation = id(6);
const date = '2026-11-01T12:00:00.000Z';
const content = {
  title: 'Owned synthetic questions',
  instructions: 'Read exact inputs.',
  provenance: 'Original synthetic fixture.',
  permissionStatement: 'Owned fixture permitted for tests.',
  criteria: [
    { id: id(7), question: 'Record a synthetic observation?', answerType: 'boolean' as const },
  ],
};
function detail(): FirmCriteriaDetail {
  const version = {
    schemaVersion: 1 as const,
    itemId: item,
    firmId: firm,
    version: 1,
    ...content,
    authorship: 'independently-authored-source-free' as const,
    sourceDocuments: [],
    sha256: 'a'.repeat(64),
    createdBy: actor,
    createdAt: date,
  };
  const event = {
    version: 1,
    sha256: version.sha256,
    status: 'published' as const,
    revision: 1,
    note: '',
    createdBy: actor,
    createdAt: date,
  };
  return {
    item: {
      schemaVersion: 1,
      id: item,
      firmId: firm,
      revision: 1,
      createdBy: actor,
      createdAt: date,
    },
    versions: [version],
    publications: [event],
    history: [event],
    canPublish: true,
  };
}
const command: Extract<FirmCommand, { kind: 'publish' }> = {
  kind: 'publish',
  input: { itemId: item, operationId: operation, ...content, authorshipAttested: true },
};

test('firm detail validates exact versions and historical list snapshots across later withdrawal', () => {
  const data = detail();
  const listed = {
    itemId: item,
    title: content.title,
    version: 1,
    sha256: data.versions[0]!.sha256,
    status: 'published' as const,
    revision: 1,
    updatedAt: date,
  };
  data.item.revision = 2;
  data.history.push({
    ...data.history[0]!,
    status: 'withdrawn',
    revision: 2,
    note: 'Owned withdrawal test.',
    createdAt: '2026-11-01T13:00:00.000Z',
  });
  data.publications = [data.history[1]!];
  validateFirmDetail(data, firm, item, 1, listed);
  assert.throws(() => validateFirmDetail(data, id(9), item, 1));
  assert.throws(() => validateFirmDetail(data, firm, item, 2));
  assert.throws(() =>
    validateFirmDetail(data, firm, item, 1, { ...listed, sha256: 'b'.repeat(64) }),
  );
  const changed = structuredClone(data);
  changed.publications = [changed.history[0]!];
  assert.throws(() => validateFirmDetail(changed, firm, item, 1));
});
test('firm detail rejects invalid publication transitions and detached history revisions', () => {
  for (const change of [
    (data: FirmCriteriaDetail) => {
      data.history[0]!.status = 'withdrawn';
    },
    (data: FirmCriteriaDetail) => {
      data.history[0]!.revision = 2;
    },
    (data: FirmCriteriaDetail) => {
      data.versions[0]!.firmId = id(9);
    },
    (data: FirmCriteriaDetail) => {
      data.history[0]!.sha256 = 'b'.repeat(64);
    },
    (data: FirmCriteriaDetail) => {
      data.item.createdBy = id(9);
    },
  ]) {
    const data = structuredClone(detail());
    change(data);
    assert.throws(() => validateFirmDetail(data, firm, item, 1));
  }
});
test('firm mutation receipts cannot retarget an operation or change authored content', () => {
  const result: FirmCriteriaMutation = {
    firmCriteria: detail(),
    receipt: {
      operationId: operation,
      itemId: item,
      version: 1,
      sha256: 'a'.repeat(64),
      appliedRevision: 1,
    },
    replay: false,
  };
  validateFirmMutation(result, command, firm, actor);
  assert.throws(() =>
    validateFirmMutation(
      { ...result, receipt: { ...result.receipt, operationId: id(9) } },
      command,
      firm,
      actor,
    ),
  );
  const changed = structuredClone(result);
  changed.firmCriteria.versions[0]!.instructions = 'Unrequested change.';
  assert.throws(() => validateFirmMutation(changed, command, firm, actor));
  const list = {
    items: [
      {
        itemId: item,
        title: content.title,
        version: 1,
        sha256: 'a'.repeat(64),
        status: 'withdrawn' as const,
        revision: 2,
        updatedAt: date,
      },
    ],
    canPublish: false,
    scope: 'current-principal-authorized' as const,
    limit: 100 as const,
    hasMore: false,
    observedAt: date,
  };
  assert.throws(() => validateFirmList(list));
  assert.throws(() =>
    validateFirmList({ ...list, canPublish: true, items: [list.items[0]!, list.items[0]!] }),
  );
});
test('adoption and origin validation bind both independent digests, identities and exact content', () => {
  const source = detail().versions[0]!;
  const adoption: Extract<FirmCommand, { kind: 'adopt' }> = {
    kind: 'adopt',
    matterId: matter,
    source,
    input: { setId: set, operationId: operation, itemId: item, version: 1, sha256: source.sha256 },
  };
  const local = {
    schemaVersion: 1 as const,
    setId: set,
    matterId: matter,
    version: 1,
    title: content.title,
    instructions: content.instructions,
    provenance: content.provenance,
    criteria: content.criteria,
    sourceDocuments: [],
    sha256: 'b'.repeat(64),
    createdBy: actor,
    createdAt: date,
  };
  const result: FirmCriteriaAdoptionMutation = {
    criteria: {
      set: {
        schemaVersion: 1,
        id: set,
        matterId: matter,
        title: content.title,
        sourceDocuments: [],
        latestVersion: 1,
        createdBy: actor,
        createdAt: date,
      },
      versions: [local],
    },
    origin: {
      schemaVersion: 1,
      firmId: firm,
      matterId: matter,
      criteriaSetId: set,
      criteriaVersion: 1,
      criteriaSha256: local.sha256,
      itemId: item,
      itemVersion: 1,
      itemSha256: source.sha256,
      adoptedBy: actor,
      adoptedAt: date,
    },
    receipt: { kind: 'criteria', operationId: operation, resourceId: set, appliedRevision: 1 },
    replay: false,
  };
  validateFirmAdoption(result, adoption, firm, actor);
  validateMatterOrigin(result.origin, result.criteria, firm, matter);
  for (const patch of [
    { criteriaSha256: source.sha256 },
    { itemVersion: 2 },
    { itemId: id(9) },
    { adoptedBy: id(9) },
    { matterId: id(9) },
  ])
    assert.throws(() =>
      validateFirmAdoption(
        { ...result, origin: { ...result.origin, ...patch } },
        adoption,
        firm,
        actor,
      ),
    );
  assert.throws(() =>
    validateMatterOrigin({ ...result.origin, criteriaSetId: id(9) }, result.criteria, firm, matter),
  );
  const changed = structuredClone(result);
  changed.criteria.versions[0]!.criteria[0]!.question = 'Retargeted question';
  assert.throws(() => validateFirmAdoption(changed, adoption, firm, actor));
});
