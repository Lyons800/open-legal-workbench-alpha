import { createHash, randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  assertSourceSpan,
  type CreateReviewInput,
  type CreateEditProposalInput,
  type ReviseEditProposalInput,
  type RecordEditProposalDecisionInput,
  type CreateReviewFindingInput,
  type RecordReviewDecisionInput,
  type ReviewCase,
  type ReviewDetail,
  type ReviewInputDocument,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import { ReviewCapacityError, type ReviewStore } from '../../application/reviewports.js';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import {
  createReviewCase,
  addReviewFinding,
  recordReviewDecision,
  reviewInputSetSha256,
  ReviewError,
} from '../../modules/reviews/index.js';
import { resolveEvidence } from '../../modules/evidence/index.js';
import { databaseNow } from './execution-repository.js';
import { proposalWorkspace, mutateEditProposal } from './edit-proposal-records.js';
import type { ProposalBindingStore } from '../../application/proposal-bindingports.js';
import { proposalBindingSource } from './proposal-binding-source.js';
import { RepositoryAccessDenied, transaction } from './repository.js';
import { checkLockedLegacyOriginals } from './legacy-source-profile.js';
import { readReviewCase as readCase, type ReviewCaseRow as CaseRow } from './review-case-row.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validIds = (...values: string[]) => values.every((value) => uuid.test(value));

interface InputRow {
  document_version_id: string;
  extraction_version_id: string;
  document_content_sha256: string;
  extraction_text_sha256: string;
}

async function storedInputs(client: PoolClient, id: string): Promise<ReviewInputDocument[]> {
  const rows = await client.query<InputRow>(
    `SELECT document_version_id,extraction_version_id,
    document_content_sha256,extraction_text_sha256 FROM workbench.review_inputs
    WHERE review_id=$1 ORDER BY document_version_id`,
    [id],
  );
  return rows.rows.map((row) => ({
    documentVersionId: row.document_version_id,
    documentContentSha256: row.document_content_sha256,
    extractionVersionId: row.extraction_version_id,
    extractionTextSha256: row.extraction_text_sha256,
  }));
}

async function matterAuthority(
  client: PoolClient,
  principalId: string,
  matterId: string,
): Promise<string | null> {
  const result = await client.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [principalId, matterId],
  );
  return result.rows[0]?.firm_id ?? null;
}

/** Stable ordering avoids acquiring the same live source grants in opposite orders. */
async function lockSources(
  client: PoolClient,
  principalId: string,
  matterId: string,
  firmId: string,
  documents: readonly string[],
): Promise<boolean> {
  for (const documentId of [...documents].sort()) {
    const access = await client.query<{ firm_id: string | null }>(
      'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
      [principalId, matterId, documentId],
    );
    if (access.rows[0]?.firm_id !== firmId) return false;
  }
  return true;
}

export async function authorizedCase(
  client: PoolClient,
  principalId: string,
  matterId: string,
  reviewId: string,
  write: boolean,
): Promise<ReviewCase | null> {
  const target = await client.query<{ firm_id: string }>(
    'SELECT firm_id FROM workbench.review_cases WHERE id=$1 AND matter_id=$2',
    [reviewId, matterId],
  );
  const firmId = target.rows[0]?.firm_id;
  if (!firmId || (await matterAuthority(client, principalId, matterId)) !== firmId) return null;
  const inputs = await storedInputs(client, reviewId);
  const sources = inputs.map((input) => input.documentVersionId);
  if (!sources.length || !(await lockSources(client, principalId, matterId, firmId, sources)))
    return null;
  if (!(await checkLockedLegacyOriginals(client, matterId, firmId, sources))) return null;
  // Acquire the case only after current firm/matter/source authority, matching processing/enqueue.
  const result = await client.query<CaseRow>(
    `SELECT * FROM workbench.review_cases WHERE id=$1 AND matter_id=$2 AND firm_id=$3 ${write ? 'FOR UPDATE' : 'FOR SHARE'}`,
    [reviewId, matterId, firmId],
  );
  const row = result.rows[0];
  if (!row) return null;
  // Validate metadata only after authorization, so invalid protected records do not reveal existence.
  const review = readCase(row);
  if (reviewInputSetSha256(inputs, review.playbookText, sha256) !== review.inputSetSha256)
    throw new ReviewError('INVALID_INPUT_SET');
  return review;
}

