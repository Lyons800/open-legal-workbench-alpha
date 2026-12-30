import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { assertContract, type ReviewCase } from '@open-legal-workbench/contracts';
import type {
  CandidateStore,
  CandidateWorkerStore,
  CandidateProfile,
  PrepareCandidateInput,
  CandidateManifest,
  CandidateStatus,
  CandidateInspection,
  CandidateLease,
  CandidateOutput,
  CandidateWork,
  CandidateFailureCode,
} from '../../application/candidateports.js';
import { CandidateConflict } from '../../application/candidateports.js';
import {
  candidateCanonical,
  CANDIDATE_MAX_ATTEMPTS,
} from '../../modules/document-candidates/index.js';
import {
  createRun,
  claimRun,
  assertLease,
  heartbeatRun,
  cancelRun,
  completeRun,
  failRun,
  exhaustRun,
  type Run,
} from '../../modules/execution/domain.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import { databaseNow, persistRunTransition } from './execution-repository.js';
import { authorizedCase } from './review-repository.js';
import { proposalWorkspace } from './edit-proposal-records.js';
import { proposalBindingSource } from './proposal-binding-source.js';
import { transaction } from './repository.js';
import {
  type Row,
  type ProducedRow,
  columns,
  joined,
  lookup,
  intact,
  produced,
  publicInspection,
  validateOutput,
} from './candidate-records.js';
import type { ProposalBindingSnapshot } from '../../application/proposal-bindingports.js';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (value: unknown) => hash(new TextEncoder().encode(candidateCanonical(value)));
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const validIds = (...ids: string[]) => ids.every((id) => uuid.test(id));
const validRequestIds = (
  actor: string,
  matter: string,
  review: string,
  input: PrepareCandidateInput,
) =>
  validIds(
    actor,
    matter,
    review,
    input.proposalId,
    input.operationId,
    input.documentVersionId,
    input.extractionVersionId,
  );
