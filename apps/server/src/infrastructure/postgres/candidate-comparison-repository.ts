import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CandidateComparison,
  type CandidateObservation,
  type CreateCandidateObservationInput,
} from '@open-legal-workbench/contracts';
import type { CandidateComparisonStore } from '../../application/candidate-comparisonports.js';
import {
  CandidateComparisonError,
  buildCandidateComparison,
  createCandidateObservation,
  candidateObservationSubmissionSha256,
  validateCandidateComparison,
} from '../../modules/candidate-comparisons/index.js';
import { candidateCanonical } from '../../modules/document-candidates/index.js';
import { candidateComparisonSource } from './candidate-comparison-source.js';
import { databaseNow } from './execution-repository.js';
import { transaction } from './repository.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const valid = (...ids: string[]) =>
  ids.every((id) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id));
const changed = () => new CandidateComparisonError('CANDIDATE_COMPARISON_CHANGED');
interface RecordRow {
  id: string;
  run_id: string;
  candidate_id: string;
  matter_id: string;
  review_id: string;
  comparison_sha256: string;
  created_by: string;
  created_at: Date;
  operation_id: string;
  submission_sha256: string;
  metadata: unknown;
  comparison: unknown;
}
const records =
  'SELECT o.*,c.metadata AS comparison FROM workbench.candidate_observations o JOIN workbench.candidate_comparisons c ON c.comparison_sha256=o.comparison_sha256';
