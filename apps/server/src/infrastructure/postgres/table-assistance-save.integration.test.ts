import { MatterAssistantError } from '../../application/matter-assistantports.js';
import { MatterNotesRepository } from './matter-notes.js';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { test } from 'node:test';
import pg from 'pg';
import type {
  ReviewTableCriterion,
  SaveTableAssistanceInput,
  ChangeReviewTableCellInput,
} from '@open-legal-workbench/contracts';
import {
  TableAssistanceSaveError,
  createTableAssistanceRequest,
} from '../../modules/table-assistance/index.js';
import { ReviewTableError, changeReviewTableCell } from '../../modules/review-tables/index.js';
import type { AssessmentContext } from '../../modules/model-review/index.js';
import type { AssessmentDraft } from '../../application/assessmentports.js';
import { ReviewTableConflict } from '../../application/review-tableports.js';
import {
  TableAssistanceError,
  type TableAssistanceDraft,
} from '../../application/table-assistanceports.js';
import { TableAssistance } from '../../application/table-assistance.js';
import { ApplicationError } from '../../application/workbench.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import {
  authoredPdfIngestion,
  commitAuthoredPdfFixture,
} from '../../test-support/pdf-ingestion.js';
import { ownedPreProfileReviewPool } from '../../test-support/historical-review-profile.js';
import { SourceProfileUnsupported } from '../../application/source-profile.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { planTableAssistanceDispatch } from '../models/table-assistance.js';
import { planAssessmentDispatch } from '../models/responses.js';
import { AssessmentRepository } from './assessment-repository.js';
import { databaseNow } from './execution-repository.js';
import { readTable, requestHash } from './review-table-records.js';
import { writeCellChange } from './review-table-writes.js';
import { IdentityRepository } from './identity-repository.js';
import { WorkbenchRepository, transaction } from './repository.js';
import { ReviewRepository } from './review-repository.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { ReviewTableRepository } from './review-table-repository.js';
import { TableAssistanceRepository } from './table-assistance-repository.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const saveError = (code: TableAssistanceSaveError['code']) => (error: unknown) =>
  error instanceof TableAssistanceSaveError && error.code === code;
const cellError = (code: ReviewTableError['code']) => (error: unknown) =>
  error instanceof ReviewTableError && error.code === code;

