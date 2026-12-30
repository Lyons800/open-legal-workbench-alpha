import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { createModelReviewFixture } from '../../test-support/model-review.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { createSourceSpan } from '../../modules/evidence/index.js';
import {
  EditProposalError,
  ReviewError,
  currentEditProposalDisposition,
} from '../../modules/reviews/index.js';
import { migrate } from './migrate.js';
import { prepareApplicationRole } from './application-role.js';
import { WorkbenchRepository } from './repository.js';
import { ReviewRepository } from './review-repository.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const proposalError = (code: EditProposalError['code']) => (error: unknown) =>
  error instanceof EditProposalError && error.code === code;

test(
  'source-bound proposal persistence is exact, authorized, immutable and safely replayable',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the disposable isolated PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_proposals_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      app: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 10 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: address.toString(), max: 10 });
      const repo = new ReviewRepository(app);
      const fixture = async () => {
        const f = await createModelReviewFixture(owner!, app!);
        const source = f.sources[0];
        const span = createSourceSpan(
          {
            id: randomUUID(),
            documentVersion: source.documentVersion,
            extractionVersion: source.extractionVersion,
            startByte: 0,
            endByte: Buffer.byteLength(source.normalizedText),
            createdAt: new Date().toISOString(),
          },
          sha256,
        );
        await new WorkbenchRepository(app!).storeEvidence(
          f.principal.id,
          f.matter.id,
          source.documentVersionId,
          span,
        );
        const found = await repo.addFinding(f.principal.id, f.matter.id, f.review.id, {
          title: 'Owned proposal finding',
          details: 'Synthetic issue.',
          spanIds: [span.id],
          expectedRevision: 0,
        });
        assert.ok(found);
        const input = {
          operationId: randomUUID(),
          expectedRevision: 1,
          findingId: found.findings[0]!.id,
          spanId: span.id,
          replacementText: '  Éire e\u0301 😀\r\n',
          rationale: 'Owned exact proposal.',
        };
        return { ...f, span, input, found };
      };
      await t.test(
        'identical repeated quotes retain their selected exact byte occurrence',
        async () => {
          const f = await fixture();
          const source = f.sources[0];
          const bytes = Buffer.from(source.normalizedText);
          const spans = [];
          for (const startByte of [bytes.indexOf(' '), bytes.lastIndexOf(' ')]) {
            const span = createSourceSpan(
              {
                id: randomUUID(),
                documentVersion: source.documentVersion,
                extractionVersion: source.extractionVersion,
                startByte,
                endByte: startByte + 1,
                createdAt: new Date().toISOString(),
              },
              sha256,
            );
            await new WorkbenchRepository(app!).storeEvidence(
              f.principal.id,
              f.matter.id,
              source.documentVersionId,
              span,
            );
            spans.push(span);
          }
          assert.equal(spans[0]!.quote, spans[1]!.quote);
          assert.notEqual(spans[0]!.startByte, spans[1]!.startByte);
          const found = await repo.addFinding(f.principal.id, f.matter.id, f.review.id, {
            title: 'Repeated literal',
            details: 'Both exact occurrences',
            spanIds: spans.map((span) => span.id),
            expectedRevision: 1,
          });
          assert.ok(found);
          const result = await repo.createProposal(f.principal.id, f.matter.id, f.review.id, {
            ...f.input,
            operationId: randomUUID(),
            expectedRevision: 2,
            findingId: found.findings[1]!.id,
            spanId: spans[1]!.id,
            replacementText: '—',
          });
          assert.ok(result);
          assert.deepEqual(result.workspace.proposals[0]!.target, spans[1]);
        },
      );
      await t.test(
        'same request reconciles after restart and later edits without duplicate records, CAS or outbox',
        async () => {
          const f = await fixture();
          const first = await repo.createProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
          );
          assert.ok(first);
          const revised = await repo.reviseProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            first.receipt.proposalId,
            {
              operationId: randomUUID(),
              expectedRevision: 2,
              expectedContentVersion: 1,
              replacementText: '',
              rationale: 'Delete the exact selected text.',
            },
          );
          assert.ok(revised);
          const replay = await new ReviewRepository(app!).createProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input },
          );
          assert.ok(replay);
          assert.deepEqual(replay.receipt, first.receipt);
          assert.equal(replay.workspace.review.revision, 3);
          assert.equal(replay.workspace.versions.length, 2);
          assert.deepEqual(first.workspace.proposals[0]?.target, f.span);
          assert.equal(first.workspace.versions[0]?.replacementText, f.input.replacementText);
          assert.equal(revised.workspace.versions[1]?.replacementText, '');
          await assert.rejects(
            repo.createProposal(f.principal.id, f.matter.id, f.review.id, {
              ...f.input,
              rationale: 'Changed payload.',
            }),
            proposalError('PROPOSAL_OPERATION_CONFLICT'),
          );
          const events = await owner!.query<{ total: number }>(
            "SELECT count(*)::integer AS total FROM workbench.outbox WHERE aggregate_id=$1 AND event_type LIKE 'review.edit-proposal.%'",
            [f.review.id],
          );
          assert.equal(events.rows[0]?.total, 2);
          for (const table of [
            'edit_proposals',
            'edit_proposal_versions',
            'edit_proposal_operations',
          ]) {
            await assert.rejects(
              app!.query(`DELETE FROM workbench.${table} WHERE review_id=$1`, [f.review.id]),
              /permission denied/,
            );
            await assert.rejects(
              owner!.query(`DELETE FROM workbench.${table} WHERE review_id=$1`, [f.review.id]),
              /Immutable/,
            );
          }
          const legacy = await repo.get(f.principal.id, f.matter.id, f.review.id);
          assert.deepEqual(Object.keys(legacy!).sort(), ['decisions', 'findings', 'review']);
          assert.equal(legacy?.findings[0]?.contentVersion, 1);
        },
      );
      await t.test(
        'concurrent decisions share the review CAS, retain version history and revision reopens',
        async () => {
          const f = await fixture();
          const first = await repo.createProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
          );
          assert.ok(first);
          const decision = {
            operationId: randomUUID(),
            expectedRevision: 2,
            proposalContentVersion: 1,
            disposition: 'accepted' as const,
          };
          const races = await Promise.allSettled([
            repo.decideProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              first.receipt.proposalId,
              decision,
            ),
            repo.decideProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              first.receipt.proposalId,
              { ...decision, operationId: randomUUID(), disposition: 'rejected' },
            ),
          ]);
          assert.equal(races.filter((item) => item.status === 'fulfilled').length, 1);
          assert.ok(
            races.some(
              (item) =>
                item.status === 'rejected' &&
                item.reason instanceof ReviewError &&
                item.reason.code === 'REVISION_CONFLICT',
            ),
          );
          const before = await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id);
          assert.ok(before);
          const next = await repo.reviseProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            first.receipt.proposalId,
            {
              operationId: randomUUID(),
              expectedRevision: 3,
              expectedContentVersion: 1,
              replacementText: 'Updated',
              rationale: 'New content needs its own decision.',
            },
          );
          assert.ok(next);
          assert.equal(
            currentEditProposalDisposition(next.workspace.versions[1]!, next.workspace.decisions),
            'unreviewed',
          );
          assert.equal(next.workspace.decisions.length, 1);
          await assert.rejects(
            repo.decideProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              first.receipt.proposalId,
              { ...decision, operationId: randomUUID(), expectedRevision: 4 },
            ),
            proposalError('PROPOSAL_VERSION_CONFLICT'),
          );
          await assert.rejects(
            owner!.query('DELETE FROM workbench.edit_proposal_decisions WHERE review_id=$1', [
              f.review.id,
            ]),
            /Immutable/,
          );
        },
      );
      await t.test(
        'identical concurrent creates and every append command reconcile without duplicate history',
        async () => {
          const f = await fixture();
          const created = await Promise.all([
            repo.createProposal(f.principal.id, f.matter.id, f.review.id, f.input),
            repo.createProposal(f.principal.id, f.matter.id, f.review.id, f.input),
          ]);
          assert.ok(created[0]);
          assert.ok(created[1]);
          assert.deepEqual(created[0].receipt, created[1].receipt);
          assert.equal(created[1].workspace.proposals.length, 1);
          const proposalId = created[0].receipt.proposalId;
          const revision = {
            operationId: randomUUID(),
            expectedRevision: 2,
            expectedContentVersion: 1,
            replacementText: 'New exact bytes',
            rationale: 'Owned revised explanation',
          };
          const revised = await repo.reviseProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            proposalId,
            revision,
          );
          assert.ok(revised);
          const decision = {
            operationId: randomUUID(),
            expectedRevision: 3,
            proposalContentVersion: 2,
            disposition: 'rejected' as const,
            note: 'Owned decision',
          };
          const decided = await repo.decideProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            proposalId,
            decision,
          );
          assert.ok(decided);
          assert.deepEqual(
            (
              await repo.reviseProposal(
                f.principal.id,
                f.matter.id,
                f.review.id,
                proposalId,
                revision,
              )
            )?.receipt,
            revised.receipt,
          );
          assert.deepEqual(
            (
              await repo.decideProposal(
                f.principal.id,
                f.matter.id,
                f.review.id,
                proposalId,
                decision,
              )
            )?.receipt,
            decided.receipt,
          );
          assert.equal(
            (await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id))?.review
              .revision,
            4,
          );
          await assert.rejects(
            repo.decideProposal(f.principal.id, f.matter.id, f.review.id, proposalId, {
              ...decision,
              disposition: 'accepted',
            }),
            proposalError('PROPOSAL_OPERATION_CONFLICT'),
          );
          await assert.rejects(
            repo.reviseProposal(f.principal.id, f.matter.id, f.review.id, proposalId, {
              ...revision,
              expectedRevision: 4,
            }),
            proposalError('PROPOSAL_OPERATION_CONFLICT'),
          );
          await owner!.query(
            `CREATE TRIGGER reject_proposal_append_event BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change()`,
          );
          try {
            await assert.rejects(
              repo.reviseProposal(f.principal.id, f.matter.id, f.review.id, proposalId, {
                ...revision,
                operationId: randomUUID(),
                expectedRevision: 4,
                expectedContentVersion: 2,
                replacementText: 'Uncommitted',
              }),
              /Immutable/,
            );
            await assert.rejects(
              repo.decideProposal(f.principal.id, f.matter.id, f.review.id, proposalId, {
                ...decision,
                operationId: randomUUID(),
                expectedRevision: 4,
                disposition: 'accepted',
              }),
              /Immutable/,
            );
            assert.deepEqual(
              await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id),
              decided.workspace,
            );
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.edit_proposal_operations WHERE review_id=$1',
                  [f.review.id],
                )
              ).rowCount,
              3,
            );
          } finally {
            await owner!.query('DROP TRIGGER reject_proposal_append_event ON workbench.outbox');
          }
        },
      );

      await t.test(
        'uncited source revocation blocks workspace, mutations and receipt replay without source disclosure',
        async () => {
          const f = await fixture();
          const first = await repo.createProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
          );
          assert.ok(first);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          assert.equal(
            await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id),
            null,
          );
          assert.equal(
            await repo.createProposal(f.principal.id, f.matter.id, f.review.id, f.input),
            null,
          );
          assert.equal(
            await repo.reviseProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              first.receipt.proposalId,
              {
                operationId: randomUUID(),
                expectedRevision: 2,
                expectedContentVersion: 1,
                replacementText: 'Denied',
                rationale: 'Unavailable',
              },
            ),
            null,
          );
          assert.equal(
            await repo.decideProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              first.receipt.proposalId,
              {
                operationId: randomUUID(),
                expectedRevision: 2,
                proposalContentVersion: 1,
                disposition: 'accepted',
              },
            ),
            null,
          );
        },
      );
      await t.test(
        'case, matter and firm identities cannot borrow an unrelated finding or proposal',
        async () => {
          const a = await fixture(),
            b = await fixture();
          assert.equal(
            await repo.createProposal(a.principal.id, a.matter.id, a.review.id, {
              ...a.input,
              findingId: b.input.findingId,
              spanId: b.input.spanId,
            }),
            null,
          );
          assert.equal(
            await repo.createProposal(a.principal.id, b.matter.id, b.review.id, b.input),
            null,
          );
          assert.equal(
            await repo.proposalWorkspace(a.principal.id, a.matter.id, b.review.id),
            null,
          );
          const first = await repo.createProposal(
            a.principal.id,
            a.matter.id,
            a.review.id,
            a.input,
          );
          assert.ok(first);
          assert.equal(
            await repo.reviseProposal(
              b.principal.id,
              b.matter.id,
              b.review.id,
              first.receipt.proposalId,
              {
                operationId: randomUUID(),
                expectedRevision: 1,
                expectedContentVersion: 1,
                replacementText: 'No',
                rationale: 'No',
              },
            ),
            null,
          );
          const sibling = await repo.create(a.principal.id, a.matter.id, {
            title: 'Sibling review',
            documentIds: a.review.inputDocuments.map((i) => i.documentVersionId),
          });
          assert.equal(
            await repo.createProposal(a.principal.id, a.matter.id, sibling.review.id, a.input),
            null,
          );
          // Operation IDs are private case-scoped: an unrelated case neither reveals nor conflicts with a receipt.
          const found = await repo.addFinding(a.principal.id, a.matter.id, sibling.review.id, {
            title: 'Sibling finding',
            details: 'Owned',
            spanIds: [a.span.id],
            expectedRevision: 0,
          });
          assert.ok(found);
          const siblingProposal = await repo.createProposal(
            a.principal.id,
            a.matter.id,
            sibling.review.id,
            { ...a.input, findingId: found.findings[0]!.id },
          );
          assert.ok(siblingProposal);
        },
      );
      await t.test(
        'outbox failure rolls back proposal/version/receipt/revision and permits the original retry',
        async () => {
          const f = await fixture();
          await owner!.query(
            `CREATE FUNCTION workbench.reject_proposal_test_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type LIKE 'review.edit-proposal.%' THEN RAISE EXCEPTION 'Synthetic proposal outbox rejection'; END IF; RETURN NEW; END $$; CREATE TRIGGER reject_proposal_test_event BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_proposal_test_event()`,
          );
          try {
            await assert.rejects(
              repo.createProposal(f.principal.id, f.matter.id, f.review.id, f.input),
              /Synthetic proposal outbox rejection/,
            );
            const after = await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id);
            assert.equal(after?.review.revision, 1);
            assert.equal(after?.proposals.length, 0);
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.edit_proposal_operations WHERE review_id=$1',
                  [f.review.id],
                )
              ).rowCount,
              0,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER reject_proposal_test_event ON workbench.outbox; DROP FUNCTION workbench.reject_proposal_test_event()',
            );
          }
          const retry = await repo.createProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input,
          );
          assert.ok(retry);
          assert.equal(retry.workspace.review.revision, 2);
        },
      );
      await t.test(
        'retained history byte budget rejects atomically and still permits exact receipt reconciliation',
        async () => {
          const f = await fixture();
          const input = { ...f.input, replacementText: 'x'.repeat(12_000) };
          const first = await repo.createProposal(f.principal.id, f.matter.id, f.review.id, input);
          assert.ok(first);
          let current = first;
          let refused = false;
          for (let index = 0; index < 100; index++) {
            try {
              const next = await repo.reviseProposal(
                f.principal.id,
                f.matter.id,
                f.review.id,
                first.receipt.proposalId,
                {
                  operationId: randomUUID(),
                  expectedRevision: current.workspace.review.revision,
                  expectedContentVersion: current.receipt.contentVersion,
                  replacementText: String(index).padEnd(12_000, 'x'),
                  rationale: 'Owned capacity fixture',
                },
              );
              assert.ok(next);
              current = next;
            } catch (error) {
              if (proposalError('PROPOSAL_LIMIT')(error)) {
                refused = true;
                break;
              }
              throw error;
            }
          }
          assert.ok(refused, 'Byte budget should bind well before 500 versions');
          assert.deepEqual(
            await repo.proposalWorkspace(f.principal.id, f.matter.id, f.review.id),
            current.workspace,
          );
          assert.deepEqual(
            (await repo.createProposal(f.principal.id, f.matter.id, f.review.id, input))?.receipt,
            first.receipt,
          );
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
