import assert from 'node:assert/strict';
import { mkdtemp, readFile, mkdir, rm, writeFile, chmod } from 'node:fs/promises';
import { dirname, join, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import { createCandidateFixture } from '../../test-support/candidates.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import {
  baselineArtifact,
  buildGenuineSchema25Package,
  buildGenuineSchema26Package,
  baselineReviewRepositories,
  databaseFingerprint,
  privilegeFingerprint,
  recoveryDatabaseName,
  recoveryTools,
  dumpDatabase,
  restoreDatabase,
  projectRoot,
  sha256,
  type RecoveryDatabase,
} from '../../test-support/release-recovery.js';
import { migrate, MIGRATION_MANIFEST } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { inspectDatabasePreflight } from './preflight.js';
import { WorkbenchRepository } from './repository.js';
import { IdentityRepository } from './identity-repository.js';
import { ReviewRepository } from './review-repository.js';
import { IngestionRepository } from './ingestion-repository.js';
import { ModelReviewRepository } from './model-review-repository.js';
import { TaskRepository } from './task-repository.js';
import { ReviewTableRepository } from './review-table-repository.js';
import { planAssessmentDispatch, decodeAssessmentResponse } from '../models/responses.js';
import { ProcessingRepository } from './processing-repository.js';
import {
  exerciseTableAssistance,
  verifyTableAssistance,
  exerciseTableAssistanceSave,
  verifyTableAssistanceSave,
  type TableAssistanceSaveProof,
  type TableAssistanceProof,
  type TableAssistanceProofSubject,
} from '../../test-support/table-assistance.js';
import type {
  TableAssistanceStore,
  TableAssistanceWorkerStore,
  TableAssistanceReceiptDecoder,
  PreparedTableAssistance,
} from '../../application/table-assistanceports.js';
import type { ModelReviewReceipt } from '../../application/model-reviewports.js';
import type {
  MatterAssistantStore,
  MatterAssistantWorkerStore,
  MatterAssistantReceiptDecoder,
  PreparedMatterAssistant,
} from '../../application/matter-assistantports.js';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import type { ReviewTableDetail } from '@open-legal-workbench/contracts';

import { createSourceSpan } from '../../modules/evidence/index.js';
import {
  createRecoveryHistories,
  verifyRecoveryHistories,
} from '../../test-support/release-recovery-fixtures.js';
import {
  createGovernedLibraryRecovery,
  verifyGovernedLibraryRecovery,
} from '../../test-support/governed-library-recovery.js';

import {
  createTableAssistanceBatchProofTable,
  exerciseTableAssistanceBatch,
  verifyTableAssistanceBatch,
  verifyTableAssistanceBatchRecords,
  withProtectedTableAssistanceRuns,
  type TableAssistanceBatchProof,
} from '../../test-support/table-assistance-batch.js';

import {
  exerciseMatterAssistant,
  verifyMatterAssistant,
  type MatterAssistantProof,
  type MatterAssistantProofSubject,
} from '../../test-support/matter-assistant-recovery.js';
import {
  exerciseMatterRetrieval,
  verifyMatterRetrieval,
} from '../../test-support/matter-retrieval-recovery.js';
import type { MatterConversations } from '../../application/matter-conversations.js';
import type { MatterConversationNotes } from '../../application/matter-conversation-notes.js';
import type {
  MatterConversationProof,
  exerciseMatterConversation,
  verifyMatterConversation,
} from '../../test-support/matter-conversation-recovery.js';
import type { MatterConversationNoteProof } from '../../test-support/matter-conversation-note-recovery.js';
import type { MatterRetrieval } from '../../application/matter-retrieval.js';
import { baselineFixtureRuntime } from '../../test-support/historical-recovery-fixture.js';
import {
  createLegacyPdfRecovery,
  exercisePdfPageEvidenceRecovery,
  verifyPdfPageEvidenceRecovery,
  type LegacyPdfRecoveryProof,
  type PdfPageEvidenceRecoveryProof,
  type PdfRecoveryRuntime,
  type PdfRecoverySubject,
} from '../../test-support/pdf-page-evidence-recovery.js';
import {
  exerciseLegacyIntakeRecovery,
  verifyLegacyIntakeRecovery,
  stageRetainedPdfIntakeRecovery,
  verifyRetainedPdfIntakeRecovery,
  type LegacyIntakeRecoveryRuntime,
  type PdfIntakeRecoveryRuntime,
} from '../../test-support/pdf-intake-recovery.js';
import { exerciseSourceSearch, verifySourceSearch } from '../../test-support/source-search.js';
import type { SourceSearchRepository } from './source-search-repository.js';
import type { MatterNotesRepository } from './matter-notes.js';
import type { SourceSearchProof } from '../../test-support/source-search.js';

