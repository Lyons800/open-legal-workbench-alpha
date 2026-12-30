import { CandidateComparisons } from '../application/candidate-comparisons.js';
import { CandidateComparisonRepository } from '../infrastructure/postgres/candidate-comparison-repository.js';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { parseContract } from '@open-legal-workbench/contracts';
import { CandidatePreparationWorker } from '../application/candidate-worker.js';
import { CandidateRepository } from '../infrastructure/postgres/candidate-repository.js';
import { migrate } from '../infrastructure/postgres/index.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import {
  createCandidateFixture,
  createSyntheticCandidateOutput,
} from '../test-support/candidates.js';
import {
  startCandidateHttp as start,
  candidateHttpProfile as profile,
} from '../test-support/candidate-http.js';
import { createHash } from 'node:crypto';
import type { CandidateWork } from '../application/candidateports.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { createCandidateDocx } from '../test-support/candidate-docx.js';
import { extractCandidateComparisonDocument } from '../infrastructure/documents/candidate-comparison.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
test(
  'candidate comparison HTTP preserves immutable text observations and current authority',
  { timeout: 120000 },
  async (t) => {
    const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
    assert.ok(connectionString, 'Use the owned disposable PostgreSQL controller');
    const admin = new pg.Pool({ connectionString });
    const databaseName = `legal_candidate_comparison_${randomUUID().replaceAll('-', '')}`;
    let owner: pg.Pool | undefined,
      application: pg.Pool | undefined,
      created = false;
    const apis: Awaited<ReturnType<typeof start>>[] = [];
    try {
      await assertIsolatedTestAdmin(admin);
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const address = new URL(connectionString);
      address.pathname = `/${databaseName}`;
      owner = new pg.Pool({ connectionString: address.toString(), max: 5 });
      await migrate(owner);
      await prepareApplicationRole(owner);
      address.username = 'legal_workbench_app';
      application = new pg.Pool({ connectionString: address.toString(), max: 5 });
      const safeError = async (response: Response, status: number, code: string) => {
        assert.equal(response.status, status);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const text = await response.text();
        assert.ok(
          !/Owned replacement|Owned candidate journal|Traceback|SELECT|postgresql:|synthetic\/not-executed/.test(
            text,
          ),
        );
        assert.equal((JSON.parse(text) as { error: { code: string } }).error.code, code);
      };
      const completed = async (text?: string | Uint8Array) => {
        const fixture = await createCandidateFixture(owner!, application!);
        const store = new CandidateRepository(application!);
        const run = await store.prepare(
          fixture.principal.id,
          fixture.matter.id,
          fixture.review.id,
          fixture.input,
          profile,
        );
        assert.ok(run);
        const normalized = fixture.extractionVersion.normalizedText;
        const replacement = fixture.proposal.workspace.versions[0]!.replacementText;
        const expected = replacement + normalized.slice(5);
        const finalBytes =
          text instanceof Uint8Array ? text : createCandidateDocx(text ?? expected);
        const worker = new CandidatePreparationWorker({
          store,
          profile,
          workerId: `owned-comparison-${randomUUID()}`,
          prepare: (work: CandidateWork) => {
            const output = createSyntheticCandidateOutput(work);
            const finalSha256 = sha256(finalBytes);
            return Promise.resolve({
              ...output,
              finalBytes,
              receipt: {
                ...output.receipt,
                finalSha256,
                finalByteLength: finalBytes.length,
                proof: {
                  ...(output.receipt.proof as Record<string, unknown>),
                  finalCandidateSha256: finalSha256,
                },
              },
            });
          },
        });
        try {
          assert.equal(await worker.tick(), true);
        } finally {
          worker.stop();
        }
        const api = await start(application!, fixture.principal.id);
        apis.push(api);
        return {
          ...fixture,
          run,
          expected,
          api,
          path: `/api/matters/${fixture.matter.id}/reviews/${fixture.review.id}/candidate-preparations/${run.id}`,
        };
      };
      await t.test(
        'comparison independently extracts final DOCX bytes, saves append-only exact observations and survives historical versions',
        async () => {
          const f = await completed();
          const response = await f.api.request(`${f.path}/comparison`);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          const { workspace } = parseContract(
            'candidate-comparison-workspace-response',
            await response.json(),
          );
          const comparison = workspace.comparison;
          assert.equal(comparison.textMatches, true);
          assert.equal(comparison.observedText, f.expected);
          assert.equal(comparison.originalText, f.extractionVersion.normalizedText);
          assert.equal(comparison.binding.proposalVersionId, f.proposal.workspace.versions[0]!.id);
          assert.equal(comparison.binding.finalSha256, sha256(createCandidateDocx(f.expected)));
          assert.equal(workspace.observations.length, 0);
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.candidate_comparisons WHERE run_id=$1', [
                f.run.id,
              ])
            ).rowCount,
            0,
            'GET never stores comparison snapshots',
          );
          const input = {
            operationId: randomUUID(),
            binding: comparison.binding,
            disposition: 'matches-proposal' as const,
            notes: 'Compared exact normalized text 😀.',
          };
          const submissions = await Promise.all([
            f.api.request(`${f.path}/observations`, 'POST', true, input),
            f.api.request(`${f.path}/observations`, 'POST', true, input),
          ]);
          assert.deepEqual(
            submissions.map((r) => r.status),
            [200, 200],
          );
          const records = await Promise.all(
            submissions.map(
              async (r) => parseContract('candidate-observation-response', await r.json()).record,
            ),
          );
          assert.equal(records[0]!.id, records[1]!.id);
          assert.equal(records[0]!.createdBy, f.principal.id);
          assert.equal(records[0]!.createdByName, f.principal.displayName);
          assert.equal(records[0]!.approval, 'unapproved');
          assert.equal(records[0]!.scope, 'normalized-text-only');
          const counts = await owner!.query(
            "SELECT (SELECT count(*)::int FROM workbench.candidate_comparisons WHERE run_id=$1) AS snapshots,(SELECT count(*)::int FROM workbench.candidate_observations WHERE run_id=$1) AS observations,(SELECT count(*)::int FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='candidate.observation-recorded') AS events",
            [f.run.id],
          );
          assert.deepEqual(counts.rows[0], { snapshots: 1, observations: 1, events: 1 });
          await safeError(
            await f.api.request(`${f.path}/observations`, 'POST', true, {
              ...input,
              notes: 'Changed intent',
            }),
            409,
            'CANDIDATE_COMPARISON_CHANGED',
          );
          await safeError(
            await f.api.request(`${f.path}/observations`, 'POST', true, {
              ...input,
              operationId: randomUUID(),
              binding: { ...input.binding, finalSha256: 'f'.repeat(64) },
            }),
            409,
            'CANDIDATE_COMPARISON_CHANGED',
          );
          const second = await f.api.request(`${f.path}/observations`, 'POST', true, {
            ...input,
            operationId: randomUUID(),
            disposition: 'needs-attention',
            notes: 'Separate, scoped observation.',
          });
          assert.equal(second.status, 200);
          assert.notEqual(
            parseContract('candidate-observation-response', await second.json()).record.id,
            records[0]!.id,
          );
          const reviews = new ReviewRepository(application!);
          const revised = await reviews.reviseProposal(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.input.proposalId,
            {
              operationId: randomUUID(),
              expectedRevision: f.proposal.workspace.review.revision,
              expectedContentVersion: 1,
              replacementText: 'Later proposal text',
              rationale: 'Owned historical comparison test.',
            },
          );
          assert.ok(revised);
          const historical = await f.api.request(`${f.path}/comparison`);
          const saved = parseContract(
            'candidate-comparison-workspace-response',
            await historical.json(),
          ).workspace;
          assert.deepEqual(saved.comparison, comparison);
          assert.equal(saved.observations.length, 2);
          const oldVersionSave = await f.api.request(`${f.path}/observations`, 'POST', true, {
            ...input,
            operationId: randomUUID(),
            notes: 'Explicit historical version observation.',
          });
          assert.equal(oldVersionSave.status, 200);
          assert.equal(
            parseContract('candidate-observation-response', await oldVersionSave.json()).record
              .binding.proposalContentVersion,
            1,
          );
          assert.equal(
            (await reviews.get(f.principal.id, f.matter.id, f.review.id))!.review.revision,
            revised.workspace.review.revision,
            'observations never mutate proposal/review revision',
          );
          for (const table of ['candidate_comparisons', 'candidate_observations']) {
            const privileges = await application!.query<{ update: boolean; delete: boolean }>(
              `SELECT has_table_privilege(current_user,$1,'UPDATE') AS update,has_table_privilege(current_user,$1,'DELETE') AS delete`,
              [`workbench.${table}`],
            );
            assert.deepEqual(privileges.rows[0], { update: false, delete: false });
            await assert.rejects(
              owner!.query(`UPDATE workbench.${table} SET metadata=metadata WHERE run_id=$1`, [
                f.run.id,
              ]),
              /Immutable/,
            );
          }
          // Exact accepted intent remains replayable if the independent parser later becomes unavailable.
          const unavailable = await start(application!, f.principal.id, undefined, () =>
            Promise.reject(new Error('Owned parser failure with private diagnostic')),
          );
          apis.push(unavailable);
          const replay = await unavailable.request(`${f.path}/observations`, 'POST', true, input);
          assert.equal(replay.status, 200);
          assert.equal(
            parseContract('candidate-observation-response', await replay.json()).record.id,
            records[0]!.id,
          );
          const frozen = await unavailable.request(`${f.path}/comparison`);
          assert.equal(frozen.status, 200);
          assert.deepEqual(
            parseContract('candidate-comparison-workspace-response', await frozen.json()).workspace
              .comparison,
            comparison,
          );
          const another = await unavailable.request(`${f.path}/observations`, 'POST', true, {
            ...input,
            operationId: randomUUID(),
            notes: 'Review of the retained frozen text projection.',
          });
          assert.equal(another.status, 200);
          assert.equal(
            parseContract('candidate-observation-response', await another.json()).record.binding
              .comparisonSha256,
            comparison.binding.comparisonSha256,
          );
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          for (const source of [f.api, unavailable]) {
            await safeError(await source.request(`${f.path}/comparison`), 404, 'NOT_FOUND');
            await safeError(
              await source.request(`${f.path}/observations`, 'POST', true, input),
              404,
              'NOT_FOUND',
            );
          }
        },
      );
      await t.test(
        'a different final text refuses positive observations and retains explicit attention notes',
        async () => {
          const f = await completed('Owned final text differs from the exact saved proposal.');
          const response = await f.api.request(`${f.path}/comparison`);
          const { workspace } = parseContract(
            'candidate-comparison-workspace-response',
            await response.json(),
          );
          assert.equal(workspace.comparison.textMatches, false);
          assert.notEqual(
            workspace.comparison.expectedTextSha256,
            workspace.comparison.observedTextSha256,
          );
          const input = {
            operationId: randomUUID(),
            binding: workspace.comparison.binding,
            disposition: 'matches-proposal',
            notes: '',
          };
          await safeError(
            await f.api.request(`${f.path}/observations`, 'POST', true, input),
            422,
            'INVALID_CANDIDATE_OBSERVATION',
          );
          await safeError(
            await f.api.request(`${f.path}/observations`, 'POST', true, {
              ...input,
              disposition: 'needs-attention',
              notes: '   ',
            }),
            422,
            'INVALID_CANDIDATE_OBSERVATION',
          );
          const attention = await f.api.request(`${f.path}/observations`, 'POST', true, {
            ...input,
            disposition: 'needs-attention',
            notes: 'Final text does not match this exact replacement.',
          });
          assert.equal(attention.status, 200);
          assert.equal(
            parseContract('candidate-observation-response', await attention.json()).record
              .disposition,
            'needs-attention',
          );
        },
      );
      await t.test(
        'comparison routes reject foreign targets, malformed requests, unauthenticated reads and extra author fields',
        async () => {
          const f = await completed();
          const initial = await f.api.request(`${f.path}/comparison`);
          const { workspace } = parseContract(
            'candidate-comparison-workspace-response',
            await initial.json(),
          );
          const input = {
            operationId: randomUUID(),
            binding: workspace.comparison.binding,
            disposition: 'needs-attention',
            notes: 'Owned test observation.',
          };
          await safeError(
            await f.api.request(`${f.path}/comparison`, 'GET', false),
            401,
            'UNAUTHENTICATED',
          );
          await safeError(await f.api.request(`${f.path}/comparison?extra=1`), 404, 'NOT_FOUND');
          await safeError(await f.api.request(`${f.path}/comparison`, 'POST'), 405, 'METHOD');
          await safeError(await f.api.request(`${f.path}/observations`), 405, 'METHOD');
          assert.equal(
            (
              await f.api.request(`${f.path}/observations`, 'POST', true, {
                ...input,
                createdBy: randomUUID(),
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await f.api.request(`${f.path}/observations`, 'POST', true, {
                ...input,
                createdByName: 'Forged reviewer',
              })
            ).status,
            400,
          );
          assert.equal(
            (
              await f.api.request(`${f.path}/observations`, 'POST', true, {
                ...input,
                notes: 'x'.repeat(40000),
              })
            ).status,
            413,
          );
          assert.equal(
            (
              await f.api.request(
                `${f.path}/observations`,
                'POST',
                true,
                input,
                'https://untrusted.example',
              )
            ).status,
            403,
          );
          const foreign = await completed();
          await safeError(await f.api.request(`${foreign.path}/comparison`), 404, 'NOT_FOUND');
          await safeError(
            await f.api.request(`${foreign.path}/observations`, 'POST', true, input),
            404,
            'NOT_FOUND',
          );
          const queued = await new CandidateRepository(application!).prepare(
            f.principal.id,
            f.matter.id,
            f.review.id,
            { ...f.input, operationId: randomUUID() },
            profile,
          );
          assert.ok(queued);
          const queuedPath = f.path.replace(f.run.id, queued.id);
          await safeError(await f.api.request(`${queuedPath}/comparison`), 404, 'NOT_FOUND');
          await safeError(
            await f.api.request(`${queuedPath}/observations`, 'POST', true, input),
            404,
            'NOT_FOUND',
          );
          assert.equal((await f.api.request(`${queuedPath}/cancel`, 'POST')).status, 200);
        },
      );
      await t.test(
        'revocation while independent extraction is in flight suppresses both disclosure and saving',
        async () => {
          const f = await completed();
          const initial = await f.api.request(`${f.path}/comparison`);
          const { workspace } = parseContract(
            'candidate-comparison-workspace-response',
            await initial.json(),
          );
          let release!: () => void;
          let started!: () => void;
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          const began = new Promise<void>((resolve) => {
            started = resolve;
          });
          const delayed = await start(application!, f.principal.id, undefined, async (...args) => {
            started();
            await gate;
            return extractCandidateComparisonDocument(...args);
          });
          apis.push(delayed);
          const read = delayed.request(`${f.path}/comparison`);
          await began;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          release();
          await safeError(await read, 404, 'NOT_FOUND');
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.candidate_comparisons WHERE run_id=$1', [
                f.run.id,
              ])
            ).rowCount,
            0,
          );
          // Restore this owned fixture, then revoke again during a save's independent extraction.
          await owner!.query(
            'UPDATE workbench.document_access SET active=true WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          let releaseSave!: () => void;
          let saveStarted!: () => void;
          const saveGate = new Promise<void>((resolve) => {
            releaseSave = resolve;
          });
          const saveBegan = new Promise<void>((resolve) => {
            saveStarted = resolve;
          });
          const delayedSave = await start(
            application!,
            f.principal.id,
            undefined,
            async (...args) => {
              saveStarted();
              await saveGate;
              return extractCandidateComparisonDocument(...args);
            },
          );
          apis.push(delayedSave);
          const save = delayedSave.request(`${f.path}/observations`, 'POST', true, {
            operationId: randomUUID(),
            binding: workspace.comparison.binding,
            disposition: 'matches-proposal',
            notes: '',
          });
          await saveBegan;
          await owner!.query(
            'UPDATE workbench.document_access SET active=false WHERE principal_id=$1 AND document_version_id=$2',
            [f.principal.id, f.sources[1].documentVersionId],
          );
          releaseSave();
          await safeError(await save, 404, 'NOT_FOUND');
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.candidate_observations WHERE run_id=$1', [
                f.run.id,
              ])
            ).rowCount,
            0,
          );
        },
      );
      await t.test(
        'first snapshot freezing between computation and history never mixes projections and observations',
        async () => {
          const f = await completed();
          const store = new CandidateComparisonRepository(application!);
          let release!: () => void;
          let started!: () => void;
          const gate = new Promise<void>((resolve) => {
            release = resolve;
          });
          const began = new Promise<void>((resolve) => {
            started = resolve;
          });
          const delayed = new CandidateComparisons({
            store: {
              source: store.source.bind(store),
              replay: store.replay.bind(store),
              record: store.record.bind(store),
              history: async (...args) => {
                started();
                await gate;
                return store.history(...args);
              },
            },
            extract: extractCandidateComparisonDocument,
            sha256,
          });
          const reading = delayed.workspace(f.principal.id, f.matter.id, f.review.id, f.run.id);
          await began;
          const alternate = new CandidateComparisons({
            store,
            extract: async (...args) => ({
              ...(await extractCandidateComparisonDocument(...args)),
              sourceSha256: 'e'.repeat(64),
            }),
            sha256,
          });
          const other = await alternate.workspace(
            f.principal.id,
            f.matter.id,
            f.review.id,
            f.run.id,
          );
          const saved = await alternate.submit(f.principal.id, f.matter.id, f.review.id, f.run.id, {
            operationId: randomUUID(),
            binding: other.workspace.comparison.binding,
            disposition: 'matches-proposal',
            notes: 'The frozen projection won during the first reader.',
          });
          release();
          const coherent = await reading;
          assert.equal(
            coherent.workspace.comparison.binding.comparisonSha256,
            other.workspace.comparison.binding.comparisonSha256,
          );
          assert.equal(coherent.workspace.observations[0]?.id, saved.record.id);
          assert.equal(
            coherent.workspace.observations[0]?.binding.comparisonSha256,
            coherent.workspace.comparison.binding.comparisonSha256,
          );
        },
      );
      await t.test(
        'concurrent different projections preserve the first snapshot and reject the other exact intent',
        async () => {
          const f = await completed();
          const alternate = await start(
            application!,
            f.principal.id,
            undefined,
            async (...args) => ({
              ...(await extractCandidateComparisonDocument(...args)),
              sourceSha256: 'e'.repeat(64),
            }),
          );
          apis.push(alternate);
          const first = await f.api.request(`${f.path}/comparison`);
          const second = await alternate.request(`${f.path}/comparison`);
          const a = parseContract('candidate-comparison-workspace-response', await first.json())
            .workspace.comparison;
          const b = parseContract('candidate-comparison-workspace-response', await second.json())
            .workspace.comparison;
          assert.notEqual(a.binding.comparisonSha256, b.binding.comparisonSha256);
          const submissions = await Promise.all([
            f.api.request(`${f.path}/observations`, 'POST', true, {
              operationId: randomUUID(),
              binding: a.binding,
              disposition: 'matches-proposal',
              notes: 'First exact projection.',
            }),
            alternate.request(`${f.path}/observations`, 'POST', true, {
              operationId: randomUUID(),
              binding: b.binding,
              disposition: 'matches-proposal',
              notes: 'Other exact projection.',
            }),
          ]);
          assert.deepEqual(submissions.map((response) => response.status).sort(), [200, 409]);
          for (const response of submissions)
            if (response.status === 409)
              await safeError(response, 409, 'CANDIDATE_COMPARISON_CHANGED');
          const retained = await alternate.request(`${f.path}/comparison`);
          const frozen = parseContract(
            'candidate-comparison-workspace-response',
            await retained.json(),
          ).workspace;
          assert.equal(frozen.observations.length, 1);
          assert.equal(
            frozen.comparison.binding.comparisonSha256,
            frozen.observations[0]!.binding.comparisonSha256,
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.candidate_comparisons WHERE run_id=$1', [
                f.run.id,
              ])
            ).rowCount,
            1,
          );
        },
      );
      await t.test(
        'malformed final bytes or an unavailable first extractor never produce a comparison or observation',
        async () => {
          const malformed = await completed(Buffer.from('Owned malformed DOCX bytes'));
          await safeError(
            await malformed.api.request(`${malformed.path}/comparison`),
            503,
            'CANDIDATE_COMPARISON_UNAVAILABLE',
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.candidate_comparisons WHERE run_id=$1', [
                malformed.run.id,
              ])
            ).rowCount,
            0,
          );
          const f = await completed();
          const initial = await f.api.request(`${f.path}/comparison`);
          const { workspace } = parseContract(
            'candidate-comparison-workspace-response',
            await initial.json(),
          );
          const unavailable = await start(application!, f.principal.id, undefined, () =>
            Promise.reject(new Error('Owned unavailable parser diagnostic')),
          );
          apis.push(unavailable);
          await safeError(
            await unavailable.request(`${f.path}/comparison`),
            503,
            'CANDIDATE_COMPARISON_UNAVAILABLE',
          );
          await safeError(
            await unavailable.request(`${f.path}/observations`, 'POST', true, {
              operationId: randomUUID(),
              binding: workspace.comparison.binding,
              disposition: 'matches-proposal',
              notes: '',
            }),
            503,
            'CANDIDATE_COMPARISON_UNAVAILABLE',
          );
          assert.equal(
            (
              await owner!.query('SELECT 1 FROM workbench.candidate_comparisons WHERE run_id=$1', [
                f.run.id,
              ])
            ).rowCount,
            0,
          );
        },
      );
      await t.test(
        'an outbox failure rolls back both the first comparison snapshot and its observation',
        async () => {
          const f = await completed();
          const response = await f.api.request(`${f.path}/comparison`);
          const { workspace } = parseContract(
            'candidate-comparison-workspace-response',
            await response.json(),
          );
          await owner!.query(
            `CREATE FUNCTION workbench.reject_owned_observation_event() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.event_type='candidate.observation-recorded' THEN RAISE EXCEPTION 'Owned rollback test'; END IF; RETURN NEW; END; $$; CREATE TRIGGER reject_owned_observation_event BEFORE INSERT ON workbench.outbox FOR EACH ROW EXECUTE FUNCTION workbench.reject_owned_observation_event()`,
          );
          try {
            const failed = await f.api.request(`${f.path}/observations`, 'POST', true, {
              operationId: randomUUID(),
              binding: workspace.comparison.binding,
              disposition: 'matches-proposal',
              notes: '',
            });
            assert.equal(failed.status, 500);
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.candidate_comparisons WHERE run_id=$1',
                  [f.run.id],
                )
              ).rowCount,
              0,
            );
            assert.equal(
              (
                await owner!.query(
                  'SELECT 1 FROM workbench.candidate_observations WHERE run_id=$1',
                  [f.run.id],
                )
              ).rowCount,
              0,
            );
          } finally {
            await owner!.query(
              'DROP TRIGGER reject_owned_observation_event ON workbench.outbox; DROP FUNCTION workbench.reject_owned_observation_event()',
            );
          }
        },
      );
    } finally {
      await Promise.all(apis.map((api) => api.close()));
      await cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] });
    }
  },
);