test(
  'human table assistance saves preserve exact result, normal answer ownership and complete evidence authority',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Owned disposable cluster required');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_cell_save_${randomUUID().replaceAll('-', '')}`;
    const address = new URL(connectionString);
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 8 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const tables = new ReviewTableRepository(app);
      const workbench = new WorkbenchRepository(app);
      const reviews = new ReviewRepository(app);
      const store = new TableAssistanceRepository(app, {
        planDispatch: planTableAssistanceDispatch,
        decodeReceipt: (input) =>
          JSON.parse(Buffer.from(input.receipt.bytes).toString('utf8')) as TableAssistanceDraft,
      });
      const fixture = async (answerType: 'text' | 'boolean' = 'text') => {
        const f = await createModelReviewFixture(owner!, app!);
        const actor = f.principal.id,
          matter = f.matter.id;
        const question: ReviewTableCriterion = {
          id: randomUUID(),
          question: 'What does the exact source say?',
          answerType,
        };
        const criteria = await tables.createCriteria(actor, matter, {
          setId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned human save questions',
          instructions: 'Inspect the source and explicitly author an answer.',
          provenance: 'Owned synthetic fixture',
          sourceDocumentIds: [f.sources[1].documentVersionId],
          criteria: [question],
        });
        assert.ok(criteria);
        const createTableInput = {
          tableId: randomUUID(),
          operationId: randomUUID(),
          title: 'Owned human-save table',
          criteriaSetId: criteria.criteria.set.id,
          criteriaVersion: 1,
          documentIds: [f.sources[0].documentVersionId],
        };
        const made = await tables.createTable(actor, matter, createTableInput);
        assert.ok(made);
        const table = made.table.table.id,
          row = f.sources[0].documentVersionId,
          criterion = question.id;
        const runId = randomUUID();
        const enqueueInput = {
          runId,
          operationId: randomUUID(),
          profileId: f.profile.id,
          configurationSha256: f.profile.configurationSha256,
          expectedCellRevision: 0,
        };
        await store.submit(actor, matter, table, row, criterion, enqueueInput, f.profile);
        const lease = await store.claim(`owned-save-dispatch-${runId}`, 60_000, [f.profile]);
        assert.ok(lease);
        assert.equal(lease.runId, runId);
        const prepared = await store.prepareDispatch(lease, f.profile);
        assert.ok(prepared);
        const core = createTableAssistanceRequest(prepared.manifest, prepared.source, sha256);
        const segment = core.context.segments[0]!;
        const draft: TableAssistanceDraft = {
          output: {
            schemaVersion: 1,
            outcome: 'suggested',
            value:
              answerType === 'boolean'
                ? { type: 'boolean', boolean: true }
                : { type: 'text', text: 'Owned provisional answer' },
            explanation: 'Owned synthetic suggestion; no legal-quality claim.',
            limitations: ['Human inspection required.'],
            citations: [{ segmentId: segment.id, quote: segment.text.slice(0, 28) }],
          },
          returnedModel: f.profile.model,
          providerResponseId: 'owned-save-response',
        };
        assert.equal(
          await store.storeReceipt(lease, {
            bytes: Buffer.from(JSON.stringify(draft)),
            httpStatus: 200,
          }),
          true,
        );
        assert.equal(await store.parkResponse(lease), true);
        const validationLease = await store.claimValidation(
          `owned-save-validation-${runId}`,
          60_000,
          [f.profile],
        );
        assert.ok(validationLease);
        const result = await store.publish(validationLease, f.profile, draft);
        assert.ok(result);
        const input: SaveTableAssistanceInput = {
          operationId: randomUUID(),
          resultId: result.id,
          resultContentSha256: result.contentSha256,
          expectedCellRevision: 0,
          value:
            answerType === 'boolean'
              ? { type: 'boolean', boolean: false }
              : { type: 'text', text: 'Human-corrected answer' },
          rationale: 'I inspected the exact passage and authored this answer.',
        };
        return {
          ...f,
          actor,
          matter,
          table,
          row,
          criterion,
          result,
          runId,
          input,
          modelInput: f.input,
          enqueueInput,
          createTableInput,
        };
      };
      await t.test(
        'human note attachments preserve uncited table criteria restrictions',
        async () => {
          const f = await fixture();
          const saved = await store.save(f.actor, f.matter, f.table, f.runId, f.input);
          assert.ok(saved);
          const notes = new MatterNotesRepository(app!);
          const command = {
            noteId: randomUUID(),
            operationId: randomUUID(),
            title: 'Human table evidence note',
            body: 'Human judgment after inspecting a selected quote.',
            evidenceIds: [f.result.spans[0]!.id],
          };
          const selected = await notes.preflightEvidence(f.actor, f.matter, command.evidenceIds);
          assert.ok(selected);
          assert.equal(selected.sources.length, 2);
          const note = await notes.createEvidence(f.actor, f.matter, command);
          assert.ok(note);
          assert.equal(note.note.versions[0]?.sources.length, 2);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.actor, f.sources[1].documentVersionId],
          );
          assert.equal(await notes.getV2(f.actor, f.matter, command.noteId), null);
          assert.equal(await notes.sourceV2(f.actor, f.matter, command.noteId, f.row), null);
          assert.equal(await notes.createEvidence(f.actor, f.matter, command), null);
          assert.equal(await notes.preflightEvidence(f.actor, f.matter, command.evidenceIds), null);
        },
      );
      for (const media of ['txt', 'pdf', 'mixed-over-limit'] as const)
        await t.test(
          `expanded historical table dependencies (${media}) hide one note and preserve unrelated notes`,
          async () => {
            const f = await fixture();
            const includesPdf = media !== 'txt';
            assert.ok(await store.save(f.actor, f.matter, f.table, f.runId, f.input));
            const unrelated = await tables.createTable(f.actor, f.matter, {
              ...f.createTableInput,
              tableId: randomUUID(),
              operationId: randomUUID(),
            });
            assert.ok(unrelated);
            const tableSpan = f.result.spans[0]!;
            const manualSpan = await workbench.storeEvidence(f.actor, f.matter, f.row, {
              ...tableSpan,
              id: randomUUID(),
            });
            const pendingRun = {
              ...f.enqueueInput,
              runId: randomUUID(),
              operationId: randomUUID(),
              expectedCellRevision: 1,
            };
            if (includesPdf)
              assert.ok(
                await store.submit(
                  f.actor,
                  f.matter,
                  f.table,
                  f.row,
                  f.criterion,
                  pendingRun,
                  f.profile,
                ),
              );
            const notes = new MatterNotesRepository(app!),
              command = {
                noteId: randomUUID(),
                operationId: randomUUID(),
                title: 'Original human evidence note',
                body: 'My interpretation of the original quotation.',
                evidenceIds: [f.result.spans[0]!.id],
              };
            assert.ok(await notes.createEvidence(f.actor, f.matter, command));
            const plain = await notes.create(f.actor, f.matter, {
              noteId: randomUUID(),
              operationId: randomUUID(),
              title: 'Unrelated manual note',
              body: 'Retains no source restrictions.',
              sources: [],
              origin: null,
            });
            assert.ok(plain);
            let addedSource = '';
            for (let index = 0; index < (media === 'pdf' ? 1 : 3); index++) {
              const pdf =
                includesPdf && index === (media === 'pdf' ? 0 : 2) ? authoredPdfIngestion() : null;
              const documentId = pdf?.staging.documentVersionId ?? randomUUID();
              addedSource = documentId;
              if (pdf) {
                await commitAuthoredPdfFixture(app!, f.actor, f.matter, pdf);
              } else {
                const base = f.sources[1];
                await workbench.storeDocument(f.actor, f.matter, {
                  documentVersion: { ...base.documentVersion, id: documentId },
                  extractionVersion: {
                    ...base.extractionVersion,
                    id: randomUUID(),
                    documentVersionId: documentId,
                  },
                  filename: 'Owned later dependency.txt',
                  warnings: [],
                  originalBytes: Buffer.from(base.normalizedText),
                });
              }
              const expectedRevision = await f.operator.getRevision(f.principal.firmId);
              await f.operator.setSource(
                {
                  firmId: f.principal.firmId,
                  matterId: f.matter,
                  profileId: f.profile.id,
                  configurationSha256: f.profile.configurationSha256,
                  documentVersionId: documentId,
                  active: true,
                  expectedRevision,
                },
                'Owned later historical source',
              );
              const historicalPool = pdf ? ownedPreProfileReviewPool(app!, documentId) : app!;
              const assessments = new AssessmentRepository(historicalPool, {
                planDispatch: planAssessmentDispatch,
                decodeReceipt: (value) =>
                  JSON.parse(Buffer.from(value.receipt.bytes).toString('utf8')) as AssessmentDraft,
              });
              const review = await new ReviewRepository(historicalPool).create(f.actor, f.matter, {
                title: 'Owned later assessment context',
                documentIds: [f.row, documentId],
                playbookText: 'Owned synthetic dependency growth.',
              });
              const input: typeof f.modelInput = {
                ...f.modelInput,
                inputs: [
                  { documentVersionId: f.row, role: 'contract' as const },
                  { documentVersionId: documentId, role: 'amendment' as const },
                ],
                idempotencyKey: randomUUID(),
                expectedReviewRevision: review.review.revision,
              };
              const queued = await assessments.submit(
                f.actor,
                f.matter,
                review.review.id,
                input,
                f.profile,
              );
              assert.ok(queued);
              const dispatch = await assessments.claim(`owned-growing-${index}`, 60000, [
                f.profile,
              ]);
              assert.ok(dispatch);
              assert.ok(await assessments.prepareDispatch(dispatch, f.profile));
              const context = (
                await owner!.query<{ context: AssessmentContext }>(
                  'SELECT context FROM workbench.assessment_contexts WHERE run_id=$1',
                  [queued.id],
                )
              ).rows[0]!.context;
              const segment = context.segments.find((s) => s.documentVersionId === f.row)!;
              const draft: AssessmentDraft = {
                output: {
                  schemaVersion: 1,
                  assessments: [
                    {
                      criterionId: input.criteria[0]!.id,
                      outcome: 'evidenced-issue',
                      explanation: 'Owned retained historical source growth.',
                      limitations: [],
                      citations: [{ segmentId: segment.id, quote: 'Notice is thirty days.' }],
                      suggestion: { title: 'Owned notice', details: 'Inspect full context.' },
                    },
                  ],
                },
                returnedModel: f.profile.model,
                providerResponseId: `owned-growing-${index}`,
              };
              assert.equal(
                await assessments.storeReceipt(dispatch, {
                  bytes: Buffer.from(JSON.stringify(draft)),
                  httpStatus: 200,
                }),
                true,
              );
              assert.equal(await assessments.parkResponse(dispatch), true);
              const lease = await assessments.claimValidation(
                `owned-growing-validation-${index}`,
                60000,
                [f.profile],
              );
              assert.ok(lease);
              const assessment = await assessments.publish(lease, f.profile, draft);
              assert.ok(assessment);
              // Reproduce a valid retained legacy answer through its original write shape. Current
              // transports reject introducing this broader lineage; historical reads must still retain it.
              await transaction(owner!, async (c) => {
                const detail = await readTable(c, f.table),
                  current = detail.cells[0]!,
                  at = new Date(await databaseNow(c)).toISOString();
                const change: ChangeReviewTableCellInput = {
                  kind: 'answer',
                  operationId: randomUUID(),
                  expectedRevision: current.revision,
                  answer: {
                    state: 'answered',
                    value: { type: 'text', text: 'Owned retained legacy answer' },
                    rationale: 'Owned compatibility fixture.',
                    spanIds: assessment.assessments[0]!.spanIds,
                  },
                };
                const next = changeReviewTableCell(
                  current,
                  detail.criteriaVersion.criteria[0]!,
                  change,
                  { principalId: f.actor, createdAt: at },
                );
                await writeCellChange(
                  c,
                  f.actor,
                  f.matter,
                  f.table,
                  f.row,
                  f.criterion,
                  change,
                  detail,
                  current,
                  next,
                  requestHash({
                    operation: 'change-cell',
                    matter: f.matter,
                    id: f.table,
                    row: f.row,
                    criterion: f.criterion,
                    ...change,
                  }),
                  at,
                );
              });
            }
            await assert.rejects(
              notes.preflightEvidence(f.actor, f.matter, command.evidenceIds),
              (e) =>
                includesPdf
                  ? e instanceof SourceProfileUnsupported
                  : e instanceof MatterAssistantError && e.code === 'INPUT_LIMIT',
            );
            if (includesPdf) {
              assert.equal(await tables.getTable(f.actor, f.matter, f.table), null);
              const listed = await tables.listTables(f.actor, f.matter);
              assert.ok(listed);
              assert.deepEqual(
                listed.tables.map((entry) => entry.id),
                [unrelated.table.table.id],
              );
              assert.equal(listed.hasMore, false);
              assert.equal(await tables.createTable(f.actor, f.matter, f.createTableInput), null);
              const visibleEvidence = await workbench.listEvidence(
                f.actor,
                f.matter,
                f.row,
                'legacy',
              );
              assert.ok(visibleEvidence.some((span) => span.id === manualSpan.id));
              assert.ok(!visibleEvidence.some((span) => span.id === tableSpan.id));
              assert.deepEqual(
                await workbench.getEvidence(f.actor, f.matter, f.row, tableSpan.id),
                tableSpan,
              );
              assert.equal(
                await workbench.getEvidenceBinding(
                  f.actor,
                  f.matter,
                  f.row,
                  tableSpan.id,
                  'legacy',
                ),
                null,
              );
              assert.deepEqual(
                (
                  await workbench.getEvidenceBinding(
                    f.actor,
                    f.matter,
                    f.row,
                    manualSpan.id,
                    'legacy',
                  )
                )?.span,
                manualSpan,
              );
              assert.equal(
                await store.claim('owned-table-profile-worker', 60_000, [f.profile]),
                null,
              );
              assert.deepEqual(
                (
                  await owner!.query(
                    'SELECT phase,error_code FROM workbench.table_assistance_runs WHERE id=$1',
                    [pendingRun.runId],
                  )
                ).rows,
                [{ phase: 'not-dispatched', error_code: 'ACCESS_REVOKED' }],
              );
              assert.equal(
                await tables.cellHistory(f.actor, f.matter, f.table, f.row, f.criterion),
                null,
              );
              assert.equal(
                await store.preflight(f.actor, f.matter, f.table, f.row, f.criterion, [f.profile]),
                null,
              );
              assert.equal(await store.get(f.actor, f.matter, f.table, f.runId), null);
              assert.equal(await store.save(f.actor, f.matter, f.table, f.runId, f.input), null);
              await assert.rejects(
                notes.createEvidence(f.actor, f.matter, command),
                SourceProfileUnsupported,
              );
              const attempt = { ...command, noteId: randomUUID(), operationId: randomUUID() };
              await assert.rejects(
                notes.createEvidence(f.actor, f.matter, attempt),
                SourceProfileUnsupported,
              );
              assert.equal(
                (
                  await owner!.query(
                    'SELECT 1 FROM workbench.matter_note_operations WHERE operation_id=$1',
                    [attempt.operationId],
                  )
                ).rowCount,
                0,
              );
            }
            assert.equal(await notes.getV2(f.actor, f.matter, command.noteId), null);
            assert.equal(await notes.sourceV2(f.actor, f.matter, command.noteId, f.row), null);
            assert.equal(
              await notes.reviseV2(f.actor, f.matter, command.noteId, {
                operationId: randomUUID(),
                expectedVersion: 1,
                title: 'Unavailable',
                body: 'Unavailable',
              }),
              null,
            );
            const listed = await notes.listV2(f.actor, f.matter);
            assert.ok(listed?.some((n) => n.noteId === plain.note.id));
            assert.ok(!listed?.some((n) => n.noteId === command.noteId));
            if (includesPdf) {
              await owner!.query(
                'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
                [f.actor, addedSource],
              );
              assert.equal(
                await notes.preflightEvidence(f.actor, f.matter, command.evidenceIds),
                null,
              );
              assert.equal(await notes.createEvidence(f.actor, f.matter, command), null);
            }
          },
        );
      await t.test(
        'explicit save creates an ordinary editable answer, immutable provenance and replayable receipt atomically',
        async () => {
          const f = await fixture('boolean');
          assert.equal(
            await workbench.getEvidence(f.actor, f.matter, f.row, f.result.spans[0]!.id),
            null,
          );
          const saved = await store.save(f.actor, f.matter, f.table, f.runId, f.input);
          assert.ok(saved);
          const cell = saved.table.cells[0]!;
          assert.equal(cell.revision, 1);
          assert.equal(cell.answerVersion, 1);
          assert.equal(cell.decision, null);
          assert.equal(cell.locked, false);
          assert.deepEqual(cell.answer, {
            state: 'answered',
            value: { type: 'boolean', boolean: false },
            spanIds: f.result.spans.map((span) => span.id),
            rationale: f.input.rationale,
          });
          assert.equal(saved.provenance.savedBy, f.actor);
          assert.equal(saved.provenance.resultId, f.result.id);
          assert.deepEqual(saved.provenance.spans, f.result.spans);
          assert.deepEqual(
            await workbench.getEvidence(f.actor, f.matter, f.row, f.result.spans[0]!.id),
            f.result.spans[0],
          );
          assert.deepEqual(
            (await workbench.getEvidenceBinding(f.actor, f.matter, f.row, f.result.spans[0]!.id))
              ?.span,
            f.result.spans[0],
          );
          assert.ok(
            (await workbench.listEvidence(f.actor, f.matter, f.row)).some(
              (span) => span.id === f.result.spans[0]!.id,
            ),
          );
          const retried = await store.save(f.actor, f.matter, f.table, f.runId, f.input);
          assert.equal(retried?.replay, true);
          assert.deepEqual(retried?.receipt, saved.receipt);
          assert.deepEqual(retried?.provenance, saved.provenance);
          await tables.changeCell(f.actor, f.matter, f.table, f.row, f.criterion, {
            kind: 'answer',
            operationId: randomUUID(),
            expectedRevision: 1,
            answer: {
              state: 'answered',
              value: { type: 'boolean', boolean: true },
              spanIds: f.result.spans.map((span) => span.id),
              rationale: 'A later ordinary manual correction.',
            },
          });
          await tables.changeCell(f.actor, f.matter, f.table, f.row, f.criterion, {
            kind: 'clear',
            operationId: randomUUID(),
            expectedRevision: 2,
          });
          const replayAfterEdit = await store.save(f.actor, f.matter, f.table, f.runId, f.input);
          assert.equal(replayAfterEdit?.table.cells[0]?.revision, 3);
          assert.deepEqual(replayAfterEdit?.table.cells[0]?.answer, { state: 'unanswered' });
          assert.deepEqual(replayAfterEdit?.provenance, saved.provenance);
          assert.deepEqual(
            (await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.saves,
            [saved.provenance],
          );
          const history = await tables.cellHistory(f.actor, f.matter, f.table, f.row, f.criterion);
          assert.equal(history?.events.length, 3);
          assert.equal(
            (
              await owner!.query(
                "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND payload->>'operationId'=$2",
                [f.table, f.input.operationId],
              )
            ).rowCount,
            1,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.actor, f.sources[1].documentVersionId],
          );
          assert.ok(await workbench.getDocument(f.actor, f.matter, f.row));
          assert.equal(await store.save(f.actor, f.matter, f.table, f.runId, f.input), null);
          assert.equal(
            await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion),
            null,
          );
          assert.equal(
            await workbench.getEvidence(f.actor, f.matter, f.row, f.result.spans[0]!.id),
            null,
          );
          assert.equal(
            await workbench.getEvidenceBinding(f.actor, f.matter, f.row, f.result.spans[0]!.id),
            null,
          );
          assert.equal(
            (await workbench.listEvidence(f.actor, f.matter, f.row)).some(
              (span) => span.id === f.result.spans[0]!.id,
            ),
            false,
          );
        },
      );
      await t.test(
        'a changed result identity, body digest, target revision, type or cell lock cannot save or register evidence',
        async () => {
          const f = await fixture();
          for (const command of [
            { ...f.input, resultId: randomUUID() },
            { ...f.input, resultContentSha256: 'a'.repeat(64) },
          ])
            await assert.rejects(
              store.save(f.actor, f.matter, f.table, f.runId, command),
              saveError('RESULT_CHANGED'),
            );
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, {
              ...f.input,
              expectedCellRevision: 1,
            }),
            saveError('RESULT_CELL_CHANGED'),
          );
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, {
              ...f.input,
              value: { type: 'boolean', boolean: false },
            }),
            cellError('INVALID_CELL_ANSWER'),
          );
          await tables.changeCell(f.actor, f.matter, f.table, f.row, f.criterion, {
            kind: 'lock',
            locked: true,
            expectedRevision: 0,
            operationId: randomUUID(),
          });
          // Revision mismatch takes precedence over the lock: either change invalidates the old suggestion.
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, f.input),
            cellError('REVISION_CONFLICT'),
          );
          await tables.changeCell(f.actor, f.matter, f.table, f.row, f.criterion, {
            kind: 'lock',
            locked: false,
            expectedRevision: 1,
            operationId: randomUUID(),
          });
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, {
              ...f.input,
              expectedCellRevision: 2,
            }),
            saveError('RESULT_CELL_CHANGED'),
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.evidence_spans WHERE id=$1', [
                f.result.spans[0]!.id,
              ])
            ).rowCount,
            0,
          );
          assert.deepEqual(
            (await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.saves,
            [],
          );
        },
      );
      await t.test(
        'current full source authority gates every reviewer and historical human save needs no processing permission',
        async () => {
          const f = await fixture();
          const reviewer = await new IdentityRepository(owner!).provisionPrincipal(
            {
              id: randomUUID(),
              firmId: f.principal.firmId,
              displayName: 'Owned second human reviewer',
            },
            'Owned fixture',
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id,active) VALUES($1,$2,$3,true)',
            [f.matter, reviewer.id, f.principal.firmId],
          );
          await owner!.query(
            'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id,active) VALUES($1,$2,$3,$4,true)',
            [f.row, f.matter, reviewer.id, f.principal.firmId],
          );
          assert.equal(await store.save(reviewer.id, f.matter, f.table, f.runId, f.input), null);
          await owner!.query(
            'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id,active) VALUES($1,$2,$3,$4,true)',
            [f.sources[1].documentVersionId, f.matter, reviewer.id, f.principal.firmId],
          );
          await f.operator.setProfile(
            {
              firmId: f.principal.firmId,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Synthetic processing disabled after completed receipt',
          );
          const saved = await store.save(reviewer.id, f.matter, f.table, f.runId, f.input);
          assert.equal(saved?.provenance.savedBy, reviewer.id);
          const foreign = await createModelReviewFixture(owner!, app!);
          assert.equal(
            await store.save(foreign.principal.id, f.matter, f.table, f.runId, f.input),
            null,
          );
          assert.equal(
            await store.save(f.actor, foreign.matter.id, f.table, f.runId, f.input),
            null,
          );
          assert.equal(
            await workbench.getEvidence(
              foreign.principal.id,
              f.matter,
              f.row,
              f.result.spans[0]!.id,
            ),
            null,
          );
        },
      );
      await t.test(
        'saved table evidence cannot be laundered into another table, review finding or edit proposal',
        async () => {
          const f = await fixture();
          assert.ok(await store.save(f.actor, f.matter, f.table, f.runId, f.input));
          const criteria = await tables.createCriteria(f.actor, f.matter, {
            setId: randomUUID(),
            operationId: randomUUID(),
            title: 'Weaker source-free questions',
            instructions: '',
            provenance: 'Owned synthetic fixture',
            sourceDocumentIds: [],
            criteria: [
              { id: randomUUID(), question: 'What does the row say?', answerType: 'text' },
            ],
          });
          assert.ok(criteria);
          const weaker = await tables.createTable(f.actor, f.matter, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Weaker single-row table',
            criteriaSetId: criteria.criteria.set.id,
            criteriaVersion: 1,
            documentIds: [f.row],
          });
          assert.ok(weaker);
          await assert.rejects(
            tables.changeCell(
              f.actor,
              f.matter,
              weaker.table.table.id,
              f.row,
              criteria.criteria.versions[0]!.criteria[0]!.id,
              {
                kind: 'answer',
                operationId: randomUUID(),
                expectedRevision: 0,
                answer: {
                  state: 'answered',
                  value: { type: 'text', text: 'Copied result' },
                  rationale: 'Attempted reuse',
                  spanIds: [f.result.spans[0]!.id],
                },
              },
            ),
            cellError('INVALID_CELL_ANSWER'),
          );
          assert.equal(
            await reviews.addFinding(f.actor, f.matter, f.review.id, {
              title: 'Attempted copied citation',
              details: 'Must stay within its table lineage',
              spanIds: [f.result.spans[0]!.id],
              expectedRevision: 0,
            }),
            null,
          );
          // Defense in depth: even a deliberately seeded legacy finding cannot convert table provenance into an edit target.
          const finding = {
            schemaVersion: 1,
            id: randomUUID(),
            reviewId: f.review.id,
            contentVersion: 1,
            inputSetSha256: f.review.inputSetSha256,
            title: 'Hostile legacy link',
            details: 'Synthetic bypass fixture',
            spanIds: [f.result.spans[0]!.id],
            createdBy: f.actor,
            createdAt: new Date().toISOString(),
          };
          await owner!.query(
            'INSERT INTO workbench.review_findings(id,review_id,input_set_sha256,review_revision,metadata) VALUES($1,$2,$3,1,$4::jsonb)',
            [finding.id, f.review.id, f.review.inputSetSha256, JSON.stringify(finding)],
          );
          assert.equal(
            await reviews.createProposal(f.actor, f.matter, f.review.id, {
              operationId: randomUUID(),
              findingId: finding.id,
              spanId: f.result.spans[0]!.id,
              expectedRevision: 0,
              replacementText: 'Replacement',
              rationale: 'Must not reuse table-selected citations.',
            }),
            null,
          );
        },
      );
      await t.test(
        'legacy assessment citations in cleared table history retain every original review restriction',
        async () => {
          const f = await fixture();
          const assessments = new AssessmentRepository(app!, {
            planDispatch: planAssessmentDispatch,
            decodeReceipt: (value) =>
              JSON.parse(Buffer.from(value.receipt.bytes).toString('utf8')) as AssessmentDraft,
          });
          const queued = await assessments.submit(
            f.actor,
            f.matter,
            f.review.id,
            f.modelInput,
            f.profile,
          );
          assert.ok(queued);
          const dispatch = await assessments.claim('owned-legacy-assessment-dispatch', 60_000, [
            f.profile,
          ]);
          assert.ok(dispatch);
          assert.ok(await assessments.prepareDispatch(dispatch, f.profile));
          const contextRows = await owner!.query<{ context: AssessmentContext }>(
            'SELECT context FROM workbench.assessment_contexts WHERE run_id=$1',
            [queued.id],
          );
          const segment = contextRows.rows[0]!.context.segments.find(
            (entry) => entry.documentVersionId === f.row,
          )!;
          const draft: AssessmentDraft = {
            output: {
              schemaVersion: 1,
              assessments: [
                {
                  criterionId: f.modelInput.criteria[0]!.id,
                  outcome: 'evidenced-issue',
                  explanation: 'Owned synthetic legacy assessment.',
                  limitations: ['Retain both review inputs.'],
                  citations: [{ segmentId: segment.id, quote: 'Notice is thirty days.' }],
                  suggestion: {
                    title: 'Owned notice observation',
                    details: 'Check both exact inputs.',
                  },
                },
              ],
            },
            returnedModel: f.profile.model,
            providerResponseId: 'owned-legacy-assessment-response',
          };
          assert.equal(
            await assessments.storeReceipt(dispatch, {
              bytes: Buffer.from(JSON.stringify(draft)),
              httpStatus: 200,
            }),
            true,
          );
          assert.equal(await assessments.parkResponse(dispatch), true);
          const lease = await assessments.claimValidation(
            'owned-legacy-assessment-validator',
            60_000,
            [f.profile],
          );
          assert.ok(lease);
          const assessment = await assessments.publish(lease, f.profile, draft);
          assert.ok(assessment);
          const criteria = await tables.createCriteria(f.actor, f.matter, {
            setId: randomUUID(),
            operationId: randomUUID(),
            title: 'Legacy source-free questions',
            instructions: '',
            provenance: 'Owned historical fixture',
            sourceDocumentIds: [],
            criteria: [{ id: randomUUID(), question: 'What is the notice?', answerType: 'text' }],
          });
          assert.ok(criteria);
          const table = await tables.createTable(f.actor, f.matter, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Legacy assessment-linked table',
            criteriaSetId: criteria.criteria.set.id,
            criteriaVersion: 1,
            documentIds: [f.row],
          });
          assert.ok(table);
          const id = table.table.table.id,
            criterion = table.table.criteriaVersion.criteria[0]!.id;
          const command: ChangeReviewTableCellInput = {
            kind: 'answer',
            operationId: randomUUID(),
            expectedRevision: 0,
            answer: {
              state: 'answered',
              value: { type: 'text', text: 'Legacy assessment-selected answer' },
              rationale: 'Owned historical compatibility fixture.',
              spanIds: assessment.assessments.flatMap((entry) => entry.spanIds),
            },
          };
          await assert.rejects(
            tables.changeCell(f.actor, f.matter, id, f.row, criterion, command),
            cellError('INVALID_CELL_ANSWER'),
          );
          // Reproduce a valid previously persisted human answer via the old owner write shape only.
          // This test seam is deliberately outside current transports and the guarded command API.
          await transaction(owner!, async (c) => {
            await c.query('SELECT id FROM workbench.review_tables WHERE id=$1 FOR UPDATE', [id]);
            const detail = await readTable(c, id),
              current = detail.cells[0]!;
            const at = new Date(await databaseNow(c)).toISOString();
            const next = changeReviewTableCell(
              current,
              detail.criteriaVersion.criteria[0]!,
              command,
              { principalId: f.actor, createdAt: at },
            );
            await writeCellChange(
              c,
              f.actor,
              f.matter,
              id,
              f.row,
              criterion,
              command,
              detail,
              current,
              next,
              requestHash({
                operation: 'change-cell',
                matter: f.matter,
                id,
                row: f.row,
                criterion,
                ...command,
              }),
              at,
            );
          });
          assert.equal((await tables.getTable(f.actor, f.matter, id))?.cells[0]?.revision, 1);
          await tables.changeCell(f.actor, f.matter, id, f.row, criterion, {
            kind: 'clear',
            operationId: randomUUID(),
            expectedRevision: 1,
          });
          assert.deepEqual((await tables.getTable(f.actor, f.matter, id))?.cells[0]?.answer, {
            state: 'unanswered',
          });
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.actor, f.sources[1].documentVersionId],
          );
          assert.ok(await workbench.getDocument(f.actor, f.matter, f.row));
          assert.equal(await tables.getTable(f.actor, f.matter, id), null);
          assert.equal(await tables.cellHistory(f.actor, f.matter, id, f.row, criterion), null);
          assert.equal(
            await tables.changeCell(f.actor, f.matter, id, f.row, criterion, command),
            null,
          );
          assert.equal(
            (await tables.listTables(f.actor, f.matter))?.tables.some((entry) => entry.id === id),
            false,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
            [f.actor, f.sources[1].documentVersionId],
          );
          assert.equal(
            (await tables.cellHistory(f.actor, f.matter, id, f.row, criterion))?.events.length,
            2,
          );
        },
      );
      await t.test(
        'committed enqueue acknowledgement recovery survives missing or changed processors but not changed intent or revoked authority',
        async () => {
          const f = await fixture();
          const removed = new TableAssistance({
            store,
            profiles: [],
            availableDispatchers: new Set(),
          });
          const changed = new TableAssistance({
            store,
            profiles: [{ ...f.profile, configurationSha256: 'b'.repeat(64) }],
            availableDispatchers: new Set([f.profile.id]),
          });
          for (const facade of [removed, changed]) {
            const replay = await facade.submit(
              f.actor,
              f.matter,
              f.table,
              f.row,
              f.criterion,
              f.enqueueInput,
            );
            assert.equal(replay.replay, true);
            assert.equal(replay.run.id, f.runId);
            assert.equal(replay.run.status, 'completed');
            await assert.rejects(
              facade.submit(f.actor, f.matter, f.table, f.row, f.criterion, {
                ...f.enqueueInput,
                configurationSha256: 'c'.repeat(64),
              }),
              (error: unknown) =>
                error instanceof TableAssistanceError && error.code === 'RUN_CONFLICT',
            );
          }
          await assert.rejects(
            removed.submit(f.actor, f.matter, f.table, f.row, f.criterion, {
              ...f.enqueueInput,
              runId: randomUUID(),
              operationId: randomUUID(),
            }),
            (error: unknown) =>
              error instanceof ApplicationError && error.code === 'PROCESSOR_UNAVAILABLE',
          );
          await assert.rejects(
            changed.submit(f.actor, f.matter, f.table, f.row, f.criterion, {
              ...f.enqueueInput,
              runId: randomUUID(),
              operationId: randomUUID(),
            }),
            (error: unknown) =>
              error instanceof ApplicationError && error.code === 'PROCESSOR_CHANGED',
          );
          await f.operator.setProfile(
            {
              firmId: f.principal.firmId,
              profileId: f.profile.id,
              configurationSha256: f.profile.configurationSha256,
              active: false,
              expectedRevision: await f.operator.getRevision(f.principal.firmId),
            },
            'Synthetic processing revoked after committed enqueue',
          );
          assert.equal(
            (await removed.submit(f.actor, f.matter, f.table, f.row, f.criterion, f.enqueueInput))
              .replay,
            true,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.table_assistance_runs WHERE table_id=$1',
                [f.table],
              )
            ).rowCount,
            1,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.actor, f.sources[1].documentVersionId],
          );
          for (const facade of [removed, changed])
            await assert.rejects(
              facade.submit(f.actor, f.matter, f.table, f.row, f.criterion, f.enqueueInput),
              (error: unknown) => error instanceof ApplicationError && error.code === 'NOT_FOUND',
            );
        },
      );
      await t.test(
        'same-operation concurrent saves reconcile once; changed intent and ordinary receipt reuse refuse',
        async () => {
          const f = await fixture();
          const [first, replay] = await Promise.all([
            store.save(f.actor, f.matter, f.table, f.runId, f.input),
            store.save(f.actor, f.matter, f.table, f.runId, f.input),
          ]);
          assert.ok(first && replay);
          assert.notEqual(first.replay, replay.replay);
          assert.equal(first.provenance.id, replay.provenance.id);
          assert.equal(
            (await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.saves.length,
            1,
          );
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, {
              ...f.input,
              rationale: 'Changed intent',
            }),
            ReviewTableConflict,
          );
          await assert.rejects(
            tables.changeCell(f.actor, f.matter, f.table, f.row, f.criterion, {
              kind: 'clear',
              expectedRevision: 1,
              operationId: f.input.operationId,
            }),
            ReviewTableConflict,
          );
          const oldOperation = randomUUID();
          await tables.changeCell(f.actor, f.matter, f.table, f.row, f.criterion, {
            kind: 'lock',
            locked: false,
            expectedRevision: 1,
            operationId: oldOperation,
          });
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, {
              ...f.input,
              operationId: oldOperation,
            }),
            ReviewTableConflict,
          );
        },
      );
      await t.test(
        'competing human operations cannot both apply the same original result',
        async () => {
          const f = await fixture();
          const outcomes = await Promise.allSettled([
            store.save(f.actor, f.matter, f.table, f.runId, f.input),
            store.save(f.actor, f.matter, f.table, f.runId, {
              ...f.input,
              operationId: randomUUID(),
              rationale: 'A competing reviewer operation.',
            }),
          ]);
          assert.equal(outcomes.filter((outcome) => outcome.status === 'fulfilled').length, 1);
          const refused = outcomes.find((outcome) => outcome.status === 'rejected');
          assert.ok(refused && refused.status === 'rejected');
          assert.equal(cellError('REVISION_CONFLICT')(refused.reason), true);
          assert.equal((await tables.getTable(f.actor, f.matter, f.table))?.cells[0]?.revision, 1);
          assert.equal(
            (await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.saves.length,
            1,
          );
        },
      );
      await t.test(
        'failure at the owner outbox rolls back answer, evidence, provenance and receipt and permits exact retry',
        async () => {
          const f = await fixture();
          const name = `owned_save_fault_${randomUUID().replaceAll('-', '')}`;
          await owner!
            .query(`CREATE FUNCTION workbench.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
          IF NEW.payload->>'operationId'='${f.input.operationId}' THEN RAISE EXCEPTION 'Owned save commit fault'; END IF; RETURN NEW; END; $$`);
          await owner!.query(
            `CREATE TRIGGER ${name} BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.${name}()`,
          );
          try {
            await assert.rejects(
              store.save(f.actor, f.matter, f.table, f.runId, f.input),
              /Owned save commit fault/,
            );
            assert.equal(
              (await tables.getTable(f.actor, f.matter, f.table))?.cells[0]?.revision,
              0,
            );
            assert.equal(
              (await tables.cellHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.events
                .length,
              0,
            );
            assert.equal(
              (await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.saves
                .length,
              0,
            );
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.review_table_operations WHERE actor_id=$1 AND operation_id=$2',
                  [f.actor, f.input.operationId],
                )
              ).rowCount,
              0,
            );
            assert.equal(
              (
                await owner!.query('SELECT 1 FROM workbench.evidence_spans WHERE id=$1', [
                  f.result.spans[0]!.id,
                ])
              ).rowCount,
              0,
            );
          } finally {
            await owner!.query(`DROP TRIGGER ${name} ON workbench.outbox`);
            await owner!.query(`DROP FUNCTION workbench.${name}()`);
          }
          assert.equal(
            (await store.save(f.actor, f.matter, f.table, f.runId, f.input))?.replay,
            false,
          );
        },
      );
      await t.test(
        'a preexisting evidence identity is never relabeled as result provenance',
        async () => {
          const f = await fixture();
          await workbench.storeEvidence(f.actor, f.matter, f.row, f.result.spans[0]!);
          await assert.rejects(
            store.save(f.actor, f.matter, f.table, f.runId, f.input),
            saveError('RESULT_CHANGED'),
          );
          assert.equal(
            (await store.saveHistory(f.actor, f.matter, f.table, f.row, f.criterion))?.saves.length,
            0,
          );
          assert.equal((await tables.getTable(f.actor, f.matter, f.table))?.cells[0]?.revision, 0);
        },
      );
      await t.test(
        'saved provenance is immutable and deferred constraints refuse incomplete lineage',
        async () => {
          const f = await fixture();
          const saved = await store.save(f.actor, f.matter, f.table, f.runId, f.input);
          assert.ok(saved);
          await assert.rejects(
            owner!.query(
              'UPDATE workbench.table_assistance_saves SET metadata=metadata WHERE id=$1',
              [saved.provenance.id],
            ),
            /Immutable/,
          );
          await assert.rejects(
            owner!.query('DELETE FROM workbench.table_assistance_saved_spans WHERE span_id=$1', [
              f.result.spans[0]!.id,
            ]),
            /Immutable/,
          );
          await assert.rejects(
            app!.query(
              'UPDATE workbench.table_assistance_saves SET metadata=metadata WHERE id=$1',
              [saved.provenance.id],
            ),
            /permission denied/,
          );
          const orphan = randomUUID();
          await workbench.storeEvidence(f.actor, f.matter, f.row, {
            ...f.result.spans[0]!,
            id: orphan,
          });
          await assert.rejects(
            owner!.query(
              'INSERT INTO workbench.table_assistance_saved_spans(span_id,save_id) VALUES($1,$2)',
              [orphan, saved.provenance.id],
            ),
            /exact result, answer and evidence lineage/,
          );
        },
      );
      await t.test(
        'a source revocation that wins its grant lock defeats even an exact lost-ack replay',
        async () => {
          const f = await fixture();
          assert.ok(await store.save(f.actor, f.matter, f.table, f.runId, f.input));
          const control = await owner!.connect();
          let pending: Promise<unknown> | undefined;
          try {
            await control.query('BEGIN');
            await control.query(
              'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
              [f.actor, f.sources[1].documentVersionId],
            );
            pending = store.save(f.actor, f.matter, f.table, f.runId, f.input);
            let blocked = false;
            for (let attempt = 0; attempt < 200; attempt++) {
              const waiting = await owner!.query<{ count: number }>(
                "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%lock_authorized_document%'",
              );
              if (waiting.rows[0]!.count > 0) {
                blocked = true;
                break;
              }
              await setTimeout(5);
            }
            assert.equal(
              blocked,
              true,
              'Save must wait for the authoritative current source grant',
            );
            await control.query('COMMIT');
            assert.equal(await pending, null);
          } finally {
            await control.query('ROLLBACK');
            await pending;
            control.release();
          }
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
