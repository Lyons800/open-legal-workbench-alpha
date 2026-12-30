/** Owned synthetic publication/adoption histories; never imported by runtime compositions. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { FirmCriteria } from '../application/firm-criteria.js';
import { FirmCriteriaConflict } from '../application/firm-criteriaports.js';
import { ReviewTables } from '../application/review-tables.js';
import { FirmCriteriaRepository } from '../infrastructure/postgres/firm-criteria-repository.js';
import { LibraryPublisherRepository } from '../infrastructure/postgres/library-publisher-repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { WorkbenchRepository } from '../infrastructure/postgres/repository.js';

const operator = 'Owned synthetic Library recovery controller';

async function matterResourceCounts(tables: ReviewTableRepository, actor: string, matter: string) {
  const [criteria, found] = await Promise.all([
    tables.listCriteria(actor, matter),
    tables.listTables(actor, matter),
  ]);
  assert.ok(criteria && found);
  assert.equal(criteria.hasMore, false);
  assert.equal(found.hasMore, false);
  return { criteria: criteria.sets.length, tables: found.tables.length };
}

export async function createGovernedLibraryRecovery(
  owner: Pool,
  app: Pool,
  subject: { principalId: string; firmId: string; matterId: string; documentVersionId: string },
) {
  const publishers = new LibraryPublisherRepository(owner);
  assert.deepEqual(
    await publishers.setPublisher(
      {
        firmId: subject.firmId,
        principalId: subject.principalId,
        active: true,
        expectedRevision: 0,
      },
      operator,
    ),
    { revision: 1, active: true },
  );
  const service = new FirmCriteria({ store: new FirmCriteriaRepository(app) });
  const questionIds = [randomUUID(), randomUUID()].sort().reverse();
  const authored = {
    title: 'Owned recovery publication Éire 😀',
    instructions: 'Inspect the exact source and save evidence.',
    provenance: 'Original synthetic questions, independently authored for recovery tests.',
    permissionStatement: 'Repository-owned synthetic material; permission attestation only.',
    authorshipAttested: true as const,
    criteria: [
      {
        id: questionIds[0]!,
        question: 'Does the source specify notice?',
        answerType: 'boolean' as const,
      },
      {
        id: questionIds[1]!,
        question: 'Does the source specify a notice period?',
        answerType: 'boolean' as const,
      },
    ],
  };
  const first = await service.publish(subject.principalId, {
    itemId: randomUUID(),
    operationId: randomUUID(),
    ...authored,
  });
  const version = first.firmCriteria.versions[0]!;
  const workbench = new WorkbenchRepository(app);
  const tables = new ReviewTableRepository(app);
  const reviews = new ReviewTables({ store: tables });
  const source = await workbench.getDocument(
    subject.principalId,
    subject.matterId,
    subject.documentVersionId,
  );
  assert.ok(source);
  assert.equal(source.documentVersion.matterId, subject.matterId);
  assert.equal(source.documentVersion.id, subject.documentVersionId);
  assert.equal(source.extractionVersion.documentVersionId, subject.documentVersionId);
  assert.equal(
    source.extractionVersion.documentContentSha256,
    source.documentVersion.contentSha256,
  );
  const input = {
    operationId: randomUUID(),
    adoptionOperationId: randomUUID(),
    tableId: randomUUID(),
    criteriaSetId: randomUUID(),
    title: 'Owned published-criteria recovery workflow table',
    itemId: version.itemId,
    itemVersion: version.version,
    itemSha256: version.sha256,
    inputDocuments: [
      {
        documentVersionId: source.documentVersion.id,
        documentContentSha256: source.documentVersion.contentSha256,
        extractionVersionId: source.extractionVersion.id,
        extractionTextSha256: source.extractionVersion.textSha256,
      },
    ],
  };
  const before = await matterResourceCounts(tables, subject.principalId, subject.matterId);
  const workflow = await reviews.createPublishedTable(subject.principalId, subject.matterId, input);
  assert.equal(workflow.replay, false);
  assert.equal(workflow.table.table.id, input.tableId);
  assert.equal(workflow.table.table.title, input.title);
  assert.equal(workflow.table.table.criteriaSetId, input.criteriaSetId);
  assert.equal(workflow.table.table.criteriaVersion, 1);
  assert.equal(workflow.table.table.criteriaSha256, workflow.origin.criteriaSha256);
  assert.equal(workflow.origin.itemId, version.itemId);
  assert.equal(workflow.origin.itemVersion, version.version);
  assert.equal(workflow.origin.itemSha256, version.sha256);
  assert.equal(workflow.origin.matterId, subject.matterId);
  assert.equal(workflow.origin.adoptedBy, subject.principalId);
  assert.notEqual(workflow.origin.criteriaSha256, version.sha256);
  assert.deepEqual(workflow.table.table.inputDocuments, input.inputDocuments);
  for (const key of ['title', 'instructions', 'provenance', 'criteria'] as const)
    assert.deepEqual(workflow.table.criteriaVersion[key], version[key]);
  assert.deepEqual(workflow.criteriaReceipt, {
    kind: 'criteria',
    operationId: input.adoptionOperationId,
    resourceId: input.criteriaSetId,
    appliedRevision: 1,
  });
  assert.deepEqual(workflow.receipt, {
    kind: 'table',
    operationId: input.operationId,
    resourceId: input.tableId,
    appliedRevision: 0,
  });
  assert.deepEqual(
    await reviews.createPublishedTable(subject.principalId, subject.matterId, input),
    { ...workflow, replay: true },
  );
  const counts = await matterResourceCounts(tables, subject.principalId, subject.matterId);
  assert.deepEqual(counts, { criteria: before.criteria + 1, tables: before.tables + 1 });
  const local = await tables.getCriteria(
    subject.principalId,
    subject.matterId,
    input.criteriaSetId,
  );
  assert.ok(local);
  assert.deepEqual(local.versions, [workflow.table.criteriaVersion]);
  const secondMatter = await workbench.createMatter(subject.principalId, {
    id: randomUUID(),
    reference: `RECOVERY-LIBRARY-${randomUUID()}`,
    title: 'Owned second adoption matter',
    jurisdiction: 'ireland',
  });
  const adopted = await service.adopt(subject.principalId, secondMatter.id, {
    setId: randomUUID(),
    operationId: randomUUID(),
    itemId: version.itemId,
    version: version.version,
    sha256: version.sha256,
  });
  assert.notEqual(adopted.criteria.versions[0]!.sha256, version.sha256);
  const adoptions = [
    { matterId: subject.matterId, criteria: local, origin: workflow.origin },
    { matterId: secondMatter.id, criteria: adopted.criteria, origin: adopted.origin },
  ];
  const later = await service.publishVersion(subject.principalId, version.itemId, {
    operationId: randomUUID(),
    expectedRevision: first.firmCriteria.item.revision,
    ...authored,
    title: 'Owned later recovery publication',
    instructions: 'Later publication must not rewrite adopted criteria.',
  });
  const withdrawn = await service.withdraw(subject.principalId, version.itemId, {
    operationId: randomUUID(),
    expectedRevision: later.firmCriteria.item.revision,
    version: 1,
    sha256: version.sha256,
    note: 'Owned synthetic withdrawal; preserve historical adoption identities.',
  });
  return {
    subject,
    item: withdrawn.firmCriteria,
    adoptions,
    table: workflow.table,
    workflow: { input, counts },
  };
}

export async function verifyGovernedLibraryRecovery(
  owner: Pool,
  app: Pool,
  expected: Awaited<ReturnType<typeof createGovernedLibraryRecovery>>,
) {
  const service = new FirmCriteria({ store: new FirmCriteriaRepository(app) });
  assert.deepEqual(
    (await service.get(expected.subject.principalId, expected.item.item.id)).firmCriteria,
    expected.item,
  );
  assert.deepEqual(
    await new LibraryPublisherRepository(owner).getPublisher(expected.subject.principalId),
    { revision: 1, active: true },
  );
  const tables = new ReviewTableRepository(app);
  for (const { matterId, criteria, origin } of expected.adoptions) {
    assert.deepEqual(
      await tables.getCriteria(expected.subject.principalId, matterId, criteria.set.id),
      criteria,
    );
    assert.deepEqual(
      (await service.adoptionOrigin(expected.subject.principalId, matterId, criteria.set.id))
        .origin,
      origin,
    );
  }
  assert.deepEqual(
    await tables.getTable(
      expected.subject.principalId,
      expected.subject.matterId,
      expected.table.table.id,
    ),
    expected.table,
  );
  assert.deepEqual(
    await matterResourceCounts(tables, expected.subject.principalId, expected.subject.matterId),
    expected.workflow.counts,
  );
  const workbench = new WorkbenchRepository(app);
  for (const input of expected.workflow.input.inputDocuments) {
    const document = await workbench.getDocument(
      expected.subject.principalId,
      expected.subject.matterId,
      input.documentVersionId,
    );
    assert.ok(document);
    assert.deepEqual(
      {
        documentVersionId: document.documentVersion.id,
        documentContentSha256: document.documentVersion.contentSha256,
        extractionVersionId: document.extractionVersion.id,
        extractionTextSha256: document.extractionVersion.textSha256,
      },
      input,
    );
  }
  await assert.rejects(
    new ReviewTables({ store: tables }).createPublishedTable(
      expected.subject.principalId,
      expected.subject.matterId,
      expected.workflow.input,
    ),
    (error: unknown) => error instanceof FirmCriteriaConflict,
  );
  await assert.rejects(
    service.adopt(expected.subject.principalId, expected.subject.matterId, {
      setId: randomUUID(),
      operationId: randomUUID(),
      itemId: expected.item.item.id,
      version: 1,
      sha256: expected.item.versions[0]!.sha256,
    }),
    (error: unknown) => error instanceof FirmCriteriaConflict,
  );
}
