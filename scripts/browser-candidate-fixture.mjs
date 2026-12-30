import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const digest = (value) => createHash('sha256').update(value).digest('hex');

/** Owned synthetic producer exercises the real durable journal; it is not a DOCX engine proof. */
export async function createBrowserCandidateFixture({
  pool,
  application,
  runtimeId,
  principalId,
  firmId,
}) {
  const [
    { CandidatePreparationWorker, CandidatePreparationFailure },
    { CandidateRepository },
    { createCandidateDocx },
  ] = await Promise.all([
    import('../apps/server/dist/application/candidate-worker.js'),
    import('../apps/server/dist/infrastructure/postgres/candidate-repository.js'),
    import('../apps/server/dist/test-support/candidate-docx.js'),
  ]);
  await pool.query(`
    CREATE SCHEMA browser_candidates;
    REVOKE ALL ON SCHEMA browser_candidates FROM PUBLIC, legal_workbench_app;
    CREATE TABLE browser_candidates.runtime (id text PRIMARY KEY, claims_paused boolean NOT NULL DEFAULT false, paused_ack boolean NOT NULL DEFAULT false);
    CREATE TABLE browser_candidates.response_plans (
      review_id uuid PRIMARY KEY, matter_id uuid NOT NULL,
      mode text NOT NULL CHECK (mode IN ('valid','failure','difference','malformed','warnings')), held boolean NOT NULL
    );
    CREATE TABLE browser_candidates.requests (
      run_id uuid PRIMARY KEY, review_id uuid NOT NULL, matter_id uuid NOT NULL,
      request_count integer NOT NULL CHECK(request_count > 0),
      mode text NOT NULL CHECK(mode IN ('valid','failure','difference','malformed','warnings')), released boolean NOT NULL
    );
    REVOKE ALL ON ALL TABLES IN SCHEMA browser_candidates FROM PUBLIC, legal_workbench_app;
  `);
  await pool.query('INSERT INTO browser_candidates.runtime(id) VALUES($1)', [runtimeId]);
  const profile = Object.freeze({
    id: 'owned-browser-candidate-fixture',
    configurationSha256: digest('owned-browser-candidate-configuration'),
    candidateBundleDirectory: '/synthetic/not-executed/candidate',
    candidateManifestSha256: digest('owned-browser-candidate-manifest'),
    readonlyBundleDirectory: '/synthetic/not-executed/readonly',
    readonlyManifestSha256: digest('owned-browser-readonly-manifest'),
    validatorSourceSha256: digest('owned-browser-validator-source'),
  });
  let stopping = false;
  let rejectFailure;
  const failed = new Promise((_, reject) => {
    rejectFailure = reject;
  });
  void failed.catch(() => undefined);
  const worker = new CandidatePreparationWorker({
    store: new CandidateRepository(application),
    profile,
    workerId: `owned-browser-candidate-${randomUUID()}`,
    leaseMs: 3000,
    heartbeatMs: 100,
    prepare: async (work, _profile, signal) => {
      if (work.manifest.principalId !== principalId)
        throw new Error('Unexpected synthetic candidate identity.');
      const row = await pool.query(
        `SELECT id FROM workbench.candidate_preparations WHERE manifest_sha256=$1 AND principal_id=$2 AND firm_id=$3`,
        [work.manifestSha256, principalId, firmId],
      );
      if (row.rowCount !== 1) throw new Error('Unexpected synthetic candidate request.');
      const runId = row.rows[0].id;
      const plan = await pool.query(
        'DELETE FROM browser_candidates.response_plans WHERE review_id=$1 AND matter_id=$2 RETURNING mode,held',
        [work.manifest.reviewId, work.manifest.matterId],
      );
      const observed = await pool.query(
        `INSERT INTO browser_candidates.requests(run_id,review_id,matter_id,request_count,mode,released)
         VALUES($1,$2,$3,1,$4,$5)
         ON CONFLICT(run_id) DO UPDATE SET request_count=browser_candidates.requests.request_count+1
         RETURNING mode`,
        [
          runId,
          work.manifest.reviewId,
          work.manifest.matterId,
          plan.rows[0]?.mode ?? 'valid',
          !(plan.rows[0]?.held ?? false),
        ],
      );
      const until = Date.now() + 55_000;
      while (!signal.aborted && !stopping) {
        const state = await pool.query(
          'SELECT released FROM browser_candidates.requests WHERE run_id=$1',
          [runId],
        );
        if (state.rows[0]?.released === true) break;
        if (Date.now() >= until) throw new CandidatePreparationFailure('PREPARATION_FAILED', false);
        await delay(20);
      }
      if (signal.aborted || stopping) throw new Error('Owned synthetic candidate cancelled.');
      if (observed.rows[0].mode === 'failure')
        throw new CandidatePreparationFailure('PREPARATION_FAILED', false);
      const rawBytes = Buffer.from('Owned synthetic browser raw candidate journal bytes');
      const original = Buffer.from(work.snapshot.extractionVersion.normalizedText, 'utf8');
      const expectedText = Buffer.concat([
        original.subarray(0, work.manifest.startByte),
        Buffer.from(work.snapshot.version.replacementText, 'utf8'),
        original.subarray(work.manifest.endByte),
      ]).toString('utf8');
      const finalText =
        observed.rows[0].mode === 'difference'
          ? `${expectedText}\nUnexpected owned fixture change.`
          : expectedText;
      // Real extractable ZIP bytes, still an explicitly synthetic producer, not an engine proof.
      const finalBytes =
        observed.rows[0].mode === 'malformed'
          ? Buffer.from('Owned malformed candidate fixture bytes')
          : createCandidateDocx(finalText, { omittedHeader: observed.rows[0].mode === 'warnings' });
      return {
        rawBytes,
        finalBytes,
        receipt: {
          schemaVersion: 1,
          adapter: 'confined-literal-candidate-v1',
          requestSha256: work.manifestSha256,
          profileConfigurationSha256: profile.configurationSha256,
          originalSha256: work.manifest.request.documentContentSha256,
          rawSha256: digest(rawBytes),
          rawByteLength: rawBytes.length,
          finalSha256: digest(finalBytes),
          finalByteLength: finalBytes.length,
          sourceProjectionSha256: digest('Owned synthetic browser projection'),
          extractionTextSha256: work.manifest.request.extractionTextSha256,
          proposalVersionId: work.manifest.proposalVersionId,
          validatorSourceSha256: profile.validatorSourceSha256,
          proof: {
            status: 'validated',
            artifactApproved: false,
            wordCompatibilityVerified: false,
            originalUnchanged: true,
            finalValidation: { status: 'passed' },
            rawCandidateSha256: digest(rawBytes),
            finalCandidateSha256: digest(finalBytes),
            privateHandlesRetained: false,
            productCandidateCommitted: false,
          },
        },
      };
    },
  });
  const running = (async () => {
    while (!stopping) {
      const state = await pool.query(
        'SELECT claims_paused FROM browser_candidates.runtime WHERE id=$1',
        [runtimeId],
      );
      if (state.rowCount !== 1) throw new Error('Owned synthetic candidate runtime disappeared.');
      if (!state.rows[0].claims_paused) await worker.tick();
      else
        await pool.query(
          'UPDATE browser_candidates.runtime SET paused_ack=true WHERE id=$1 AND claims_paused',
          [runtimeId],
        );
      await delay(20);
    }
  })();
  void running.catch(() => {
    rejectFailure(new Error('The owned candidate workflow fixture failed.'));
  });
  return Object.freeze({
    profile,
    failed,
    async close() {
      stopping = true;
      worker.stop();
      await running;
    },
  });
}