const operator = 'Owned synthetic recovery controller';
const issuer = 'https://owned-recovery.invalid';
async function fixture(
  owner: pg.Pool,
  app: pg.Pool,
  withTables: boolean,
  withLibrary = false,
  historical?: Awaited<ReturnType<typeof baselineReviewRepositories>>,
) {
  const f = await createCandidateFixture(owner, app);
  const histories = await createRecoveryHistories(
    owner,
    app,
    f,
    historical
      ? (pool) =>
          new historical.AssessmentRepository(pool, {
            planDispatch: planAssessmentDispatch,
            decodeReceipt: decodeAssessmentResponse,
          })
      : undefined,
  );
  const actor = f.principal.id,
    matter = f.matter.id;
  const unicodeSource = f.sources[0];
  const quote = 'Éire 😀';
  const quoteStart = unicodeSource.normalizedText.indexOf(quote);
  assert.ok(quoteStart >= 0);
  const startByte = Buffer.byteLength(unicodeSource.normalizedText.slice(0, quoteStart), 'utf8');
  const unicodeSpan = await new WorkbenchRepository(app).storeEvidence(
    actor,
    matter,
    unicodeSource.documentVersionId,
    createSourceSpan(
      {
        id: randomUUID(),
        documentVersion: unicodeSource.documentVersion,
        extractionVersion: unicodeSource.extractionVersion,
        startByte,
        endByte: startByte + Buffer.byteLength(quote, 'utf8'),
        createdAt: new Date().toISOString(),
      },
      sha256,
    ),
  );
  const identity = new IdentityRepository(owner);
  const token = sha256(randomUUID()),
    revokedToken = sha256(randomUUID());
  await identity.linkExternalIdentity(
    { issuer, subject: actor, principalId: actor, firmId: f.principal.firmId },
    operator,
  );
  assert.ok(
    await new IdentityRepository(app).createOidcSession({
      issuer,
      subject: actor,
      tokenSha256: token,
    }),
  );
  const revoked = await identity.provisionPrincipal(
    { id: randomUUID(), firmId: f.principal.firmId, displayName: 'Owned revoked recovery actor' },
    operator,
  );
  await identity.linkExternalIdentity(
    { issuer, subject: revoked.id, principalId: revoked.id, firmId: f.principal.firmId },
    operator,
  );
  assert.ok(
    await new IdentityRepository(app).createOidcSession({
      issuer,
      subject: revoked.id,
      tokenSha256: revokedToken,
    }),
  );
  await identity.setPrincipalActive(revoked.id, false, operator);
  const colleague = await identity.provisionPrincipal(
    {
      id: randomUUID(),
      firmId: f.principal.firmId,
      displayName: 'Owned source-revoked recovery actor',
    },
    operator,
  );
  await owner.query(
    'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
    [matter, colleague.id, f.principal.firmId],
  );
  for (const input of f.review.inputDocuments)
    await owner.query(
      'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id,active) VALUES($1,$2,$3,$4,$5)',
      [
        input.documentVersionId,
        matter,
        colleague.id,
        f.principal.firmId,
        input.documentVersionId !== f.documentVersion.id,
      ],
    );
  const review = await new ReviewRepository(app).get(actor, matter, f.review.id);
  assert.ok(review);
  const finding = review.findings[0]!;
  const reviewed = await new ReviewRepository(app).recordDecision(
    actor,
    matter,
    review.review.id,
    finding.id,
    {
      expectedRevision: review.review.revision,
      disposition: 'retained',
      note: 'Owned recovery decision 😀',
    },
  );
  assert.ok(reviewed);
  const tasks = new TaskRepository(app);
  const taskInput = {
    taskId: randomUUID(),
    operationId: randomUUID(),
    title: 'Owned recovery task',
    instructions: 'Preserve exact sources 😀',
    dueOn: null,
    reviewId: f.review.id,
  };
  const task = await tasks.create(actor, matter, taskInput);
  assert.ok(task);
  const updatedTask = await tasks.update(actor, matter, task.task.id, {
    operationId: randomUUID(),
    expectedRevision: 1,
    title: task.task.title,
    instructions: task.task.instructions,
    status: 'in-progress',
    dueOn: null,
  });
  assert.ok(updatedTask);
  const ingestion = new IngestionRepository(app);
  const leased = await ingestion.submit(actor, matter, {
    filename: 'owned-leased.txt',
    mediaType: 'text/plain',
    bytes: Buffer.from('Owned recovery pending source 😀'),
  });
  const lease = await ingestion.claim('owned-before-backup', 500);
  assert.ok(lease);
  assert.equal(lease.jobId, leased.id);
  const queued = await ingestion.submit(actor, matter, {
    filename: 'owned-queued.txt',
    mediaType: 'text/plain',
    bytes: Buffer.from('Owned queued recovery source'),
  });
  const cancelled = await ingestion.submit(actor, matter, {
    filename: 'owned-cancelled.txt',
    mediaType: 'text/plain',
    bytes: Buffer.from('Owned cancelled recovery source'),
  });
  assert.equal((await ingestion.cancel(actor, matter, cancelled.id))?.status, 'cancelled');
  const model = await createModelReviewFixture(owner, app);
  const models = new (historical?.ModelReviewRepository ?? ModelReviewRepository)(app);
  const unknown = await models.submit(
    model.principal.id,
    model.matter.id,
    model.review.id,
    model.input,
    model.profile,
  );
  assert.ok(unknown);
  const modelLease = await models.claim('owned-simulated-dispatch', 500, [model.profile]);
  assert.ok(modelLease);
  assert.ok(await models.prepareDispatch(modelLease, model.profile));
  // Journal-only simulation: no transport, provider or network call is made.
  for (let attempt = 0; attempt < 100; attempt++) {
    const row = await owner.query<{ expired: boolean }>(
      "SELECT (snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) AS expired FROM workbench.execution_runs WHERE id=$1",
      [unknown.id],
    );
    if (row.rows[0]?.expired) break;
    await delay(10);
  }
  assert.equal(await models.claim('owned-classify-unknown', 30_000, [model.profile]), null);
  assert.equal(
    (await models.get(model.principal.id, model.matter.id, model.review.id, unknown.id))?.phase,
    'unknown',
  );
  const received = await createModelReviewFixture(owner, app);
  const responseRun = await models.submit(
    received.principal.id,
    received.matter.id,
    received.review.id,
    received.input,
    received.profile,
  );
  assert.ok(responseRun);
  const responseLease = await models.claim('owned-simulated-response', 30_000, [received.profile]);
  assert.ok(responseLease);
  assert.ok(await models.prepareDispatch(responseLease, received.profile));
  assert.equal(
    await models.storeReceipt(responseLease, {
      bytes: Buffer.from('{"owned":"unvalidated synthetic receipt 😀"}'),
      providerRequestId: 'owned-recovery-receipt',
      usage: { inputTokens: 17, outputTokens: 5 },
    }),
    true,
  );
  assert.equal(await models.parkResponse(responseLease), true);
  let tableId: string | undefined;
  if (withTables) {
    const tables = new ReviewTableRepository(app);
    const criterionId = randomUUID();
    const criteria = await tables.createCriteria(actor, matter, {
      setId: randomUUID(),
      operationId: randomUUID(),
      title: 'Owned recovery criteria',
      instructions: 'Inspect original evidence',
      provenance: 'Repository-owned synthetic fixture',
      sourceDocumentIds: [f.documentVersion.id],
      criteria: [{ id: criterionId, question: 'What does the original say?', answerType: 'text' }],
    });
    assert.ok(criteria);
    const table = await tables.createTable(actor, matter, {
      tableId: randomUUID(),
      operationId: randomUUID(),
      title: 'Owned recovery table',
      criteriaSetId: criteria.criteria.set.id,
      criteriaVersion: 1,
      documentIds: [f.documentVersion.id],
    });
    assert.ok(table);
    tableId = table.table.table.id;
    assert.ok(
      await tables.changeCell(actor, matter, tableId, f.documentVersion.id, criterionId, {
        operationId: randomUUID(),
        expectedRevision: 0,
        kind: 'answer',
        answer: {
          state: 'answered',
          value: { type: 'text', text: 'Owned explicit answer 😀' },
          spanIds: [finding.spanIds[0]!],
          rationale: 'Exact original span',
        },
      }),
    );
    assert.ok(
      await tables.changeCell(actor, matter, tableId, f.documentVersion.id, criterionId, {
        operationId: randomUUID(),
        expectedRevision: 1,
        kind: 'decision',
        expectedAnswerVersion: 1,
        disposition: 'accepted',
        note: 'Owned human recovery decision',
      }),
    );
    assert.ok(
      await tables.changeCell(actor, matter, tableId, f.documentVersion.id, criterionId, {
        operationId: randomUUID(),
        expectedRevision: 2,
        kind: 'lock',
        locked: true,
      }),
    );
  }
  const library = withLibrary
    ? await createGovernedLibraryRecovery(owner, app, {
        principalId: actor,
        firmId: f.principal.firmId,
        matterId: matter,
        documentVersionId: f.documentVersion.id,
      })
    : null;
  return {
    f,
    token,
    revokedToken,
    colleague,
    reviewed,
    taskInput,
    updatedTask,
    leased,
    lease,
    queued,
    cancelled,
    model,
    unknown,
    tableId,
    unicodeSpan,
    histories,
    library,
  };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function verifyFixture(target: RecoveryDatabase, f: Fixture, recoverLease = true) {
  const app = target.application;
  if (f.library) await verifyGovernedLibraryRecovery(target.owner, app, f.library);
  await verifyRecoveryHistories(app, f.f, f.histories);
  const actor = f.f.principal.id,
    matter = f.f.matter.id,
    doc = f.f.documentVersion.id;
  const workbench = new WorkbenchRepository(app);
  const bytes = await workbench.getOriginalBytes(actor, matter, doc);
  assert.ok(bytes);
  assert.equal(sha256(bytes), f.f.documentVersion.contentSha256);
  const document = await workbench.getDocument(actor, matter, doc);
  assert.ok(document);
  assert.deepEqual(document.extractionVersion, f.f.extractionVersion);
  const span = await workbench.getEvidence(actor, matter, doc, f.reviewed.findings[0]!.spanIds[0]!);
  assert.ok(span);
  assert.equal(span.extractionVersionId, f.f.extractionVersion.id);
  assert.deepEqual(
    await workbench.getEvidence(actor, matter, f.f.sources[0].documentVersionId, f.unicodeSpan.id),
    f.unicodeSpan,
  );
  assert.deepEqual(await new ReviewRepository(app).get(actor, matter, f.f.review.id), f.reviewed);
  assert.equal(await workbench.getOriginalBytes(f.colleague.id, matter, doc), null);
  assert.equal(await new ReviewRepository(app).get(f.colleague.id, matter, f.f.review.id), null);
  assert.equal((await new TaskRepository(app).create(actor, matter, f.taskInput))?.replay, true);
  assert.deepEqual(
    await new TaskRepository(app).get(actor, matter, f.taskInput.taskId),
    f.updatedTask.task,
  );
  assert.ok(await new IdentityRepository(app).resolveSession(f.token, { mode: 'oidc', issuer }));
  assert.equal(
    await new IdentityRepository(app).resolveSession(f.revokedToken, { mode: 'oidc', issuer }),
    null,
  );
  const ingestion = new IngestionRepository(app);
  assert.equal((await ingestion.get(actor, matter, f.cancelled.id))?.status, 'cancelled');
  assert.equal((await ingestion.get(actor, matter, f.queued.id))?.status, 'queued');
  if (recoverLease) {
    const recovered = await ingestion.claim('owned-after-restore', 30_000);
    assert.ok(recovered);
    assert.equal(recovered.jobId, f.leased.id);
    assert.ok(recovered.fence > f.lease.fence);
    assert.equal(await ingestion.heartbeat(f.lease, 30_000), false);
  }
  const models = new ModelReviewRepository(app);
  assert.equal(
    (await models.get(f.model.principal.id, f.model.matter.id, f.model.review.id, f.unknown.id))
      ?.phase,
    'unknown',
  );
  assert.equal(await models.claim('owned-no-redispatch', 30_000, [f.model.profile]), null);
  if (f.tableId) {
    const table = await new ReviewTableRepository(app).getTable(actor, matter, f.tableId);
    assert.ok(table);
    assert.equal(table.cells[0]?.locked, true);
    assert.equal(table.cells[0]?.decision?.disposition, 'accepted');
    assert.equal(
      await new ReviewTableRepository(app).getTable(f.colleague.id, matter, f.tableId),
      null,
    );
  }
}

test(
  'release recovery preserves governed Library state and distinct schema12→13, schema13→14, schema14→15, schema15→16, schema16→17, schema17→18, schema18→19, schema19→20, schema20→21, schema21→22, schema22→23, schema23→24, schema24→25, schema25→26 and schema26→27 upgrades',
  { timeout: 240_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the isolated PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const privateDirectory = await mkdtemp(join(tmpdir(), 'legal-recovery-proof-'));
    const targets: RecoveryDatabase[] = [];
    const historicalReport: { schema25Target?: { sourceCommit: string; manifestSha256: string } } =
      {};
    let currentMigrate = migrate,
      currentPreflight = inspectDatabasePreflight;
    let currentPrepareRole = prepareApplicationRole;
    let artifactSource: unknown = null;
    let artifactManifestSha256: string | null = null;
    const measurements: Record<string, unknown> = {};
    type Schema17Checkpoint = {
      fixture: Fixture;
      assistance: TableAssistanceProof;
      saved: TableAssistanceSaveProof;
      batch: TableAssistanceBatchProof;
      before: Awaited<ReturnType<typeof databaseFingerprint>>;
      retained: Awaited<ReturnType<typeof databaseFingerprint>>;
      archive: string;
      backup: Awaited<ReturnType<typeof dumpDatabase>>;
    };
    let schema17Checkpoint: Schema17Checkpoint | null = null;
    let schema18Checkpoint: (Schema17Checkpoint & { matter: MatterAssistantProof }) | null = null;
    let schema19Checkpoint:
      (Schema17Checkpoint & { matter: MatterAssistantProof; search: SourceSearchProof }) | null =
      null;
    let schema20Checkpoint:
      | (Schema17Checkpoint & {
          matter: MatterAssistantProof;
          search: SourceSearchProof;
          verifyEvidenceNote: (target: RecoveryDatabase, searchReady?: boolean) => Promise<void>;
        })
      | null = null;
    type Schema21Checkpoint = {
      fixture: Fixture;
      before: Awaited<ReturnType<typeof databaseFingerprint>>;
      retained: Awaited<ReturnType<typeof databaseFingerprint>>;
      archive: string;
      backup: Awaited<ReturnType<typeof dumpDatabase>>;
      verify: (target: RecoveryDatabase) => Promise<void>;
    };
    let schema21Checkpoint: Schema21Checkpoint | null = null;
    let schema22Checkpoint:
      (Schema21Checkpoint & { conversation: MatterConversationProof }) | null = null;
    let schema23Checkpoint:
      | (Schema21Checkpoint & { legacyPdf: LegacyPdfRecoveryProof; pdfSubject: PdfRecoverySubject })
      | null = null;
    let schema24Checkpoint:
      | (Schema21Checkpoint & { pdf: PdfPageEvidenceRecoveryProof; pdfSubject: PdfRecoverySubject })
      | null = null;
    let schema25Checkpoint: {
      archive: string;
      sha256: string;
      before: Awaited<ReturnType<typeof databaseFingerprint>>;
      verify: (target: RecoveryDatabase) => Promise<void>;
      pdf: PdfPageEvidenceRecoveryProof;
    } | null = null;
    let proofFailed = false;
    const cleanupTargetsFrom = async (start: number) => {
      const failures: unknown[] = [];
      for (const target of targets.splice(start).reverse()) {
        const cleanupAdmin = new pg.Pool({ connectionString });
        try {
          await cleanupTestDatabase({
            admin: cleanupAdmin,
            databaseName: target.name,
            created: true,
            pools: [target.application, target.owner],
          });
        } catch (error) {
          failures.push(error);
        }
      }
      if (failures.length)
        throw new AggregateError(failures, 'Owned recovery targets did not clean up.');
    };
    const proof = (name: string, body: () => Promise<void>) =>
      t.test(name, async () => {
        const targetStart = targets.length;
        try {
          try {
            await body();
          } finally {
            // Keep only the shared source between proofs. Idle eviction must not govern whether
            // later historical preflights can obtain a constrained application connection.
            await cleanupTargetsFrom(targetStart);
          }
        } catch (error) {
          proofFailed = true;
          throw error;
        }
      });
    const createTarget = async () => {
      await assertIsolatedTestAdmin(admin);
      const name = recoveryDatabaseName();
      await admin.query(`CREATE DATABASE ${name} TEMPLATE template0`);
      const address = new URL(connectionString);
      address.pathname = `/${name}`;
      const owner = new pg.Pool({ connectionString: address.toString(), max: 4 });
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      const application = new pg.Pool({ connectionString: appAddress.toString(), max: 4 });
      const target = { name, address, owner, application };
      targets.push(target);
      return target;
    };
    try {
      await assertIsolatedTestAdmin(admin);
      if (process.env.LEGAL_RECOVERY_BUNDLE) {
        const bundle = process.env.LEGAL_RECOVERY_BUNDLE;
        assert.ok(isAbsolute(bundle));
        const verifier = (await import(
          pathToFileURL(join(projectRoot, 'scripts/release-assembly.mjs')).href
        )) as {
          verifyRelease: (options: {
            directory: string;
          }) => Promise<{ migrationManifest: unknown; source: unknown }>;
        };
        const manifest = await verifier.verifyRelease({ directory: bundle });
        assert.deepEqual(manifest.migrationManifest, MIGRATION_MANIFEST);
        artifactSource = manifest.source;
        artifactManifestSha256 = sha256(await readFile(join(bundle, 'release-manifest.json')));
        const loaded = (await import(
          pathToFileURL(join(bundle, 'apps/server/dist/infrastructure/postgres/migrate.js')).href
        )) as { migrate: typeof migrate };
        const readiness = (await import(
          pathToFileURL(join(bundle, 'apps/server/dist/infrastructure/postgres/preflight.js')).href
        )) as { inspectDatabasePreflight: typeof inspectDatabasePreflight };
        const role = (await import(
          pathToFileURL(
            join(bundle, 'apps/server/dist/infrastructure/postgres/application-role.js'),
          ).href
        )) as { prepareApplicationRole: typeof prepareApplicationRole };
        currentMigrate = loaded.migrate;
        currentPreflight = readiness.inspectDatabasePreflight;
        currentPrepareRole = role.prepareApplicationRole;
      }
      const assistanceDriver = (await import(
        pathToFileURL(join(projectRoot, 'scripts/self-host-table-assistance.mjs')).href
      )) as {
        packagedCellProfile: (directory: string, id?: string) => Promise<ConfiguredProcessor>;
        grantPackagedCellPolicy: (
          directory: string,
          owner: pg.Pool,
          profile: ConfiguredProcessor,
          subject: TableAssistanceProofSubject,
          firmId: string,
        ) => Promise<void>;
        packagedCellRuntime: (
          directory: string,
          pool: pg.Pool,
        ) => Promise<{
          store: TableAssistanceStore & TableAssistanceWorkerStore;
          decodeReceipt: TableAssistanceReceiptDecoder;
          workbench: WorkbenchRepository;
          tables: ReviewTableRepository;
        }>;
        packagedCellSubject: (
          principal: string,
          table: ReviewTableDetail,
        ) => TableAssistanceProofSubject;
        packagedCellReceipt: (
          prepared: PreparedTableAssistance,
          profile: ConfiguredProcessor,
        ) => ModelReviewReceipt;
      };
      const assistanceDirectory = process.env.LEGAL_RECOVERY_BUNDLE ?? projectRoot;
      const createAssistance = async (
        target: RecoveryDatabase,
        f: Fixture,
        directory = assistanceDirectory,
        withContext = false,
      ) => {
        assert.ok(f.library);
        const runtime = await assistanceDriver.packagedCellRuntime(directory, target.application);
        let assistanceTable = f.library.table;
        if (withContext) {
          const made = await runtime.tables.createTable(f.f.principal.id, f.f.matter.id, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned two-source human-save recovery table',
            criteriaSetId: assistanceTable.table.criteriaSetId,
            criteriaVersion: assistanceTable.table.criteriaVersion,
            documentIds: [f.f.documentVersion.id, f.f.sources[1].documentVersionId],
          });
          assert.ok(made);
          assistanceTable = made.table;
          f.library.workflow.counts.tables++;
        }
        const operator = new ProcessingRepository(target.owner);
        await operator.setSource(
          {
            firmId: f.f.principal.firmId,
            matterId: f.f.matter.id,
            documentVersionId: f.f.documentVersion.id,
            profileId: f.f.profile.id,
            configurationSha256: f.f.profile.configurationSha256,
            active: true,
            expectedRevision: await operator.getRevision(f.f.principal.firmId),
          },
          'Owned synthetic table recovery policy',
        );
        return exerciseTableAssistance({
          ...runtime,
          profile: f.f.profile,
          subject: {
            ...assistanceDriver.packagedCellSubject(f.f.principal.id, assistanceTable),
            ...(withContext ? { rowDocumentVersionId: f.f.sources[1].documentVersionId } : {}),
          },
          receipt: (prepared) => assistanceDriver.packagedCellReceipt(prepared, f.f.profile),
        });
      };
      const verifyAssistance = async (
        target: RecoveryDatabase,
        proof: TableAssistanceProof,
        directory = assistanceDirectory,
      ) =>
        verifyTableAssistance(
          (await assistanceDriver.packagedCellRuntime(directory, target.application)).store,
          proof,
        );
      const saveAssistance = async (
        target: RecoveryDatabase,
        proof: TableAssistanceProof,
        directory = assistanceDirectory,
      ) =>
        exerciseTableAssistanceSave(
          (await assistanceDriver.packagedCellRuntime(directory, target.application)).store,
          proof,
        );
      const verifySavedAssistance = async (
        target: RecoveryDatabase,
        proof: TableAssistanceSaveProof,
        fixture?: Fixture,
        directory = assistanceDirectory,
      ) => {
        await verifyTableAssistanceSave(
          (await assistanceDriver.packagedCellRuntime(directory, target.application)).store,
          proof,
        );
        const s = proof.assistance.subject;
        const runtime = await assistanceDriver.packagedCellRuntime(directory, target.application);
        for (const span of proof.provenance.spans)
          assert.deepEqual(
            await runtime.workbench.getEvidence(
              s.actorId,
              s.matterId,
              s.rowDocumentVersionId,
              span.id,
            ),
            span,
          );
        if (fixture) {
          const actor = fixture.colleague.id;
          assert.ok(await runtime.workbench.getDocument(actor, s.matterId, s.rowDocumentVersionId));
          assert.equal(
            await runtime.store.saveHistory(
              actor,
              s.matterId,
              s.tableId,
              s.rowDocumentVersionId,
              s.criterionId,
            ),
            null,
          );
          for (const span of proof.provenance.spans) {
            assert.equal(
              await runtime.workbench.getEvidence(
                actor,
                s.matterId,
                s.rowDocumentVersionId,
                span.id,
              ),
              null,
            );
            assert.equal(
              await runtime.workbench.getEvidenceBinding(
                actor,
                s.matterId,
                s.rowDocumentVersionId,
                span.id,
              ),
              null,
            );
            assert.equal(
              (
                await runtime.workbench.listEvidence(actor, s.matterId, s.rowDocumentVersionId)
              ).some((value) => value.id === span.id),
              false,
            );
          }
        }
      };
      const createBatch = async (
        target: RecoveryDatabase,
        f: Fixture,
        assistance: TableAssistanceProof,
        directory = assistanceDirectory,
      ) => {
        assert.ok(f.library);
        const runtime = await assistanceDriver.packagedCellRuntime(directory, target.application);
        const table = await createTableAssistanceBatchProofTable(
          runtime.tables,
          f.f.principal.id,
          f.library.table,
        );
        f.library.workflow.counts.criteria++;
        f.library.workflow.counts.tables++;
        const profile = await assistanceDriver.packagedCellProfile(
          directory,
          'synthetic-packaged-batch',
        );
        await assistanceDriver.grantPackagedCellPolicy(
          directory,
          target.owner,
          profile,
          assistanceDriver.packagedCellSubject(f.f.principal.id, table),
          f.f.principal.firmId,
        );
        const proof = await withProtectedTableAssistanceRuns(
          target.application,
          [assistance.queuedRunId],
          () =>
            exerciseTableAssistanceBatch({
              ...runtime,
              otherProfiles: [f.f.profile],
              profile,
              actorId: f.f.principal.id,
              table,
              receipt: (prepared) => assistanceDriver.packagedCellReceipt(prepared, profile),
            }),
        );
        await verifyAssistance(target, assistance, directory);
        return proof;
      };
      const verifyBatch = async (
        target: RecoveryDatabase,
        batch: TableAssistanceBatchProof,
        directory = assistanceDirectory,
      ) => {
        const runtime = await assistanceDriver.packagedCellRuntime(directory, target.application);
        await verifyTableAssistanceBatch(runtime.store, batch);
        await verifyTableAssistanceBatchRecords(target.application, batch);
        const table = await runtime.tables.getTable(batch.actorId, batch.matterId, batch.tableId);
        assert.ok(table);
        assert.ok(
          table.cells.every((cell) => cell.revision === 0 && cell.answer.state === 'unanswered'),
        );
      };
      const matterDriver = (await import(
        pathToFileURL(join(projectRoot, 'scripts/self-host-matter-assistant.mjs')).href
      )) as {
        packagedMatterProfile: (directory: string) => Promise<ConfiguredProcessor>;
        packagedMatterRuntime: (
          directory: string,
          pool: pg.Pool,
        ) => Promise<{
          store: MatterAssistantStore & MatterAssistantWorkerStore;
          decodeReceipt: MatterAssistantReceiptDecoder;
        }>;
        packagedMatterReceipt: (
          prepared: PreparedMatterAssistant,
          profile: ConfiguredProcessor,
        ) => ModelReviewReceipt;
        grantPackagedMatterPolicy: (
          directory: string,
          owner: pg.Pool,
          profile: ConfiguredProcessor,
          subject: MatterAssistantProofSubject,
          firmId: string,
        ) => Promise<void>;
      };
      const createMatter = async (
        target: RecoveryDatabase,
        f: Fixture,
        directory = assistanceDirectory,
      ): Promise<MatterAssistantProof> => {
        const runtime = await matterDriver.packagedMatterRuntime(directory, target.application);
        const profile = await matterDriver.packagedMatterProfile(directory);
        const subject = {
          actorId: f.f.principal.id,
          matterId: f.f.matter.id,
          sources: f.f.sources.map((source) => ({
            documentVersionId: source.documentVersionId,
            documentContentSha256: source.documentVersion.contentSha256,
            extractionVersionId: source.extractionVersionId,
            extractionTextSha256: source.extractionVersion.textSha256,
          })),
        };
        await matterDriver.grantPackagedMatterPolicy(
          directory,
          target.owner,
          profile,
          subject,
          f.f.principal.firmId,
        );
        const value = await exerciseMatterAssistant({
          ...runtime,
          ...subject,
          profile,
          receipt: matterDriver.packagedMatterReceipt,
        });
        // A declared digest alone is insufficient: corrupt read projections must fail verification.
        const corruptResult = new Proxy(runtime.store, {
          get(target, key) {
            if (key === 'getResult')
              return async (...args: Parameters<typeof target.getResult>) => {
                const result = await target.getResult(...args);
                return result ? { ...result, answer: 'Owned corrupt restored answer' } : null;
              };
            const member = Reflect.get(target, key, target) as unknown;
            return typeof member === 'function' ? (member.bind(target) as unknown) : member;
          },
        });
        await assert.rejects(verifyMatterAssistant(corruptResult, value));
        for (const noteId of [value.derivedNoteId, value.manualNoteId]) {
          const corruptNote = new Proxy(runtime.store, {
            get(target, key) {
              if (key === 'getNote')
                return async (...args: Parameters<typeof target.getNote>) => {
                  const note = await target.getNote(...args);
                  return note && note.id === noteId
                    ? {
                        ...note,
                        versions: note.versions.map((version) => ({
                          ...version,
                          body: 'Owned corrupt restored prose',
                        })),
                      }
                    : note;
                };
              const member = Reflect.get(target, key, target) as unknown;
              return typeof member === 'function' ? (member.bind(target) as unknown) : member;
            },
          });
          await assert.rejects(verifyMatterAssistant(corruptNote, value));
        }
        return value;
      };
      const verifyMatter = async (
        target: RecoveryDatabase,
        value: MatterAssistantProof,
        directory = assistanceDirectory,
      ) => {
        const runtime = await matterDriver.packagedMatterRuntime(directory, target.application);
        await verifyMatterAssistant(runtime.store, value);
        const hold = await target.application.query(
          'SELECT 1 FROM workbench.matter_assistant_budget_holds b JOIN workbench.matter_assistant_dispatches d ON d.invocation_id=b.invocation_id WHERE d.run_id=$1',
          [value.unknownRunId],
        );
        assert.equal(hold.rowCount, 1);
      };
      const tools = await recoveryTools(admin);
      const baseline = await baselineArtifact(privateDirectory);
      const baseline13 = await baselineArtifact(privateDirectory, 13);
      const baseline14 = await baselineArtifact(privateDirectory, 14);
      // Preserve the original schema14 constructor proof as well as the complete fixture closures.
      await baselineReviewRepositories(privateDirectory);
      const baseline15 = await baselineArtifact(privateDirectory, 15);
      const baseline16 = await baselineArtifact(privateDirectory, 16);
      const baseline17 = await baselineArtifact(privateDirectory, 17);
      const baseline18 = await baselineArtifact(privateDirectory, 18);
      const baseline19 = await baselineArtifact(privateDirectory, 19);
      const baseline20 = await baselineArtifact(privateDirectory, 20);
      const baseline21 = await baselineArtifact(privateDirectory, 21);
      const baseline22 = await baselineArtifact(privateDirectory, 22);
      const baseline23 = await baselineArtifact(privateDirectory, 23);
      const baseline24 = await baselineArtifact(privateDirectory, 24);
      const runtime14 = await baselineFixtureRuntime(privateDirectory, 14);
      const runtime15 = await baselineFixtureRuntime(privateDirectory, 15);
      const runtime16 = await baselineFixtureRuntime(privateDirectory, 16);
      const runtime17 = await baselineFixtureRuntime(privateDirectory, 17);
      const runtime18 = await baselineFixtureRuntime(privateDirectory, 18);
      const runtime19 = await baselineFixtureRuntime(privateDirectory, 19);
      const runtime20 = await baselineFixtureRuntime(privateDirectory, 20);
      const runtime21 = await baselineFixtureRuntime(privateDirectory, 21);
      const runtime22 = await baselineFixtureRuntime(privateDirectory, 22);
      const runtime23 = await baselineFixtureRuntime(privateDirectory, 23);
      const runtime24 = await baselineFixtureRuntime(privateDirectory, 24);
      const historical20 = runtime20.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const historical19 = runtime19.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const historical18 = runtime18.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const historical17 = runtime17.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const historical16 = runtime16.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const historical14 = runtime14.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const historical15 = runtime15.fixtures as {
        fixture: typeof fixture;
        verifyFixture: typeof verifyFixture;
      };
      const library14 = runtime14.library as {
        createGovernedLibraryRecovery: typeof createGovernedLibraryRecovery;
        verifyGovernedLibraryRecovery: typeof verifyGovernedLibraryRecovery;
      };
      assert.ok(baseline14.inspectDatabasePreflight);
      assert.ok(baseline13.inspectDatabasePreflight);
      const source = await createTarget();
      await currentMigrate(source.owner);
      await currentPrepareRole(source.owner);
      const currentFixture = await fixture(source.owner, source.application, true, true);
      const currentAssistance = await createAssistance(
        source,
        currentFixture,
        assistanceDirectory,
        true,
      );
      const currentSave = await saveAssistance(source, currentAssistance);
      const currentBatch = await createBatch(source, currentFixture, currentAssistance);
      await verifyBatch(source, currentBatch);
      const currentMatter = await createMatter(source, currentFixture);
      const original = await databaseFingerprint(source.owner);
      for (const table of [
        'extraction_fidelity_reviews',
        'candidate_preparations',
        'candidate_produced',
        'candidate_artifacts',
        'candidate_comparisons',
        'candidate_observations',
        'assessment_contexts',
        'assessment_results',
        'assessment_result_spans',
        'assessment_publications',
        'assessment_promotions',
        'criteria_library_publishers',
        'criteria_library_adoptions',
        'firm_criteria_items',
        'firm_criteria_versions',
        'firm_criteria_publication_events',
        'table_assistance_runs',
        'table_assistance_dispatches',
        'table_assistance_budget_holds',
        'table_assistance_receipts',
        'table_assistance_results',
        'table_assistance_operations',
        'table_assistance_uncertainties',
        'table_assistance_saves',
        'table_assistance_saved_spans',
        'table_assistance_batches',
        'table_assistance_batch_items',
        'table_assistance_batch_operations',
      ])
        assert.ok((original.counts[table] ?? 0) > 0, `Recovery fixture must populate ${table}`);
      const originalPrivileges = await privilegeFingerprint(source.owner);
      const archive = join(privateDirectory, 'current.dump');
      const backup = await dumpDatabase(admin, source, tools, archive);
      await chmod(archive, 0o600);
      measurements.backup = backup;
      measurements.currentCounts = original.counts;
      measurements.originalStateSha256 = original.sha256;
      measurements.toolVersion = tools.version;
      measurements.postgresDatabaseBytes = Number(
        (
          await source.owner.query<{ bytes: string }>(
            'SELECT pg_database_size(current_database())::text AS bytes',
          )
        ).rows[0]!.bytes,
      );
      await proof(
        'archive checksum and nonempty-target refusal happen before mutation',
        async () => {
          const empty = await createTarget();
          const corrupt = join(privateDirectory, 'truncated.dump');
          await writeFile(corrupt, (await readFile(archive)).subarray(0, 80), { mode: 0o600 });
          await assert.rejects(
            restoreDatabase(admin, empty, tools, corrupt, backup.sha256),
            /integrity mismatch/,
          );
          await empty.owner.query('CREATE SCHEMA owned_nonempty');
          await assert.rejects(
            restoreDatabase(admin, empty, tools, archive, backup.sha256),
            /no application schema/,
          );
          assert.equal(
            (
              await empty.owner.query<{ retained: boolean }>(
                "SELECT to_regnamespace('owned_nonempty') IS NOT NULL AS retained",
              )
            ).rows[0]?.retained,
            true,
          );
          assert.equal(
            (
              await empty.owner.query<{ absent: boolean }>(
                "SELECT to_regnamespace('workbench') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          const invalid = await createTarget();
          await assert.rejects(
            restoreDatabase(admin, invalid, tools, corrupt, sha256(await readFile(corrupt))),
          );
          assert.equal(
            (
              await invalid.owner.query<{ absent: boolean }>(
                "SELECT to_regnamespace('workbench') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
        },
      );
      await proof(
        'fresh restore preserves rows, ownership, grants, exact evidence and current authority',
        async () => {
          const restored = await createTarget();
          measurements.restoreMilliseconds = await restoreDatabase(
            admin,
            restored,
            tools,
            archive,
            backup.sha256,
          );
          const start = performance.now();
          assert.deepEqual(await databaseFingerprint(restored.owner), original);
          assert.equal(await privilegeFingerprint(restored.owner), originalPrivileges);
          assert.equal((await currentPreflight(restored.application)).status, 'compatible');
          await verifyFixture(restored, currentFixture);
          await verifyAssistance(restored, currentAssistance);
          await verifySavedAssistance(restored, currentSave, currentFixture);
          await verifyBatch(restored, currentBatch);
          await verifyMatter(restored, currentMatter);
          measurements.verifyMilliseconds = performance.now() - start;
          measurements.restoredDatabaseBytes = Number(
            (
              await restored.owner.query<{ bytes: string }>(
                'SELECT pg_database_size(current_database())::text AS bytes',
              )
            ).rows[0]!.bytes,
          );
          await restored.owner.query(
            'GRANT UPDATE ON workbench.document_versions TO legal_workbench_app',
          );
          assert.equal((await currentPreflight(restored.application)).status, 'role-refused');
          await restored.owner.query(
            'REVOKE UPDATE ON workbench.document_versions FROM legal_workbench_app',
          );
          assert.equal((await currentPreflight(restored.application)).status, 'compatible');
          await restored.owner.query(
            "UPDATE workbench.schema_migrations SET sha256='drift' WHERE version=1",
          );
          assert.equal(
            (await currentPreflight(restored.application)).status,
            'schema-incompatible',
          );
          const changedLedger = await databaseFingerprint(restored.owner);
          await assert.rejects(currentMigrate(restored.owner), /migration history/);
          assert.deepEqual(await databaseFingerprint(restored.owner), changedLedger);
          await restored.owner.query(
            'UPDATE workbench.schema_migrations SET sha256=$1 WHERE version=1',
            [MIGRATION_MANIFEST[0]!.sha256],
          );
          await restored.owner.query('DELETE FROM workbench.schema_migrations WHERE version=2');
          const gappedLedger = await databaseFingerprint(restored.owner);
          await assert.rejects(currentMigrate(restored.owner), /migration history/);
          assert.deepEqual(await databaseFingerprint(restored.owner), gappedLedger);
        },
      );
      await proof(
        'pinned schema12 source, failed transactional13 upgrade and fresh recovery point succeed',
        async () => {
          const old = await createTarget();
          await baseline.migrate(old.owner);
          await baseline.prepareApplicationRole(old.owner);
          // This unpublished baseline predates preflight's ledger-read grant. A permission
          // error is unavailable, not evidence that the inspector established a schema mismatch.
          assert.equal((await currentPreflight(old.application)).status, 'unavailable');
          assert.equal(
            (
              await old.owner.query<{ allowed: boolean }>(
                "SELECT has_table_privilege('legal_workbench_app','workbench.schema_migrations','SELECT') AS allowed",
              )
            ).rows[0]?.allowed,
            false,
          );
          // Explicit fixture-operator compatibility setup, before freezing the recovery point.
          await old.owner.query(
            'GRANT SELECT ON workbench.schema_migrations TO legal_workbench_app',
          );
          assert.equal((await currentPreflight(old.application)).status, 'schema-incompatible');
          const beforeFixture = await historical14.fixture(
            old.owner,
            old.application,
            false,
            false,
          );
          const before = await databaseFingerprint(old.owner);
          const preservedTables = Object.keys(before.counts).filter(
            (name) => name !== 'schema_migrations',
          );
          const beforeUpgradeData = await databaseFingerprint(old.owner, preservedTables);
          const ledger = await old.owner.query(
            'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
          );
          assert.deepEqual(ledger.rows, MIGRATION_MANIFEST.slice(0, 12));
          const recoveryPoint = join(privateDirectory, 'schema12.dump');
          const oldBackup = await dumpDatabase(admin, old, tools, recoveryPoint);
          await chmod(recoveryPoint, 0o600);
          await old.owner
            .query(`CREATE FUNCTION public.owned_fail_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.review_tables') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-migration failure'; END IF; END $$;
        CREATE EVENT TRIGGER owned_fail_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_upgrade()`);
          await assert.rejects(baseline13.migrate(old.owner), /Owned mid-migration failure/);
          assert.deepEqual(await databaseFingerprint(old.owner), before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.review_criteria_sets') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_upgrade;DROP FUNCTION public.owned_fail_upgrade()',
          );
          const recovered = await createTarget();
          measurements.schema12RestoreMilliseconds = await restoreDatabase(
            admin,
            recovered,
            tools,
            recoveryPoint,
            oldBackup.sha256,
          );
          assert.deepEqual(await databaseFingerprint(recovered.owner), before);
          const start = performance.now();
          await baseline13.migrate(recovered.owner);
          await baseline13.prepareApplicationRole(recovered.owner);
          measurements.historicalSchema12To13UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(recovered.owner, preservedTables),
            beforeUpgradeData,
          );
          assert.equal(
            (await baseline13.inspectDatabasePreflight!(recovered.application)).status,
            'compatible',
          );
          assert.equal(
            (await currentPreflight(recovered.application)).status,
            'schema-incompatible',
          );
          assert.deepEqual(
            (
              await recovered.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 13),
          );
          await historical14.verifyFixture(recovered, beforeFixture);
          measurements.historicalSchema12BaselineCommit = baseline.commit;
          measurements.schema12Backup = oldBackup;
        },
      );
      await proof(
        'populated schema13 upgrade refuses partial14, restores its recovery point and preserves publication/adoption after fresh14 restore',
        async () => {
          const old = await createTarget();
          await baseline13.migrate(old.owner);
          await baseline13.prepareApplicationRole(old.owner);
          assert.equal(
            (await baseline13.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal((await currentPreflight(old.application)).status, 'schema-incompatible');
          const previousFixture = await historical14.fixture(
            old.owner,
            old.application,
            true,
            false,
          );
          const before = await databaseFingerprint(old.owner);
          const retainedTables = Object.keys(before.counts).filter(
            (name) => name !== 'schema_migrations',
          );
          const retainedData = await databaseFingerprint(old.owner, retainedTables);
          assert.deepEqual(
            (
              await old.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 13),
          );
          const archive13 = join(privateDirectory, 'schema13.dump');
          const backup13 = await dumpDatabase(admin, old, tools, archive13);
          await old.owner
            .query(`CREATE FUNCTION public.owned_fail_library_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.criteria_library_publishers') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-library migration failure'; END IF; END $$;
            CREATE EVENT TRIGGER owned_fail_library_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_library_upgrade()`);
          await assert.rejects(
            baseline14.migrate(old.owner),
            /Owned mid-library migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.criteria_library_publishers') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_library_upgrade;DROP FUNCTION public.owned_fail_library_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema13RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            archive13,
            backup13.sha256,
          );
          assert.deepEqual(await databaseFingerprint(upgraded.owner), before);
          const start = performance.now();
          await baseline14.migrate(upgraded.owner);
          await baseline14.prepareApplicationRole(upgraded.owner);
          measurements.upgradeMilliseconds = performance.now() - start;
          assert.deepEqual(await databaseFingerprint(upgraded.owner, retainedTables), retainedData);
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 14),
          );
          assert.equal(
            (await baseline14.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          const library = await library14.createGovernedLibraryRecovery(
            upgraded.owner,
            upgraded.application,
            {
              principalId: previousFixture.f.principal.id,
              firmId: previousFixture.f.principal.firmId,
              matterId: previousFixture.f.matter.id,
              documentVersionId: previousFixture.f.documentVersion.id,
            },
          );
          const complete14 = await databaseFingerprint(upgraded.owner);
          const privileges14 = await privilegeFingerprint(upgraded.owner);
          const archive14 = join(privateDirectory, 'upgraded-schema14.dump');
          const backup14 = await dumpDatabase(admin, upgraded, tools, archive14);
          const restored14 = await createTarget();
          await restoreDatabase(admin, restored14, tools, archive14, backup14.sha256);
          assert.deepEqual(await databaseFingerprint(restored14.owner), complete14);
          assert.equal(await privilegeFingerprint(restored14.owner), privileges14);
          assert.equal(
            (await baseline14.inspectDatabasePreflight!(restored14.application)).status,
            'compatible',
          );
          await library14.verifyGovernedLibraryRecovery(
            restored14.owner,
            restored14.application,
            library,
          );
          await historical14.verifyFixture(restored14, previousFixture);
          measurements.baselineCommit = baseline13.commit;
          measurements.schema13Backup = backup13;
          measurements.upgradedSchema14Backup = backup14;
          measurements.retainedSchema13DataSha256 = retainedData.sha256;
          measurements.upgradedSchema14StateSha256 = complete14.sha256;
        },
      );
      await proof(
        'populated schema14 upgrade refuses partial15 and restores its exact recovery point before successful15 fresh restore',
        async () => {
          const old = await createTarget();
          await baseline14.migrate(old.owner);
          await baseline14.prepareApplicationRole(old.owner);
          assert.equal(
            (await baseline14.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal((await currentPreflight(old.application)).status, 'schema-incompatible');
          const previousFixture = await historical14.fixture(
            old.owner,
            old.application,
            true,
            true,
          );
          const before = await databaseFingerprint(old.owner);
          const retainedTables = Object.keys(before.counts).filter(
            (name) => name !== 'schema_migrations',
          );
          const retained = await databaseFingerprint(old.owner, retainedTables);
          assert.deepEqual(
            (
              await old.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 14),
          );
          const archive14 = join(privateDirectory, 'schema14.dump');
          const backup14 = await dumpDatabase(admin, old, tools, archive14);
          await old.owner
            .query(`CREATE FUNCTION public.owned_fail_table_assistance_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.table_assistance_receipts') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-assistance migration failure'; END IF; END $$;
            CREATE EVENT TRIGGER owned_fail_table_assistance_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_table_assistance_upgrade()`);
          await assert.rejects(
            baseline15.migrate(old.owner),
            /Owned mid-assistance migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.table_assistance_runs') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_table_assistance_upgrade;DROP FUNCTION public.owned_fail_table_assistance_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema14RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            archive14,
            backup14.sha256,
          );
          assert.deepEqual(await databaseFingerprint(upgraded.owner), before);
          const start = performance.now();
          await baseline15.migrate(upgraded.owner);
          await baseline15.prepareApplicationRole(upgraded.owner);
          measurements.schema14To15UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(await databaseFingerprint(upgraded.owner, retainedTables), retained);
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 15),
          );
          assert.equal(
            (await baseline15.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          await historical15.verifyFixture(upgraded, previousFixture, false);
          const assistance = await createAssistance(upgraded, previousFixture, runtime15.directory);
          const complete15 = await databaseFingerprint(upgraded.owner);
          const privileges15 = await privilegeFingerprint(upgraded.owner);
          const archive15 = join(privateDirectory, 'upgraded-schema15.dump');
          const backup15 = await dumpDatabase(admin, upgraded, tools, archive15);
          const restored15 = await createTarget();
          await restoreDatabase(admin, restored15, tools, archive15, backup15.sha256);
          assert.deepEqual(await databaseFingerprint(restored15.owner), complete15);
          assert.equal(await privilegeFingerprint(restored15.owner), privileges15);
          assert.equal(
            (await baseline15.inspectDatabasePreflight!(restored15.application)).status,
            'compatible',
          );
          await historical15.verifyFixture(restored15, previousFixture);
          await verifyAssistance(restored15, assistance, runtime15.directory);
          measurements.schema14BaselineCommit = baseline14.commit;
          measurements.schema14Backup = backup14;
          measurements.upgradedSchema15Backup = backup15;
          measurements.retainedSchema14DataSha256 = retained.sha256;
          measurements.upgradedSchema15StateSha256 = complete15.sha256;
          measurements.tableAssistance = {
            runs: 4,
            validatedResults: 1,
            unknownOutcomes: 1,
            embeddedCitations: assistance.spanIds.length,
            resultSha256: assistance.resultSha256,
          };
        },
      );
      await proof(
        'populated schema15 upgrade refuses partial16 and restores its exact recovery point before successful16 human-save fresh restore',
        async () => {
          const old = await createTarget();
          await baseline15.migrate(old.owner);
          await baseline15.prepareApplicationRole(old.owner);
          assert.equal(
            (await baseline15.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline16.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          const previousFixture = await historical15.fixture(
            old.owner,
            old.application,
            true,
            true,
          );
          const assistance = await createAssistance(
            old,
            previousFixture,
            runtime15.directory,
            true,
          );
          const before = await databaseFingerprint(old.owner);
          const retainedTables = Object.keys(before.counts).filter(
            (name) => name !== 'schema_migrations',
          );
          const retained = await databaseFingerprint(old.owner, retainedTables);
          assert.deepEqual(
            (
              await old.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 15),
          );
          const archive15 = join(privateDirectory, 'schema15.dump');
          const backup15 = await dumpDatabase(admin, old, tools, archive15);
          await old.owner
            .query(`CREATE FUNCTION public.owned_fail_table_assistance_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.table_assistance_saved_spans') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-human-save migration failure'; END IF; END $$;
            CREATE EVENT TRIGGER owned_fail_table_assistance_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_table_assistance_upgrade()`);
          await assert.rejects(
            baseline16.migrate(old.owner),
            /Owned mid-human-save migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.table_assistance_saves') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_table_assistance_upgrade;DROP FUNCTION public.owned_fail_table_assistance_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema15RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            archive15,
            backup15.sha256,
          );
          assert.deepEqual(await databaseFingerprint(upgraded.owner), before);
          const start = performance.now();
          await baseline16.migrate(upgraded.owner);
          await baseline16.prepareApplicationRole(upgraded.owner);
          measurements.schema15To16UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(await databaseFingerprint(upgraded.owner, retainedTables), retained);
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 16),
          );
          assert.equal(
            (await baseline16.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          await historical16.verifyFixture(upgraded, previousFixture, false);
          await verifyAssistance(upgraded, assistance, runtime16.directory);
          const saved = await saveAssistance(upgraded, assistance, runtime16.directory);
          const complete16 = await databaseFingerprint(upgraded.owner);
          const privileges16 = await privilegeFingerprint(upgraded.owner);
          const archive16 = join(privateDirectory, 'upgraded-schema16.dump');
          const backup16 = await dumpDatabase(admin, upgraded, tools, archive16);
          const restored16 = await createTarget();
          await restoreDatabase(admin, restored16, tools, archive16, backup16.sha256);
          assert.deepEqual(await databaseFingerprint(restored16.owner), complete16);
          assert.equal(await privilegeFingerprint(restored16.owner), privileges16);
          assert.equal(
            (await baseline16.inspectDatabasePreflight!(restored16.application)).status,
            'compatible',
          );
          await historical16.verifyFixture(restored16, previousFixture);
          await verifySavedAssistance(restored16, saved, previousFixture, runtime16.directory);
          measurements.schema15BaselineCommit = baseline15.commit;
          measurements.schema15Backup = backup15;
          measurements.upgradedSchema16Backup = backup16;
          measurements.retainedSchema15DataSha256 = retained.sha256;
          measurements.upgradedSchema16StateSha256 = complete16.sha256;
          measurements.humanSave = {
            provenanceId: saved.provenance.id,
            answerVersion: saved.provenance.answerVersion,
            lostAcknowledgementReplay: 'passed',
          };
          measurements.tableAssistance = {
            runs: 4,
            validatedResults: 1,
            unknownOutcomes: 1,
            embeddedCitations: assistance.spanIds.length,
            resultSha256: assistance.resultSha256,
          };
        },
      );
      await proof(
        'populated schema16 upgrade refuses partial17 and restores its exact recovery point before successful17 batch fresh restore',
        async () => {
          const old = await createTarget();
          await baseline16.migrate(old.owner);
          await baseline16.prepareApplicationRole(old.owner);
          assert.equal(
            (await baseline16.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline17.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          const previousFixture = await historical16.fixture(
            old.owner,
            old.application,
            true,
            true,
          );
          const assistance = await createAssistance(
            old,
            previousFixture,
            runtime16.directory,
            true,
          );
          const saved = await saveAssistance(old, assistance, runtime16.directory);
          await verifySavedAssistance(old, saved, previousFixture, runtime16.directory);
          const before = await databaseFingerprint(old.owner);
          const retainedTables = Object.keys(before.counts).filter(
            (name) => name !== 'schema_migrations',
          );
          const retained = await databaseFingerprint(old.owner, retainedTables);
          assert.deepEqual(
            (
              await old.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 16),
          );
          const archive16 = join(privateDirectory, 'schema16.dump');
          const backup16 = await dumpDatabase(admin, old, tools, archive16);
          await old.owner
            .query(`CREATE FUNCTION public.owned_fail_table_assistance_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.table_assistance_batch_items') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-batch migration failure'; END IF; END $$;
            CREATE EVENT TRIGGER owned_fail_table_assistance_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_table_assistance_upgrade()`);
          await assert.rejects(baseline17.migrate(old.owner), /Owned mid-batch migration failure/);
          assert.deepEqual(await databaseFingerprint(old.owner), before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.table_assistance_batches') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_table_assistance_upgrade;DROP FUNCTION public.owned_fail_table_assistance_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema16RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            archive16,
            backup16.sha256,
          );
          assert.deepEqual(await databaseFingerprint(upgraded.owner), before);
          const start = performance.now();
          await baseline17.migrate(upgraded.owner);
          await baseline17.prepareApplicationRole(upgraded.owner);
          measurements.schema16To17UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(await databaseFingerprint(upgraded.owner, retainedTables), retained);
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 17),
          );
          assert.equal(
            (await baseline17.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          await historical17.verifyFixture(upgraded, previousFixture, false);
          await verifySavedAssistance(upgraded, saved, previousFixture, runtime17.directory);
          const batch = await createBatch(
            upgraded,
            previousFixture,
            assistance,
            runtime17.directory,
          );
          await verifyBatch(upgraded, batch, runtime17.directory);
          const complete17 = await databaseFingerprint(upgraded.owner);
          const privileges17 = await privilegeFingerprint(upgraded.owner);
          const archive17 = join(privateDirectory, 'upgraded-schema17.dump');
          const backup17 = await dumpDatabase(admin, upgraded, tools, archive17);
          const restored17 = await createTarget();
          await restoreDatabase(admin, restored17, tools, archive17, backup17.sha256);
          assert.deepEqual(await databaseFingerprint(restored17.owner), complete17);
          assert.equal(await privilegeFingerprint(restored17.owner), privileges17);
          assert.equal(
            (await baseline17.inspectDatabasePreflight!(restored17.application)).status,
            'compatible',
          );
          await historical17.verifyFixture(restored17, previousFixture);
          await verifySavedAssistance(restored17, saved, previousFixture, runtime17.directory);
          await verifyBatch(restored17, batch, runtime17.directory);
          measurements.tableAssistanceBatch = {
            id: batch.input.batchId,
            children: 3,
            completed: 1,
            unknown: 1,
            cancelled: 1,
            lostAcknowledgementReplay: 'passed',
          };
          schema17Checkpoint = {
            fixture: previousFixture,
            assistance,
            saved,
            batch,
            before: complete17,
            // The recovery verifier intentionally reclaims an expired ingestion lease on its
            // restored target. Pin the original dump's source before those verification effects.
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete17.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive17,
            backup: backup17,
          };
          measurements.schema16BaselineCommit = baseline16.commit;
          measurements.schema16Backup = backup16;
          measurements.upgradedSchema17Backup = backup17;
          measurements.retainedSchema16DataSha256 = retained.sha256;
          measurements.upgradedSchema17StateSha256 = complete17.sha256;
          measurements.humanSave = {
            provenanceId: saved.provenance.id,
            answerVersion: saved.provenance.answerVersion,
            lostAcknowledgementReplay: 'passed',
          };
          measurements.tableAssistance = {
            runs: 4,
            validatedResults: 1,
            unknownOutcomes: 1,
            embeddedCitations: assistance.spanIds.length,
            resultSha256: assistance.resultSha256,
          };
        },
      );
      await proof(
        'original populated schema17 refuses partial18 and upgrades/restores exact assistant results and human note history',
        async () => {
          assert.ok(schema17Checkpoint, 'The genuine original17 recovery point is required');
          const checkpoint = schema17Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline17.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline18.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          await old.owner
            .query(`CREATE FUNCTION public.owned_fail_matter_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.matter_note_versions') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-matter migration failure'; END IF; END $$;
            CREATE EVENT TRIGGER owned_fail_matter_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_matter_upgrade()`);
          await assert.rejects(baseline18.migrate(old.owner), /Owned mid-matter migration failure/);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.matter_assistant_runs') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_matter_upgrade;DROP FUNCTION public.owned_fail_matter_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema17RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          assert.deepEqual(await databaseFingerprint(upgraded.owner), checkpoint.before);
          const start = performance.now();
          await baseline18.migrate(upgraded.owner);
          await baseline18.prepareApplicationRole(upgraded.owner);
          measurements.schema17To18UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 18),
          );
          assert.equal(
            (await baseline18.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          await historical18.verifyFixture(upgraded, checkpoint.fixture, false);
          await verifySavedAssistance(
            upgraded,
            checkpoint.saved,
            checkpoint.fixture,
            runtime18.directory,
          );
          await verifyBatch(upgraded, checkpoint.batch, runtime18.directory);
          const matter = await createMatter(upgraded, checkpoint.fixture, runtime18.directory);
          await verifyMatter(upgraded, matter, runtime18.directory);
          const complete18 = await databaseFingerprint(upgraded.owner),
            privileges18 = await privilegeFingerprint(upgraded.owner);
          const archive18 = join(privateDirectory, 'upgraded-schema18.dump');
          const backup18 = await dumpDatabase(admin, upgraded, tools, archive18);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive18, backup18.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete18);
          assert.equal(await privilegeFingerprint(restored.owner), privileges18);
          assert.equal(
            (await baseline18.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          await historical18.verifyFixture(restored, checkpoint.fixture);
          await verifySavedAssistance(
            restored,
            checkpoint.saved,
            checkpoint.fixture,
            runtime18.directory,
          );
          await verifyBatch(restored, checkpoint.batch, runtime18.directory);
          await verifyMatter(restored, matter, runtime18.directory);
          schema18Checkpoint = {
            ...checkpoint,
            matter,
            before: complete18,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete18.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive18,
            backup: backup18,
          };
          measurements.schema17BaselineCommit = baseline17.commit;
          measurements.schema17Backup = checkpoint.backup;
          measurements.upgradedSchema18Backup = backup18;
          measurements.retainedSchema17DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema18StateSha256 = complete18.sha256;
          measurements.matterAssistant = {
            runs: 4,
            completed: 1,
            queued: 1,
            unknown: 1,
            cancelled: 1,
            resultSha256: matter.resultSha256,
            noteVersions: 2,
            manualNotes: 1,
            exactOriginAndSources: 'passed',
            lostAcknowledgementReplay: 'passed',
          };
        },
      );
      await proof(
        'original populated schema18 rolls back partial19 and preserves search projections and ordinary evidence through upgrade and fresh restore',
        async () => {
          assert.ok(schema18Checkpoint, 'The genuine original18 recovery point is required');
          const checkpoint = schema18Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline18.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline19.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          await old.owner.query(
            `CREATE FUNCTION public.owned_fail_search_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.source_search_passages') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-search migration failure'; END IF; END $$; CREATE EVENT TRIGGER owned_fail_search_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_search_upgrade()`,
          );
          await assert.rejects(baseline19.migrate(old.owner), /Owned mid-search migration failure/);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.source_search_projections') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_search_upgrade;DROP FUNCTION public.owned_fail_search_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema18RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          const start = performance.now();
          await baseline19.migrate(upgraded.owner);
          await baseline19.prepareApplicationRole(upgraded.owner);
          measurements.schema18To19UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 19),
          );
          assert.equal(
            (await baseline19.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          await historical19.verifyFixture(upgraded, checkpoint.fixture, false);
          await verifySavedAssistance(
            upgraded,
            checkpoint.saved,
            checkpoint.fixture,
            runtime19.directory,
          );
          await verifyBatch(upgraded, checkpoint.batch, runtime19.directory);
          await verifyMatter(upgraded, checkpoint.matter, runtime19.directory);
          const runtime = async (target: RecoveryDatabase) => {
            const [search, source] = await Promise.all([
              import(
                pathToFileURL(
                  join(
                    runtime19.directory,
                    'apps/server/dist/infrastructure/postgres/source-search-repository.js',
                  ),
                ).href
              ) as Promise<{ SourceSearchRepository: typeof SourceSearchRepository }>,
              import(
                pathToFileURL(
                  join(
                    runtime19.directory,
                    'apps/server/dist/infrastructure/postgres/repository.js',
                  ),
                ).href
              ) as Promise<{ WorkbenchRepository: typeof WorkbenchRepository }>,
            ]);
            return {
              store: new search.SourceSearchRepository(target.application),
              workbench: new source.WorkbenchRepository(target.application),
            };
          };
          const sourceRuntime = await runtime(upgraded);
          const beforeSearch = await sourceRuntime.store.search(
            checkpoint.fixture.f.principal.id,
            checkpoint.fixture.f.matter.id,
            { query: 'notice' },
          );
          assert.ok(beforeSearch);
          assert.ok(beforeSearch.coverage.pending > 0);
          const search = await exerciseSourceSearch(
            sourceRuntime.store,
            sourceRuntime.workbench,
            checkpoint.fixture.f.principal.id,
            checkpoint.fixture.f.matter.id,
          );
          await verifySourceSearch(sourceRuntime.store, sourceRuntime.workbench, search);
          // A new repository instance represents API restart against the retained exact projection.
          const restarted = await runtime(upgraded);
          await verifySourceSearch(restarted.store, restarted.workbench, search);
          const complete19 = await databaseFingerprint(upgraded.owner),
            privileges19 = await privilegeFingerprint(upgraded.owner);
          const archive19 = join(privateDirectory, 'upgraded-schema19.dump'),
            backup19 = await dumpDatabase(admin, upgraded, tools, archive19);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive19, backup19.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete19);
          assert.equal(await privilegeFingerprint(restored.owner), privileges19);
          assert.equal(
            (await baseline19.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          await historical19.verifyFixture(restored, checkpoint.fixture);
          await verifySavedAssistance(
            restored,
            checkpoint.saved,
            checkpoint.fixture,
            runtime19.directory,
          );
          await verifyBatch(restored, checkpoint.batch, runtime19.directory);
          await verifyMatter(restored, checkpoint.matter, runtime19.directory);
          const restoredRuntime = await runtime(restored);
          await verifySourceSearch(restoredRuntime.store, restoredRuntime.workbench, search);
          // Losing the disposable index retains raw evidence and canonical sources; bounded backfill repairs it.
          await restored.application.query('DELETE FROM workbench.source_search_projections');
          assert.deepEqual(
            await restoredRuntime.workbench.getEvidence(
              search.actorId,
              search.matterId,
              search.hit.documentVersionId,
              search.evidence.id,
            ),
            search.evidence,
          );
          let rebuilt = 0;
          while (await restoredRuntime.store.rebuildNext()) {
            assert.ok(++rebuilt <= 100);
          }
          await verifySourceSearch(restoredRuntime.store, restoredRuntime.workbench, search);
          schema19Checkpoint = {
            ...checkpoint,
            search,
            before: complete19,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete19.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive19,
            backup: backup19,
          };
          measurements.schema18BaselineCommit = baseline18.commit;
          measurements.schema18Backup = checkpoint.backup;
          measurements.upgradedSchema19Backup = backup19;
          measurements.retainedSchema18DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema19StateSha256 = complete19.sha256;
          measurements.sourceSearch = {
            profile: 'pg-simple-words-v1',
            pendingBackfill: 'passed',
            projectionFreshRestore: 'passed',
            projectionLossRebuild: 'passed',
            rawEvidenceId: search.evidence.id,
            exactSourceEvidence: 'passed',
          };
        },
      );
      await proof(
        'original populated schema19 rolls back partial20 and preserves immutable human evidence notes through upgrade restart and fresh restore',
        async () => {
          assert.ok(schema19Checkpoint, 'The genuine original19 recovery point is required');
          const checkpoint = schema19Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline19.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal((await currentPreflight(old.application)).status, 'schema-incompatible');
          await old.owner.query(
            `CREATE FUNCTION public.owned_fail_note_evidence_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.matter_note_evidence') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-note-evidence migration failure'; END IF; END $$; CREATE EVENT TRIGGER owned_fail_note_evidence_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_note_evidence_upgrade()`,
          );
          await assert.rejects(
            baseline20.migrate(old.owner),
            /Owned mid-note-evidence migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.matter_note_evidence') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_note_evidence_upgrade; DROP FUNCTION public.owned_fail_note_evidence_upgrade()',
          );
          const upgraded = await createTarget();
          measurements.schema19RestoreMilliseconds = await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          const start = performance.now();
          await baseline20.migrate(upgraded.owner);
          await baseline20.prepareApplicationRole(upgraded.owner);
          measurements.schema19To20UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 20),
          );
          assert.equal(
            (await baseline20.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          const runtime = async (target: RecoveryDatabase) => {
            const [notes, source, search] = await Promise.all([
              import(
                pathToFileURL(
                  join(
                    runtime20.directory,
                    'apps/server/dist/infrastructure/postgres/matter-notes.js',
                  ),
                ).href
              ) as Promise<{ MatterNotesRepository: typeof MatterNotesRepository }>,
              import(
                pathToFileURL(
                  join(
                    runtime20.directory,
                    'apps/server/dist/infrastructure/postgres/repository.js',
                  ),
                ).href
              ) as Promise<{ WorkbenchRepository: typeof WorkbenchRepository }>,
              import(
                pathToFileURL(
                  join(
                    runtime20.directory,
                    'apps/server/dist/infrastructure/postgres/source-search-repository.js',
                  ),
                ).href
              ) as Promise<{ SourceSearchRepository: typeof SourceSearchRepository }>,
            ]);
            return {
              notes: new notes.MatterNotesRepository(target.application),
              workbench: new source.WorkbenchRepository(target.application),
              search: new search.SourceSearchRepository(target.application),
            };
          };
          const current = await runtime(upgraded);
          const { actorId, matterId, evidence } = checkpoint.search;
          await verifyMatter(upgraded, checkpoint.matter, runtime20.directory);
          await verifySourceSearch(current.search, current.workbench, checkpoint.search);
          const input = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Owned human evidence note',
            body: 'Authored synthetic interpretation; inspect its exact source. No legal acceptance claim.',
            evidenceIds: [evidence.id],
          };
          const created = await current.notes.createEvidence(actorId, matterId, input);
          assert.ok(created);
          assert.equal(created.replay, false);
          assert.equal(created.note.versions[0]?.schemaVersion, 2);
          const replay = await current.notes.createEvidence(actorId, matterId, input);
          assert.ok(replay);
          assert.equal(replay.replay, true);
          assert.deepEqual(replay.receipt, created.receipt);
          const revision = {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Owned human evidence note, reviewed',
            body: 'A second authored interpretation preserves the original selected evidence.',
          };
          const revised = await current.notes.reviseV2(actorId, matterId, input.noteId, revision);
          assert.ok(revised);
          assert.equal(revised.note.latestVersion, 2);
          const expected = revised.note;
          const verify = async (target: RecoveryDatabase, searchReady = true) => {
            const r = await runtime(target);
            assert.deepEqual(await r.notes.getV2(actorId, matterId, input.noteId), expected);
            assert.equal(
              await r.notes.get(actorId, matterId, input.noteId),
              null,
              'Legacy API must not disclose schema-2 notes',
            );
            for (const version of expected.versions) {
              assert.equal(version.schemaVersion, 2);
              assert.equal(version.origin, null);
              if (version.schemaVersion !== 2) throw new Error('Expected evidence note');
              assert.deepEqual(version.evidence, [evidence]);
              assert.equal(version.sources.length, 1);
              assert.equal(version.sources[0]?.documentVersionId, evidence.documentVersionId);
              assert.equal(version.sources[0]?.extractionVersionId, evidence.extractionVersionId);
            }
            const source = await r.notes.sourceV2(
              actorId,
              matterId,
              input.noteId,
              evidence.documentVersionId,
            );
            assert.ok(source);
            assert.equal(source.extraction.id, evidence.extractionVersionId);
            assert.equal(
              Buffer.from(source.extraction.normalizedText)
                .subarray(evidence.startByte, evidence.endByte)
                .toString('utf8'),
              evidence.quote,
            );
            if (searchReady) await verifySourceSearch(r.search, r.workbench, checkpoint.search);
            assert.equal((await r.notes.createEvidence(actorId, matterId, input))?.replay, true);
            assert.equal(
              (await r.notes.reviseV2(actorId, matterId, input.noteId, revision))?.replay,
              true,
            );
          };
          await verify(upgraded);
          await assert.rejects(
            upgraded.application.query(
              'DELETE FROM workbench.matter_note_evidence WHERE note_id=$1',
              [input.noteId],
            ),
            /permission denied/,
          );
          await assert.rejects(
            upgraded.application.query(
              'UPDATE workbench.matter_note_evidence SET span_id=span_id WHERE note_id=$1',
              [input.noteId],
            ),
            /permission denied/,
          );
          // A fresh set of shipped owners proves repository restart without altering exact note identities.
          await verify(upgraded);
          const complete20 = await databaseFingerprint(upgraded.owner),
            privileges20 = await privilegeFingerprint(upgraded.owner);
          const archive20 = join(privateDirectory, 'upgraded-schema20.dump'),
            backup20 = await dumpDatabase(admin, upgraded, tools, archive20);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive20, backup20.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete20);
          assert.equal(await privilegeFingerprint(restored.owner), privileges20);
          assert.equal(
            (await baseline20.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          await verify(restored);
          // This is genuine schema20, not the current profile-aware queue schema.
          await historical20.verifyFixture(restored, checkpoint.fixture);
          await verifySavedAssistance(restored, checkpoint.saved, checkpoint.fixture);
          await verifyBatch(restored, checkpoint.batch);
          await verifyMatter(restored, checkpoint.matter, runtime20.directory);
          // Evidence-note authority depends on immutable source records, not this disposable projection.
          await restored.application.query('DELETE FROM workbench.source_search_projections');
          await verify(restored, false);
          const rebuilding = await runtime(restored);
          let rebuilt = 0;
          while (await rebuilding.search.rebuildNext()) assert.ok(++rebuilt <= 100);
          await verify(restored);
          schema20Checkpoint = {
            ...checkpoint,
            before: complete20,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete20.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive20,
            backup: backup20,
            verifyEvidenceNote: verify,
          };
          measurements.schema19BaselineCommit = baseline19.commit;
          measurements.schema19Backup = checkpoint.backup;
          measurements.upgradedSchema20Backup = backup20;
          measurements.retainedSchema19DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema20StateSha256 = complete20.sha256;
          measurements.humanEvidenceNotes = {
            noteId: input.noteId,
            versions: 2,
            evidenceId: evidence.id,
            exactSourceBinding: 'passed',
            lostAcknowledgementReplay: 'passed',
            freshRepositoryResumption: 'passed',
            freshRestore: 'passed',
            legacyNoteIsolation: 'passed',
            immutableApplicationLinks: 'passed',
            projectionLossRebuild: 'passed',
          };
        },
      );
      await proof(
        'original populated schema20 upgrades atomically to21 and preserves exact retrieval plans receipts cancelled and unknown runs through restart and fresh restore',
        async () => {
          assert.ok(schema20Checkpoint, 'The genuine original20 recovery point is required');
          const checkpoint = schema20Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline20.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal((await currentPreflight(old.application)).status, 'schema-incompatible');
          await old.owner.query(
            `CREATE FUNCTION public.owned_fail_retrieval_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.matter_retrieval_plans') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-retrieval migration failure'; END IF; END $$; CREATE EVENT TRIGGER owned_fail_retrieval_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_retrieval_upgrade()`,
          );
          await assert.rejects(
            baseline21.migrate(old.owner),
            /Owned mid-retrieval migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline20.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.matter_retrieval_plans') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_retrieval_upgrade; DROP FUNCTION public.owned_fail_retrieval_upgrade()',
          );
          const upgraded = await createTarget();
          await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          const start = performance.now();
          await baseline21.migrate(upgraded.owner);
          await baseline21.prepareApplicationRole(upgraded.owner);
          measurements.schema20To21UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 21),
          );
          assert.equal(
            (await baseline21.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline20.inspectDatabasePreflight!(upgraded.application)).status,
            'schema-incompatible',
            'The old schema20 runtime must refuse the new ledger',
          );
          await checkpoint.verifyEvidenceNote(upgraded);
          await verifyMatter(upgraded, checkpoint.matter, runtime21.directory);
          const driver = (await import(
            pathToFileURL(join(projectRoot, 'scripts/self-host-matter-retrieval.mjs')).href
          )) as {
            packagedRetrievalReceipt: (
              prepared: PreparedMatterAssistant,
              profile: ConfiguredProcessor,
            ) => ModelReviewReceipt;
            packagedRetrievalRuntime: (
              directory: string,
              pool: pg.Pool,
              profile: ConfiguredProcessor,
            ) => Promise<{
              service: MatterRetrieval;
              store: MatterAssistantStore & MatterAssistantWorkerStore;
              search: SourceSearchRepository;
              decodeReceipt: MatterAssistantReceiptDecoder;
            }>;
          };
          const profile = await matterDriver.packagedMatterProfile(runtime21.directory);
          const runtime = await driver.packagedRetrievalRuntime(
            runtime21.directory,
            upgraded.application,
            profile,
          );
          let rebuilt = 0;
          while (await runtime.search.rebuildNext()) assert.ok(++rebuilt <= 100);
          const actorId = checkpoint.fixture.f.principal.id,
            matterId = checkpoint.fixture.f.matter.id;
          const scopeProbe = await runtime.service.createPlan(actorId, matterId, {
            planId: randomUUID(),
            operationId: randomUUID(),
            question: 'notice',
          });
          assert.equal(scopeProbe.plan.outcome, 'ready');
          assert.ok(
            scopeProbe.plan.scope.length <= 4,
            'Owned recovery fixture scope remains bounded',
          );
          await matterDriver.grantPackagedMatterPolicy(
            runtime21.directory,
            upgraded.owner,
            profile,
            { actorId, matterId, sources: scopeProbe.plan.scope },
            checkpoint.fixture.f.principal.firmId,
          );
          const retrieval = await exerciseMatterRetrieval({
            ...runtime,
            actorId,
            matterId,
            profile,
            receipt: driver.packagedRetrievalReceipt,
          });
          // Execute the exact original20 verifier against actual persisted schema2 wire bytes.
          // Credentials throw if touched, so this proof cannot reach any provider.
          const legacyAdapter = (await import(
            pathToFileURL(
              join(
                runtime20.directory,
                'apps/server/dist/infrastructure/models/matter-assistant.js',
              ),
            ).href
          )) as {
            MatterAssistantResponsesTransport: new (options: {
              profiles: readonly ConfiguredProcessor[];
              credentialFor: (profile: ConfiguredProcessor) => string;
            }) => {
              dispatch: (
                prepared: PreparedMatterAssistant,
                signal: AbortSignal,
              ) => Promise<unknown>;
            };
          };
          const dispatchRecord = await upgraded.application.query<{
            manifest: PreparedMatterAssistant['manifest'];
            prepared_body: string;
            prepared_sha256: string;
            context_sha256: string;
            invocation_id: string;
          }>(
            'SELECT r.manifest,r.prepared_body,r.prepared_sha256,r.context_sha256,d.invocation_id FROM workbench.matter_assistant_runs r JOIN workbench.matter_assistant_dispatches d ON d.run_id=r.id WHERE r.id=$1',
            [retrieval.runCommand.runId],
          );
          assert.equal(dispatchRecord.rowCount, 1);
          const persisted = dispatchRecord.rows[0]!;
          assert.equal(persisted.manifest.schemaVersion, 2);
          const contextSources = await Promise.all(
            persisted.manifest.sources.map(async (binding) => {
              const response = await runtime.service.source(
                actorId,
                matterId,
                retrieval.runCommand.runId,
                binding.documentVersionId,
              );
              return {
                document: response.source.document,
                extraction: response.source.extraction,
                warnings: response.source.warnings,
              };
            }),
          );
          let legacyCredentials = 0;
          const legacyTransport = new legacyAdapter.MatterAssistantResponsesTransport({
            profiles: [profile],
            credentialFor: () => {
              legacyCredentials++;
              throw new Error('Owned legacy credential must not be requested');
            },
          });
          await assert.rejects(
            legacyTransport.dispatch(
              {
                manifest: persisted.manifest,
                body: persisted.prepared_body,
                requestSha256: persisted.prepared_sha256,
                contextSha256: persisted.context_sha256,
                invocationId: persisted.invocation_id,
                sources: contextSources,
              },
              new AbortController().signal,
            ),
          );
          assert.equal(
            legacyCredentials,
            0,
            'Original schema20 transport must reject new wire bytes before credentials or network',
          );
          const verify = async (target: RecoveryDatabase) => {
            const fresh = await driver.packagedRetrievalRuntime(
              runtime21.directory,
              target.application,
              profile,
            );
            await verifyMatterRetrieval(fresh.service, fresh.store, retrieval);
            await checkpoint.verifyEvidenceNote(target);
            await verifyMatter(target, checkpoint.matter, runtime21.directory);
            const unknown = await target.application.query<{
              metadata: { providerRequestId: string };
              currency: string;
              amount: string;
            }>(
              'SELECT u.metadata,b.currency,b.amount_micros::text AS amount FROM workbench.matter_assistant_uncertainties u JOIN workbench.matter_assistant_dispatches d ON d.run_id=u.run_id JOIN workbench.matter_assistant_budget_holds b ON b.invocation_id=d.invocation_id WHERE u.run_id=$1',
              [retrieval.unknownRunId],
            );
            assert.equal(unknown.rowCount, 1);
            const retained = unknown.rows[0];
            assert.ok(retained);
            assert.equal(retained.metadata.providerRequestId, 'owned-packaged-retrieval-unknown');
            assert.equal(retained.currency, profile.reviewBudget!.currency);
            assert.equal(retained.amount, String(profile.reviewBudget!.reservationMicros));
          };
          await verify(upgraded);
          await assert.rejects(
            upgraded.application.query(
              'UPDATE workbench.matter_retrieval_plans SET metadata=metadata WHERE id=$1',
              [retrieval.planCommand.planId],
            ),
            /permission denied|immutable/i,
          );
          await assert.rejects(
            upgraded.application.query('DELETE FROM workbench.matter_retrieval_plans WHERE id=$1', [
              retrieval.planCommand.planId,
            ]),
            /permission denied|immutable/i,
          );
          await verify(upgraded);
          const complete21 = await databaseFingerprint(upgraded.owner),
            privileges21 = await privilegeFingerprint(upgraded.owner);
          const archive21 = join(privateDirectory, 'upgraded-schema21.dump'),
            backup21 = await dumpDatabase(admin, upgraded, tools, archive21);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive21, backup21.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete21);
          assert.equal(await privilegeFingerprint(restored.owner), privileges21);
          assert.equal(
            (await baseline21.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline20.inspectDatabasePreflight!(restored.application)).status,
            'schema-incompatible',
          );
          await verify(restored);
          schema21Checkpoint = {
            fixture: checkpoint.fixture,
            before: complete21,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete21.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive21,
            backup: backup21,
            verify,
          };
          measurements.schema20BaselineCommit = baseline20.commit;
          measurements.schema20Backup = checkpoint.backup;
          measurements.retainedSchema20DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema21Backup = backup21;
          measurements.upgradedSchema21StateSha256 = complete21.sha256;
          measurements.matterRetrieval = {
            exactScopeAndContext: 'passed',
            operationReplay: 'passed',
            completedCancelledQueuedUnknown: 'passed',
            unknownBudgetHold: 'passed',
            freshRepositoryResumption: 'passed',
            freshRestore: 'passed',
            immutablePlans: 'passed',
            legacyIsolation: 'passed',
            legacyTransportBeforeCredentials: 'passed',
            mixedVersionRollingUpgrade: 'unsupported',
          };
        },
      );
      await proof(
        'original populated schema21 upgrades atomically to22 and retains private conversations through restart and fresh restore',
        async () => {
          assert.ok(schema21Checkpoint, 'The genuine original21 checkpoint is required');
          const checkpoint = schema21Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline21.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          await old.owner.query(
            `CREATE FUNCTION public.owned_fail_conversation_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.matter_conversations') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-conversation migration failure'; END IF; END $$; CREATE EVENT TRIGGER owned_fail_conversation_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_conversation_upgrade()`,
          );
          await assert.rejects(
            baseline22.migrate(old.owner),
            /Owned mid-conversation migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline21.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.matter_conversations') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_conversation_upgrade; DROP FUNCTION public.owned_fail_conversation_upgrade()',
          );
          const upgraded = await createTarget();
          await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          const start = performance.now();
          await baseline22.migrate(upgraded.owner);
          await baseline22.prepareApplicationRole(upgraded.owner);
          measurements.schema21To22UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 22),
          );
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline21.inspectDatabasePreflight!(upgraded.application)).status,
            'schema-incompatible',
          );
          await checkpoint.verify(upgraded);
          type Proof = MatterConversationProof;
          type Runtime = {
            readonly service: MatterConversations;
            readonly store: MatterAssistantStore & MatterAssistantWorkerStore;
            readonly decodeReceipt: MatterAssistantReceiptDecoder;
          };
          const driver = (await import(
            pathToFileURL(join(projectRoot, 'scripts/self-host-matter-conversations.mjs')).href
          )) as {
            packagedConversationReceipt: (
              prepared: PreparedMatterAssistant,
              profile: ConfiguredProcessor,
            ) => ModelReviewReceipt;
            packagedConversationProfile: (directory: string) => Promise<ConfiguredProcessor>;
            packagedConversationRuntime: (
              directory: string,
              pool: pg.Pool,
              profile: ConfiguredProcessor,
            ) => Promise<Runtime>;
            packagedConversationExercise: (
              options: Runtime & {
                actorId: string;
                matterId: string;
                profile: ConfiguredProcessor;
              },
            ) => Promise<Proof>;
            packagedConversationVerify: (
              service: MatterConversations,
              store: MatterAssistantStore,
              proof: Proof,
            ) => Promise<void>;
          };
          const historicalConversation = (await import(
            pathToFileURL(
              join(
                runtime22.directory,
                'apps/server/dist/test-support/matter-conversation-recovery.js',
              ),
            ).href
          )) as {
            exerciseMatterConversation: typeof exerciseMatterConversation;
            verifyMatterConversation: typeof verifyMatterConversation;
          };
          const profile = await driver.packagedConversationProfile(assistanceDirectory);
          const actorId = checkpoint.fixture.f.principal.id,
            matterId = checkpoint.fixture.f.matter.id;
          const originalScope = await upgraded.application.query<{
            source: PreparedMatterAssistant['manifest']['sources'][number];
          }>(
            `SELECT jsonb_build_object('documentVersionId',d.id,'documentContentSha256',d.metadata->>'contentSha256','extractionVersionId',e.id,'extractionTextSha256',e.metadata->>'textSha256') AS source FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id WHERE d.matter_id=$1 ORDER BY d.id`,
            [matterId],
          );
          await matterDriver.grantPackagedMatterPolicy(
            runtime22.directory,
            upgraded.owner,
            profile,
            { actorId, matterId, sources: originalScope.rows.map((row) => row.source) },
            checkpoint.fixture.f.principal.firmId,
          );
          const runtime = await driver.packagedConversationRuntime(
            runtime22.directory,
            upgraded.application,
            profile,
          );
          const conversation = await historicalConversation.exerciseMatterConversation({
            ...runtime,
            receipt: driver.packagedConversationReceipt,
            actorId,
            matterId,
            profile,
          });
          const legacyAdapter = (await import(
            pathToFileURL(
              join(
                runtime21.directory,
                'apps/server/dist/infrastructure/models/matter-assistant.js',
              ),
            ).href
          )) as {
            MatterAssistantResponsesTransport: new (options: {
              profiles: readonly ConfiguredProcessor[];
              credentialFor: (profile: ConfiguredProcessor) => string;
            }) => {
              dispatch: (
                prepared: PreparedMatterAssistant,
                signal: AbortSignal,
              ) => Promise<unknown>;
            };
          };
          const persisted = await upgraded.application.query<{
            manifest: PreparedMatterAssistant['manifest'];
            prepared_body: string;
            prepared_sha256: string;
            context_sha256: string;
            invocation_id: string;
          }>(
            'SELECT r.manifest,r.prepared_body,r.prepared_sha256,r.context_sha256,d.invocation_id FROM workbench.matter_assistant_runs r JOIN workbench.matter_assistant_dispatches d ON d.run_id=r.id WHERE r.id=$1',
            [conversation.unknownRunId],
          );
          assert.equal(persisted.rowCount, 1);
          const bytes = persisted.rows[0]!;
          assert.equal(bytes.manifest.schemaVersion, 3);
          let credentialReads = 0;
          const legacy = new legacyAdapter.MatterAssistantResponsesTransport({
            profiles: [profile],
            credentialFor: () => {
              credentialReads++;
              throw new Error('Owned original21 credential must not be read');
            },
          });
          await assert.rejects(
            legacy.dispatch(
              {
                manifest: bytes.manifest,
                body: bytes.prepared_body,
                requestSha256: bytes.prepared_sha256,
                contextSha256: bytes.context_sha256,
                invocationId: bytes.invocation_id,
                sources: [],
              },
              new AbortController().signal,
            ),
          );
          assert.equal(
            credentialReads,
            0,
            'Original21 transport must refuse schema3 before credentials or network',
          );
          const verify = async (target: RecoveryDatabase) => {
            await checkpoint.verify(target);
            const fresh = await driver.packagedConversationRuntime(
              runtime22.directory,
              target.application,
              profile,
            );
            await historicalConversation.verifyMatterConversation(
              fresh.service,
              fresh.store,
              conversation,
            );
            const uncertainty = await target.application.query<{
              currency: string;
              amount: string;
            }>(
              'SELECT b.currency,b.amount_micros::text AS amount FROM workbench.matter_assistant_uncertainties u JOIN workbench.matter_assistant_dispatches d ON d.run_id=u.run_id JOIN workbench.matter_assistant_budget_holds b ON b.invocation_id=d.invocation_id WHERE u.run_id=$1',
              [conversation.unknownRunId],
            );
            assert.equal(uncertainty.rowCount, 1);
            assert.equal(uncertainty.rows[0]?.currency, profile.reviewBudget!.currency);
            assert.equal(
              uncertainty.rows[0]?.amount,
              String(profile.reviewBudget!.reservationMicros),
            );
          };
          await verify(upgraded);
          const complete22 = await databaseFingerprint(upgraded.owner),
            privileges22 = await privilegeFingerprint(upgraded.owner);
          const archive22 = join(privateDirectory, 'upgraded-schema22.dump');
          const backup22 = await dumpDatabase(admin, upgraded, tools, archive22);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive22, backup22.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete22);
          assert.equal(await privilegeFingerprint(restored.owner), privileges22);
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline21.inspectDatabasePreflight!(restored.application)).status,
            'schema-incompatible',
          );
          await verify(restored);
          schema22Checkpoint = {
            fixture: checkpoint.fixture,
            before: complete22,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete22.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive22,
            backup: backup22,
            verify,
            conversation,
          };
          measurements.schema21BaselineCommit = baseline21.commit;
          measurements.schema21Backup = checkpoint.backup;
          measurements.retainedSchema21DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema22Backup = backup22;
          measurements.upgradedSchema22StateSha256 = complete22.sha256;
          measurements.matterConversations = {
            original21TransportBeforeCredentials: 'passed',
            twoTurnInheritedEvidence: 'passed',
            exactReplay: 'passed',
            cancelledAndUnknown: 'passed',
            unknownBudgetHold: 'passed',
            freshRepositoryResumption: 'passed',
            freshRestore: 'passed',
            legacyIsolation: 'passed',
            mixedVersionRollingUpgrade: 'unsupported',
          };
        },
      );
      await proof(
        'original populated schema22 upgrades atomically to23 and preserves exact conversation-note origins and human revisions through fresh restore',
        async () => {
          assert.ok(
            schema22Checkpoint,
            'The genuine original22 conversation checkpoint is required',
          );
          const checkpoint = schema22Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          await old.owner.query(
            `CREATE FUNCTION public.owned_fail_conversation_note_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.matter_note_conversation_origins') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-conversation-note migration failure'; END IF; END $$; CREATE EVENT TRIGGER owned_fail_conversation_note_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_conversation_note_upgrade()`,
          );
          await assert.rejects(
            baseline23.migrate(old.owner),
            /Owned mid-conversation-note migration failure/,
          );
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.matter_note_conversation_origins') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_conversation_note_upgrade; DROP FUNCTION public.owned_fail_conversation_note_upgrade()',
          );
          const upgraded = await createTarget();
          await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          const start = performance.now();
          await baseline23.migrate(upgraded.owner);
          await baseline23.prepareApplicationRole(upgraded.owner);
          measurements.schema22To23UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 23),
          );
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(upgraded.application)).status,
            'schema-incompatible',
          );
          await checkpoint.verify(upgraded);
          const driver = (await import(
            pathToFileURL(
              join(runtime23.directory, 'scripts/self-host-matter-conversation-notes.mjs'),
            ).href
          )) as {
            packagedConversationNoteRuntime: (
              directory: string,
              pool: pg.Pool,
            ) => Promise<MatterConversationNotes>;
            packagedConversationNoteExercise: (
              service: MatterConversationNotes,
              conversation: MatterConversationProof,
            ) => Promise<MatterConversationNoteProof>;
            packagedConversationNoteVerify: (
              service: MatterConversationNotes,
              proof: MatterConversationNoteProof,
            ) => Promise<void>;
          };
          const service = await driver.packagedConversationNoteRuntime(
            runtime23.directory,
            upgraded.application,
          );
          const note = await driver.packagedConversationNoteExercise(
            service,
            checkpoint.conversation,
          );
          const legacyModule = (await import(
            pathToFileURL(
              join(runtime22.directory, 'apps/server/dist/infrastructure/postgres/matter-notes.js'),
            ).href
          )) as { MatterNotesRepository: new (pool: pg.Pool) => MatterNotesRepository };
          const verify = async (target: RecoveryDatabase) => {
            await checkpoint.verify(target);
            const fresh = await driver.packagedConversationNoteRuntime(
              runtime23.directory,
              target.application,
            );
            await driver.packagedConversationNoteVerify(fresh, note);
            const legacy = new legacyModule.MatterNotesRepository(target.application);
            assert.equal(await legacy.get(note.actorId, note.matterId, note.create.noteId), null);
            await assert.rejects(
              legacy.getV2(note.actorId, note.matterId, note.create.noteId),
              /Invalid matter-note-version-v2 contract/,
              'Original22 refuses unknown v3 metadata rather than exposing a narrower legacy origin',
            );
          };
          await verify(upgraded);
          const original23Module = (await import(
            pathToFileURL(
              join(runtime23.directory, 'apps/server/dist/infrastructure/postgres/repository.js'),
            ).href
          )) as { WorkbenchRepository: new (pool: pg.Pool) => WorkbenchRepository };
          const original23Sources = new original23Module.WorkbenchRepository(upgraded.application);
          // Keep PDF metadata out of the historical search/retrieval fixture's matter.
          const pdfMatter = await original23Sources.createMatter(
            checkpoint.fixture.f.principal.id,
            {
              id: randomUUID(),
              reference: randomUUID(),
              title: 'Owned PDF recovery metadata',
              jurisdiction: 'ireland',
            },
          );
          const pdfSubject = {
            actorId: checkpoint.fixture.f.principal.id,
            matterId: pdfMatter.id,
            noGrantActorId: checkpoint.fixture.colleague.id,
          };
          await upgraded.owner.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [pdfMatter.id, pdfSubject.noGrantActorId, checkpoint.fixture.f.principal.firmId],
          );
          const legacyPdf = await createLegacyPdfRecovery(original23Sources, pdfSubject);
          const complete23 = await databaseFingerprint(upgraded.owner),
            privileges23 = await privilegeFingerprint(upgraded.owner);
          const archive23 = join(privateDirectory, 'upgraded-schema23.dump'),
            backup23 = await dumpDatabase(admin, upgraded, tools, archive23);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive23, backup23.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete23);
          assert.equal(await privilegeFingerprint(restored.owner), privileges23);
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline22.inspectDatabasePreflight!(restored.application)).status,
            'schema-incompatible',
          );
          await verify(restored);
          schema23Checkpoint = {
            fixture: checkpoint.fixture,
            before: complete23,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete23.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive23,
            backup: backup23,
            verify,
            legacyPdf,
            pdfSubject,
          };
          measurements.schema22BaselineCommit = baseline22.commit;
          measurements.schema22Backup = checkpoint.backup;
          measurements.retainedSchema22DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema23Backup = backup23;
          measurements.upgradedSchema23StateSha256 = complete23.sha256;
          measurements.matterConversationNotes = {
            selectedAnswerAndExactCitations: 'passed',
            frozenSaveRevisionAndHead: 'passed',
            immutableOriginAndHumanRevisions: 'passed',
            exactCreateAndReviseReplay: 'passed',
            unicodeLiteralSourceInspection: 'passed',
            freshRepositoryResumption: 'passed',
            freshRestore: 'passed',
            original22LegacyIsolation: 'passed',
            mixedVersionRollingUpgrade: 'unsupported',
          };
        },
      );
      await proof(
        'original populated schema23 upgrades atomically to24 and preserves exact PDF metadata, page spans and unmapped history through fresh restore',
        async () => {
          assert.ok(schema23Checkpoint, 'Genuine original23 checkpoint is required');
          assert.equal(MIGRATION_MANIFEST[22]?.version, 23);
          assert.equal(MIGRATION_MANIFEST[23]?.version, 24);
          const checkpoint = schema23Checkpoint;
          const old = await createTarget();
          await restoreDatabase(admin, old, tools, checkpoint.archive, checkpoint.backup.sha256);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline24.inspectDatabasePreflight!(old.application)).status,
            'schema-incompatible',
          );
          await old.owner.query(
            `CREATE FUNCTION public.owned_fail_pdf_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$ BEGIN IF to_regclass('workbench.pdf_page_maps') IS NOT NULL THEN RAISE EXCEPTION 'Owned mid-PDF migration failure'; END IF; END $$; CREATE EVENT TRIGGER owned_fail_pdf_upgrade ON ddl_command_end WHEN TAG IN ('CREATE TABLE') EXECUTE FUNCTION public.owned_fail_pdf_upgrade()`,
          );
          await assert.rejects(baseline24.migrate(old.owner), /Owned mid-PDF migration failure/);
          assert.deepEqual(await databaseFingerprint(old.owner), checkpoint.before);
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(old.application)).status,
            'compatible',
          );
          assert.equal(
            (
              await old.owner.query<{ absent: boolean }>(
                "SELECT to_regclass('workbench.pdf_page_maps') IS NULL AND to_regclass('workbench.pdf_parser_configurations') IS NULL AS absent",
              )
            ).rows[0]?.absent,
            true,
          );
          await old.owner.query(
            'DROP EVENT TRIGGER owned_fail_pdf_upgrade; DROP FUNCTION public.owned_fail_pdf_upgrade()',
          );

          const upgraded = await createTarget();
          await restoreDatabase(
            admin,
            upgraded,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          const start = performance.now();
          await baseline24.migrate(upgraded.owner);
          await baseline24.prepareApplicationRole(upgraded.owner);
          measurements.schema23To24UpgradeMilliseconds = performance.now() - start;
          assert.deepEqual(
            await databaseFingerprint(upgraded.owner, Object.keys(checkpoint.retained.counts)),
            checkpoint.retained,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST.slice(0, 24),
          );
          assert.equal(
            (await baseline24.inspectDatabasePreflight!(upgraded.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(upgraded.application)).status,
            'schema-incompatible',
          );
          await checkpoint.verify(upgraded);
          const driver = (await import(
            pathToFileURL(join(runtime24.directory, 'scripts/self-host-pdf-page-evidence.mjs')).href
          )) as {
            packagedPdfPageEvidenceRuntime: (
              directory: string,
              pool: pg.Pool,
            ) => Promise<PdfRecoveryRuntime>;
            packagedPdfRecoveryConfiguration: () => Promise<string>;
          };
          const runtime = await driver.packagedPdfPageEvidenceRuntime(
            runtime24.directory,
            upgraded.application,
          );
          const pdf = await exercisePdfPageEvidenceRecovery(
            runtime,
            checkpoint.pdfSubject,
            checkpoint.legacyPdf,
            await driver.packagedPdfRecoveryConfiguration(),
          );
          const verify = async (target: RecoveryDatabase, value: PdfPageEvidenceRecoveryProof) => {
            await checkpoint.verify(target);
            const fresh = await driver.packagedPdfPageEvidenceRuntime(
              runtime24.directory,
              target.application,
            );
            await verifyPdfPageEvidenceRecovery(fresh, value);
            await target.owner.query(
              'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
              [value.documentVersionId, value.actorId],
            );
            try {
              await verifyPdfPageEvidenceRecovery(fresh, value, false);
            } finally {
              await target.owner.query(
                'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
                [value.documentVersionId, value.actorId],
              );
            }
            await verifyPdfPageEvidenceRecovery(fresh, value);
          };
          await verify(upgraded, pdf);
          const complete24 = await databaseFingerprint(upgraded.owner);
          const privileges24 = await privilegeFingerprint(upgraded.owner);
          const archive24 = join(privateDirectory, 'upgraded-schema24.dump');
          const backup24 = await dumpDatabase(admin, upgraded, tools, archive24);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive24, backup24.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete24);
          assert.equal(await privilegeFingerprint(restored.owner), privileges24);
          assert.equal(
            (await baseline24.inspectDatabasePreflight!(restored.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline23.inspectDatabasePreflight!(restored.application)).status,
            'schema-incompatible',
          );
          await verify(restored, pdf);
          schema24Checkpoint = {
            fixture: checkpoint.fixture,
            pdf,
            pdfSubject: checkpoint.pdfSubject,
            before: complete24,
            retained: await databaseFingerprint(
              upgraded.owner,
              Object.keys(complete24.counts).filter((name) => name !== 'schema_migrations'),
            ),
            archive: archive24,
            backup: backup24,
            verify: (target) => verify(target, pdf),
          };
          measurements.schema23BaselineCommit = baseline23.commit;
          measurements.schema23Backup = checkpoint.backup;
          measurements.retainedSchema23DataSha256 = checkpoint.retained.sha256;
          measurements.upgradedSchema24Backup = backup24;
          measurements.upgradedSchema24StateSha256 = complete24.sha256;
          measurements.pdfPageEvidence = {
            canonicalConfigurationAndPageMap: 'passed',
            page2UnicodeSpanProjection: 'passed',
            immutableMapAndLegacyUnmappedOriginal: 'passed',
            sourceGrantAndNoGrantActor: 'passed',
            outboxAndExactFreshRestore: 'passed',
            failedMigrationAtomicity: 'passed',
            scope: 'authored metadata/storage only; not parser truth or PDF route admission',
          };
        },
      );
      await proof(
        'genuine populated schema24 upgrades separately to25 and restores old receipts plus retained PDF profile identity',
        async () => {
          assert.ok(schema24Checkpoint, 'Genuine schema24 PDF checkpoint is required');
          const schema25 = await buildGenuineSchema25Package(projectRoot, privateDirectory);
          const { directory: schema25Directory, ...packageIdentity } = schema25;
          historicalReport.schema25Target = packageIdentity;
          const schema25Module = (name: string) =>
            pathToFileURL(join(schema25Directory, 'apps/server/dist/infrastructure/postgres', name))
              .href;
          const historicalMigrations = (await import(schema25Module('migrate.js'))) as {
            migrate: typeof migrate;
            MIGRATION_MANIFEST: typeof MIGRATION_MANIFEST;
          };
          const historicalRole = (await import(schema25Module('application-role.js'))) as {
            prepareApplicationRole: typeof prepareApplicationRole;
          };
          const historicalReadiness = (await import(schema25Module('preflight.js'))) as {
            inspectDatabasePreflight: typeof inspectDatabasePreflight;
          };
          const schema25Manifest = historicalMigrations.MIGRATION_MANIFEST;
          assert.equal(schema25Manifest.at(-2)?.version, 24);
          assert.equal(schema25Manifest.at(-1)?.version, 25);
          assert.deepEqual(schema25Manifest, MIGRATION_MANIFEST.slice(0, 25));
          const checkpoint = schema24Checkpoint;
          const driver = (await import(
            pathToFileURL(join(projectRoot, 'scripts/self-host-pdf-intake.mjs')).href
          )) as {
            packagedLegacyIntakeRuntime: (
              directory: string,
              pool: pg.Pool,
            ) => Promise<LegacyIntakeRecoveryRuntime>;
            packagedPdfIntakeRuntime: (
              directory: string,
              pool: pg.Pool,
            ) => Promise<PdfIntakeRecoveryRuntime>;
          };
          const original = await createTarget();
          await restoreDatabase(
            admin,
            original,
            tools,
            checkpoint.archive,
            checkpoint.backup.sha256,
          );
          assert.deepEqual(await databaseFingerprint(original.owner), checkpoint.before);
          assert.equal(
            (await baseline24.inspectDatabasePreflight!(original.application)).status,
            'compatible',
          );
          assert.equal(
            (await historicalReadiness.inspectDatabasePreflight(original.application)).status,
            'schema-incompatible',
          );
          const originalRuntime = await driver.packagedLegacyIntakeRuntime(
            runtime24.directory,
            original.application,
          );
          const legacyIntake = await exerciseLegacyIntakeRecovery(
            originalRuntime,
            original.owner,
            checkpoint.pdfSubject,
          );
          await verifyLegacyIntakeRecovery(originalRuntime, legacyIntake);
          await checkpoint.verify(original);
          const before = await databaseFingerprint(original.owner);
          const retainedNames = Object.keys(before.counts).filter(
            (name) => !['schema_migrations', 'ingestion_jobs'].includes(name),
          );
          const retained = await databaseFingerprint(original.owner, retainedNames);
          const beforeInputs = (
            await original.owner.query(
              'SELECT to_jsonb(j) AS input FROM workbench.ingestion_jobs j ORDER BY id',
            )
          ).rows;
          const originalArchive = join(privateDirectory, 'original-schema24-with-intake.dump');
          const originalBackup = await dumpDatabase(admin, original, tools, originalArchive);

          // Fault after migration25 adds columns and removes the old MIME check; rollback must undo both.
          await original.owner.query(
            'ALTER TABLE workbench.ingestion_jobs ADD CONSTRAINT ingestion_jobs_intake_profile_check CHECK(true)',
          );
          try {
            await assert.rejects(historicalMigrations.migrate(original.owner), (error: unknown) =>
              Boolean(
                error && typeof error === 'object' && 'code' in error && error.code === '42710',
              ),
            );
            assert.deepEqual(await databaseFingerprint(original.owner), before);
            assert.equal(
              (await baseline24.inspectDatabasePreflight!(original.application)).status,
              'compatible',
            );
            const rollback = await original.owner.query<{ absent: boolean; old_check: boolean }>(
              `SELECT NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='workbench' AND table_name='ingestion_jobs' AND column_name IN ('intake_profile','pdf_page_map_id','pdf_configuration_sha256','pdf_error_code')) AS absent, EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='workbench.ingestion_jobs'::regclass AND conname='ingestion_jobs_media_type_check') AS old_check`,
            );
            assert.deepEqual(rollback.rows[0], { absent: true, old_check: true });
          } finally {
            await original.owner.query(
              'ALTER TABLE workbench.ingestion_jobs DROP CONSTRAINT ingestion_jobs_intake_profile_check',
            );
          }
          const upgraded = await createTarget();
          await restoreDatabase(admin, upgraded, tools, originalArchive, originalBackup.sha256);
          assert.deepEqual(await databaseFingerprint(upgraded.owner), before);
          const started = performance.now();
          await historicalMigrations.migrate(upgraded.owner);
          await historicalRole.prepareApplicationRole(upgraded.owner);
          measurements.schema24To25UpgradeMilliseconds = performance.now() - started;
          assert.deepEqual(await databaseFingerprint(upgraded.owner, retainedNames), retained);
          assert.deepEqual(
            (
              await upgraded.owner.query(
                "SELECT to_jsonb(j)-ARRAY['intake_profile','pdf_page_map_id','pdf_configuration_sha256','pdf_error_code'] AS input FROM workbench.ingestion_jobs j ORDER BY id",
              )
            ).rows,
            beforeInputs,
          );
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            schema25Manifest,
          );
          assert.equal(
            (await historicalReadiness.inspectDatabasePreflight(upgraded.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline24.inspectDatabasePreflight!(upgraded.application)).status,
            'schema-incompatible',
          );
          const current = await driver.packagedPdfIntakeRuntime(
            schema25Directory,
            upgraded.application,
          );
          await verifyLegacyIntakeRecovery(current, legacyIntake);
          const retainedPdf = await stageRetainedPdfIntakeRecovery(
            current,
            upgraded.application,
            checkpoint.pdfSubject,
            checkpoint.pdf.configurationSha256,
          );
          const verify = async (target: RecoveryDatabase) => {
            await checkpoint.verify(target);
            const fresh = await driver.packagedPdfIntakeRuntime(
              schema25Directory,
              target.application,
            );
            await verifyLegacyIntakeRecovery(fresh, legacyIntake);
            await verifyRetainedPdfIntakeRecovery(target.application, retainedPdf);
            const documentId = legacyIntake.completed.documentId;
            assert.ok(documentId);
            await target.owner.query(
              'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
              [documentId, legacyIntake.actorId],
            );
            try {
              await verifyLegacyIntakeRecovery(fresh, legacyIntake, false);
            } finally {
              await target.owner.query(
                'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
                [documentId, legacyIntake.actorId],
              );
            }
            await verifyLegacyIntakeRecovery(fresh, legacyIntake);
            assert.equal(
              await fresh.queue.get(
                checkpoint.pdfSubject.noGrantActorId,
                legacyIntake.matterId,
                legacyIntake.completed.id,
              ),
              null,
            );
          };
          await verify(upgraded);
          const complete25 = await databaseFingerprint(upgraded.owner);
          const privileges25 = await privilegeFingerprint(upgraded.owner);
          const archive25 = join(privateDirectory, 'upgraded-schema25.dump');
          const backup25 = await dumpDatabase(admin, upgraded, tools, archive25);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive25, backup25.sha256);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete25);
          assert.equal(await privilegeFingerprint(restored.owner), privileges25);
          assert.equal(
            (await historicalReadiness.inspectDatabasePreflight(restored.application)).status,
            'compatible',
          );
          assert.equal(
            (await baseline24.inspectDatabasePreflight!(restored.application)).status,
            'schema-incompatible',
          );
          await verify(restored);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete25);
          schema25Checkpoint = {
            archive: archive25,
            sha256: backup25.sha256,
            before: complete25,
            verify,
            pdf: checkpoint.pdf,
          };
          measurements.schema24BaselineCommit = baseline24.commit;
          measurements.originalSchema24WithIntakeBackup = originalBackup;
          measurements.upgradedSchema25Backup = backup25;
          measurements.retainedSchema24DataSha256 = retained.sha256;
          measurements.upgradedSchema25StateSha256 = complete25.sha256;
          measurements.pdfIntakeProfile = {
            genuineLegacyCompletedFailedQueuedCancelledState: 'passed',
            exactLegacyReceiptReplayAndConflictingArguments: 'passed',
            currentCompletedSourceRevocation: 'passed',
            retainedOriginalConfigurationAndReservedIdentity: 'passed',
            noFabricatedExtractionOrPageMap: 'passed',
            failedMigrationAtomicityAndFreshRestore: 'passed',
            scope:
              'legacy TXT execution and authored retained PDF metadata; no PDF submit, parser, worker or route admission',
          };
        },
      );
      await proof(
        'genuine schema26 backup upgrades to the current reader without rewriting historical evidence',
        async () => {
          assert.ok(schema25Checkpoint, 'Genuine schema25 intake checkpoint is required');
          const checkpoint = schema25Checkpoint;
          const schema26 = await buildGenuineSchema26Package(projectRoot, privateDirectory);
          const owner = (name: string) =>
            pathToFileURL(
              join(schema26.directory, 'apps/server/dist/infrastructure/postgres', name),
            ).href;
          const previous = (await import(owner('migrate.js'))) as {
            migrate: typeof migrate;
            CURRENT_SCHEMA_VERSION: number;
            MIGRATION_MANIFEST: typeof MIGRATION_MANIFEST;
          };
          const role = (await import(owner('application-role.js'))) as {
            prepareApplicationRole: typeof prepareApplicationRole;
          };
          const readiness = (await import(owner('preflight.js'))) as {
            inspectDatabasePreflight: typeof inspectDatabasePreflight;
          };
          assert.equal(previous.CURRENT_SCHEMA_VERSION, 26);
          assert.deepEqual(previous.MIGRATION_MANIFEST, MIGRATION_MANIFEST.slice(0, 26));
          assert.equal(MIGRATION_MANIFEST.at(-1)?.version, 27);
          const original = await createTarget();
          await restoreDatabase(admin, original, tools, checkpoint.archive, checkpoint.sha256);
          assert.deepEqual(await databaseFingerprint(original.owner), checkpoint.before);
          const retained = async (target: RecoveryDatabase, tables: string[]) =>
            databaseFingerprint(
              target.owner,
              tables.filter((name) => name !== 'schema_migrations'),
            );
          const tables25 = Object.keys(checkpoint.before.counts);
          const data25 = await retained(original, tables25);
          await previous.migrate(original.owner);
          await role.prepareApplicationRole(original.owner);
          assert.deepEqual(await retained(original, tables25), data25);
          assert.equal(
            (await readiness.inspectDatabasePreflight(original.application)).status,
            'compatible',
          );
          assert.equal(
            (await currentPreflight(original.application)).status,
            'schema-incompatible',
          );
          await checkpoint.verify(original);
          const complete26 = await databaseFingerprint(original.owner);
          const tables26 = Object.keys(complete26.counts);
          const data26 = await retained(original, tables26);
          const archive26 = join(privateDirectory, 'upgraded-schema26.dump');
          const backup26 = await dumpDatabase(admin, original, tools, archive26);

          // Refuse the DDL after the old reader checks have been dropped. The entire
          // operation, including the migration ledger and both checks, must roll back.
          await original.owner.query(`
            CREATE FUNCTION public.owned_fail_reader_upgrade() RETURNS event_trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='workbench.pdf_parser_configurations'::regclass
                AND pg_get_expr(conbin,conrelid) LIKE '%profileId%') THEN
                RAISE EXCEPTION 'Owned reader upgrade failure';
              END IF;
            END $$;
            CREATE EVENT TRIGGER owned_fail_reader_upgrade ON ddl_command_end WHEN TAG IN ('ALTER TABLE')
              EXECUTE FUNCTION public.owned_fail_reader_upgrade()
          `);
          await assert.rejects(currentMigrate(original.owner), /Owned reader upgrade failure/);
          assert.deepEqual(await databaseFingerprint(original.owner), complete26);
          assert.equal(
            (
              await original.owner.query<{ checks: number }>(`
            SELECT count(*)::int AS checks FROM pg_constraint WHERE conrelid='workbench.pdf_parser_configurations'::regclass
              AND pg_get_expr(conbin,conrelid) LIKE '%6.21.4%'
          `)
            ).rows[0]?.checks,
            2,
          );
          await original.owner.query(
            'DROP EVENT TRIGGER owned_fail_reader_upgrade; DROP FUNCTION public.owned_fail_reader_upgrade()',
          );

          const upgraded = await createTarget();
          await restoreDatabase(admin, upgraded, tools, archive26, backup26.sha256);
          assert.deepEqual(await databaseFingerprint(upgraded.owner), complete26);
          const started = performance.now();
          await currentMigrate(upgraded.owner);
          await currentPrepareRole(upgraded.owner);
          measurements.schema26To27UpgradeMilliseconds = performance.now() - started;
          assert.deepEqual(await retained(upgraded, tables26), data26);
          assert.deepEqual(
            (
              await upgraded.owner.query(
                'SELECT version,name,sha256 FROM workbench.schema_migrations ORDER BY version',
              )
            ).rows,
            MIGRATION_MANIFEST,
          );

          const driver = (await import(
            pathToFileURL(join(projectRoot, 'scripts/self-host-pdf-page-evidence.mjs')).href
          )) as {
            packagedPdfPageEvidenceRuntime: (
              directory: string,
              pool: pg.Pool,
            ) => Promise<PdfRecoveryRuntime>;
          };
          const verify = async (target: RecoveryDatabase) => {
            assert.equal((await currentPreflight(target.application)).status, 'compatible');
            assert.equal(
              (await readiness.inspectDatabasePreflight(target.application)).status,
              'schema-incompatible',
            );
            await checkpoint.verify(target);
            const runtime = await driver.packagedPdfPageEvidenceRuntime(
              process.env.LEGAL_RECOVERY_BUNDLE ?? projectRoot,
              target.application,
            );
            await verifyPdfPageEvidenceRecovery(runtime, checkpoint.pdf);
            assert.deepEqual(await retained(target, tables26), data26);
          };
          await verify(upgraded);
          const complete27 = await databaseFingerprint(upgraded.owner);
          const privileges27 = await privilegeFingerprint(upgraded.owner);
          const archive27 = join(privateDirectory, 'upgraded-schema27.dump');
          const backup27 = await dumpDatabase(admin, upgraded, tools, archive27);
          const restored = await createTarget();
          await restoreDatabase(admin, restored, tools, archive27, backup27.sha256);
          assert.deepEqual(await privilegeFingerprint(restored.owner), privileges27);
          await verify(restored);
          assert.deepEqual(await databaseFingerprint(restored.owner), complete27);
          measurements.schema26BaselineCommit = schema26.sourceCommit;
          measurements.schema26BaselineManifestSha256 = schema26.manifestSha256;
          measurements.upgradedSchema26Backup = backup26;
          measurements.upgradedSchema27Backup = backup27;
          measurements.retainedSchema26DataSha256 = data26.sha256;
          measurements.upgradedSchema27StateSha256 = complete27.sha256;
        },
      );
      assert.equal(proofFailed, false, 'Every recovery proof must pass before a report is emitted');
    } finally {
      // Pool close/drop uses the existing guard and never force-terminates a session.
      await cleanupTargetsFrom(0);
      await admin.end();
      await rm(privateDirectory, { recursive: true, force: true });
    }
    const report = process.env.LEGAL_RECOVERY_REPORT;
    if (report) {
      assert.ok(isAbsolute(report));
      assert.ok(process.env.LEGAL_RECOVERY_BUNDLE, 'Artifact report requires assembled bundle');
      const transition = { fromSchema: 26, toSchema: 27 };
      assert.equal(measurements.schema26BaselineCommit, '8a1f775fd78ed5f0b253833193f32e09f92ff460');
      assert.equal(typeof measurements.schema26To27UpgradeMilliseconds, 'number');
      const historicalSchema25Target = historicalReport.schema25Target;
      assert.ok(historicalSchema25Target);
      assert.equal(
        historicalSchema25Target.sourceCommit,
        'cacfaa349416149fbfc4e9763e38a2f9f868cb17',
      );
      assert.match(historicalSchema25Target.manifestSha256, /^[a-f0-9]{64}$/u);
      assert.equal(measurements.schema23BaselineCommit, 'c63a1ae75fbb25ecf8ce245a7ac7f951eca3945f');
      assert.equal(typeof measurements.schema23To24UpgradeMilliseconds, 'number');
      assert.equal(measurements.schema24BaselineCommit, '88fc41c65252be0115edf61d4fb6790c650d0603');
      assert.equal(typeof measurements.schema24To25UpgradeMilliseconds, 'number');
      await mkdir(dirname(report), { recursive: true, mode: 0o700 });
      await writeFile(
        report,
        JSON.stringify(
          {
            schemaVersion: 1,
            kind: 'self-host-recovery-proof',
            status: 'passed',
            createdAt: new Date().toISOString(),
            artifactSource,
            artifactManifestSha256,
            historicalSchema25Target,
            ...transition,
            historicalSchema25To26: 'passed',
            historicalSchema24To25: 'passed',
            historicalSchema23To24: 'passed',
            historicalSchema22To23: 'passed',
            historicalSchema21To22: 'passed',
            historicalSchema20To21: 'passed',
            historicalSchema19To20: 'passed',
            historicalSchema18To19: 'passed',
            historicalSchema17To18: 'passed',
            historicalSchema16To17: 'passed',
            historicalSchema15To16: 'passed',
            historicalSchema14To15: 'passed',
            historicalSchema13To14: 'passed',
            historicalSchema12To13: 'passed',
            externalDispatch: 'disabled-not-exercised',
            previousSupportedRelease: false,
            measurements,
            limitations: [
              'Owned synthetic same-major PostgreSQL16 or17 rehearsal; exact measured toolchain recorded',
              'Known application role retained inside controller-owned cluster; cross-cluster password rotation and secret custody remain operator gates',
              'PDF records are authored metadata/storage fixtures, not parser truth, model processing or PDF route admission',
              'No live firm IdP, encryption/key-custody or production recovery SLA accepted',
              'Candidate journal uses a test-only synthetic validator receipt; final DOCX is independently extracted, no mutation-engine or Word acceptance proof',
              'Assessment, table-assistance and matter-assistant receipts and fidelity/reviewer attestations are authored synthetic fixtures; no model quality, qualified human review or legal acceptance claim',
            ],
          },
          null,
          2,
        ) + '\n',
        { flag: 'wx', mode: 0o600 },
      );
    }
  },
);
