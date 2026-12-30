import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import type {
  CreateReviewCriteriaInput,
  CreateReviewTableInput,
  ReviewTableDetail,
  ChangeReviewTableCellInput,
} from '@open-legal-workbench/contracts';
import { ReviewTableConflict } from '../../application/review-tableports.js';
import { createSourceSpan } from '../../modules/evidence/index.js';
import { ReviewTableError } from '../../modules/review-tables/index.js';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole } from './application-role.js';
import { migrate } from './migrate.js';
import { WorkbenchRepository } from './repository.js';
import { IdentityRepository } from './identity-repository.js';
import { ReviewTableRepository } from './review-table-repository.js';
const criteriaInput = (): CreateReviewCriteriaInput => ({
  setId: randomUUID(),
  operationId: randomUUID(),
  title: 'Owned synthetic notice criteria',
  instructions: 'Inspect only the row source.',
  provenance: 'Owned synthetic manual criteria',
  sourceDocumentIds: [],
  criteria: [
    { id: randomUUID(), question: 'What notice applies? 😀', answerType: 'text' },
    { id: randomUUID(), question: 'Is notice explicit?', answerType: 'boolean' },
  ],
});
const isCode = (code: string) => (error: unknown) =>
  (error instanceof ReviewTableError || error instanceof ReviewTableConflict) &&
  error.code === code;
