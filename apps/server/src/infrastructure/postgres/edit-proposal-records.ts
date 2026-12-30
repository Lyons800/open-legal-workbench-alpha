import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  assertSourceSpan,
  type ReviewCase,
  type EditProposalWorkspace,
  type EditProposalMutation,
  type EditProposalReceipt,
  type CreateEditProposalInput,
  type ReviseEditProposalInput,
  type RecordEditProposalDecisionInput,
} from '@open-legal-workbench/contracts';
import {
  createEditProposal,
  reviseEditProposal,
  decideEditProposal,
  EditProposalError,
  ReviewError,
} from '../../modules/reviews/index.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import { databaseNow } from './execution-repository.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
type Command =
  | { kind: 'create'; input: CreateEditProposalInput }
  | { kind: 'revise'; proposalId: string; input: ReviseEditProposalInput }
  | { kind: 'decide'; proposalId: string; input: RecordEditProposalDecisionInput };

/** Caller has freshly authorized all review inputs and locked this case in the same transaction. */
export async function proposalWorkspace(
  client: PoolClient,
  review: ReviewCase,
): Promise<EditProposalWorkspace> {
  const headers = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.edit_proposals WHERE review_id=$1 ORDER BY review_revision',
    [review.id],
  );
  const contents = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.edit_proposal_versions WHERE review_id=$1 ORDER BY review_revision',
    [review.id],
  );
  const history = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.edit_proposal_decisions WHERE review_id=$1 ORDER BY review_revision',
    [review.id],
  );
  const proposals = headers.rows.map((row) => {
    assertContract('edit-proposal', row.metadata);
    return row.metadata;
  });
  const versions = contents.rows.map((row) => {
    assertContract('edit-proposal-version', row.metadata);
    return row.metadata;
  });
  const decisions = history.rows.map((row) => {
    assertContract('edit-proposal-decision', row.metadata);
    return row.metadata;
  });
  const result = { review, proposals, versions, decisions };
  assertContract('edit-proposal-workspace', result);
  return result;
}
function canonical(command: Command): string {
  // Explicit field order; absent optional note differs from a supplied note, never normalize text.
  const { input } = command;
  return JSON.stringify({
    schemaVersion: 1,
    kind: command.kind,
    proposalId: command.kind === 'create' ? null : command.proposalId,
    operationId: input.operationId,
    expectedRevision: input.expectedRevision,
    ...(command.kind === 'create'
      ? { findingId: command.input.findingId, spanId: command.input.spanId }
      : {}),
    ...(command.kind === 'revise'
      ? { expectedContentVersion: command.input.expectedContentVersion }
      : {}),
    ...(command.kind === 'decide'
      ? {
          proposalContentVersion: command.input.proposalContentVersion,
          disposition: command.input.disposition,
          note: command.input.note ?? null,
        }
      : { replacementText: command.input.replacementText, rationale: command.input.rationale }),
  });
}
function assertBudget(workspace: EditProposalWorkspace, additions: readonly unknown[]): void {
  const records = [
    ...workspace.proposals,
    ...workspace.versions,
    ...workspace.decisions,
    ...additions,
  ];
  if (Buffer.byteLength(JSON.stringify(records), 'utf8') > 1_048_576)
    throw new EditProposalError('PROPOSAL_LIMIT');
}
async function insertVersion(
  client: PoolClient,
  version: EditProposalWorkspace['versions'][number],
) {
  await client.query(
    `INSERT INTO workbench.edit_proposal_versions(id,proposal_id,review_id,input_set_sha256,content_version,review_revision,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [
      version.id,
      version.proposalId,
      version.reviewId,
      version.inputSetSha256,
      version.contentVersion,
      version.reviewRevision,
      JSON.stringify(version),
    ],
  );
}
/** Returns null for unavailable target identities, never an existence oracle across cases. */
export async function mutateEditProposal(
  client: PoolClient,
  principalId: string,
  review: ReviewCase,
  command: Command,
): Promise<EditProposalMutation | null> {
  const digest = sha256(
    Buffer.from(JSON.stringify({ reviewId: review.id, command: canonical(command) }), 'utf8'),
  );
  const previous = await client.query<{
    review_id: string;
    request_sha256: string;
    receipt: unknown;
  }>(
    'SELECT review_id,request_sha256,receipt FROM workbench.edit_proposal_operations WHERE principal_id=$1 AND operation_id=$2 AND review_id=$3',
    [principalId, command.input.operationId, review.id],
  );
  const prior = previous.rows[0];
  if (prior) {
    if (prior.review_id !== review.id || prior.request_sha256 !== digest)
      throw new EditProposalError('PROPOSAL_OPERATION_CONFLICT');
    assertContract('edit-proposal-receipt', prior.receipt);
    return { workspace: await proposalWorkspace(client, review), receipt: prior.receipt };
  }
  const workspace = await proposalWorkspace(client, review);
  const author = {
    id: randomUUID(),
    createdBy: principalId,
    createdAt: new Date(await databaseNow(client)).toISOString(),
  };
  let next: ReviewCase;
  let receipt: EditProposalReceipt;
  let eventType: string;
  if (command.kind === 'create') {
    if (workspace.proposals.length >= 100 || workspace.versions.length >= 500)
      throw new EditProposalError('PROPOSAL_LIMIT');
    const findingRow = await client.query<{ metadata: unknown }>(
      'SELECT metadata FROM workbench.review_findings WHERE id=$1 AND review_id=$2',
      [command.input.findingId, review.id],
    );
    const finding = findingRow.rows[0]?.metadata;
    if (!finding) return null;
    assertContract('review-finding', finding);
    if (!finding.spanIds.includes(command.input.spanId)) return null;
    const spans = await client.query<{
      span_metadata: unknown;
      document_metadata: unknown;
      extraction_metadata: unknown;
    }>(
      `SELECT s.metadata AS span_metadata,d.metadata AS document_metadata,e.metadata AS extraction_metadata FROM workbench.evidence_spans s
      JOIN workbench.review_inputs i ON i.review_id=$1 AND i.document_version_id=s.document_version_id AND i.extraction_version_id=s.extraction_version_id
      JOIN workbench.document_versions d ON d.id=i.document_version_id
      JOIN workbench.extraction_versions e ON e.id=i.extraction_version_id AND e.document_version_id=d.id WHERE s.id=$2 AND NOT EXISTS(SELECT 1 FROM workbench.table_assistance_saved_spans linked WHERE linked.span_id=s.id)`,
      [review.id, command.input.spanId],
    );
    const stored = spans.rows[0];
    if (!stored) return null;
    assertSourceSpan(stored.span_metadata);
    assertDocumentVersion(stored.document_metadata);
    assertExtractionVersion(stored.extraction_metadata);
    const span = resolveEvidence(
      {
        span: stored.span_metadata,
        documentVersion: stored.document_metadata,
        extractionVersion: stored.extraction_metadata,
      },
      sha256,
    ).span;
    const changed = createEditProposal(
      review,
      finding,
      span,
      { ...command.input, ...author, versionId: randomUUID() },
      sha256,
    );
    next = changed.review;
    assertBudget(workspace, [changed.proposal, changed.version]);
    await client.query(
      `INSERT INTO workbench.edit_proposals(id,review_id,finding_id,span_id,input_set_sha256,review_revision,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [
        changed.proposal.id,
        review.id,
        finding.id,
        span.id,
        review.inputSetSha256,
        next.revision,
        JSON.stringify(changed.proposal),
      ],
    );
    await insertVersion(client, changed.version);
    receipt = {
      operationId: command.input.operationId,
      proposalId: changed.proposal.id,
      contentVersion: 1,
      reviewRevision: next.revision,
    };
    eventType = 'review.edit-proposal.created';
  } else {
    const proposal = workspace.proposals.find((item) => item.id === command.proposalId);
    if (!proposal) return null;
    const current = workspace.versions.filter((item) => item.proposalId === proposal.id).at(-1);
    if (!current) throw new EditProposalError('PROPOSAL_TARGET_MISMATCH');
    if (command.kind === 'revise') {
      if (workspace.versions.length >= 500) throw new EditProposalError('PROPOSAL_LIMIT');
      const changed = reviseEditProposal(
        review,
        proposal,
        current,
        { ...command.input, ...author },
        sha256,
      );
      next = changed.review;
      assertBudget(workspace, [changed.version]);
      await insertVersion(client, changed.version);
      receipt = {
        operationId: command.input.operationId,
        proposalId: proposal.id,
        contentVersion: changed.version.contentVersion,
        reviewRevision: next.revision,
      };
      eventType = 'review.edit-proposal.revised';
    } else {
      if (workspace.decisions.length >= 1000) throw new EditProposalError('PROPOSAL_LIMIT');
      const changed = decideEditProposal(review, proposal, current, {
        ...command.input,
        ...author,
      });
      next = changed.review;
      assertBudget(workspace, [changed.decision]);
      await client.query(
        `INSERT INTO workbench.edit_proposal_decisions(id,proposal_id,review_id,input_set_sha256,content_version,review_revision,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
        [
          changed.decision.id,
          proposal.id,
          review.id,
          review.inputSetSha256,
          current.contentVersion,
          next.revision,
          JSON.stringify(changed.decision),
        ],
      );
      receipt = {
        operationId: command.input.operationId,
        proposalId: proposal.id,
        contentVersion: current.contentVersion,
        reviewRevision: next.revision,
      };
      eventType = 'review.edit-proposal.decision-recorded';
    }
  }
  const changed = await client.query(
    'UPDATE workbench.review_cases SET revision=$3,metadata=$4::jsonb WHERE id=$1 AND revision=$2',
    [review.id, review.revision, next.revision, JSON.stringify(next)],
  );
  if (changed.rowCount !== 1) throw new ReviewError('REVISION_CONFLICT');
  await client.query(
    'INSERT INTO workbench.edit_proposal_operations(principal_id,operation_id,review_id,request_sha256,receipt) VALUES($1,$2,$3,$4,$5::jsonb)',
    [principalId, command.input.operationId, review.id, digest, JSON.stringify(receipt)],
  );
  await client.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      eventType,
      review.id,
      JSON.stringify({
        reviewId: review.id,
        matterId: review.matterId,
        proposalId: receipt.proposalId,
        contentVersion: receipt.contentVersion,
        revision: next.revision,
        createdBy: principalId,
        operationId: command.input.operationId,
      }),
    ],
  );
  return { workspace: await proposalWorkspace(client, next), receipt };
}
