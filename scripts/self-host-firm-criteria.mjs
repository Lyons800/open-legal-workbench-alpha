/** Actual HTTP acceptance over owned synthetic data; never imported by production. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { parseContract } from '@open-legal-workbench/contracts';

async function request(context, origin, path, contract, data, expectedStatus = 200) {
  const response =
    data === undefined
      ? await context.request.get(origin + path)
      : await context.request.post(origin + path, { data, headers: { Origin: origin } });
  try {
    assert.equal(response.status(), expectedStatus);
    return parseContract(contract, await response.json());
  } finally {
    await response.dispose();
  }
}

function exactInput(document) {
  assert.equal(document.documentVersion.id, document.extractionVersion.documentVersionId);
  assert.equal(
    document.documentVersion.contentSha256,
    document.extractionVersion.documentContentSha256,
  );
  return {
    documentVersionId: document.documentVersion.id,
    documentContentSha256: document.documentVersion.contentSha256,
    extractionVersionId: document.extractionVersion.id,
    extractionTextSha256: document.extractionVersion.textSha256,
  };
}

function assertWorkflowBinding(workflow, input) {
  const { table, origin, criteriaReceipt, receipt } = workflow;
  assert.equal(table.table.id, input.tableId);
  assert.equal(table.table.title, input.title);
  assert.equal(table.table.criteriaSetId, input.criteriaSetId);
  assert.equal(table.table.criteriaVersion, 1);
  assert.equal(table.table.criteriaSha256, table.criteriaVersion.sha256);
  assert.equal(table.criteriaVersion.setId, input.criteriaSetId);
  assert.equal(table.criteriaVersion.version, 1);
  assert.equal(table.criteriaVersion.matterId, table.table.matterId);
  assert.deepEqual(table.table.inputDocuments, input.inputDocuments);
  assert.equal(origin.criteriaSetId, input.criteriaSetId);
  assert.equal(origin.criteriaVersion, 1);
  assert.equal(origin.matterId, table.table.matterId);
  assert.equal(origin.adoptedBy, table.table.createdBy);
  assert.equal(origin.criteriaSha256, table.criteriaVersion.sha256);
  assert.equal(origin.itemId, input.itemId);
  assert.equal(origin.itemVersion, input.itemVersion);
  assert.equal(origin.itemSha256, input.itemSha256);
  assert.deepEqual(criteriaReceipt, {
    kind: 'criteria',
    operationId: input.adoptionOperationId,
    resourceId: input.criteriaSetId,
    appliedRevision: 1,
  });
  assert.deepEqual(receipt, {
    kind: 'table',
    operationId: input.operationId,
    resourceId: input.tableId,
    appliedRevision: 0,
  });
}

async function matterResourceCounts(context, publicOrigin, matterId) {
  const [criteria, tables] = await Promise.all([
    request(
      context,
      publicOrigin,
      `/api/matters/${matterId}/criteria-sets`,
      'review-criteria-list',
    ),
    request(context, publicOrigin, `/api/matters/${matterId}/review-tables`, 'review-table-list'),
  ]);
  assert.equal(criteria.hasMore, false);
  assert.equal(tables.hasMore, false);
  return { criteria: criteria.sets.length, tables: tables.tables.length };
}

export async function seedFirmCriteriaRecovery({ context, publicOrigin, matterId, documentId }) {
  const questionIds = [randomUUID(), randomUUID()].sort().reverse();
  const authored = {
    title: 'Owned packaged recovery publication Éire 😀',
    instructions: 'Inspect the exact selected source and retain evidence.',
    provenance: 'Original synthetic packaged recovery question.',
    permissionStatement: 'Repository-owned synthetic content. Rights attestation only.',
    authorshipAttested: true,
    criteria: [
      { id: questionIds[0], question: 'Does notice appear?', answerType: 'boolean' },
      {
        id: questionIds[1],
        question: 'Does the source specify a notice period?',
        answerType: 'boolean',
      },
    ],
  };
  const first = await request(
    context,
    publicOrigin,
    '/api/library/firm-criteria',
    'firm-criteria-mutation',
    {
      itemId: randomUUID(),
      operationId: randomUUID(),
      ...authored,
    },
  );
  const version = first.firmCriteria.versions[0];
  const source = await request(
    context,
    publicOrigin,
    `/api/matters/${matterId}/documents/${documentId}`,
    'document-response',
  );
  assert.equal(source.document.documentVersion.matterId, matterId);
  assert.equal(source.document.documentVersion.id, documentId);
  const input = {
    operationId: randomUUID(),
    adoptionOperationId: randomUUID(),
    tableId: randomUUID(),
    criteriaSetId: randomUUID(),
    title: 'Owned packaged published-criteria workflow table',
    itemId: version.itemId,
    itemVersion: version.version,
    itemSha256: version.sha256,
    inputDocuments: [exactInput(source.document)],
  };
  const path = `/api/matters/${matterId}/review-tables/from-library`;
  const before = await matterResourceCounts(context, publicOrigin, matterId);
  const workflow = await request(
    context,
    publicOrigin,
    path,
    'published-review-table-mutation',
    input,
  );
  assert.equal(workflow.replay, false);
  assertWorkflowBinding(workflow, input);
  for (const key of ['title', 'instructions', 'provenance', 'criteria'])
    assert.deepEqual(workflow.table.criteriaVersion[key], version[key]);
  const replay = await request(
    context,
    publicOrigin,
    path,
    'published-review-table-mutation',
    input,
  );
  assert.deepEqual(replay, { ...workflow, replay: true });
  const counts = await matterResourceCounts(context, publicOrigin, matterId);
  assert.deepEqual(counts, { criteria: before.criteria + 1, tables: before.tables + 1 });
  const local = await request(
    context,
    publicOrigin,
    `/api/matters/${matterId}/criteria-sets/${input.criteriaSetId}`,
    'review-criteria-response',
  );
  assert.deepEqual(local.criteria.versions, [workflow.table.criteriaVersion]);
  assert.notEqual(workflow.origin.criteriaSha256, version.sha256);
  const second = await request(
    context,
    publicOrigin,
    '/api/matters',
    'matter-response',
    {
      reference: `RECOVERY-LIBRARY-${randomUUID()}`,
      title: 'Owned packaged second adoption matter',
      jurisdiction: 'ireland',
    },
    201,
  );
  const adopted = await request(
    context,
    publicOrigin,
    `/api/matters/${second.matter.id}/criteria-adoptions`,
    'firm-criteria-adoption-mutation',
    {
      setId: randomUUID(),
      operationId: randomUUID(),
      itemId: version.itemId,
      version: 1,
      sha256: version.sha256,
    },
  );
  assert.notEqual(adopted.criteria.versions[0].sha256, version.sha256);
  assert.equal(adopted.origin.itemSha256, version.sha256);
  const adoptions = [
    { matterId, criteria: local.criteria, origin: workflow.origin },
    { matterId: second.matter.id, criteria: adopted.criteria, origin: adopted.origin },
  ];
  const later = await request(
    context,
    publicOrigin,
    `/api/library/firm-criteria/${version.itemId}/versions`,
    'firm-criteria-mutation',
    {
      operationId: randomUUID(),
      expectedRevision: first.firmCriteria.item.revision,
      ...authored,
      title: 'Owned packaged later publication',
      instructions: 'This version must not rewrite saved adoptions.',
    },
  );
  const withdrawn = await request(
    context,
    publicOrigin,
    `/api/library/firm-criteria/${version.itemId}/withdraw`,
    'firm-criteria-mutation',
    {
      operationId: randomUUID(),
      expectedRevision: later.firmCriteria.item.revision,
      version: 1,
      sha256: version.sha256,
      note: 'Owned synthetic withdrawal, preserving exact historical adoption.',
    },
  );
  const state = {
    item: withdrawn.firmCriteria,
    adoptions,
    table: workflow.table,
    workflow: { input, response: workflow, path, counts },
  };
  await verifyFirmCriteriaRecovery({ context, publicOrigin, expected: state });
  return state;
}

export async function verifyFirmCriteriaRecovery({ context, publicOrigin, expected }) {
  const current = await request(
    context,
    publicOrigin,
    `/api/library/firm-criteria/${expected.item.item.id}`,
    'firm-criteria-response',
  );
  assert.deepEqual(current.firmCriteria, expected.item);
  assertWorkflowBinding(expected.workflow.response, expected.workflow.input);
  for (const { matterId, criteria, origin: expectedOrigin } of expected.adoptions) {
    const read = await request(
      context,
      publicOrigin,
      `/api/matters/${matterId}/criteria-sets/${criteria.set.id}`,
      'review-criteria-response',
    );
    assert.deepEqual(read.criteria, criteria);
    const origin = await request(
      context,
      publicOrigin,
      `/api/matters/${matterId}/criteria-sets/${criteria.set.id}/library-origin`,
      'firm-criteria-adoption-response',
    );
    assert.deepEqual(origin.origin, expectedOrigin);
  }
  const table = await request(
    context,
    publicOrigin,
    `/api/matters/${expected.table.table.matterId}/review-tables/${expected.table.table.id}`,
    'review-table-response',
  );
  assert.deepEqual(table.table, expected.table);
  assert.deepEqual(
    await matterResourceCounts(context, publicOrigin, expected.table.table.matterId),
    expected.workflow.counts,
  );
  for (const frozen of expected.workflow.input.inputDocuments) {
    const document = await request(
      context,
      publicOrigin,
      `/api/matters/${expected.table.table.matterId}/documents/${frozen.documentVersionId}`,
      'document-response',
    );
    assert.deepEqual(exactInput(document.document), frozen);
  }
  const replayRefused = await context.request.post(publicOrigin + expected.workflow.path, {
    headers: { Origin: publicOrigin },
    data: expected.workflow.input,
  });
  try {
    assert.equal(replayRefused.status(), 409);
    assert.equal((await replayRefused.json()).error?.code, 'FIRM_CRITERIA_CONFLICT');
  } finally {
    await replayRefused.dispose();
  }
  const refused = await context.request.post(
    `${publicOrigin}/api/matters/${expected.adoptions[0].matterId}/criteria-adoptions`,
    {
      headers: { Origin: publicOrigin },
      data: {
        setId: randomUUID(),
        operationId: randomUUID(),
        itemId: expected.item.item.id,
        version: 1,
        sha256: expected.item.versions[0].sha256,
      },
    },
  );
  try {
    assert.equal(refused.status(), 409);
    const body = await refused.json();
    assert.equal(body.error?.code, 'FIRM_CRITERIA_CONFLICT');
  } finally {
    await refused.dispose();
  }
}