export async function detail(client: PoolClient, review: ReviewCase): Promise<ReviewDetail> {
  const findingRows = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.review_findings WHERE review_id=$1 ORDER BY review_revision',
    [review.id],
  );
  const decisionRows = await client.query<{ metadata: unknown }>(
    'SELECT metadata FROM workbench.review_decisions WHERE review_id=$1 ORDER BY review_revision',
    [review.id],
  );
  const findings = findingRows.rows.map((row) => {
    assertContract('review-finding', row.metadata);
    return Object.freeze({
      ...row.metadata,
      spanIds: Object.freeze([...row.metadata.spanIds]),
    });
  });
  const decisions = decisionRows.rows.map((row) => {
    assertContract('review-decision', row.metadata);
    return Object.freeze(row.metadata);
  });
  Object.freeze(findings);
  Object.freeze(decisions);
  const result = { review, findings, decisions };
  assertContract('review-detail', result);
  return Object.freeze(result);
}

async function updateCase(
  client: PoolClient,
  current: ReviewCase,
  next: ReviewCase,
): Promise<void> {
  const updated = await client.query(
    `UPDATE workbench.review_cases SET revision=$3,metadata=$4::jsonb
    WHERE id=$1 AND revision=$2`,
    [current.id, current.revision, next.revision, JSON.stringify(next)],
  );
  if (updated.rowCount !== 1) throw new ReviewError('REVISION_CONFLICT');
}

async function event(
  client: PoolClient,
  type: string,
  review: ReviewCase,
  principalId: string,
  identifiers: Readonly<Record<string, string>> = {},
): Promise<void> {
  await client.query(
    `INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload)
    VALUES($1,$2,$3,$4::jsonb)`,
    [
      randomUUID(),
      type,
      review.id,
      JSON.stringify({
        reviewId: review.id,
        matterId: review.matterId,
        revision: review.revision,
        createdBy: principalId,
        ...identifiers,
      }),
    ],
  );
}

/** The whole case inherits every input grant, including inputs not cited by a particular finding. */
export class ReviewRepository implements ReviewStore, ProposalBindingStore {
  constructor(private readonly pool: Pool) {}