const profileIdentity = (profile: CandidateProfile): CandidateManifest['profile'] => ({
  id: profile.id,
  configurationSha256: profile.configurationSha256,
  candidateManifestSha256: profile.candidateManifestSha256,
  readonlyManifestSha256: profile.readonlyManifestSha256,
  validatorSourceSha256: profile.validatorSourceSha256,
});
function status(row: Row): CandidateStatus {
  if (!intact(row)) throw new CandidateConflict();
  return {
    id: row.id,
    matterId: row.matter_id,
    reviewId: row.review_id,
    proposalId: row.proposal_id,
    proposalContentVersion: row.manifest.request.proposalContentVersion,
    status: row.run.status,
    phase:
      row.run.status === 'completed'
        ? 'committed'
        : row.run.status === 'cancelled'
          ? 'cancelled'
          : row.run.status === 'failed'
            ? 'failed'
            : row.produced_id
              ? 'produced'
              : row.run.status === 'running'
                ? 'preparing'
                : 'queued',
    attempt: row.run.attempt,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(row.candidate_id ? { candidateId: row.candidate_id } : {}),
    ...(row.error_code ? { errorCode: row.error_code } : {}),
  };
}
function profileMatches(row: Row, profile: CandidateProfile): boolean {
  return candidateCanonical(row.manifest.profile) === candidateCanonical(profileIdentity(profile));
}
function leaseValid(row: Row, lease: CandidateLease, now: number): boolean {
  try {
    if (row.id !== lease.runId) return false;
    assertLease(row.run, lease.workerId, lease.fence, now);
    return true;
  } catch {
    return false;
  }
}
async function event(client: PoolClient, row: Row, kind: string) {
  await client.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      `candidate.${kind}`,
      row.id,
      JSON.stringify({ runId: row.id, matterId: row.matter_id, reviewId: row.review_id }),
    ],
  );
}
async function persist(
  client: PoolClient,
  row: Row,
  run: Run,
  error: CandidateFailureCode | null,
  kind: string,
): Promise<Row> {
  await persistRunTransition(client, row.run, run);
  const result = await client.query<{ updated_at: Date }>(
    'UPDATE workbench.candidate_preparations SET error_code=$2,updated_at=clock_timestamp() WHERE id=$1 RETURNING updated_at',
    [row.id, error],
  );
  await event(client, row, kind);
  return { ...row, run, error_code: error, updated_at: result.rows[0]!.updated_at };
}
function requestMatches(snapshot: ProposalBindingSnapshot, input: PrepareCandidateInput): boolean {
  const { workspace, proposal, version, documentVersion: d, extractionVersion: e } = snapshot;
  resolveEvidence({ documentVersion: d, extractionVersion: e, span: proposal.target }, hash);
  return (
    workspace.review.revision === input.expectedReviewRevision &&
    workspace.review.inputSetSha256 === input.inputSetSha256 &&
    proposal.id === input.proposalId &&
    version.contentVersion === input.proposalContentVersion &&
    d.id === input.documentVersionId &&
    d.contentSha256 === input.documentContentSha256 &&
    hash(snapshot.originalBytes) === d.contentSha256 &&
    e.id === input.extractionVersionId &&
    e.textSha256 === input.extractionTextSha256 &&
    version.replacementSha256 === input.replacementSha256 &&
    hash(new TextEncoder().encode(version.replacementText)) === input.replacementSha256
  );
}
async function snapshotFor(
  client: PoolClient,
  review: ReviewCase,
  row: Row,
): Promise<ProposalBindingSnapshot | null> {
  if (!intact(row)) throw new CandidateConflict();
  try {
    const snapshot = await proposalBindingSource(
      client,
      await proposalWorkspace(client, review),
      row.proposal_id,
      row.manifest.request.proposalContentVersion,
    );
    if (
      !snapshot ||
      !requestMatches(snapshot, row.manifest.request) ||
      snapshot.version.id !== row.manifest.proposalVersionId ||
      snapshot.proposal.target.id !== row.manifest.spanId ||
      snapshot.proposal.target.startByte !== row.manifest.startByte ||
      snapshot.proposal.target.endByte !== row.manifest.endByte ||
      hash(new TextEncoder().encode(snapshot.proposal.target.quote)) !==
        row.manifest.selectedTextSha256
    )
      return null;
    return snapshot;
  } catch {
    return null;
  }
}
/** Call only after locking all current source authority and the exact review. */
async function replayRequest(
  client: PoolClient,
  actor: string,
  matter: string,
  review: string,
  input: PrepareCandidateInput,
): Promise<CandidateStatus | null> {
  const old = await client.query<{ id: string }>(
    'SELECT id FROM workbench.candidate_preparations WHERE review_id=$1 AND principal_id=$2 AND operation_id=$3',
    [review, actor, input.operationId],
  );
  if (!old.rows[0]) return null;
  const row = await lookup(client, old.rows[0].id);
  if (
    !row ||
    row.principal_id !== actor ||
    row.matter_id !== matter ||
    row.review_id !== review ||
    row.operation_id !== input.operationId ||
    row.request_sha256 !== digest(input) ||
    candidateCanonical(row.manifest.request) !== candidateCanonical(input)
  )
    throw new CandidateConflict();
  return status(row);
}

