import { CandidateComparisons } from '../../application/candidate-comparisons.js';
import { CandidateComparisonRepository } from './candidate-comparison-repository.js';
import { extractCandidateComparisonDocument } from '../documents/candidate-comparison.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import { stageCandidateRuntime } from '../../../../../services/document-candidates/index.mjs';
import { CandidatePreparationWorker } from '../../application/candidate-worker.js';
import { parseCandidateProfile } from '../../candidate-configuration.js';
import { prepareConfinedCandidate } from '../documents/candidate-adapter.js';
import { createCandidateFixture } from '../../test-support/candidates.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import { prepareApplicationRole } from './application-role.js';
import { CandidateRepository } from './candidate-repository.js';
import { migrate } from './migrate.js';

// A separate explicit runtime gate; ordinary journal tests do not stand in for confinement evidence.
if (process.env.LEGAL_CANDIDATE_REAL_PROOF === '1')
  test(
    'actual confined candidate worker commits independently validated unapproved bytes in isolated PostgreSQL',
    { timeout: 180_000 },
    async () => {
      const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
      assert.ok(connectionString, 'Use the owned isolated PostgreSQL controller');
      const admin = new pg.Pool({ connectionString });
      let owner: pg.Pool | undefined;
      let application: pg.Pool | undefined;
      const databaseName = `legal_candidate_runtime_${randomUUID().replaceAll('-', '')}`;
      let created = false;
      const directory = await mkdtemp(join(tmpdir(), 'legal-candidate-runtime-'));
      try {
        await assertIsolatedTestAdmin(admin);
        await admin.query(`CREATE DATABASE ${databaseName}`);
        created = true;
        const address = new URL(connectionString);
        address.pathname = `/${databaseName}`;
        owner = new pg.Pool({ connectionString: address.href, max: 3 });
        await migrate(owner);
        await prepareApplicationRole(owner);
        address.username = 'legal_workbench_app';
        application = new pg.Pool({ connectionString: address.href, max: 3 });
        const f = await createCandidateFixture(owner, application);
        const profile = parseCandidateProfile(await stageCandidateRuntime(directory));
        const store = new CandidateRepository(application);
        const started = await store.prepare(
          f.principal.id,
          f.matter.id,
          f.review.id,
          f.input,
          profile,
        );
        assert.ok(started);
        const worker = new CandidatePreparationWorker({
          store,
          profile,
          prepare: prepareConfinedCandidate,
          workerId: 'owned-real-runtime',
        });
        assert.equal(await worker.tick(), true);
        const state = await store.get(f.principal.id, f.matter.id, f.review.id, started.id);
        assert.equal(state?.phase, 'committed');
        assert.ok(state.candidateId);
        const inspected = await store.inspect(f.principal.id, f.matter.id, f.review.id, started.id);
        assert.ok(inspected);
        assert.equal(inspected.approval, 'unapproved');
        assert.equal(inspected.originalSha256, createHash('sha256').update(f.bytes).digest('hex'));
        assert.notEqual(inspected.finalSha256, inspected.originalSha256);
        const rows = await owner.query<{
          raw_bytes: Buffer;
          final_bytes: Buffer;
          metadata: { receipt: Record<string, unknown> };
        }>(
          'SELECT raw_bytes,final_bytes,metadata FROM workbench.candidate_produced WHERE run_id=$1',
          [started.id],
        );
        assert.equal(rows.rows.length, 1);
        const output = rows.rows[0]!;
        assert.equal(
          createHash('sha256').update(output.raw_bytes).digest('hex'),
          inspected.rawSha256,
        );
        assert.equal(
          createHash('sha256').update(output.final_bytes).digest('hex'),
          inspected.finalSha256,
        );
        const proof = output.metadata.receipt.proof as Record<string, unknown>;
        assert.equal(proof.status, 'validated');
        assert.equal(proof.originalUnchanged, true);
        assert.equal(proof.artifactApproved, false);
        // The actual confined worker's final bytes, independently extracted again for human review.
        const comparisons = new CandidateComparisons({
          store: new CandidateComparisonRepository(application),
          extract: extractCandidateComparisonDocument,
          sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
        });
        const { workspace } = await comparisons.workspace(
          f.principal.id,
          f.matter.id,
          f.review.id,
          started.id,
        );
        assert.equal(workspace.comparison.binding.finalSha256, inspected.finalSha256);
        assert.equal(workspace.comparison.textMatches, true);
        const { record } = await comparisons.submit(
          f.principal.id,
          f.matter.id,
          f.review.id,
          started.id,
          {
            operationId: randomUUID(),
            binding: workspace.comparison.binding,
            disposition: 'matches-proposal',
            notes: 'Owned synthetic actual-runtime text observation.',
          },
        );
        assert.equal(record.approval, 'unapproved');
        assert.equal(record.createdBy, f.principal.id);
        assert.equal(
          (await comparisons.workspace(f.principal.id, f.matter.id, f.review.id, started.id))
            .workspace.observations[0]?.id,
          record.id,
        );
        assert.equal(await worker.tick(), false);
      } finally {
        await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
        await rm(directory, { recursive: true, force: true });
      }
    },
  );