  async bindingSource(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    contentVersion: number,
  ) {
    if (
      !validIds(principalId, matterId, reviewId, proposalId) ||
      !Number.isSafeInteger(contentVersion) ||
      contentVersion < 1 ||
      contentVersion > 500
    )
      return null;
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(
        client,
        principalId.toLowerCase(),
        matterId.toLowerCase(),
        reviewId.toLowerCase(),
        false,
      );
      if (!review) return null;
      return proposalBindingSource(
        client,
        await proposalWorkspace(client, review),
        proposalId.toLowerCase(),
        contentVersion,
      );
    });
  }

  async proposalWorkspace(principalId: string, matterId: string, reviewId: string) {
    if (!validIds(principalId, matterId, reviewId)) return null;
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(
        client,
        principalId.toLowerCase(),
        matterId.toLowerCase(),
        reviewId.toLowerCase(),
        false,
      );
      return review ? proposalWorkspace(client, review) : null;
    });
  }
  async createProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateEditProposalInput,
  ) {
    assertContract('create-edit-proposal-input', input);
    if (!validIds(principalId, matterId, reviewId)) return null;
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(
        client,
        principalId.toLowerCase(),
        matterId.toLowerCase(),
        reviewId.toLowerCase(),
        true,
      );
      return review
        ? mutateEditProposal(client, principalId.toLowerCase(), review, {
            kind: 'create',
            input: {
              ...input,
              operationId: input.operationId.toLowerCase(),
              findingId: input.findingId.toLowerCase(),
              spanId: input.spanId.toLowerCase(),
            },
          })
        : null;
    });
  }
  async reviseProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: ReviseEditProposalInput,
  ) {
    assertContract('revise-edit-proposal-input', input);
    if (!validIds(principalId, matterId, reviewId, proposalId)) return null;
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(
        client,
        principalId.toLowerCase(),
        matterId.toLowerCase(),
        reviewId.toLowerCase(),
        true,
      );
      return review
        ? mutateEditProposal(client, principalId.toLowerCase(), review, {
            kind: 'revise',
            proposalId: proposalId.toLowerCase(),
            input: { ...input, operationId: input.operationId.toLowerCase() },
          })
        : null;
    });
  }
  async decideProposal(
    principalId: string,
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: RecordEditProposalDecisionInput,
  ) {
    assertContract('record-edit-proposal-decision-input', input);
    if (!validIds(principalId, matterId, reviewId, proposalId)) return null;
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(
        client,
        principalId.toLowerCase(),
        matterId.toLowerCase(),
        reviewId.toLowerCase(),
        true,
      );
      return review
        ? mutateEditProposal(client, principalId.toLowerCase(), review, {
            kind: 'decide',
            proposalId: proposalId.toLowerCase(),
            input: { ...input, operationId: input.operationId.toLowerCase() },
          })
        : null;
    });
  }
  async list(principalId: string, matterId: string): Promise<ReviewCase[]> {
    if (!validIds(principalId, matterId)) return [];
    principalId = principalId.toLowerCase();
    matterId = matterId.toLowerCase();
    const result = await this.pool.query<CaseRow>(
      `SELECT r.* FROM workbench.review_cases r
      JOIN workbench.matters m ON m.id=r.matter_id AND m.firm_id=r.firm_id
      JOIN workbench.firms f ON f.id=r.firm_id AND f.active
      JOIN workbench.principals p ON p.id=$1 AND p.firm_id=f.id AND p.active
      JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.principal_id=p.id AND mm.firm_id=f.id AND mm.active
      WHERE r.matter_id=$2 AND EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=r.id)
        AND NOT EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=r.id AND NOT EXISTS(
          SELECT 1 FROM workbench.document_access da
          JOIN workbench.document_versions source ON source.id=da.document_version_id
            AND source.matter_id=da.matter_id AND source.firm_id=da.firm_id
          WHERE da.document_version_id=i.document_version_id
            AND da.matter_id=r.matter_id AND da.firm_id=f.id AND da.principal_id=p.id AND da.active
            AND source.metadata->>'mediaType'=ANY($3::text[])))
      ORDER BY r.created_at,r.id`,
      [principalId, matterId, LEGACY_SOURCE_MEDIA_TYPES],
    );
    const reviews = result.rows.map(readCase);
    assertContract('review-list', { reviews });
    return reviews;
  }

  async create(
    principalId: string,
    matterId: string,
    input: CreateReviewInput,
  ): Promise<ReviewDetail> {
    if (!validIds(principalId, matterId)) throw new RepositoryAccessDenied();
    assertContract('create-review-input', input);
    principalId = principalId.toLowerCase();
    matterId = matterId.toLowerCase();
    const request = { ...input, documentIds: input.documentIds.map((id) => id.toLowerCase()) };
    return transaction(this.pool, async (client) => {
      const firmId = await matterAuthority(client, principalId, matterId);
      if (!firmId) throw new RepositoryAccessDenied();
      // Serializes the bounded matter-level case count, without granting UPDATE on matter/ACL rows.
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('review-count:' || $1::text,0))",
        [matterId],
      );
      if (!(await lockSources(client, principalId, matterId, firmId, request.documentIds)))
        throw new RepositoryAccessDenied();
      if (
        !(await checkLockedLegacyOriginals(
          client,
          matterId,
          firmId,
          request.documentIds,
          'Review cases support DOCX and TXT sources. Review your source selection.',
        ))
      )
        throw new RepositoryAccessDenied();
      const inputs: ReviewInputDocument[] = [];
      for (const id of [...request.documentIds].sort()) {
        const rows = await client.query<{
          document_metadata: unknown;
          extraction_metadata: unknown;
        }>(
          `SELECT d.metadata AS document_metadata,e.metadata AS extraction_metadata FROM workbench.document_versions d
          JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
          WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3`,
          [id, matterId, firmId],
        );
        const row = rows.rows[0];
        if (!row) throw new RepositoryAccessDenied();
        assertDocumentVersion(row.document_metadata);
        assertExtractionVersion(row.extraction_metadata);
        const document = row.document_metadata;
        const extraction = row.extraction_metadata;
        if (
          document.id.toLowerCase() !== id.toLowerCase() ||
          extraction.documentVersionId !== document.id ||
          extraction.documentContentSha256 !== document.contentSha256
        )
          throw new ReviewError('INVALID_INPUT_SET');
        inputs.push({
          documentVersionId: document.id,
          documentContentSha256: document.contentSha256,
          extractionVersionId: extraction.id,
          extractionTextSha256: extraction.textSha256,
        });
      }
      const count = await client.query<{ count: number }>(
        'SELECT count(*)::integer AS count FROM workbench.review_cases WHERE matter_id=$1',
        [matterId],
      );
      if ((count.rows[0]?.count ?? 0) >= 200) throw new ReviewCapacityError('REVIEW_LIMIT');
      const createdAt = new Date(await databaseNow(client)).toISOString();
      const review = createReviewCase(
        {
          id: randomUUID(),
          matterId,
          title: request.title,
          inputDocuments: inputs,
          ...(request.playbookText === undefined ? {} : { playbookText: request.playbookText }),
          createdBy: principalId,
          createdAt,
        },
        sha256,
      );
      await client.query(
        `INSERT INTO workbench.review_cases(id,matter_id,firm_id,created_by,input_set_sha256,created_at,revision,metadata)
        VALUES($1,$2,$3,$4,$5,$6,0,$7::jsonb)`,
        [
          review.id,
          matterId,
          firmId,
          principalId,
          review.inputSetSha256,
          createdAt,
          JSON.stringify(review),
        ],
      );
      for (const document of review.inputDocuments) {
        await client.query(
          `INSERT INTO workbench.review_inputs(review_id,matter_id,firm_id,document_version_id,
          extraction_version_id,document_content_sha256,extraction_text_sha256) VALUES($1,$2,$3,$4,$5,$6,$7)`,
          [
            review.id,
            matterId,
            firmId,
            document.documentVersionId,
            document.extractionVersionId,
            document.documentContentSha256,
            document.extractionTextSha256,
          ],
        );
      }
      await event(client, 'review.created', review, principalId);
      return detail(client, review);
    });
  }

  async get(principalId: string, matterId: string, reviewId: string): Promise<ReviewDetail | null> {
    if (!validIds(principalId, matterId, reviewId)) return null;
    principalId = principalId.toLowerCase();
    matterId = matterId.toLowerCase();
    reviewId = reviewId.toLowerCase();
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(client, principalId, matterId, reviewId, false);
      return review ? detail(client, review) : null;
    });
  }

  async addFinding(
    principalId: string,
    matterId: string,
    reviewId: string,
    input: CreateReviewFindingInput,
  ): Promise<ReviewDetail | null> {
    if (!validIds(principalId, matterId, reviewId)) return null;
    assertContract('create-review-finding-input', input);
    principalId = principalId.toLowerCase();
    matterId = matterId.toLowerCase();
    reviewId = reviewId.toLowerCase();
    const request = { ...input, spanIds: input.spanIds.map((id) => id.toLowerCase()) };
    return transaction(this.pool, (client) =>
      addReviewFindingInTransaction(client, principalId, matterId, reviewId, request),
    );
  }

  async recordDecision(
    principalId: string,
    matterId: string,
    reviewId: string,
    findingId: string,
    input: RecordReviewDecisionInput,
  ): Promise<ReviewDetail | null> {
    if (!validIds(principalId, matterId, reviewId, findingId)) return null;
    assertContract('record-review-decision-input', input);
    principalId = principalId.toLowerCase();
    matterId = matterId.toLowerCase();
    reviewId = reviewId.toLowerCase();
    findingId = findingId.toLowerCase();
    const request = { ...input };
    return transaction(this.pool, async (client) => {
      const review = await authorizedCase(client, principalId, matterId, reviewId, true);
      if (!review) return null;
      const result = await client.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.review_findings WHERE id=$1 AND review_id=$2',
        [findingId, reviewId],
      );
      const finding = result.rows[0]?.metadata;
      if (!finding) return null;
      assertContract('review-finding', finding);
      const changed = recordReviewDecision(review, finding, {
        ...request,
        id: randomUUID(),
        createdBy: principalId,
        createdAt: new Date(await databaseNow(client)).toISOString(),
      });
      const count = await client.query<{ count: number }>(
        'SELECT count(*)::integer AS count FROM workbench.review_decisions WHERE review_id=$1',
        [reviewId],
      );
      if ((count.rows[0]?.count ?? 0) >= 1000) throw new ReviewCapacityError('DECISION_LIMIT');
      await client.query(
        `INSERT INTO workbench.review_decisions(id,review_id,finding_id,input_set_sha256,review_revision,metadata)
        VALUES($1,$2,$3,$4,$5,$6::jsonb)`,
        [
          changed.decision.id,
          reviewId,
          findingId,
          review.inputSetSha256,
          changed.review.revision,
          JSON.stringify(changed.decision),
        ],
      );
      await updateCase(client, review, changed.review);
      await event(client, 'review.decision.recorded', changed.review, principalId, {
        findingId,
        decisionId: changed.decision.id,
      });
      return detail(client, changed.review);
    });
  }
}