/** Every action/disclosure locks current source authority before the case and execution row. */
export class CandidateRepository implements CandidateStore, CandidateWorkerStore {
  constructor(private readonly pool: Pool) {}
  async replay(actor: string, matter: string, reviewId: string, input: PrepareCandidateInput) {
    if (!validRequestIds(actor, matter, reviewId, input)) return null;
    assertContract('prepare-candidate-input', input);
    const copy = JSON.parse(candidateCanonical(input)) as PrepareCandidateInput;
    return transaction(this.pool, async (client) => {
      if (!(await authorizedCase(client, actor, matter, reviewId, true))) return null;
      return { run: await replayRequest(client, actor, matter, reviewId, copy) };
    });
  }
  async prepare(
    actor: string,
    matter: string,
    reviewId: string,
    input: PrepareCandidateInput,
    profile: CandidateProfile,
  ) {
    if (!validRequestIds(actor, matter, reviewId, input)) return null;
    assertContract('prepare-candidate-input', input);
    const copy = JSON.parse(candidateCanonical(input)) as PrepareCandidateInput;
    const requestSha = digest(copy);
    const pinnedProfile = profileIdentity(profile);
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(client, actor, matter, reviewId, true);
      if (!review) return null;
      const old = await replayRequest(client, actor, matter, reviewId, copy);
      if (old) return old;
      const snapshot = await proposalBindingSource(
        client,
        await proposalWorkspace(client, review),
        copy.proposalId,
        copy.proposalContentVersion,
      );
      if (!snapshot || !requestMatches(snapshot, copy))
        throw new CandidateConflict('INPUT_CHANGED');
      const count = await client.query<{ total: string }>(
        'SELECT count(*)::text AS total FROM workbench.candidate_preparations WHERE review_id=$1',
        [reviewId],
      );
      if (Number(count.rows[0]?.total) >= 100) throw new CandidateConflict('CANDIDATE_LIMIT');
      const manifest: CandidateManifest = {
        schemaVersion: 1,
        request: copy,
        principalId: actor,
        matterId: matter,
        reviewId,
        profile: pinnedProfile,
        proposalVersionId: snapshot.version.id,
        spanId: snapshot.proposal.target.id,
        startByte: snapshot.proposal.target.startByte,
        endByte: snapshot.proposal.target.endByte,
        selectedTextSha256: hash(new TextEncoder().encode(snapshot.proposal.target.quote)),
      };
      const id = randomUUID(),
        manifestSha = digest(manifest);
      const run = createRun({
        id,
        firmId: (
          await client.query<{ firm_id: string }>(
            'SELECT firm_id FROM workbench.review_cases WHERE id=$1',
            [reviewId],
          )
        ).rows[0]!.firm_id,
        matterId: matter,
        subjectId: actor,
        inputSha256: manifestSha,
      });
      await client.query(
        'INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,$5,$6::jsonb)',
        [id, run.firmId, matter, actor, 0, JSON.stringify(run)],
      );
      await client.query(
        'INSERT INTO workbench.candidate_preparations(id,firm_id,matter_id,review_id,proposal_id,principal_id,operation_id,request_sha256,manifest_sha256,manifest) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)',
        [
          id,
          run.firmId,
          matter,
          reviewId,
          copy.proposalId,
          actor,
          copy.operationId,
          requestSha,
          manifestSha,
          JSON.stringify(manifest),
        ],
      );
      const row = (await lookup(client, id))!;
      await event(client, row, 'queued');
      return status(row);
    });
  }
  async list(actor: string, matter: string, review: string) {
    if (!validIds(actor, matter, review)) return null;
    return transaction(this.pool, async (client) => {
      if (!(await authorizedCase(client, actor, matter, review, false))) return null;
      const rows = await client.query<Row>(
        `SELECT ${columns} ${joined} WHERE p.review_id=$1 ORDER BY p.created_at,p.id LIMIT 100`,
        [review],
      );
      return rows.rows.map(status);
    });
  }
  async get(actor: string, matter: string, review: string, id: string) {
    if (!validIds(actor, matter, review, id)) return null;
    return transaction(this.pool, async (client) => {
      if (!(await authorizedCase(client, actor, matter, review, false))) return null;
      const row = await lookup(client, id);
      return row?.review_id === review && row.matter_id === matter ? status(row) : null;
    });
  }
  async cancel(actor: string, matter: string, review: string, id: string) {
    if (!validIds(actor, matter, review, id)) return null;
    return transaction(this.pool, async (client) => {
      if (!(await authorizedCase(client, actor, matter, review, true))) return null;
      const row = await lookup(client, id, true);
      if (!row || row.review_id !== review || row.matter_id !== matter) return null;
      if (row.run.status === 'cancelled') return status(row);
      if (row.run.status === 'completed' || row.run.status === 'failed')
        throw new CandidateConflict();
      return status(await persist(client, row, cancelRun(row.run), null, 'cancelled'));
    });
  }
  async inspect(actor: string, matter: string, review: string, id: string) {
    if (!validIds(actor, matter, review, id)) return null;
    return transaction(this.pool, async (client) => {
      if (!(await authorizedCase(client, actor, matter, review, false))) return null;
      const found = await client.query<{ run_id: string }>(
        'SELECT run_id FROM workbench.candidate_artifacts WHERE run_id=$1',
        [id],
      );
      if (!found.rows[0]) return null;
      const row = await lookup(client, found.rows[0].run_id);
      if (
        !row ||
        row.review_id !== review ||
        row.matter_id !== matter ||
        row.run.status !== 'completed'
      )
        return null;
      const saved = await produced(client, row);
      return saved ? publicInspection(saved.metadata) : null;
    });
  }
  async claim(
    workerId: string,
    leaseMs: number,
    profile: CandidateProfile,
  ): Promise<CandidateLease | null> {
    profile = { ...profile };
    return transaction(this.pool, async (client) => {
      const ids = await client.query<{ id: string }>(
        `SELECT p.id ${joined} WHERE p.manifest->'profile'=$1::jsonb AND r.snapshot->>'status' IN ('queued','running') AND (r.snapshot->'lease' IS NULL OR (r.snapshot->'lease'->>'expiresAtMs')::bigint <= floor(extract(epoch FROM clock_timestamp())*1000)) ORDER BY p.created_at,p.id LIMIT 100`,
        [JSON.stringify(profileIdentity(profile))],
      );
      for (const item of ids.rows) {
        const discovered = await lookup(client, item.id);
        if (!discovered || !profileMatches(discovered, profile)) continue;
        const review = await authorizedCase(
          client,
          discovered.principal_id,
          discovered.matter_id,
          discovered.review_id,
          true,
        );
        const row = await lookup(client, item.id, true);
        if (
          !row ||
          !profileMatches(row, profile) ||
          !['queued', 'running'].includes(row.run.status)
        )
          continue;
        const now = await databaseNow(client);
        if (row.run.lease && row.run.lease.expiresAtMs > now) continue;
        if (!review || !(await snapshotFor(client, review, row))) {
          const cancelled = cancelRun(row.run);
          await persist(
            client,
            row,
            { ...cancelled, status: 'failed' },
            review ? 'INPUT_CHANGED' : 'ACCESS_REVOKED',
            'failed',
          );
          continue;
        }
        if (row.run.attempt >= CANDIDATE_MAX_ATTEMPTS) {
          await persist(
            client,
            row,
            exhaustRun(row.run, now, CANDIDATE_MAX_ATTEMPTS),
            'ATTEMPTS_EXHAUSTED',
            'failed',
          );
          continue;
        }
        const next = claimRun(row.run, workerId, now, leaseMs, CANDIDATE_MAX_ATTEMPTS);
        await persist(client, row, next, null, 'claimed');
        return { runId: row.id, workerId, fence: next.fence };
      }
      return null;
    });
  }
  private async active<T>(
    lease: CandidateLease,
    profile: CandidateProfile,
    action: (
      client: PoolClient,
      row: Row,
      snapshot: ProposalBindingSnapshot,
      now: number,
    ) => Promise<T>,
    missing: T,
  ): Promise<T> {
    lease = { ...lease };
    profile = { ...profile };
    return transaction(this.pool, async (client) => {
      const first = await lookup(client, lease.runId);
      if (!first) return missing;
      const review = await authorizedCase(
        client,
        first.principal_id,
        first.matter_id,
        first.review_id,
        true,
      );
      const row = await lookup(client, lease.runId, true);
      if (!row || !profileMatches(row, profile)) return missing;
      const now = await databaseNow(client);
      if (!leaseValid(row, lease, now)) return missing;
      if (!review) {
        await persist(
          client,
          row,
          failRun(row.run, lease.workerId, lease.fence, now, false),
          'ACCESS_REVOKED',
          'failed',
        );
        return missing;
      }
      const snapshot = await snapshotFor(client, review, row);
      if (!snapshot) {
        await persist(
          client,
          row,
          failRun(row.run, lease.workerId, lease.fence, now, false),
          'INPUT_CHANGED',
          'failed',
        );
        return missing;
      }
      const actionNow = await databaseNow(client);
      if (!leaseValid(row, lease, actionNow)) return missing;
      return action(client, row, snapshot, actionNow);
    });
  }
  async load(lease: CandidateLease, profile: CandidateProfile): Promise<CandidateWork | null> {
    lease = { ...lease };
    return this.active(
      lease,
      profile,
      async (client, row, snapshot) => {
        const saved = await produced(client, row);
        if (!leaseValid(row, lease, await databaseNow(client))) return null;
        return {
          manifest: row.manifest,
          manifestSha256: row.manifest_sha256,
          snapshot,
          ...(saved
            ? {
                produced: {
                  rawBytes: new Uint8Array(saved.raw_bytes),
                  finalBytes: new Uint8Array(saved.final_bytes),
                  receipt: saved.metadata.receipt,
                },
              }
            : {}),
        };
      },
      null,
    );
  }
  async heartbeat(lease: CandidateLease, leaseMs: number, profile: CandidateProfile) {
    lease = { ...lease };
    return this.active(
      lease,
      profile,
      async (client, row, _snapshot, now) => {
        await persist(
          client,
          row,
          heartbeatRun(row.run, lease.workerId, lease.fence, now, leaseMs),
          null,
          'heartbeat',
        );
        return true;
      },
      false,
    );
  }
  async recordProduced(lease: CandidateLease, profile: CandidateProfile, output: CandidateOutput) {
    lease = { ...lease };
    // Snapshot caller-owned values before waiting on any database lock.
    const copied: CandidateOutput = {
      rawBytes: new Uint8Array(output.rawBytes),
      finalBytes: new Uint8Array(output.finalBytes),
      receipt: JSON.parse(candidateCanonical(output.receipt)) as Record<string, unknown>,
    };
    return this.active(
      lease,
      profile,
      async (client, row, _snapshot, now) => {
        const checked = validateOutput(row, copied),
          old = await produced(client, row);
        now = await databaseNow(client);
        if (!leaseValid(row, lease, now)) return false;
        if (old) {
          if (
            old.metadata.rawSha256 !== hash(checked.rawBytes) ||
            old.metadata.finalSha256 !== hash(checked.finalBytes) ||
            old.metadata.receiptSha256 !== digest(checked.receipt)
          )
            throw new CandidateConflict();
          return true;
        }
        const metadata: ProducedRow['metadata'] = {
          candidateId: randomUUID(),
          runId: row.id,
          approval: 'unapproved',
          manifestSha256: row.manifest_sha256,
          originalSha256: row.manifest.request.documentContentSha256,
          rawSha256: hash(checked.rawBytes),
          rawByteLength: checked.rawBytes.length,
          finalSha256: hash(checked.finalBytes),
          finalByteLength: checked.finalBytes.length,
          receiptSha256: digest(checked.receipt),
          receipt: checked.receipt,
          createdAt: new Date(now).toISOString(),
        };
        await client.query(
          'INSERT INTO workbench.candidate_produced(run_id,candidate_id,raw_bytes,final_bytes,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
          [
            row.id,
            metadata.candidateId,
            Buffer.from(checked.rawBytes),
            Buffer.from(checked.finalBytes),
            JSON.stringify(metadata),
          ],
        );
        await event(client, row, 'produced');
        return true;
      },
      false,
    );
  }
  async publish(
    lease: CandidateLease,
    profile: CandidateProfile,
  ): Promise<CandidateInspection | null> {
    lease = { ...lease };
    return this.active(
      lease,
      profile,
      async (client, row, _snapshot, now) => {
        const saved = await produced(client, row);
        if (!saved) return null;
        now = await databaseNow(client);
        if (!leaseValid(row, lease, now)) return null;
        validateOutput(row, {
          rawBytes: saved.raw_bytes,
          finalBytes: saved.final_bytes,
          receipt: saved.metadata.receipt,
        });
        const next = completeRun(row.run, lease.workerId, lease.fence, now, {
          idempotencyKey: row.operation_id,
          argumentsSha256: row.manifest_sha256,
          artifactVersionId: saved.metadata.candidateId,
        });
        await client.query(
          'INSERT INTO workbench.candidate_artifacts(id,run_id,metadata) VALUES($1,$2,$3::jsonb)',
          [saved.metadata.candidateId, row.id, JSON.stringify(saved.metadata)],
        );
        await persist(client, row, next, null, 'committed');
        return publicInspection(saved.metadata);
      },
      null,
    );
  }
  async fail(
    lease: CandidateLease,
    profile: CandidateProfile,
    code: CandidateFailureCode,
    retryable: boolean,
  ) {
    lease = { ...lease };
    return this.active(
      lease,
      profile,
      async (client, row, _snapshot, now) => {
        await persist(
          client,
          row,
          failRun(row.run, lease.workerId, lease.fence, now, retryable, CANDIDATE_MAX_ATTEMPTS),
          code,
          'failed',
        );
        return true;
      },
      false,
    );
  }
}
