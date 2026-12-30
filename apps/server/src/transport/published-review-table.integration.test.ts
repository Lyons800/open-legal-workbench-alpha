import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import {
  parseContract,
  type CreatePublishedReviewTableInput,
} from '@open-legal-workbench/contracts';
import { migrate } from '../infrastructure/postgres/migrate.js';
import {
  prepareApplicationRole,
  assertNoPrivilegeDrift,
} from '../infrastructure/postgres/application-role.js';
import { LibraryPublisherRepository } from '../infrastructure/postgres/library-publisher-repository.js';
import { FirmCriteriaRepository } from '../infrastructure/postgres/firm-criteria-repository.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { transaction, WorkbenchRepository } from '../infrastructure/postgres/repository.js';
import { ownPdfIntakeRuntime } from '../application/pdf-ingestion-policy.js';
import { SourceProfileUnsupported } from '../application/source-profile.js';
import { authoredPdfIngestion } from '../test-support/pdf-ingestion.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from '../infrastructure/postgres/pdf-ingestion-repository.js';
import { startCandidateHttp } from '../test-support/candidate-http.js';
import { createModelReviewFixture } from '../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';

test(
  'published criteria create an exact authorized table atomically with paired recovery receipts',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString);
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_published_review_${randomUUID().replaceAll('-', '')}`;
    let created = false;
    let owner: pg.Pool | undefined, app: pg.Pool | undefined;
    const apis: Awaited<ReturnType<typeof startCandidateHttp>>[] = [];
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString() });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({
        connectionString: address.toString(),
        application_name: 'owned-published-review-test',
        max: 8,
      });
      const fixture = await createModelReviewFixture(owner, app);
      const foreign = await createModelReviewFixture(owner, app);
      const actor = fixture.principal.id,
        firm = fixture.principal.firmId,
        matter = fixture.matter.id;
      const tables = new ReviewTableRepository(app);
      const publications = new FirmCriteriaRepository(app);
      const workbench = new WorkbenchRepository(app);
      const publishers = new LibraryPublisherRepository(owner);
      await publishers.setPublisher(
        { firmId: firm, principalId: actor, active: true, expectedRevision: 0 },
        'Owned workflow publisher',
      );
      const authored = {
        title: 'Owned notice questions Éire 😀',
        instructions: 'Original synthetic instructions.\r\nExact Unicode é.',
        provenance: 'Independently authored synthetic workflow questions.',
        permissionStatement: 'Owned original criteria permitted for synthetic firm reuse.',
        authorshipAttested: true as const,
        criteria: [
          { id: randomUUID(), question: 'Is notice stated?', answerType: 'boolean' as const },
          { id: randomUUID(), question: 'Record the notice wording?', answerType: 'text' as const },
        ],
      };
      const publish = async () =>
        (await publications.publish(actor, {
          ...authored,
          itemId: randomUUID(),
          operationId: randomUUID(),
        }))!;
      const published = await publish();
      const exact = fixture.sources
        .map((source) => ({
          documentVersionId: source.documentVersion.id,
          documentContentSha256: source.documentVersion.contentSha256,
          extractionVersionId: source.extractionVersion.id,
          extractionTextSha256: source.extractionVersion.textSha256,
        }))
        .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
      const command = (): CreatePublishedReviewTableInput => ({
        operationId: randomUUID(),
        adoptionOperationId: randomUUID(),
        tableId: randomUUID(),
        criteriaSetId: randomUUID(),
        title: 'Owned exact workflow table Éire 😀',
        itemId: published.receipt.itemId,
        itemVersion: 1,
        itemSha256: published.receipt.sha256,
        inputDocuments: exact.map((entry) => ({ ...entry })),
      });
      const api = await startCandidateHttp(app, actor);
      apis.push(api);
      const path = `/api/matters/${matter}/review-tables/from-library`;
      const send = (input: unknown) => api.request(path, 'POST', true, input);
      const accept = async (input: CreatePublishedReviewTableInput) => {
        const response = await send(input);
        assert.equal(response.status, 200, await response.clone().text());
        return parseContract('published-review-table-mutation', await response.json());
      };
      const footprint = async (input: CreatePublishedReviewTableInput) => {
        const result = await owner!.query<{
          criteria: number;
          versions: number;
          origins: number;
          tables: number;
          receipts: number;
          outbox: number;
          cells: number;
        }>(
          `SELECT (SELECT count(*)::integer FROM workbench.review_criteria_sets WHERE id=$1) AS criteria,
         (SELECT count(*)::integer FROM workbench.review_criteria_versions WHERE criteria_set_id=$1) AS versions,
         (SELECT count(*)::integer FROM workbench.criteria_library_adoptions WHERE criteria_set_id=$1) AS origins,
         (SELECT count(*)::integer FROM workbench.review_tables WHERE id=$2) AS tables,
         (SELECT count(*)::integer FROM workbench.review_table_cells WHERE table_id=$2) AS cells,
         (SELECT count(*)::integer FROM workbench.review_table_operations WHERE actor_id=$3 AND operation_id=ANY($4::uuid[])) AS receipts,
         (SELECT count(*)::integer FROM workbench.outbox WHERE payload->>'operationId'=ANY($5::text[])) AS outbox`,
          [
            input.criteriaSetId,
            input.tableId,
            actor,
            [input.operationId, input.adoptionOperationId],
            [input.operationId, input.adoptionOperationId],
          ],
        );
        return result.rows[0]!;
      };
      const empty = {
        criteria: 0,
        versions: 0,
        origins: 0,
        tables: 0,
        cells: 0,
        receipts: 0,
        outbox: 0,
      };
      const waitForLocks = async (minimum = 1) => {
        const deadline = Date.now() + 5_000;
        for (;;) {
          const result = await owner!.query<{ count: number }>(
            "SELECT count(*)::integer AS count FROM pg_stat_activity WHERE datname=$1 AND application_name='owned-published-review-test' AND wait_event_type='Lock'",
            [databaseName],
          );
          if (result.rows[0]!.count >= minimum) return;
          assert.ok(Date.now() < deadline, 'Actual PostgreSQL lock must be observed');
          await delay(10);
        }
      };
      await t.test(
        'metadata-only input choices bind exact ready versions under current source authority',
        async () => {
          const response = await api.request(`/api/matters/${matter}/review-table-inputs`);
          assert.equal(response.status, 200);
          const body: unknown = await response.json();
          const list = parseContract('review-table-input-list', body);
          assert.equal(list.matterId, matter);
          assert.equal(list.hasMore, false);
          assert.deepEqual(
            list.items
              .map((entry) => entry.input)
              .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId)),
            exact,
          );
          assert.ok(!JSON.stringify(body).includes('normalizedText'));
          assert.ok(!JSON.stringify(body).includes(fixture.sources[0].normalizedText));
          assert.equal(
            (await api.request(`/api/matters/${foreign.matter.id}/review-table-inputs`)).status,
            404,
          );
          assert.equal(
            (await api.request(`/api/matters/${matter}/review-table-inputs`, 'GET', false)).status,
            401,
          );
        },
      );
      const savedCommand = command();
      const saved = await accept(savedCommand);
      await t.test(
        'mixed matters keep an exact DOCX/TXT picker and refuse selected PDF rows atomically',
        async () => {
          const pdf = authoredPdfIngestion();
          await transaction(app!, (c) =>
            stagePdfIngestionInTransaction(c, actor, matter, pdf.staging),
          );
          const intake = new PdfIngestionRepository(
            app!,
            ownPdfIntakeRuntime({
              configurationSha256: pdf.result.configurationSha256,
              isAvailable: () => true,
              withdraw: () => {},
              quarantine: () => {},
              extract: () => Promise.reject(new Error('Authored storage-state fixture')),
            }),
          );
          const lease = await intake.claim('owned-table-profile-pdf', 20_000);
          assert.ok(lease);
          await intake.complete(lease, {
            intakeProfile: 'native-pdf-intake-v1',
            extraction: pdf.result,
          });
          const pdfRef = {
            documentVersionId: pdf.staging.documentVersionId,
            extractionVersionId: pdf.staging.extractionVersionId,
            documentContentSha256: pdf.result.inputSha256,
            extractionTextSha256: pdf.result.textSha256,
          };
          const picker = await api.request(`/api/matters/${matter}/review-table-inputs`);
          assert.equal(picker.status, 200);
          const list = parseContract('review-table-input-list', await picker.json());
          assert.deepEqual(
            list.items
              .map((item) => item.input)
              .sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId)),
            exact,
          );
          assert.equal(list.hasMore, false);

          const attempt = { ...command(), inputDocuments: [pdfRef] };
          const response = await send(attempt);
          assert.equal(response.status, 409);
          assert.deepEqual(await response.json(), {
            error: {
              code: 'SOURCE_PROFILE_UNSUPPORTED',
              message:
                'Review tables and criteria support DOCX and TXT sources. Review your source selection.',
            },
          });
          const wrong = await send({
            ...attempt,
            inputDocuments: [{ ...pdfRef, extractionTextSha256: 'e'.repeat(64) }],
          });
          assert.equal(wrong.status, 409);
          assert.equal(
            ((await wrong.json()) as { error: { code: string } }).error.code,
            'TABLE_OPERATION_CONFLICT',
          );
          const inaccessible = foreign.sources[0];
          const concealed = await send({
            ...attempt,
            inputDocuments: [
              pdfRef,
              {
                documentVersionId: inaccessible.documentVersionId,
                extractionVersionId: inaccessible.extractionVersionId,
                documentContentSha256: inaccessible.documentVersion.contentSha256,
                extractionTextSha256: inaccessible.extractionVersion.textSha256,
              },
            ],
          });
          assert.equal(concealed.status, 404);
          assert.deepEqual(await footprint(attempt), empty);
          await assert.rejects(
            tables.createCriteria(actor, matter, {
              title: authored.title,
              instructions: authored.instructions,
              provenance: authored.provenance,
              criteria: authored.criteria,
              setId: randomUUID(),
              operationId: randomUUID(),
              sourceDocumentIds: [pdfRef.documentVersionId],
            }),
            SourceProfileUnsupported,
          );
          await assert.rejects(
            tables.createTable(actor, matter, {
              tableId: randomUUID(),
              operationId: randomUUID(),
              title: 'Owned explicit row selection',
              criteriaSetId: savedCommand.criteriaSetId,
              criteriaVersion: 1,
              documentIds: [pdfRef.documentVersionId],
            }),
            SourceProfileUnsupported,
          );
          const txtOnly = await accept(command());
          assert.deepEqual(txtOnly.table.table.inputDocuments, exact);
          assert.equal((await accept(savedCommand)).replay, true);
        },
      );
      await t.test(
        'ordinary readers atomically obtain fresh local v1, immutable origin and unanswered exact table',
        async () => {
          assert.equal(saved.replay, false);
          assert.deepEqual(saved.table.table.inputDocuments, exact);
          assert.equal(saved.table.table.criteriaSetId, savedCommand.criteriaSetId);
          assert.equal(saved.table.table.criteriaVersion, 1);
          assert.equal(saved.table.table.criteriaSha256, saved.origin.criteriaSha256);
          assert.notEqual(saved.origin.criteriaSha256, published.receipt.sha256);
          assert.equal(saved.origin.itemSha256, published.receipt.sha256);
          assert.equal(saved.origin.adoptedAt, saved.table.table.createdAt);
          assert.deepEqual(saved.table.criteriaVersion.criteria, authored.criteria);
          assert.equal(saved.table.cells.length, 4);
          assert.ok(
            saved.table.cells.every(
              (cell) =>
                cell.revision === 0 &&
                cell.answer.state === 'unanswered' &&
                cell.decision === null &&
                !cell.locked,
            ),
          );
          assert.deepEqual(await footprint(savedCommand), {
            criteria: 1,
            versions: 1,
            origins: 1,
            tables: 1,
            cells: 4,
            receipts: 2,
            outbox: 2,
          });
          await publishers.setPublisher(
            { firmId: firm, principalId: actor, active: false, expectedRevision: 1 },
            'Owned remove publication authority',
          );
          const ordinary = await accept(command());
          assert.equal(ordinary.replay, false);
          await publishers.setPublisher(
            { firmId: firm, principalId: actor, active: true, expectedRevision: 2 },
            'Owned restore publication authority',
          );
        },
      );
      await t.test(
        'paired replay returns original receipts and current local cell state without another adoption',
        async () => {
          const firstReplay = await accept(savedCommand);
          assert.equal(firstReplay.replay, true);
          assert.deepEqual({ ...firstReplay, replay: false }, saved);
          await tables.changeCell(
            actor,
            matter,
            savedCommand.tableId,
            exact[0]!.documentVersionId,
            authored.criteria[0]!.id,
            {
              operationId: randomUUID(),
              expectedRevision: 0,
              kind: 'answer',
              answer: {
                state: 'interpretation',
                rationale: 'Owned human observation after creation.',
              },
            },
          );
          const current = await accept(savedCommand);
          assert.equal(current.replay, true);
          assert.equal(current.table.table.revision, 1);
          assert.equal(current.receipt.appliedRevision, 0);
          assert.deepEqual(current.criteriaReceipt, saved.criteriaReceipt);
          assert.deepEqual(current.origin, saved.origin);
          assert.equal((await footprint(savedCommand)).criteria, 1);
          assert.equal((await footprint(savedCommand)).receipts, 2);
          await tables.reviseCriteria(actor, matter, savedCommand.criteriaSetId, {
            operationId: randomUUID(),
            expectedVersion: 1,
            title: 'Later local criteria title',
            instructions: 'Later local instructions.',
            provenance: 'Owned independent local edit.',
            criteria: authored.criteria,
          });
          const afterLocalEdit = await accept(savedCommand);
          assert.deepEqual(afterLocalEdit.origin, saved.origin);
          assert.deepEqual(afterLocalEdit.table.criteriaVersion, saved.table.criteriaVersion);
          assert.equal(afterLocalEdit.table.table.criteriaVersion, 1);
        },
      );
      await t.test(
        'changed identities, title or exact input tuple cannot reuse either saved receipt',
        async () => {
          for (const changed of [
            { ...savedCommand, title: 'Changed command' },
            { ...savedCommand, tableId: randomUUID() },
            { ...savedCommand, criteriaSetId: randomUUID() },
            { ...savedCommand, adoptionOperationId: randomUUID() },
            {
              ...savedCommand,
              inputDocuments: [{ ...exact[0]!, extractionTextSha256: 'f'.repeat(64) }],
            },
          ])
            assert.equal((await send(changed)).status, 409);
          for (const changed of [
            { ...command(), inputDocuments: [{ ...exact[0]!, extractionVersionId: randomUUID() }] },
            { ...command(), itemSha256: 'f'.repeat(64) },
          ]) {
            assert.equal((await send(changed)).status, 409);
            assert.deepEqual(await footprint(changed), empty);
          }
          assert.equal(
            (
              await send({
                ...command(),
                adoptionOperationId: savedCommand.operationId,
                operationId: savedCommand.operationId,
              })
            ).status,
            422,
          );
          assert.equal(
            (await send({ ...command(), documentIds: [exact[0]!.documentVersionId] })).status,
            400,
          );
        },
      );
      await t.test(
        'standalone adoption cannot be stitched into a later workflow and cross-firm input is unavailable',
        async () => {
          const attempt = command();
          await publications.adopt(actor, matter, {
            setId: attempt.criteriaSetId,
            operationId: attempt.adoptionOperationId,
            itemId: attempt.itemId,
            version: 1,
            sha256: attempt.itemSha256,
          });
          assert.equal((await send(attempt)).status, 409);
          assert.equal((await footprint(attempt)).tables, 0);
          const wrong = command();
          wrong.inputDocuments = [
            {
              documentVersionId: foreign.sources[0].documentVersion.id,
              documentContentSha256: foreign.sources[0].documentVersion.contentSha256,
              extractionVersionId: foreign.sources[0].extractionVersion.id,
              extractionTextSha256: foreign.sources[0].extractionVersion.textSha256,
            },
          ];
          assert.equal((await send(wrong)).status, 404);
          assert.deepEqual(await footprint(wrong), empty);
          const foreignApi = await startCandidateHttp(app!, foreign.principal.id);
          apis.push(foreignApi);
          assert.equal((await foreignApi.request(path, 'POST', true, command())).status, 404);
        },
      );
      await t.test(
        'a failure after local adoption rolls back every workflow effect and the same command remains usable',
        async () => {
          const attempt = command();
          await owner!.query(
            `CREATE FUNCTION workbench.owned_workflow_failure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.table_id='${attempt.tableId}'::uuid THEN RAISE EXCEPTION 'Owned synthetic insertion refusal'; END IF; RETURN NEW; END $$`,
          );
          await owner!.query(
            'CREATE TRIGGER owned_workflow_failure BEFORE INSERT ON workbench.review_table_cells FOR EACH ROW EXECUTE FUNCTION workbench.owned_workflow_failure()',
          );
          try {
            const response = await send(attempt);
            assert.equal(response.status, 500);
            assert.deepEqual(await footprint(attempt), empty);
            assert.deepEqual(await response.json(), {
              error: { code: 'INTERNAL_ERROR', message: 'The operation could not be completed.' },
            });
          } finally {
            await owner!.query(
              'DROP TRIGGER owned_workflow_failure ON workbench.review_table_cells',
            );
            await owner!.query('DROP FUNCTION workbench.owned_workflow_failure()');
          }
          assert.equal((await accept(attempt)).replay, false);
        },
      );
      await t.test(
        'competing identical commands commit one local snapshot and one table',
        async () => {
          const attempt = command();
          const results = await Promise.all([accept(attempt), accept(attempt)]);
          assert.deepEqual(results.map((entry) => entry.replay).sort(), [false, true]);
          assert.deepEqual(await footprint(attempt), {
            criteria: 1,
            versions: 1,
            origins: 1,
            tables: 1,
            cells: 4,
            receipts: 2,
            outbox: 2,
          });
        },
      );
      await t.test(
        'swapped paired operation identities serialize without deadlock or stitched effects',
        async () => {
          const first = command();
          const second = {
            ...command(),
            operationId: first.adoptionOperationId,
            adoptionOperationId: first.operationId,
          };
          const responses = await Promise.all([send(first), send(second)]);
          assert.deepEqual(responses.map((response) => response.status).sort(), [200, 409]);
          const winner = responses[0].status === 200 ? first : second;
          const loser = winner === first ? second : first;
          assert.equal((await footprint(winner)).criteria, 1);
          assert.equal((await footprint(winner)).tables, 1);
          assert.equal((await footprint(loser)).criteria, 0);
          assert.equal((await footprint(loser)).tables, 0);
          assert.equal((await footprint(loser)).receipts, 2);
        },
      );
      await t.test(
        'revoking an uncited selected row denies both new effects and saved workflow replay',
        async () => {
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [exact[1]!.documentVersionId, actor],
          );
          try {
            assert.equal((await send(savedCommand)).status, 404);
            // A replay must authorize the stored union even when the changed request omits it.
            assert.equal(
              (await send({ ...savedCommand, inputDocuments: [exact[0]!] })).status,
              404,
            );
            const attempt = command();
            assert.equal((await send(attempt)).status, 404);
            assert.deepEqual(await footprint(attempt), empty);
            assert.equal(await tables.getTable(actor, matter, savedCommand.tableId), null);
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [exact[1]!.documentVersionId, actor],
            );
          }
        },
      );
      await t.test(
        'in-flight source revocation wins before source locking and leaves no partial workflow',
        async () => {
          const blocker = await owner!.connect(),
            attempt = command();
          let pending: Promise<Response> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
              [exact[0]!.documentVersionId, actor],
            );
            pending = send(attempt);
            await waitForLocks();
            await blocker.query('COMMIT');
            assert.equal((await pending).status, 404);
            assert.deepEqual(await footprint(attempt), empty);
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(pending ? [pending] : []);
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [exact[0]!.documentVersionId, actor],
            );
          }
        },
      );
      await t.test(
        'a withdrawal already holding item authority commits first and prevents workflow persistence',
        async () => {
          const item = await publish();
          const attempt = {
            ...command(),
            itemId: item.receipt.itemId,
            itemSha256: item.receipt.sha256,
          };
          const blocker = await owner!.connect();
          let withdrawing: Promise<Response> | undefined, preparing: Promise<Response> | undefined;
          const key = 704231;
          await owner!.query(
            `CREATE FUNCTION workbench.owned_withdrawal_barrier() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.item_id='${attempt.itemId}'::uuid AND NEW.status='withdrawn' THEN PERFORM pg_advisory_xact_lock(${key}); END IF; RETURN NEW; END $$`,
          );
          await owner!.query(
            'CREATE TRIGGER owned_withdrawal_barrier BEFORE INSERT ON workbench.firm_criteria_publication_events FOR EACH ROW EXECUTE FUNCTION workbench.owned_withdrawal_barrier()',
          );
          try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT pg_advisory_xact_lock($1)', [key]);
            withdrawing = api.request(
              `/api/library/firm-criteria/${attempt.itemId}/withdraw`,
              'POST',
              true,
              {
                operationId: randomUUID(),
                expectedRevision: 1,
                version: 1,
                sha256: attempt.itemSha256,
                note: 'Owned withdrawal wins current eligibility.',
              },
            );
            await waitForLocks();
            preparing = send(attempt);
            await waitForLocks(2);
            await blocker.query('COMMIT');
            assert.equal((await withdrawing).status, 200);
            assert.equal((await preparing).status, 409);
            assert.deepEqual(await footprint(attempt), empty);
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(
              [withdrawing, preparing].filter((value): value is Promise<Response> => !!value),
            );
            await owner!.query(
              'DROP TRIGGER owned_withdrawal_barrier ON workbench.firm_criteria_publication_events',
            );
            await owner!.query('DROP FUNCTION workbench.owned_withdrawal_barrier()');
          }
        },
      );
      await t.test(
        'an authorized workflow holds publication policy through its complete commit before withdrawal',
        async () => {
          const item = await publish();
          const attempt = {
            ...command(),
            itemId: item.receipt.itemId,
            itemSha256: item.receipt.sha256,
          };
          const blocker = await owner!.connect();
          let preparing: Promise<Response> | undefined, withdrawing: Promise<Response> | undefined;
          const key = 704232;
          await owner!.query(
            `CREATE FUNCTION workbench.owned_workflow_barrier() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.table_id='${attempt.tableId}'::uuid THEN PERFORM pg_advisory_xact_lock(${key}); END IF; RETURN NEW; END $$`,
          );
          await owner!.query(
            'CREATE TRIGGER owned_workflow_barrier BEFORE INSERT ON workbench.review_table_cells FOR EACH ROW EXECUTE FUNCTION workbench.owned_workflow_barrier()',
          );
          try {
            await blocker.query('BEGIN');
            await blocker.query('SELECT pg_advisory_xact_lock($1)', [key]);
            preparing = send(attempt);
            await waitForLocks();
            withdrawing = api.request(
              `/api/library/firm-criteria/${attempt.itemId}/withdraw`,
              'POST',
              true,
              {
                operationId: randomUUID(),
                expectedRevision: 1,
                version: 1,
                sha256: attempt.itemSha256,
                note: 'Owned retirement after authorized workflow commit.',
              },
            );
            await waitForLocks(2);
            await blocker.query('COMMIT');
            assert.equal((await preparing).status, 200);
            assert.equal((await withdrawing).status, 200);
            assert.deepEqual(await footprint(attempt), {
              criteria: 1,
              versions: 1,
              origins: 1,
              tables: 1,
              cells: 4,
              receipts: 2,
              outbox: 2,
            });
            assert.equal((await send(attempt)).status, 409);
            assert.ok(await tables.getTable(actor, matter, attempt.tableId));
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(
              [preparing, withdrawing].filter((value): value is Promise<Response> => !!value),
            );
            await owner!.query(
              'DROP TRIGGER owned_workflow_barrier ON workbench.review_table_cells',
            );
            await owner!.query('DROP FUNCTION workbench.owned_workflow_barrier()');
          }
        },
      );
      await t.test(
        'later withdrawal refuses exact workflow replay while the frozen table and origin stay readable',
        async () => {
          await publications.withdraw(actor, savedCommand.itemId, {
            operationId: randomUUID(),
            expectedRevision: 1,
            version: 1,
            sha256: savedCommand.itemSha256,
            note: 'Owned future-use retirement; existing work retained.',
          });
          assert.equal((await send(savedCommand)).status, 409);
          assert.deepEqual(
            (await tables.getTable(actor, matter, savedCommand.tableId))!.table.inputDocuments,
            exact,
          );
          assert.deepEqual(
            await publications.adoptionOrigin(actor, matter, savedCommand.criteriaSetId),
            saved.origin,
          );
        },
      );
      await t.test(
        'authorized ready-input visibility precedes the 100-item page and 101st sentinel cap',
        async () => {
          const source = fixture.sources[0];
          const decoys: string[] = [];
          const lastThreeEligible: string[] = [];
          for (let index = 0; index < 203; index++) {
            const document = { ...source.documentVersion, id: randomUUID() };
            const extraction = {
              ...source.extractionVersion,
              id: randomUUID(),
              documentVersionId: document.id,
            };
            await workbench.storeDocument(actor, matter, {
              documentVersion: document,
              extractionVersion: extraction,
              filename: `Owned bounded source ${index}.txt`,
              warnings: [],
              originalBytes: Buffer.from(source.normalizedText),
            });
            if (index >= 101) decoys.push(document.id);
            else if (index >= 98) lastThreeEligible.push(document.id);
          }
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=ANY($1::uuid[]) AND principal_id=$2',
            [decoys, actor],
          );
          const response = await api.request(`/api/matters/${matter}/review-table-inputs`);
          assert.equal(response.status, 200);
          const list = parseContract('review-table-input-list', await response.json());
          assert.equal(list.items.length, 100);
          assert.equal(list.hasMore, true);
          assert.ok(list.items.every((entry) => !decoys.includes(entry.document.id)));
          assert.equal(list.items[0]!.document.filename, 'Owned bounded source 100.txt');
          const fullResponse = await api.request(`/api/matters/${matter}/review-source-options`);
          assert.equal(fullResponse.status, 200);
          const full = parseContract('document-list', await fullResponse.json()).documents;
          assert.equal(full.length, 103);
          assert.ok(full.some((document) => document.id === fixture.sources[0].documentVersionId));
          assert.ok(
            full.every(
              (document) => document.mediaType === 'text/plain' && !decoys.includes(document.id),
            ),
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=ANY($1::uuid[]) AND principal_id=$2',
            [lastThreeEligible, actor],
          );
          try {
            const response = await api.request(`/api/matters/${matter}/review-table-inputs`);
            assert.equal(response.status, 200);
            const exactlyFull = parseContract('review-table-input-list', await response.json());
            assert.equal(exactlyFull.items.length, 100);
            assert.equal(exactlyFull.hasMore, false);
          } finally {
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=ANY($1::uuid[]) AND principal_id=$2',
              [lastThreeEligible, actor],
            );
          }
          const id = list.items[0]!.document.id;
          const blocker = await owner!.connect();
          let pending: Promise<Response> | undefined;
          try {
            await blocker.query('BEGIN');
            await blocker.query(
              'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
              [id, actor],
            );
            pending = api.request(`/api/matters/${matter}/review-table-inputs`);
            await waitForLocks();
            await blocker.query('COMMIT');
            const refused = await pending;
            assert.equal(refused.status, 503);
            assert.equal(
              ((await refused.json()) as { error: { code: string } }).error.code,
              'UNAVAILABLE',
            );
          } finally {
            await blocker.query('ROLLBACK');
            blocker.release();
            await Promise.allSettled(pending ? [pending] : []);
            await owner!.query(
              'UPDATE workbench.document_access SET active=true WHERE document_version_id=$1 AND principal_id=$2',
              [id, actor],
            );
          }
        },
      );
      await assertNoPrivilegeDrift(owner);
    } finally {
      await Promise.allSettled(apis.map((api) => api.close()));
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