test(
  'manual tables preserve immutable criteria, complete source authority and atomic human cell history',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Explicit disposable cluster required');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_tables_${randomUUID().replaceAll('-', '')}`;
    const address = new URL(connectionString);
    let owner: pg.Pool | undefined;
    let app: pg.Pool | undefined;
    let created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const tables = new ReviewTableRepository(app);
      const f = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const actor = f.principal.id;
      const matter = f.matter.id;
      const colleague = await new IdentityRepository(owner).provisionPrincipal(
        { id: randomUUID(), firmId: f.principal.firmId, displayName: 'Owned table colleague' },
        'Owned manual table fixture',
      );
      await owner.query(
        'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
        [matter, colleague.id, f.principal.firmId],
      );
      for (const source of f.sources)
        await owner.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [source.documentVersionId, matter, colleague.id, f.principal.firmId],
        );
      const createCriteria = async (input = criteriaInput()) => {
        const r = await tables.createCriteria(actor, matter, input);
        assert.ok(r);
        return r;
      };
      const initialCriteria = await createCriteria();
      const tableInput = (
        overrides: Partial<CreateReviewTableInput> = {},
      ): CreateReviewTableInput => ({
        tableId: randomUUID(),
        operationId: randomUUID(),
        title: 'Owned synthetic notice table',
        criteriaSetId: initialCriteria.criteria.set.id,
        criteriaVersion: 1,
        documentIds: f.sources.map((s) => s.documentVersionId),
        ...overrides,
      });
      const createTable = async (input = tableInput()) => {
        const r = await tables.createTable(actor, matter, input);
        assert.ok(r);
        return r;
      };
      const cell = (
        detail: ReviewTableDetail,
        row = f.sources[0].documentVersionId,
        criterion = detail.criteriaVersion.criteria[0]!.id,
      ) => {
        const found = detail.cells.find(
          (c) => c.rowDocumentVersionId === row && c.criterionId === criterion,
        );
        assert.ok(found);
        return found;
      };
      const span = await new WorkbenchRepository(app).storeEvidence(
        actor,
        matter,
        f.sources[0].documentVersionId,
        createSourceSpan(
          {
            id: randomUUID(),
            documentVersion: f.sources[0].documentVersion,
            extractionVersion: f.sources[0].extractionVersion,
            startByte: 0,
            endByte: Buffer.byteLength('Synthetic contract — Éire 😀.', 'utf8'),
            createdAt: new Date().toISOString(),
          },
          (bytes) => createHash('sha256').update(bytes).digest('hex'),
        ),
      );
      const answer = (
        expectedRevision = 0,
      ): Extract<ChangeReviewTableCellInput, { kind: 'answer' }> => ({
        operationId: randomUUID(),
        expectedRevision,
        kind: 'answer',
        answer: {
          state: 'answered',
          value: { type: 'text', text: 'Thirty days 😀' },
          spanIds: [span.id],
          rationale: 'Exact row source only.',
        },
      });
      const change = async (
        detail: ReviewTableDetail,
        input: ChangeReviewTableCellInput,
        row = f.sources[0].documentVersionId,
        criterion = detail.criteriaVersion.criteria[0]!.id,
      ) => {
        const r = await tables.changeCell(actor, matter, detail.table.id, row, criterion, input);
        assert.ok(r);
        return r;
      };
      await t.test(
        'criteria reuse remains pinned, colleagues have explicit member-and-source authority, and restart preserves state',
        async () => {
          const request = tableInput();
          const first = await createTable(request);
          const second = await createTable(
            tableInput({ documentIds: [f.sources[1].documentVersionId] }),
          );
          const revise = {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Later notice questions',
            instructions: 'Later authored instructions.',
            provenance: 'Owned later manual criteria',
            criteria: initialCriteria.criteria.versions[0]!.criteria,
          };
          const revised = await tables.reviseCriteria(
            actor,
            matter,
            initialCriteria.criteria.set.id,
            revise,
          );
          assert.ok(revised);
          assert.equal(revised.criteria.set.latestVersion, 2);
          assert.equal(
            (await tables.getCriteria(actor, matter, initialCriteria.criteria.set.id))?.set.title,
            revise.title,
          );
          assert.equal(
            (await tables.getTable(actor, matter, first.table.table.id))?.criteriaVersion.version,
            1,
          );
          assert.equal(
            (await tables.getTable(actor, matter, second.table.table.id))?.criteriaVersion.version,
            1,
          );
          const changed = await change(first.table, answer());
          assert.equal(cell(changed.table).answerVersion, 1);
          const replay = await tables.createTable(actor, matter, request);
          assert.equal(replay?.replay, true);
          assert.equal(replay.receipt.appliedRevision, 0);
          assert.equal(replay.table.table.revision, 1);
          assert.deepEqual(
            await new ReviewTableRepository(app!).getTable(actor, matter, first.table.table.id),
            changed.table,
          );
          const colleagueChange = await tables.changeCell(
            colleague.id,
            matter,
            first.table.table.id,
            f.sources[0].documentVersionId,
            initialCriteria.criteria.versions[0]!.criteria[0]!.id,
            {
              operationId: randomUUID(),
              expectedRevision: 1,
              kind: 'decision',
              expectedAnswerVersion: 1,
              disposition: 'accepted',
              note: 'Owned colleague review',
            },
          );
          assert.equal(cell(colleagueChange!.table).decision?.createdBy, colleague.id);
        },
      );
      await t.test(
        'decision binds exact answer, lock protects all content and clear never resurrects an older answer',
        async () => {
          const initial = await createTable();
          let current = await change(initial.table, answer());
          const originalAnswer = answer(1);
          await assert.rejects(
            change(current.table, {
              operationId: randomUUID(),
              expectedRevision: 1,
              kind: 'decision',
              expectedAnswerVersion: 2,
              disposition: 'accepted',
              note: '',
            }),
            isCode('ANSWER_VERSION_CONFLICT'),
          );
          current = await change(current.table, {
            operationId: randomUUID(),
            expectedRevision: 1,
            kind: 'decision',
            expectedAnswerVersion: 1,
            disposition: 'accepted',
            note: 'Checked exact source',
          });
          current = await change(current.table, {
            operationId: randomUUID(),
            expectedRevision: 2,
            kind: 'lock',
            locked: true,
          });
          await assert.rejects(change(current.table, answer(3)), isCode('CELL_LOCKED'));
          await assert.rejects(
            change(current.table, {
              operationId: randomUUID(),
              expectedRevision: 3,
              kind: 'decision',
              expectedAnswerVersion: 1,
              disposition: 'rejected',
              note: '',
            }),
            isCode('CELL_LOCKED'),
          );
          current = await change(current.table, {
            operationId: randomUUID(),
            expectedRevision: 3,
            kind: 'lock',
            locked: false,
          });
          current = await change(current.table, {
            operationId: randomUUID(),
            expectedRevision: 4,
            kind: 'clear',
          });
          assert.equal(cell(current.table).answer.state, 'unanswered');
          assert.equal(cell(current.table).answerVersion, 2);
          assert.equal(cell(current.table).decision, null);
          const history = await tables.cellHistory(
            actor,
            matter,
            initial.table.table.id,
            f.sources[0].documentVersionId,
            initialCriteria.criteria.versions[0]!.criteria[0]!.id,
          );
          assert.deepEqual(
            history?.events.map((e) => e.kind),
            ['answer', 'decision', 'lock', 'lock', 'clear'],
          );
          assert.equal(history.events[0]?.cell.answer.state, 'answered');
          await assert.rejects(change(current.table, originalAnswer), isCode('REVISION_CONFLICT'));
        },
      );
      await t.test(
        'same-cell CAS conflicts while independent cells both commit; replay returns current state with original receipt',
        async () => {
          const initial = await createTable();
          const request = answer();
          const [a, b] = await Promise.allSettled([
            change(initial.table, request),
            change(initial.table, answer()),
          ]);
          assert.equal([a, b].filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal(
            [a, b].filter((r) => r.status === 'rejected' && isCode('REVISION_CONFLICT')(r.reason))
              .length,
            1,
          );
          const row = f.sources[1].documentVersionId;
          const independent = await Promise.all([
            change(
              initial.table,
              {
                operationId: randomUUID(),
                expectedRevision: 0,
                kind: 'answer',
                answer: { state: 'not-found', rationale: 'Inspected the exact amendment row.' },
              },
              row,
            ),
            change(
              initial.table,
              {
                operationId: randomUUID(),
                expectedRevision: 0,
                kind: 'answer',
                answer: {
                  state: 'interpretation',
                  rationale: 'An explicit interpretation of the row.',
                },
              },
              row,
              initialCriteria.criteria.versions[0]!.criteria[1]!.id,
            ),
          ]);
          assert.equal(independent.length, 2);
          const latest = await tables.getTable(actor, matter, initial.table.table.id);
          assert.equal(latest?.table.revision, 3);
          const winner = a.status === 'fulfilled' ? request : null;
          if (winner) {
            const replay = await change(latest, winner);
            assert.equal(replay.replay, true);
            assert.equal(replay.receipt.appliedRevision, 1);
            assert.equal(replay.table.table.revision, 3);
            await assert.rejects(
              change(latest, {
                ...winner,
                answer: { state: 'not-found', rationale: 'Changed operation' },
              }),
              isCode('TABLE_OPERATION_CONFLICT'),
            );
          }
        },
      );
      await t.test(
        'wrong row, extraction or criterion evidence is rejected atomically without receipts or history',
        async () => {
          const initial = await createTable();
          const request = answer();
          await assert.rejects(
            change(initial.table, request, f.sources[1].documentVersionId),
            isCode('INVALID_CELL_ANSWER'),
          );
          assert.equal(
            (await tables.getTable(actor, matter, initial.table.table.id))?.table.revision,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.review_table_operations WHERE actor_id=$1 AND operation_id=$2',
                [actor, request.operationId],
              )
            ).rowCount,
            0,
          );
          const otherText = 'Owned alternate extraction of the same original. 😀';
          const alternate = {
            ...f.sources[0].extractionVersion,
            id: randomUUID(),
            normalizedText: otherText,
            textSha256: createHash('sha256').update(otherText).digest('hex'),
          };
          await owner!.query(
            'INSERT INTO workbench.extraction_versions(id,document_version_id,metadata) VALUES($1,$2,$3::jsonb)',
            [alternate.id, f.sources[0].documentVersionId, JSON.stringify(alternate)],
          );
          const alternateSpan = await new WorkbenchRepository(app!).storeEvidence(
            actor,
            matter,
            f.sources[0].documentVersionId,
            createSourceSpan(
              {
                id: randomUUID(),
                documentVersion: f.sources[0].documentVersion,
                extractionVersion: alternate,
                startByte: 0,
                endByte: Buffer.byteLength(otherText),
                createdAt: new Date().toISOString(),
              },
              (bytes) => createHash('sha256').update(bytes).digest('hex'),
            ),
          );
          await assert.rejects(
            change(initial.table, {
              ...answer(),
              answer: {
                state: 'answered',
                value: { type: 'text', text: 'Wrong extraction' },
                spanIds: [alternateSpan.id],
                rationale: '',
              },
            }),
            isCode('INVALID_CELL_ANSWER'),
          );
          const badType = {
            ...answer(),
            answer: {
              state: 'answered' as const,
              value: { type: 'boolean' as const, boolean: true },
              spanIds: [span.id],
              rationale: '',
            },
          };
          await assert.rejects(change(initial.table, badType), isCode('INVALID_CELL_ANSWER'));
          assert.equal(
            await tables.cellHistory(
              actor,
              matter,
              initial.table.table.id,
              f.sources[0].documentVersionId,
              randomUUID(),
            ),
            null,
          );
        },
      );
      await t.test(
        'cross-firm/matter and hidden resource ID collisions return no resource metadata',
        async () => {
          const initial = await createTable();
          assert.equal(
            await tables.getTable(foreign.principal.id, matter, initial.table.table.id),
            null,
          );
          assert.equal(
            await tables.getTable(actor, foreign.matter.id, initial.table.table.id),
            null,
          );
          assert.equal(
            await tables.createTable(
              foreign.principal.id,
              foreign.matter.id,
              tableInput({
                tableId: initial.table.table.id,
                criteriaSetId: initialCriteria.criteria.set.id,
                documentIds: [foreign.sources[0].documentVersionId],
              }),
            ),
            null,
          );
          assert.equal(
            await tables.createCriteria(foreign.principal.id, foreign.matter.id, {
              ...criteriaInput(),
              setId: initialCriteria.criteria.set.id,
            }),
            null,
          );
          assert.equal(
            await tables.createTable(
              actor,
              matter,
              tableInput({ documentIds: [foreign.sources[0].documentVersionId] }),
            ),
            null,
          );
        },
      );
      await t.test(
        'uncited row and criteria-source revocation close lists, exact reads, every mutation and replay',
        async () => {
          const dependencies = await createCriteria({
            ...criteriaInput(),
            sourceDocumentIds: [f.sources[1].documentVersionId],
          });
          const request = tableInput({
            criteriaSetId: dependencies.criteria.set.id,
            documentIds: [f.sources[0].documentVersionId],
          });
          const first = await createTable(request);
          const saved = answer();
          await change(first.table, saved);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
          assert.equal(await tables.getCriteria(actor, matter, dependencies.criteria.set.id), null);
          assert.equal(await tables.getTable(actor, matter, first.table.table.id), null);
          assert.equal(await tables.createTable(actor, matter, request), null);
          assert.equal(
            await tables.changeCell(
              actor,
              matter,
              first.table.table.id,
              f.sources[0].documentVersionId,
              initialCriteria.criteria.versions[0]!.criteria[0]!.id,
              saved,
            ),
            null,
          );
          assert.equal(
            await tables.cellHistory(
              actor,
              matter,
              first.table.table.id,
              f.sources[0].documentVersionId,
              dependencies.criteria.versions[0]!.criteria[0]!.id,
            ),
            null,
          );
          assert.ok(
            !(await tables.listTables(actor, matter))?.tables.some(
              (t) => t.id === first.table.table.id,
            ),
          );
          assert.ok(
            !(await tables.listCriteria(actor, matter))?.sets.some(
              (s) => s.id === dependencies.criteria.set.id,
            ),
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, actor],
          );
        },
      );
      await t.test(
        'immutable context and least privilege reject malformed direct SQL and extra context insertions',
        async () => {
          const initial = await createTable();
          const client = await app!.connect();
          try {
            await client.query('BEGIN');
            await assert.rejects(
              client.query(
                "UPDATE workbench.review_tables SET metadata=jsonb_set(metadata,'{title}','\"Tampered\"'),revision=revision+1 WHERE id=$1",
                [initial.table.table.id],
              ),
            );
            await client.query('ROLLBACK');
            await client.query('BEGIN');
            await assert.rejects(
              client.query('DELETE FROM workbench.review_table_cells WHERE table_id=$1', [
                initial.table.table.id,
              ]),
            );
            await client.query('ROLLBACK');
            await client.query('BEGIN');
            await client.query(
              'INSERT INTO workbench.review_table_criteria(table_id,criterion_id) VALUES($1,$2)',
              [initial.table.table.id, randomUUID()],
            );
            await assert.rejects(client.query('COMMIT'));
            await client.query('ROLLBACK');
            await client.query('BEGIN');
            await assert.rejects(
              client.query(
                "UPDATE workbench.review_table_cells SET revision=revision+1,metadata=metadata-'criterionId' WHERE table_id=$1",
                [initial.table.table.id],
              ),
            );
            await client.query('ROLLBACK');
          } finally {
            client.release();
          }
          assert.equal(
            (await tables.getTable(actor, matter, initial.table.table.id))?.table.revision,
            0,
          );
        },
      );
      await t.test(
        'operation digests ignore JSON key order while IDs, actor and semantic inputs remain bound',
        async () => {
          const request = criteriaInput();
          const created = await createCriteria(request);
          const reordered = Object.fromEntries(
            Object.entries(request).reverse(),
          ) as CreateReviewCriteriaInput;
          const replay = await tables.createCriteria(actor, matter, reordered);
          assert.equal(replay?.replay, true);
          assert.deepEqual(replay.criteria, created.criteria);
          await assert.rejects(
            tables.createCriteria(actor, matter, {
              ...criteriaInput(),
              operationId: request.operationId,
            }),
            isCode('TABLE_OPERATION_CONFLICT'),
          );
          const table = await createTable();
          const command = answer();
          const changed = await change(table.table, command);
          const reorderedCommand = Object.fromEntries(
            Object.entries(command).reverse(),
          ) as ChangeReviewTableCellInput;
          assert.equal((await change(changed.table, reorderedCommand)).replay, true);
        },
      );
      await t.test(
        'concurrent creations serialize IDs; concurrent criteria versions CAS independently from existing tables',
        async () => {
          const request = tableInput();
          const results = await Promise.allSettled([
            createTable(request),
            createTable({ ...request, operationId: randomUUID() }),
          ]);
          assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal(
            results.filter((r) => r.status === 'rejected' && isCode('TABLE_EXISTS')(r.reason))
              .length,
            1,
          );
          const criteria = await createCriteria();
          const version = {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Concurrent questions',
            instructions: '',
            provenance: 'Owned concurrency fixture',
            criteria: criteria.criteria.versions[0]!.criteria,
          };
          const versions = await Promise.allSettled([
            tables.reviseCriteria(actor, matter, criteria.criteria.set.id, version),
            tables.reviseCriteria(actor, matter, criteria.criteria.set.id, {
              ...version,
              operationId: randomUUID(),
            }),
          ]);
          assert.equal(versions.filter((r) => r.status === 'fulfilled').length, 1);
          assert.equal(
            versions.filter(
              (r) => r.status === 'rejected' && isCode('CRITERIA_VERSION_CONFLICT')(r.reason),
            ).length,
            1,
          );
        },
      );
      await t.test(
        'outbox failure rolls back cell state, immutable history and operation receipt',
        async () => {
          const initial = await createTable();
          const command = answer();
          await owner!.query(
            `CREATE FUNCTION workbench.reject_table_fixture_outbox() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.aggregate_id='${initial.table.table.id}'::uuid THEN RAISE EXCEPTION 'Owned injected rollback'; END IF; RETURN NEW; END; $$; CREATE TRIGGER reject_table_fixture_outbox BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_table_fixture_outbox()`,
          );
          try {
            await assert.rejects(change(initial.table, command));
          } finally {
            await owner!.query(
              'DROP TRIGGER reject_table_fixture_outbox ON workbench.outbox; DROP FUNCTION workbench.reject_table_fixture_outbox()',
            );
          }
          assert.equal(
            (await tables.getTable(actor, matter, initial.table.table.id))?.table.revision,
            0,
          );
          assert.equal(
            (
              await tables.cellHistory(
                actor,
                matter,
                initial.table.table.id,
                f.sources[0].documentVersionId,
                initialCriteria.criteria.versions[0]!.criteria[0]!.id,
              )
            )?.events.length,
            0,
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.review_table_operations WHERE actor_id=$1 AND operation_id=$2',
                [actor, command.operationId],
              )
            ).rowCount,
            0,
          );
          assert.equal((await change(initial.table, command)).replay, false);
        },
      );
      await t.test(
        'SQL rejects a cell revision without its immutable event and receipt',
        async () => {
          const initial = await createTable();
          const current = cell(initial.table);
          const forged = {
            ...current,
            revision: 1,
            updatedBy: actor,
            updatedAt: new Date().toISOString(),
          };
          const client = await app!.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              'UPDATE workbench.review_table_cells SET revision=1,metadata=$4::jsonb WHERE table_id=$1 AND document_version_id=$2 AND criterion_id=$3',
              [
                initial.table.table.id,
                current.rowDocumentVersionId,
                current.criterionId,
                JSON.stringify(forged),
              ],
            );
            await assert.rejects(client.query('COMMIT'));
            await client.query('ROLLBACK');
          } finally {
            client.release();
          }
          assert.equal(
            (await tables.getTable(actor, matter, initial.table.table.id))?.table.revision,
            0,
          );
        },
      );
      await t.test(
        'a future event cannot commit without its matching current cell projection',
        async () => {
          const initial = await createTable();
          const current = cell(initial.table);
          const operationId = randomUUID();
          const createdAt = new Date().toISOString();
          const next = {
            ...current,
            revision: 1,
            locked: true,
            updatedBy: actor,
            updatedAt: createdAt,
          };
          const event = {
            schemaVersion: 1,
            id: randomUUID(),
            tableId: initial.table.table.id,
            kind: 'lock',
            cell: next,
            createdBy: actor,
            createdAt,
          };
          const client = await app!.connect();
          try {
            await client.query('BEGIN');
            await client.query(
              `INSERT INTO workbench.review_table_cell_events(table_id,document_version_id,criterion_id,revision,actor_id,operation_id,kind,metadata) VALUES($1,$2,$3,1,$4,$5,'lock',$6::jsonb)`,
              [
                initial.table.table.id,
                current.rowDocumentVersionId,
                current.criterionId,
                actor,
                operationId,
                JSON.stringify(event),
              ],
            );
            await client.query(
              `INSERT INTO workbench.review_table_operations(actor_id,operation_id,resource_kind,resource_id,table_id,row_document_version_id,criterion_id,applied_revision,request_sha256) VALUES($1,$2,'cell',$3,$3,$4,$5,1,$6)`,
              [
                actor,
                operationId,
                initial.table.table.id,
                current.rowDocumentVersionId,
                current.criterionId,
                'a'.repeat(64),
              ],
            );
            await client.query(
              `INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,'review-table.cell-lock',$2,$3::jsonb)`,
              [
                randomUUID(),
                initial.table.table.id,
                JSON.stringify({ operationId, principalId: actor, revision: 1 }),
              ],
            );
            await assert.rejects(client.query('COMMIT'));
            await client.query('ROLLBACK');
          } finally {
            client.release();
          }
          assert.equal(
            (
              await tables.cellHistory(
                actor,
                matter,
                initial.table.table.id,
                current.rowDocumentVersionId,
                current.criterionId,
              )
            )?.events.length,
            0,
          );
        },
      );
      await t.test(
        'criteria history is bounded to thirty immutable versions with exact replay at capacity',
        async () => {
          let current = await createCriteria();
          let command = {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Versioned questions',
            instructions: '',
            provenance: 'Owned bounded criteria history',
            criteria: current.criteria.versions[0]!.criteria,
          };
          for (let version = 1; version < 30; version++) {
            command = { ...command, operationId: randomUUID(), expectedVersion: version };
            const next = await tables.reviseCriteria(
              actor,
              matter,
              current.criteria.set.id,
              command,
            );
            assert.ok(next);
            current = next;
          }
          assert.equal(current.criteria.set.latestVersion, 30);
          assert.equal(
            (await tables.reviseCriteria(actor, matter, current.criteria.set.id, command))?.replay,
            true,
          );
          await assert.rejects(
            tables.reviseCriteria(actor, matter, current.criteria.set.id, {
              ...command,
              operationId: randomUUID(),
              expectedVersion: 30,
            }),
            isCode('CRITERIA_HISTORY_LIMIT'),
          );
        },
      );
      await t.test(
        'membership revocation prevents mutation and redisclosure even on exact retries',
        async () => {
          const request = tableInput();
          const initial = await createTable(request);
          await owner!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [matter, actor],
          );
          try {
            assert.equal(await tables.listTables(actor, matter), null);
            assert.equal(await tables.listCriteria(actor, matter), null);
            assert.equal(await tables.getTable(actor, matter, initial.table.table.id), null);
            assert.equal(
              await tables.getCriteria(actor, matter, initialCriteria.criteria.set.id),
              null,
            );
            assert.equal(await tables.createTable(actor, matter, request), null);
            assert.equal(
              await tables.changeCell(
                actor,
                matter,
                initial.table.table.id,
                f.sources[0].documentVersionId,
                initialCriteria.criteria.versions[0]!.criteria[0]!.id,
                answer(),
              ),
              null,
            );
          } finally {
            await owner!.query(
              'UPDATE workbench.matter_memberships SET active=true WHERE matter_id=$1 AND principal_id=$2',
              [matter, actor],
            );
          }
        },
      );
      await t.test(
        'source authorization filters before the hundred-resource list bound',
        async () => {
          const queue = await createModelReviewFixture(owner!, app!);
          const who = queue.principal.id;
          const where = queue.matter.id;
          const base = criteriaInput();
          for (let i = 0; i < 101; i++) {
            const request = {
              ...base,
              setId: randomUUID(),
              operationId: randomUUID(),
              sourceDocumentIds: [queue.sources[1].documentVersionId],
            };
            const criteria = await tables.createCriteria(who, where, request);
            assert.ok(criteria);
            await tables.createTable(who, where, {
              tableId: randomUUID(),
              operationId: randomUUID(),
              title: `Restricted row ${i}`,
              criteriaSetId: criteria.criteria.set.id,
              criteriaVersion: 1,
              documentIds: [queue.sources[0].documentVersionId],
            });
          }
          const visible = await tables.createCriteria(who, where, criteriaInput());
          assert.ok(visible);
          const visibleTable = await tables.createTable(who, where, {
            tableId: randomUUID(),
            operationId: randomUUID(),
            title: 'Visible table',
            criteriaSetId: visible.criteria.set.id,
            criteriaVersion: 1,
            documentIds: [queue.sources[0].documentVersionId],
          });
          assert.ok(visibleTable);
          assert.equal((await tables.listTables(who, where))?.hasMore, true);
          assert.equal((await tables.listCriteria(who, where))?.hasMore, true);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [queue.sources[1].documentVersionId, who],
          );
          const listed = await tables.listTables(who, where);
          assert.deepEqual(
            listed?.tables.map((t) => t.id),
            [visibleTable.table.table.id],
          );
          assert.equal(listed.hasMore, false);
          const sets = await tables.listCriteria(who, where);
          assert.deepEqual(
            sets?.sets.map((s) => s.id),
            [visible.criteria.set.id],
          );
          assert.equal(sets.hasMore, false);
        },
      );

      await t.test(
        'idempotent replay precedes history capacity; current source policy still precedes replay',
        async () => {
          const initial = await createTable();
          let current = initial.table;
          let last: ChangeReviewTableCellInput = answer();
          for (let index = 0; index < 100; index++) {
            last = {
              operationId: randomUUID(),
              expectedRevision: index,
              kind: 'lock',
              locked: index % 2 === 0,
            };
            current = (await change(current, last)).table;
          }
          const replay = await change(current, last);
          assert.equal(replay.replay, true);
          assert.equal(cell(replay.table).revision, 100);
          await assert.rejects(
            change(current, {
              operationId: randomUUID(),
              expectedRevision: 100,
              kind: 'lock',
              locked: false,
            }),
            isCode('CELL_HISTORY_LIMIT'),
          );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
