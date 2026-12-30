import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import type { CandidateProfile } from '../../application/candidateports.js';
import { CandidateConflict } from '../../application/candidateports.js';
import {
  createCandidateFixture,
  createSyntheticCandidateOutput as ownedOutput,
} from '../../test-support/candidates.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole } from './application-role.js';
import { CandidateRepository } from './candidate-repository.js';
import { migrate } from './migrate.js';
import { WorkbenchRepository } from './repository.js';
import { ReviewRepository } from './review-repository.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (text: string) => sha256(Buffer.from(text));
const profile: CandidateProfile = {
  id: 'owned-candidate-store-fixture',
  configurationSha256: digest('owned-configuration'),
  candidateBundleDirectory: '/synthetic/not-executed/candidate',
  candidateManifestSha256: digest('owned-candidate-manifest'),
  readonlyBundleDirectory: '/synthetic/not-executed/readonly',
  readonlyManifestSha256: digest('owned-readonly-manifest'),
  validatorSourceSha256: digest('owned-validator-source'),
};
const sqlCode = (code: string) => (error: unknown) =>
  error !== null && typeof error === 'object' && 'code' in error && error.code === code;
const conflict = (error: unknown) => error instanceof CandidateConflict;

test(
  'durable candidate journal fences preparation, private production, publication and recovery',
  { timeout: 180_000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the owned isolated PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_candidates_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      application: pg.Pool | undefined,
      created = false;
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 12 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      application = new pg.Pool({ connectionString: address.toString(), max: 12 });
      const repo = new CandidateRepository(application);
      const fixture = () => createCandidateFixture(owner!, application!);
      type Fixture = Awaited<ReturnType<typeof fixture>>;
      const prepare = (f: Fixture, input = f.input) =>
        repo.prepare(f.principal.id, f.matter.id, f.review.id, input, profile);
      const get = (f: Fixture, id: string) =>
        repo.get(f.principal.id, f.matter.id, f.review.id, id);
      const cancel = (f: Fixture, id: string) =>
        repo.cancel(f.principal.id, f.matter.id, f.review.id, id);
      const inspect = (f: Fixture, id: string) =>
        repo.inspect(f.principal.id, f.matter.id, f.review.id, id);
      const claim = async (leaseMs = 30_000) => {
        const lease = await repo.claim(`owned-candidate-${randomUUID()}`, leaseMs, profile);
        assert.ok(lease);
        return lease;
      };
      const expire = async (id: string) => {
        for (let count = 0; count < 200; count++) {
          const state = await owner!.query<{ expired: boolean }>(
            "SELECT (snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) AS expired FROM workbench.execution_runs WHERE id=$1",
            [id],
          );
          if (state.rows[0]?.expired) return;
          await delay(10);
        }
        assert.fail('Owned candidate lease failed to expire');
      };
      const rows = async (table: string, runId: string) =>
        (
          await owner!.query<Record<string, unknown>>(
            `SELECT * FROM workbench.${table} WHERE ${table === 'candidate_preparations' ? 'id' : 'run_id'}=$1`,
            [runId],
          )
        ).rows;
      const assertOriginal = async (f: Fixture) =>
        assert.deepEqual(
          await new WorkbenchRepository(application!).getOriginalBytes(
            f.principal.id,
            f.matter.id,
            f.documentVersion.id,
          ),
          f.bytes,
        );

      await t.test(
        'enqueue and outbox share a rollback boundary; identical operation replays and different arguments conflict',
        async () => {
          const f = await fixture();
          await owner!.query(
            "CREATE FUNCTION workbench.fail_candidate_queue_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type LIKE 'candidate.%queued%' THEN RAISE EXCEPTION 'Owned candidate queue failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_candidate_queue_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_candidate_queue_fixture()",
          );
          try {
            await assert.rejects(prepare(f), /Owned candidate queue failure/);
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_candidate_queue_fixture ON workbench.outbox; DROP FUNCTION workbench.fail_candidate_queue_fixture()',
            );
          }
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.candidate_preparations WHERE review_id=$1',
                [f.review.id],
              )
            ).rowCount,
            0,
          );
          assert.deepEqual(await repo.replay(f.principal.id, f.matter.id, f.review.id, f.input), {
            run: null,
          });
          const first = await prepare(f);
          assert.ok(first);
          assert.deepEqual(await repo.replay(f.principal.id, f.matter.id, f.review.id, f.input), {
            run: first,
          });
          await assert.rejects(
            repo.replay(f.principal.id, f.matter.id, f.review.id, {
              ...f.input,
              replacementSha256: digest('different'),
            }),
            conflict,
          );
          assert.deepEqual(await prepare(f), first);
          assert.deepEqual(
            await new CandidateRepository(application!).prepare(
              f.principal.id,
              f.matter.id,
              f.review.id,
              { ...f.input },
              profile,
            ),
            first,
          );
          await assert.rejects(
            prepare(f, { ...f.input, replacementSha256: digest('different') }),
            conflict,
          );
          assert.equal((await rows('candidate_preparations', first.id)).length, 1);
          assert.equal(
            (
              await owner!.query(
                "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type LIKE 'candidate.%queued%'",
                [first.id],
              )
            ).rowCount,
            1,
          );
          await cancel(f, first.id);
          assert.ok(
            await new ReviewRepository(application!).reviseProposal(
              f.principal.id,
              f.matter.id,
              f.review.id,
              f.input.proposalId,
              {
                operationId: randomUUID(),
                expectedRevision: f.input.expectedReviewRevision,
                expectedContentVersion: 1,
                replacementText: 'Owned later proposal version',
                rationale: 'Exact operation replay survives newer proposal history.',
              },
            ),
          );
          assert.deepEqual((await prepare(f))?.status, 'cancelled');
          assert.equal(
            (await repo.replay(f.principal.id, f.matter.id, f.review.id, f.input))?.run?.status,
            'cancelled',
          );
          await assert.rejects(
            prepare(f, { ...f.input, extractionTextSha256: digest('different') }),
            conflict,
          );
          await assertOriginal(f);
        },
      );

      await t.test(
        'simultaneous duplicate submissions reconcile to one run; same operation with changed payload conflicts',
        async () => {
          const f = await fixture();
          const duplicates = await Promise.all([prepare(f), prepare(f)]);
          assert.ok(duplicates[0]);
          assert.deepEqual(duplicates[1], duplicates[0]);
          const competing = await Promise.allSettled([
            prepare(f),
            prepare(f, { ...f.input, replacementSha256: digest('different intent') }),
          ]);
          assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
          assert.ok(
            competing.some((result) => result.status === 'rejected' && conflict(result.reason)),
          );
          assert.equal(
            (
              await owner!.query(
                'SELECT 1 FROM workbench.candidate_preparations WHERE review_id=$1',
                [f.review.id],
              )
            ).rowCount,
            1,
          );
          const firstCancel = await cancel(f, duplicates[0].id);
          assert.ok(firstCancel);
          assert.deepEqual(await cancel(f, duplicates[0].id), firstCancel);
          assert.equal(
            (
              await owner!.query(
                "SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='candidate.cancelled'",
                [duplicates[0].id],
              )
            ).rowCount,
            1,
          );
        },
      );

      await t.test(
        'cross-matter and foreign-principal calls disclose no candidate or inspection; revoked uncited input blocks replay',
        async () => {
          const f = await fixture();
          const foreign = await fixture();
          const run = await prepare(f);
          assert.ok(run);
          assert.equal(
            await repo.get(foreign.principal.id, f.matter.id, f.review.id, run.id),
            null,
          );
          assert.equal(
            await repo.get(f.principal.id, foreign.matter.id, f.review.id, run.id),
            null,
          );
          assert.equal(
            await repo.cancel(foreign.principal.id, f.matter.id, f.review.id, run.id),
            null,
          );
          assert.equal(
            await repo.inspect(foreign.principal.id, f.matter.id, f.review.id, run.id),
            null,
          );
          assert.equal(
            await repo.prepare(foreign.principal.id, f.matter.id, f.review.id, f.input, profile),
            null,
          );
          assert.equal(
            await repo.replay(foreign.principal.id, f.matter.id, f.review.id, f.input),
            null,
          );
          assert.equal(
            await repo.replay(f.principal.id, foreign.matter.id, f.review.id, f.input),
            null,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, f.principal.id],
          );
          assert.equal(await get(f, run.id), null);
          assert.equal(await prepare(f), null);
          assert.equal(await repo.replay(f.principal.id, f.matter.id, f.review.id, f.input), null);
          assert.equal(await inspect(f, run.id), null);
          assert.equal(await repo.claim('owned-revoked-input', 30_000, profile), null);
          assert.equal((await rows('candidate_artifacts', run.id)).length, 0);
        },
      );

      await t.test(
        'competing workers yield one live lease, expired attempts cannot heartbeat or produce, and restart issues a greater fence',
        async () => {
          const f = await fixture();
          const run = await prepare(f);
          assert.ok(run);
          const attempts = await Promise.all([
            repo.claim('owned-first-worker', 100, profile),
            repo.claim('owned-second-worker', 100, profile),
          ]);
          assert.equal(attempts.filter(Boolean).length, 1);
          const old = attempts.find(Boolean)!;
          assert.equal(old.runId, run.id);
          await expire(run.id);
          assert.equal(await repo.heartbeat(old, 30_000, profile), false);
          assert.equal(await repo.load(old, profile), null);
          const next = await new CandidateRepository(application!).claim(
            'owned-restarted-worker',
            30_000,
            profile,
          );
          assert.ok(next);
          assert.equal(next.runId, old.runId);
          assert.ok(next.fence > old.fence);
          assert.equal(await repo.publish(old, profile), null);
          assert.equal(await repo.fail(old, profile, 'PREPARATION_FAILED', false), false);
          assert.equal((await get(f, run.id))?.attempt, 2);
          await cancel(f, run.id);
          assert.equal(await repo.heartbeat(next, 30_000, profile), false);
          assert.equal(await repo.load(next, profile), null);
          assert.equal(await repo.publish(next, profile), null);
          await assertOriginal(f);
        },
      );

      await t.test(
        'queued source and proposal guards refuse stale identity; principal and uncited input revocation after claim prevents dispatch',
        async () => {
          for (const field of [
            'documentContentSha256',
            'extractionTextSha256',
            'inputSetSha256',
            'replacementSha256',
          ] as const) {
            const f = await fixture();
            await assert.rejects(
              prepare(f, { ...f.input, [field]: digest(`wrong-${field}`) }),
              conflict,
            );
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.candidate_preparations WHERE review_id=$1',
                  [f.review.id],
                )
              ).rowCount,
              0,
            );
          }
          for (const revoke of ['principal', 'uncited-source', 'proposal'] as const) {
            const f = await fixture();
            const run = await prepare(f);
            assert.ok(run);
            const lease = await claim();
            if (revoke === 'principal')
              await owner!.query('UPDATE workbench.principals SET active=false WHERE id=$1', [
                f.principal.id,
              ]);
            else if (revoke === 'uncited-source')
              await owner!.query(
                'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
                [f.sources[1].documentVersionId, f.principal.id],
              );
            else
              assert.ok(
                await new ReviewRepository(application!).reviseProposal(
                  f.principal.id,
                  f.matter.id,
                  f.review.id,
                  f.input.proposalId,
                  {
                    operationId: randomUUID(),
                    expectedRevision: 2,
                    expectedContentVersion: 1,
                    replacementText: 'Concurrent source-bound revision',
                    rationale: 'Owned change after queue.',
                  },
                ),
              );
            assert.equal(await repo.load(lease, profile), null);
            assert.equal(await repo.publish(lease, profile), null);
            assert.equal((await rows('candidate_artifacts', run.id)).length, 0);
          }
        },
      );

      await t.test(
        'cancelled queued work never dispatches; final exhausted lease is reconciled after expiration',
        async () => {
          const f = await fixture();
          const run = await prepare(f);
          assert.ok(run);
          await cancel(f, run.id);
          assert.equal(await repo.claim('owned-cancelled', 30_000, profile), null);
          const g = await fixture();
          const retryRun = await prepare(g);
          assert.ok(retryRun);
          for (let attempt = 1; attempt <= 3; attempt++) {
            const lease = await claim(40);
            assert.equal(lease.runId, retryRun.id);
            await expire(retryRun.id);
          }
          assert.equal(await repo.claim('owned-exhaustion-reconciler', 30_000, profile), null);
          assert.equal((await get(g, retryRun.id))?.status, 'failed');
          assert.equal((await get(g, retryRun.id))?.errorCode, 'ATTEMPTS_EXHAUSTED');
          assert.equal((await rows('candidate_produced', retryRun.id)).length, 0);
          assert.equal((await rows('candidate_artifacts', retryRun.id)).length, 0);
        },
      );

      await t.test(
        'produced bytes, receipt and candidate identity commit atomically; a crashed producer resumes without recomputation',
        async () => {
          const f = await fixture();
          const run = await prepare(f);
          assert.ok(run);
          const old = await claim(300);
          const work = await repo.load(old, profile);
          assert.ok(work);
          const output = ownedOutput(work);
          await owner!.query(
            "CREATE FUNCTION workbench.fail_candidate_produced_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='candidate.produced' THEN RAISE EXCEPTION 'Owned candidate produced failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_candidate_produced_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_candidate_produced_fixture()",
          );
          try {
            await assert.rejects(
              repo.recordProduced(old, profile, output),
              /Owned candidate produced failure/,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_candidate_produced_fixture ON workbench.outbox; DROP FUNCTION workbench.fail_candidate_produced_fixture()',
            );
          }
          assert.equal((await rows('candidate_produced', run.id)).length, 0);
          assert.equal(await repo.recordProduced(old, profile, output), true);
          assert.equal(await repo.recordProduced(old, profile, output), true);
          assert.equal((await rows('candidate_produced', run.id)).length, 1);
          assert.equal((await get(f, run.id))?.phase, 'produced');
          assert.equal((await get(f, run.id))?.candidateId, undefined);
          const privateRow = (await rows('candidate_produced', run.id))[0]! as {
            candidate_id: string;
          };
          assert.equal(await inspect(f, run.id), null);
          await expire(run.id);
          assert.equal(await repo.recordProduced(old, profile, output), false);
          assert.equal(await repo.publish(old, profile), null);
          const restarted = new CandidateRepository(application!);
          const next = await restarted.claim('owned-resume-produced', 30_000, profile);
          assert.ok(next);
          const resumed = await restarted.load(next, profile);
          assert.ok(resumed?.produced);
          assert.deepEqual(resumed.produced, {
            ...output,
            rawBytes: new Uint8Array(output.rawBytes),
            finalBytes: new Uint8Array(output.finalBytes),
          });
          await owner!.query(
            "CREATE FUNCTION workbench.fail_candidate_commit_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='candidate.committed' THEN RAISE EXCEPTION 'Owned candidate commit failure'; END IF; RETURN NEW; END $$; CREATE TRIGGER fail_candidate_commit_fixture BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.fail_candidate_commit_fixture()",
          );
          try {
            await assert.rejects(
              restarted.publish(next, profile),
              /Owned candidate commit failure/,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER fail_candidate_commit_fixture ON workbench.outbox; DROP FUNCTION workbench.fail_candidate_commit_fixture()',
            );
          }
          assert.equal((await rows('candidate_artifacts', run.id)).length, 0);
          assert.equal((await get(f, run.id))?.status, 'running');
          const artifact = await restarted.publish(next, profile);
          assert.ok(artifact);
          assert.equal(artifact.approval, 'unapproved');
          assert.equal(artifact.candidateId, privateRow.candidate_id);
          assert.deepEqual(await inspect(f, run.id), artifact);
          assert.equal((await get(f, run.id))?.candidateId, artifact.candidateId);
          assert.equal((await prepare(f))?.candidateId, artifact.candidateId);
          assert.equal((await rows('candidate_produced', run.id)).length, 1);
          assert.equal((await rows('candidate_artifacts', run.id)).length, 1);
          assert.equal(await restarted.publish(next, profile), null);
          const committed = await owner!.query<{
            snapshot: { commit: { artifactVersionId: string; argumentsSha256: string } };
          }>('SELECT snapshot FROM workbench.execution_runs WHERE id=$1', [run.id]);
          assert.equal(committed.rows[0]?.snapshot.commit.artifactVersionId, artifact.candidateId);
          assert.equal(committed.rows[0]?.snapshot.commit.argumentsSha256, artifact.manifestSha256);
          await assertOriginal(f);
          for (const table of [
            'candidate_preparations',
            'candidate_produced',
            'candidate_artifacts',
          ]) {
            const key = table === 'candidate_preparations' ? 'id' : 'run_id';
            await assert.rejects(
              application!.query(`DELETE FROM workbench.${table} WHERE ${key}=$1`, [run.id]),
              /permission denied/,
            );
            await assert.rejects(
              owner!.query(`DELETE FROM workbench.${table} WHERE ${key}=$1`, [run.id]),
              sqlCode(table === 'candidate_preparations' ? '23514' : '55000'),
            );
          }
          await assert.rejects(
            application!.query(
              "UPDATE workbench.candidate_preparations SET manifest='{}'::jsonb WHERE id=$1",
              [run.id],
            ),
            /permission denied/,
          );
          await assert.rejects(
            owner!.query(
              'UPDATE workbench.candidate_preparations SET request_sha256=$2 WHERE id=$1',
              [run.id, digest('rewritten request')],
            ),
            sqlCode('23514'),
          );
          await assert.rejects(
            application!.query(
              'UPDATE workbench.candidate_produced SET final_bytes=$2 WHERE run_id=$1',
              [run.id, Buffer.from('rewritten')],
            ),
            /permission denied/,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
            [f.sources[1].documentVersionId, f.principal.id],
          );
          assert.equal(await inspect(f, run.id), null);
          assert.equal(await get(f, run.id), null);
          assert.equal(await prepare(f), null);
        },
      );

      await t.test(
        'malformed or mismatched output cannot establish a durable produced receipt',
        async () => {
          const f = await fixture();
          const run = await prepare(f);
          assert.ok(run);
          const lease = await claim();
          const work = await repo.load(lease, profile);
          assert.ok(work);
          const output = ownedOutput(work);
          for (const invalid of [
            { ...output, rawBytes: Buffer.from('different raw') },
            { ...output, finalBytes: Buffer.from('different final') },
            { ...output, rawBytes: new Uint8Array() },
            { ...output, finalBytes: new Uint8Array(524289) },
            { ...output, receipt: { ...output.receipt, requestSha256: digest('other request') } },
            { ...output, receipt: { ...output.receipt, originalSha256: digest('other source') } },
            {
              ...output,
              receipt: { ...output.receipt, validatorSourceSha256: digest('other validator') },
            },
            { ...output, receipt: { ...output.receipt, unexpected: true } },
            {
              ...output,
              receipt: {
                ...output.receipt,
                proof: {
                  status: 'unvalidated-raw',
                  artifactApproved: false,
                  wordCompatibilityVerified: false,
                  originalUnchanged: true,
                },
              },
            },
          ]) {
            await assert.rejects(repo.recordProduced(lease, profile, invalid), conflict);
            assert.equal((await rows('candidate_produced', run.id)).length, 0);
          }
          assert.equal(await repo.recordProduced(lease, profile, output), true);
          const changed = {
            ...output,
            receipt: { ...output.receipt, sourceProjectionSha256: digest('other projection') },
          };
          await assert.rejects(repo.recordProduced(lease, profile, changed), conflict);
          await cancel(f, run.id);
        },
      );

      await t.test(
        'revocation or changed review/proposal during production prevents artifact publication and disclosure',
        async () => {
          for (const change of [
            'principal',
            'source',
            'uncited-source',
            'proposal',
            'review',
          ] as const) {
            const f = await fixture();
            const run = await prepare(f);
            assert.ok(run);
            const lease = await claim();
            const work = await repo.load(lease, profile);
            assert.ok(work);
            assert.equal(await repo.recordProduced(lease, profile, ownedOutput(work)), true);
            if (change === 'principal')
              await owner!.query('UPDATE workbench.principals SET active=false WHERE id=$1', [
                f.principal.id,
              ]);
            else if (change === 'source' || change === 'uncited-source')
              await owner!.query(
                'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
                [
                  change === 'source' ? f.documentVersion.id : f.sources[1].documentVersionId,
                  f.principal.id,
                ],
              );
            else if (change === 'proposal')
              assert.ok(
                await new ReviewRepository(application!).reviseProposal(
                  f.principal.id,
                  f.matter.id,
                  f.review.id,
                  f.input.proposalId,
                  {
                    operationId: randomUUID(),
                    expectedRevision: 2,
                    expectedContentVersion: 1,
                    replacementText: 'Changed during production',
                    rationale: 'Owned concurrent change.',
                  },
                ),
              );
            else
              assert.ok(
                await new ReviewRepository(application!).addFinding(
                  f.principal.id,
                  f.matter.id,
                  f.review.id,
                  {
                    expectedRevision: 2,
                    title: 'Concurrent review change',
                    details: 'Owned additional finding.',
                    spanIds: [f.proposal.workspace.proposals[0]!.target.id],
                  },
                ),
              );
            assert.equal(await repo.publish(lease, profile), null);
            assert.equal((await rows('candidate_artifacts', run.id)).length, 0);
            assert.equal(await inspect(f, run.id), null);
            if (change === 'principal' || change === 'source' || change === 'uncited-source')
              assert.equal(await get(f, run.id), null);
            else assert.equal((await get(f, run.id))?.errorCode, 'INPUT_CHANGED');
          }
        },
      );

      await t.test(
        'cancel and commit races serialize to one coherent outcome without an applicable original mutation',
        async () => {
          for (let race = 0; race < 4; race++) {
            const f = await fixture();
            const run = await prepare(f);
            assert.ok(run);
            const lease = await claim();
            const work = await repo.load(lease, profile);
            assert.ok(work);
            assert.equal(await repo.recordProduced(lease, profile, ownedOutput(work)), true);
            const results = await Promise.allSettled(
              race % 2
                ? [repo.publish(lease, profile), cancel(f, run.id)]
                : [cancel(f, run.id), repo.publish(lease, profile)],
            );
            const state = await get(f, run.id);
            assert.ok(state);
            const artifacts = await rows('candidate_artifacts', run.id);
            if (state.status === 'completed') {
              assert.equal(artifacts.length, 1);
              assert.ok(state.candidateId);
              assert.equal((await inspect(f, run.id))?.approval, 'unapproved');
              assert.ok(
                results.some((result) => result.status === 'rejected' && conflict(result.reason)),
              );
            } else {
              assert.equal(state.status, 'cancelled');
              assert.equal(artifacts.length, 0);
              assert.equal(await repo.publish(lease, profile), null);
            }
            await assertOriginal(f);
          }
        },
      );
      await t.test(
        'a different configured profile cannot claim or write, and old-profile queue rows cannot starve the active profile',
        async () => {
          const f = await fixture();
          const oldProfile = { ...profile, configurationSha256: digest('owned old configuration') };
          const oldRuns = [];
          for (let count = 0; count < 100; count++) {
            const run = await repo.prepare(
              f.principal.id,
              f.matter.id,
              f.review.id,
              { ...f.input, operationId: randomUUID() },
              oldProfile,
            );
            assert.ok(run);
            oldRuns.push(run);
          }
          const g = await fixture();
          const current = await prepare(g);
          assert.ok(current);
          const lease = await repo.claim('owned-active-profile-worker', 30_000, profile);
          assert.ok(lease);
          assert.equal(lease.runId, current.id);
          assert.equal(await repo.load(lease, oldProfile), null);
          assert.equal(await repo.heartbeat(lease, 30_000, oldProfile), false);
          assert.equal(await repo.publish(lease, oldProfile), null);
          await cancel(g, current.id);
          for (const run of oldRuns) await cancel(f, run.id);
        },
      );
    } finally {
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