function readRecord(row: RecordRow): CandidateObservation {
  assertContract('candidate-observation', row.metadata);
  assertContract('candidate-comparison', row.comparison);
  const record = row.metadata;
  const comparison = validateCandidateComparison(row.comparison, sha256);
  if (
    record.id !== row.id ||
    record.binding.runId !== row.run_id ||
    record.binding.candidateId !== row.candidate_id ||
    record.binding.matterId !== row.matter_id ||
    record.binding.reviewId !== row.review_id ||
    record.binding.comparisonSha256 !== row.comparison_sha256 ||
    record.createdBy !== row.created_by ||
    record.createdAt !== row.created_at.toISOString() ||
    record.operationId !== row.operation_id ||
    record.submissionSha256 !== row.submission_sha256
  )
    throw changed();
  const rebuilt = createCandidateObservation(
    comparison,
    {
      operationId: record.operationId,
      binding: record.binding,
      disposition: record.disposition,
      notes: record.notes,
    },
    {
      id: record.id,
      principalId: record.createdBy,
      createdByName: record.createdByName,
      createdAt: record.createdAt,
    },
    sha256,
  );
  if (candidateCanonical(rebuilt) !== candidateCanonical(record)) throw changed();
  return record;
}
function reboundComparison(
  source: Parameters<typeof buildCandidateComparison>[0],
  comparison: CandidateComparison,
): CandidateComparison {
  validateCandidateComparison(comparison, sha256);
  const rebound = buildCandidateComparison(
    source,
    {
      normalizedText: comparison.observedText,
      warnings: comparison.observedWarnings,
      extractorId: comparison.extractor.id,
      extractorVersion: comparison.extractor.version,
      configurationSha256: comparison.extractor.configurationSha256,
      sourceSha256: comparison.extractor.sourceSha256,
    },
    sha256,
  );
  if (candidateCanonical(rebound) !== candidateCanonical(comparison)) throw changed();
  return rebound;
}
async function previous(
  client: PoolClient,
  actor: string,
  review: string,
  input: CreateCandidateObservationInput,
): Promise<CandidateObservation | null> {
  const result = await client.query<RecordRow>(
    `${records} WHERE o.review_id=$1 AND o.created_by=$2 AND o.operation_id=$3`,
    [review, actor, input.operationId],
  );
  if (!result.rows[0]) return null;
  const record = readRecord(result.rows[0]);
  if (record.submissionSha256 !== candidateObservationSubmissionSha256(input, sha256))
    throw changed();
  return record;
}
async function lockHistory(client: PoolClient, run: string) {
  await client.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('candidate-observations:' || $1::text,0))",
    [run],
  );
}
export class CandidateComparisonRepository implements CandidateComparisonStore {
  constructor(private readonly pool: Pool) {}
  async source(actor: string, matter: string, review: string, run: string) {
    if (!valid(actor, matter, review, run)) return null;
    return transaction(this.pool, async (client) => {
      const source = await candidateComparisonSource(client, actor, matter, review, run);
      if (!source) return null;
      const saved = await client.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.candidate_comparisons WHERE run_id=$1',
        [run],
      );
      if (!saved.rows[0]) return source;
      assertContract('candidate-comparison', saved.rows[0].metadata);
      return { ...source, savedComparison: reboundComparison(source, saved.rows[0].metadata) };
    });
  }
  async history(actor: string, matter: string, review: string, run: string, fingerprint: string) {
    if (!valid(actor, matter, review, run)) return null;
    return transaction(this.pool, async (client) => {
      const source = await candidateComparisonSource(client, actor, matter, review, run);
      if (!source) return null;
      if (source.sourceFingerprint !== fingerprint) throw changed();
      // The first snapshot and its observation must be disclosed as one coherent authorized view.
      await lockHistory(client, run);
      const saved = await client.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.candidate_comparisons WHERE run_id=$1',
        [run],
      );
      let savedComparison: CandidateComparison | undefined;
      if (saved.rows[0]) {
        assertContract('candidate-comparison', saved.rows[0].metadata);
        savedComparison = reboundComparison(source, saved.rows[0].metadata);
      }
      const result = await client.query<RecordRow>(
        `${records} WHERE o.run_id=$1 AND o.review_id=$2 AND o.matter_id=$3 ORDER BY o.created_at,o.id LIMIT 101`,
        [run, review, matter],
      );
      if (result.rows.length > 100) throw changed();
      return {
        observations: result.rows.map(readRecord),
        ...(savedComparison ? { savedComparison } : {}),
      };
    });
  }
  async replay(
    actor: string,
    matter: string,
    review: string,
    run: string,
    input: CreateCandidateObservationInput,
  ) {
    if (!valid(actor, matter, review, run, input.operationId)) return null;
    return transaction(this.pool, async (client) => {
      const source = await candidateComparisonSource(client, actor, matter, review, run);
      if (!source) return null;
      const record = await previous(client, actor, review, input);
      if (record && record.binding.runId !== run) throw changed();
      return { record };
    });
  }
  async record(
    actor: string,
    matter: string,
    review: string,
    run: string,
    fingerprint: string,
    comparison: CandidateComparison,
    input: CreateCandidateObservationInput,
  ) {
    if (!valid(actor, matter, review, run, input.operationId)) return null;
    return transaction(this.pool, async (client) => {
      const source = await candidateComparisonSource(client, actor, matter, review, run);
      if (!source) return null;
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('candidate-observation-operation:' || $1::text || ':' || $2::text || ':' || $3::text,0))",
        [review, actor, input.operationId],
      );
      await lockHistory(client, run);
      const old = await previous(client, actor, review, input);
      if (old) {
        if (old.binding.runId !== run) throw changed();
        return old;
      }
      if (source.sourceFingerprint !== fingerprint) throw changed();
      reboundComparison(source, comparison);
      if (
        comparison.binding.runId !== run ||
        comparison.binding.matterId !== matter ||
        comparison.binding.reviewId !== review ||
        comparison.binding.candidateId !== source.inspection.candidateId ||
        comparison.binding.finalSha256 !== source.inspection.finalSha256 ||
        comparison.binding.proposalVersionId !== source.version.id
      )
        throw changed();
      const count = await client.query<{ total: number }>(
        'SELECT count(*)::int AS total FROM workbench.candidate_observations WHERE run_id=$1',
        [run],
      );
      if ((count.rows[0]?.total ?? 0) >= 100) throw changed();
      const author = (
        await client.query<{ display_name: string }>(
          'SELECT display_name FROM workbench.principals WHERE id=$1',
          [actor],
        )
      ).rows[0];
      if (!author) return null;
      const record = createCandidateObservation(
        comparison,
        input,
        {
          id: randomUUID(),
          principalId: actor,
          createdByName: author.display_name,
          createdAt: new Date(await databaseNow(client)).toISOString(),
        },
        sha256,
      );
      const firm = (
        await client.query<{ firm_id: string }>(
          'SELECT firm_id FROM workbench.review_cases WHERE id=$1',
          [review],
        )
      ).rows[0]!.firm_id;
      await client.query(
        `INSERT INTO workbench.candidate_comparisons(comparison_sha256,run_id,candidate_id,matter_id,firm_id,review_id,proposal_version_id,final_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) ON CONFLICT(run_id) DO NOTHING`,
        [
          comparison.binding.comparisonSha256,
          run,
          record.binding.candidateId,
          matter,
          firm,
          review,
          record.binding.proposalVersionId,
          record.binding.finalSha256,
          JSON.stringify(comparison),
        ],
      );
      const saved = await client.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.candidate_comparisons WHERE run_id=$1',
        [run],
      );
      if (candidateCanonical(saved.rows[0]?.metadata) !== candidateCanonical(comparison))
        throw changed();
      await client.query(
        `INSERT INTO workbench.candidate_observations(id,run_id,candidate_id,matter_id,firm_id,review_id,comparison_sha256,created_by,created_at,operation_id,submission_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)`,
        [
          record.id,
          run,
          record.binding.candidateId,
          matter,
          firm,
          review,
          record.binding.comparisonSha256,
          actor,
          record.createdAt,
          record.operationId,
          record.submissionSha256,
          JSON.stringify(record),
        ],
      );
      await client.query(
        "INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,'candidate.observation-recorded',$2,$3::jsonb)",
        [
          randomUUID(),
          run,
          JSON.stringify({
            matterId: matter,
            reviewId: review,
            runId: run,
            candidateId: record.binding.candidateId,
            comparisonSha256: record.binding.comparisonSha256,
            finalSha256: record.binding.finalSha256,
            recordId: record.id,
            createdBy: actor,
            operationId: record.operationId,
          }),
        ],
      );
      return record;
    });
  }
}
