import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { assertContract, type ReviewDetail } from '@open-legal-workbench/contracts';
import { IngestionWorker } from '../../application/ingestion-worker.js';
import { ReviewCapacityError } from '../../application/reviewports.js';
import { createSourceSpan } from '../../modules/evidence/index.js';
import {
  addReviewFinding,
  createReviewCase,
  recordReviewDecision,
  ReviewError,
} from '../../modules/reviews/index.js';
import { extractDocument } from '../documents/extractor.js';
import { prepareApplicationRole } from './application-role.js';
import { IngestionRepository } from './ingestion-repository.js';
import { migrate } from './migrate.js';
import { RepositoryAccessDenied, transaction, WorkbenchRepository } from './repository.js';
import { ReviewRepository } from './review-repository.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const isConflict = (error: unknown) =>
  error instanceof ReviewError && error.code === 'REVISION_CONFLICT';
const capacity = (code: ReviewCapacityError['code']) => (error: unknown) =>
  error instanceof ReviewCapacityError && error.code === code;

test(
  'review persistence pins evidence, reauthorizes all inputs and commits immutable history atomically',
  { timeout: 120_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'An explicit disposable test cluster is required');
    const address = new URL(connectionString);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname));
    const databaseName = `legal_reviews_${randomUUID().replaceAll('-', '')}`;
    const admin = new pg.Pool({ connectionString });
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
      const principal = {
        id: randomUUID(),
        firmId: randomUUID(),
        displayName: 'Synthetic review solicitor',
      };
      await new WorkbenchRepository(owner).bootstrapDevelopmentIdentity(principal);
      await prepareApplicationRole(owner);
      const appAddress = new URL(address);
      appAddress.username = 'legal_workbench_app';
      app = new pg.Pool({ connectionString: appAddress.toString(), max: 8 });
      const reviews = new ReviewRepository(app);
      const documents = new WorkbenchRepository(app);
      const ingestions = new IngestionRepository(app);
      const worker = new IngestionWorker({
        store: ingestions,
        extract: extractDocument,
        workerId: randomUUID(),
      });
      const newMatter = () =>
        documents.createMatter(principal.id, {
          id: randomUUID(),
          reference: randomUUID(),
          title: 'Owned synthetic review matter',
          jurisdiction: 'ireland',
        });
      const addDocument = async (matterId: string, text = 'Éire 😀 synthetic notice: 30 days.') => {
        const job = await ingestions.submit(principal.id, matterId, {
          filename: 'owned-review.txt',
          mediaType: 'text/plain',
          bytes: Buffer.from(text),
        });
        assert.equal(await worker.tick(), true);
        const finished = await ingestions.get(principal.id, matterId, job.id);
        assert.equal(finished?.status, 'succeeded');
        assert.ok(finished.documentId);
        const document = await documents.getDocument(principal.id, matterId, finished.documentId);
        assert.ok(document);
        const span = createSourceSpan(
          {
            ...document,
            id: randomUUID(),
            startByte: 0,
            endByte: Buffer.byteLength(text),
            createdAt: new Date().toISOString(),
          },
          sha256,
        );
        await documents.storeEvidence(principal.id, matterId, document.documentVersion.id, span);
        return { ...document, span };
      };
      const fixture = async () => {
        const matter = await newMatter();
        const source = await addDocument(matter.id);
        const detail = await reviews.create(principal.id, matter.id, {
          title: '  Notice review  ',
          documentIds: [source.documentVersion.id],
          playbookText: 'Preserve é and e\u0301 exactly.',
        });
        return { matter, source, detail };
      };
      const addFinding = (matterId: string, detail: ReviewDetail, spanId: string) =>
        reviews.addFinding(principal.id, matterId, detail.review.id, {
          expectedRevision: detail.review.revision,
          title: 'Notice period',
          details: 'Owned synthetic human finding.',
          spanIds: [spanId],
        });

      await t.test(
        'nonowner application role uses server-pinned versions and immutable result snapshots',
        async () => {
          const { matter, source, detail } = await fixture();
          const uppercase = await reviews.create(
            principal.id.toUpperCase(),
            matter.id.toUpperCase(),
            {
              title: 'Case-insensitive UUID input',
              documentIds: [source.documentVersion.id.toUpperCase()],
            },
          );
          assert.equal(uppercase.review.matterId, matter.id);
          assert.equal(uppercase.review.createdBy, principal.id);
          assert.equal(
            (await reviews.get(principal.id, matter.id, uppercase.review.id))?.review.id,
            uppercase.review.id,
          );
          assert.equal(detail.review.title, 'Notice review');
          assert.equal(detail.review.createdBy, principal.id);
          assert.deepEqual(detail.review.inputDocuments, [
            {
              documentVersionId: source.documentVersion.id,
              documentContentSha256: source.documentVersion.contentSha256,
              extractionVersionId: source.extractionVersion.id,
              extractionTextSha256: source.extractionVersion.textSha256,
            },
          ]);
          const next = await addFinding(matter.id, detail, source.span.id);
          assert.ok(next);
          assert.equal(next.review.revision, 1);
          assert.equal(next.findings[0]?.createdBy, principal.id);
          assert.ok(Object.isFrozen(next.findings[0]?.spanIds));
          assert.ok(Object.isFrozen(next.review.inputDocuments));
          assert.equal(
            (await new ReviewRepository(app!).get(principal.id, matter.id, detail.review.id))
              ?.findings[0]?.spanIds[0],
            source.span.id,
          );
          assert.equal((await reviews.list(principal.id, matter.id))[0]?.id, detail.review.id);
          assert.equal(await reviews.get(principal.id, randomUUID(), detail.review.id), null);
          assert.equal(await addFinding(matter.id, next, randomUUID()), null);
          await assert.rejects(
            app!.query('UPDATE workbench.review_cases SET created_by=$1', [randomUUID()]),
            /permission denied/,
          );
          await assert.rejects(
            app!.query('UPDATE workbench.review_inputs SET document_content_sha256=$1', [
              '0'.repeat(64),
            ]),
            /permission denied/,
          );
        },
      );

      await t.test(
        'a valid historical extraction or foreign source cannot silently retarget a pinned review',
        async () => {
          const { matter, source, detail } = await fixture();
          const normalizedText = 'A different owned extraction of the same original bytes.';
          const extractionVersion = {
            ...source.extractionVersion,
            id: randomUUID(),
            normalizedText,
            textSha256: sha256(Buffer.from(normalizedText)),
          };
          await owner!.query(
            'INSERT INTO workbench.extraction_versions(id,document_version_id,metadata) VALUES($1,$2,$3::jsonb)',
            [extractionVersion.id, source.documentVersion.id, JSON.stringify(extractionVersion)],
          );
          const historicalSpan = createSourceSpan(
            {
              documentVersion: source.documentVersion,
              extractionVersion,
              id: randomUUID(),
              startByte: 0,
              endByte: Buffer.byteLength(normalizedText),
              createdAt: new Date().toISOString(),
            },
            sha256,
          );
          await documents.storeEvidence(
            principal.id,
            matter.id,
            source.documentVersion.id,
            historicalSpan,
          );
          assert.equal(await addFinding(matter.id, detail, historicalSpan.id), null);
          const otherMatter = await newMatter();
          const foreign = await addDocument(otherMatter.id);
          assert.equal(await addFinding(matter.id, detail, foreign.span.id), null);
          const newlyCreated = await reviews.create(principal.id, matter.id, {
            title: 'Still selects the stored initial extraction',
            documentIds: [source.documentVersion.id],
          });
          assert.equal(
            newlyCreated.review.inputDocuments[0]?.extractionVersionId,
            source.extractionVersion.id,
          );
          const after = await reviews.get(principal.id, matter.id, detail.review.id);
          assert.equal(after?.review.revision, 0);
          assert.equal(after?.findings.length, 0);
        },
      );

      await t.test(
        'all inputs authorize metadata and collaboration, including an uncited amendment',
        async () => {
          const { matter, source } = await fixture();
          const amendment = await addDocument(matter.id, 'Owned synthetic uncited amendment.');
          const detail = await reviews.create(principal.id, matter.id, {
            title: 'Confidential amendment review',
            documentIds: [source.documentVersion.id, amendment.documentVersion.id],
          });
          const withFinding = await addFinding(matter.id, detail, source.span.id);
          assert.ok(withFinding);
          const colleague = randomUUID();
          await owner!.query(
            'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
            [colleague, principal.firmId, 'Synthetic reviewing colleague'],
          );
          await owner!.query(
            'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
            [matter.id, colleague, principal.firmId],
          );
          await owner!.query(
            `INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) SELECT document_version_id,matter_id,$1,firm_id FROM workbench.document_access WHERE principal_id=$2 AND matter_id=$3`,
            [colleague, principal.id, matter.id],
          );
          const decided = await reviews.recordDecision(
            colleague,
            matter.id,
            detail.review.id,
            withFinding.findings[0]!.id,
            { expectedRevision: 1, disposition: 'retained', note: 'Independent human decision.' },
          );
          assert.equal(decided?.decisions[0]?.createdBy, colleague);
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [principal.id, amendment.documentVersion.id],
          );
          assert.equal(await reviews.get(principal.id, matter.id, detail.review.id), null);
          assert.ok(
            !(await reviews.list(principal.id, matter.id)).some(
              (item) => item.id === detail.review.id,
            ),
          );
          assert.equal(
            await reviews.addFinding(principal.id, matter.id, detail.review.id, {
              expectedRevision: 2,
              title: 'Unavailable',
              details: 'Unavailable',
              spanIds: [source.span.id],
            }),
            null,
          );
          assert.equal(
            await reviews.recordDecision(
              principal.id,
              matter.id,
              detail.review.id,
              withFinding.findings[0]!.id,
              { expectedRevision: 2, disposition: 'dismissed' },
            ),
            null,
          );
          assert.equal(
            (await reviews.get(colleague, matter.id, detail.review.id))?.review.id,
            detail.review.id,
          );
          await assert.rejects(
            reviews.create(principal.id, matter.id, {
              title: 'Unavailable',
              documentIds: [amendment.documentVersion.id],
            }),
            RepositoryAccessDenied,
          );
          await owner!.query('UPDATE workbench.principals SET active=false WHERE id=$1', [
            colleague,
          ]);
          assert.equal(await reviews.get(colleague, matter.id, detail.review.id), null);
        },
      );

      await t.test(
        'revision conflicts serialize concurrent writes and preserve successive decision authors',
        async () => {
          const { matter, source, detail } = await fixture();
          const racing = await Promise.allSettled([
            addFinding(matter.id, detail, source.span.id),
            addFinding(matter.id, detail, source.span.id),
          ]);
          assert.equal(racing.filter((result) => result.status === 'fulfilled').length, 1);
          assert.ok(
            racing.some((result) => result.status === 'rejected' && isConflict(result.reason)),
          );
          const first = await reviews.get(principal.id, matter.id, detail.review.id);
          assert.ok(first);
          const findingId = first.findings[0]!.id;
          const retained = await reviews.recordDecision(
            principal.id,
            matter.id,
            detail.review.id,
            findingId,
            { expectedRevision: 1, disposition: 'retained' },
          );
          assert.ok(retained);
          const dismissed = await reviews.recordDecision(
            principal.id,
            matter.id,
            detail.review.id,
            findingId,
            { expectedRevision: 2, disposition: 'dismissed', note: 'New human judgment.' },
          );
          assert.deepEqual(
            dismissed?.decisions.map((decision) => decision.disposition),
            ['retained', 'dismissed'],
          );
          assert.deepEqual(
            dismissed?.decisions.map((decision) => decision.reviewRevision),
            [2, 3],
          );
          await assert.rejects(
            reviews.recordDecision(principal.id, matter.id, detail.review.id, findingId, {
              expectedRevision: 1,
              disposition: 'unreviewed',
            }),
            isConflict,
          );
        },
      );

      await t.test(
        'database guards preserve immutable inputs, findings, decisions and complete case lineage',
        async () => {
          const { matter, source, detail } = await fixture();
          const next = await addFinding(matter.id, detail, source.span.id);
          assert.ok(next);
          await reviews.recordDecision(
            principal.id,
            matter.id,
            detail.review.id,
            next.findings[0]!.id,
            { expectedRevision: 1, disposition: 'retained' },
          );
          for (const table of ['review_inputs', 'review_findings', 'review_decisions']) {
            await assert.rejects(
              owner!.query(`DELETE FROM workbench.${table} WHERE review_id=$1`, [detail.review.id]),
              /Immutable/,
            );
          }
          await assert.rejects(
            owner!.query(
              `UPDATE workbench.review_cases SET metadata=jsonb_set(metadata,'{title}','"changed"'),revision=revision+1 WHERE id=$1`,
              [detail.review.id],
            ),
            /Immutable review/,
          );
          await assert.rejects(
            owner!.query('UPDATE workbench.review_cases SET revision=revision+2 WHERE id=$1', [
              detail.review.id,
            ]),
            /invalid review revision/,
          );
          const emptyCase = createReviewCase(
            {
              id: randomUUID(),
              matterId: matter.id,
              title: 'Cannot commit without lineage',
              inputDocuments: detail.review.inputDocuments,
              createdBy: principal.id,
              createdAt: new Date().toISOString(),
            },
            sha256,
          );
          await assert.rejects(
            owner!.query(
              `INSERT INTO workbench.review_cases(id,matter_id,firm_id,created_by,input_set_sha256,created_at,revision,metadata) VALUES($1,$2,$3,$4,$5,$6,0,$7::jsonb)`,
              [
                emptyCase.id,
                matter.id,
                principal.firmId,
                principal.id,
                emptyCase.inputSetSha256,
                emptyCase.createdAt,
                JSON.stringify(emptyCase),
              ],
            ),
            /Incomplete review input set/,
          );
          const extra = await addDocument(matter.id, 'Additional owned synthetic source.');
          await assert.rejects(
            owner!.query(
              `INSERT INTO workbench.review_inputs(review_id,matter_id,firm_id,document_version_id,extraction_version_id,document_content_sha256,extraction_text_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)`,
              [
                detail.review.id,
                matter.id,
                principal.firmId,
                extra.documentVersion.id,
                extra.extractionVersion.id,
                extra.documentVersion.contentSha256,
                extra.extractionVersion.textSha256,
              ],
            ),
            /Incomplete review input set/,
          );
        },
      );

      await t.test(
        'an outbox failure rolls back finding, revision and decision publication',
        async () => {
          const { matter, source, detail } = await fixture();
          await owner!.query(
            `CREATE FUNCTION workbench.reject_review_test_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type LIKE 'review.%' THEN RAISE EXCEPTION 'Synthetic outbox rejection'; END IF; RETURN NEW; END $$; CREATE TRIGGER reject_review_test_event BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_review_test_event()`,
          );
          try {
            await assert.rejects(
              addFinding(matter.id, detail, source.span.id),
              /Synthetic outbox rejection/,
            );
            const after = await reviews.get(principal.id, matter.id, detail.review.id);
            assert.equal(after?.review.revision, 0);
            assert.equal(after?.findings.length, 0);
            await assert.rejects(
              reviews.create(principal.id, matter.id, {
                title: 'Must roll back',
                documentIds: [source.documentVersion.id],
              }),
              /Synthetic outbox rejection/,
            );
            assert.equal((await reviews.list(principal.id, matter.id)).length, 1);
          } finally {
            await owner!.query(
              'DROP TRIGGER reject_review_test_event ON workbench.outbox; DROP FUNCTION workbench.reject_review_test_event()',
            );
          }
          const next = await addFinding(matter.id, detail, source.span.id);
          assert.ok(next);
          await owner!.query(
            `CREATE TRIGGER reject_review_test_event BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change()`,
          );
          try {
            await assert.rejects(
              reviews.recordDecision(
                principal.id,
                matter.id,
                detail.review.id,
                next.findings[0]!.id,
                { expectedRevision: 1, disposition: 'retained' },
              ),
              /Immutable/,
            );
            const after = await reviews.get(principal.id, matter.id, detail.review.id);
            assert.equal(after?.review.revision, 1);
            assert.equal(after?.decisions.length, 0);
          } finally {
            await owner!.query('DROP TRIGGER reject_review_test_event ON workbench.outbox');
          }
        },
      );

      await t.test(
        'bounded aggregates reject the next finding and decision without changing history',
        async () => {
          const { matter, source, detail } = await fixture();
          // Owned fixtures use the real kernel and immutable SQL records, with every revision advancing once.
          const full = await transaction(owner!, async (client) => {
            let review = detail.review;
            let findingId = '';
            for (let i = 0; i < 200; i++) {
              const changed = addReviewFinding(
                review,
                {
                  id: randomUUID(),
                  expectedRevision: review.revision,
                  title: `Owned finding ${i}`,
                  details: 'Synthetic cap fixture.',
                  spanIds: [source.span.id],
                  createdBy: principal.id,
                  createdAt: new Date().toISOString(),
                },
                [source.span],
              );
              await client.query(
                'INSERT INTO workbench.review_findings(id,review_id,input_set_sha256,review_revision,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
                [
                  changed.finding.id,
                  review.id,
                  review.inputSetSha256,
                  changed.review.revision,
                  JSON.stringify(changed.finding),
                ],
              );
              await client.query(
                'UPDATE workbench.review_cases SET revision=$2,metadata=$3::jsonb WHERE id=$1',
                [review.id, changed.review.revision, JSON.stringify(changed.review)],
              );
              review = changed.review;
              findingId = changed.finding.id;
            }
            const finding = (
              await client.query<{ metadata: unknown }>(
                'SELECT metadata FROM workbench.review_findings WHERE id=$1',
                [findingId],
              )
            ).rows[0]!.metadata;
            assertContract('review-finding', finding);
            for (let i = 0; i < 1000; i++) {
              const changed = recordReviewDecision(review, finding, {
                id: randomUUID(),
                expectedRevision: review.revision,
                disposition: i % 2 ? 'retained' : 'dismissed',
                createdBy: principal.id,
                createdAt: new Date().toISOString(),
              });
              await client.query(
                'INSERT INTO workbench.review_decisions(id,review_id,finding_id,input_set_sha256,review_revision,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
                [
                  changed.decision.id,
                  review.id,
                  findingId,
                  review.inputSetSha256,
                  changed.review.revision,
                  JSON.stringify(changed.decision),
                ],
              );
              await client.query(
                'UPDATE workbench.review_cases SET revision=$2,metadata=$3::jsonb WHERE id=$1',
                [review.id, changed.review.revision, JSON.stringify(changed.review)],
              );
              review = changed.review;
            }
            return { review, findingId };
          });
          await assert.rejects(
            addFinding(matter.id, { ...detail, review: full.review }, source.span.id),
            capacity('FINDING_LIMIT'),
          );
          await assert.rejects(
            reviews.recordDecision(principal.id, matter.id, full.review.id, full.findingId, {
              expectedRevision: full.review.revision,
              disposition: 'unreviewed',
            }),
            capacity('DECISION_LIMIT'),
          );
          const after = await reviews.get(principal.id, matter.id, full.review.id);
          assert.equal(after?.review.revision, 1200);
          assert.equal(after?.findings.length, 200);
          assert.equal(after?.decisions.length, 1000);
        },
      );

      await t.test(
        'the matter case bound is enforced rather than silently truncating a list',
        async () => {
          const matter = await newMatter();
          const source = await addDocument(matter.id);
          for (let i = 0; i < 199; i++)
            await reviews.create(principal.id, matter.id, {
              title: `Owned bounded review ${i}`,
              documentIds: [source.documentVersion.id],
            });
          const racing = await Promise.allSettled(
            [0, 1].map(() =>
              reviews.create(principal.id, matter.id, {
                title: 'Racing for the final case slot',
                documentIds: [source.documentVersion.id],
              }),
            ),
          );
          assert.equal(racing.filter((result) => result.status === 'fulfilled').length, 1);
          assert.ok(
            racing.some(
              (result) => result.status === 'rejected' && capacity('REVIEW_LIMIT')(result.reason),
            ),
          );
          assert.equal((await reviews.list(principal.id, matter.id)).length, 200);
          await assert.rejects(
            reviews.create(principal.id, matter.id, {
              title: 'Cannot create case 201',
              documentIds: [source.documentVersion.id],
            }),
            capacity('REVIEW_LIMIT'),
          );
          assert.equal((await reviews.list(principal.id, matter.id)).length, 200);
        },
      );
    } finally {
      // The fixed application role belongs to the disposable cluster, not this suite's database.
      await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
    }
  },
);