/** The caller owns the transaction so finding/CAS/outbox and machine provenance commit together. */
export async function addReviewFindingInTransaction(
  client: PoolClient,
  principalId: string,
  matterId: string,
  reviewId: string,
  request: CreateReviewFindingInput,
): Promise<ReviewDetail | null> {
  const review = await authorizedCase(client, principalId, matterId, reviewId, true);
  if (!review) return null;
  const rows = await client.query<{
    span_metadata: unknown;
    document_metadata: unknown;
    extraction_metadata: unknown;
  }>(
    `SELECT s.metadata AS span_metadata,d.metadata AS document_metadata,e.metadata AS extraction_metadata
    FROM workbench.evidence_spans s JOIN workbench.review_inputs i ON i.review_id=$1
      AND i.document_version_id=s.document_version_id AND i.extraction_version_id=s.extraction_version_id
    JOIN workbench.document_versions d ON d.id=i.document_version_id
    JOIN workbench.extraction_versions e ON e.id=i.extraction_version_id AND e.document_version_id=d.id
    WHERE s.id=ANY($2::uuid[]) AND NOT EXISTS (SELECT 1 FROM workbench.table_assistance_saved_spans linked WHERE linked.span_id=s.id) AND NOT EXISTS (
      SELECT 1 FROM workbench.assessment_result_spans rs
      JOIN workbench.assessment_results a ON a.id=rs.result_id
      WHERE rs.span_id=s.id AND a.review_id<>$1)`,
    [reviewId, request.spanIds],
  );
  const spans: SourceSpan[] = rows.rows.map((row) => {
    assertSourceSpan(row.span_metadata);
    assertDocumentVersion(row.document_metadata);
    assertExtractionVersion(row.extraction_metadata);
    return resolveEvidence(
      {
        span: row.span_metadata,
        documentVersion: row.document_metadata,
        extractionVersion: row.extraction_metadata,
      },
      sha256,
    ).span;
  });
  if (spans.length !== request.spanIds.length) return null;
  const changed = addReviewFinding(
    review,
    {
      ...request,
      id: randomUUID(),
      createdBy: principalId,
      createdAt: new Date(await databaseNow(client)).toISOString(),
    },
    spans,
  );
  const count = await client.query<{ count: number }>(
    'SELECT count(*)::integer AS count FROM workbench.review_findings WHERE review_id=$1',
    [reviewId],
  );
  if ((count.rows[0]?.count ?? 0) >= 200) throw new ReviewCapacityError('FINDING_LIMIT');
  await client.query(
    `INSERT INTO workbench.review_findings(id,review_id,input_set_sha256,review_revision,metadata)
    VALUES($1,$2,$3,$4,$5::jsonb)`,
    [
      changed.finding.id,
      reviewId,
      review.inputSetSha256,
      changed.review.revision,
      JSON.stringify(changed.finding),
    ],
  );
  await updateCase(client, review, changed.review);
  await event(client, 'review.finding.added', changed.review, principalId, {
    findingId: changed.finding.id,
  });
  return detail(client, changed.review);
}
