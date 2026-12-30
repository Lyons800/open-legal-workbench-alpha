/** Owned synthetic histories for recovery only; no model transport or editing engine is invoked. */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import {
  FIDELITY_DIMENSIONS,
  type CriterionAssessmentsOutput,
} from '@open-legal-workbench/contracts';
import type { CandidateProfile } from '../application/candidateports.js';
import { createSyntheticCandidateOutput } from './candidates.js';
import type { createCandidateFixture } from './candidates.js';
import { createCandidateDocx } from './candidate-docx.js';
import { createModelReviewFixture } from './model-review.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { CandidateRepository } from '../infrastructure/postgres/candidate-repository.js';
import { CandidateComparisonRepository } from '../infrastructure/postgres/candidate-comparison-repository.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import { buildCandidateComparison } from '../modules/candidate-comparisons/index.js';
import type { AssessmentContext } from '../modules/model-review/index.js';
import { extractCandidateComparisonDocument } from '../infrastructure/documents/candidate-comparison.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const digest = (text: string) => sha256(Buffer.from(text));
const profile: CandidateProfile = {
  id: 'owned-recovery-journal-fixture',
  configurationSha256: digest('owned-recovery-configuration'),
  candidateBundleDirectory: '/synthetic/not-executed/candidate',
  candidateManifestSha256: digest('owned-recovery-candidate-manifest'),
  readonlyBundleDirectory: '/synthetic/not-executed/readonly',
  readonlyManifestSha256: digest('owned-recovery-readonly-manifest'),
  validatorSourceSha256: digest('owned-recovery-validator-source'),
};
const assessments = (app: Pool) =>
  new AssessmentRepository(app, {
    planDispatch: planAssessmentDispatch,
    decodeReceipt: decodeAssessmentResponse,
  });

export async function createRecoveryHistories(
  owner: Pool,
  app: Pool,
  f: Awaited<ReturnType<typeof createCandidateFixture>>,
  assessmentFactory: typeof assessments = assessments,
) {
  const actor = f.principal.id,
    matter = f.matter.id,
    review = f.review.id;
  const fidelity = new ExtractionFidelityRepository(app);
  const workspace = await fidelity.workspace(actor, matter, f.documentVersion.id);
  assert.ok(workspace);
  const fidelityRecord = await fidelity.submit(actor, matter, f.documentVersion.id, {
    requestId: randomUUID(),
    binding: workspace.binding,
    scope: {
      revisionState: 'insertions-included-deletions-omitted',
      revisionNotes: 'Owned synthetic recovery scope.',
      contentScope: 'Owned synthetic main-body sample.',
    },
    display: { limitationsAcknowledged: true },
    review: {
      completion: 'partial',
      coverage: 'sample',
      application: { name: 'Owned synthetic recovery attestation', version: '1' },
      revisionView: 'no-markup',
      revisionNotes: 'Synthetic history only; no native Word check.',
      originalOpened: true,
      extractedTextRead: true,
      warningsReviewed: true,
      comparedExactOriginal: true,
      checks: FIDELITY_DIMENSIONS.map((dimension) => ({
        dimension,
        status: 'not-assessed' as const,
        reason: '',
      })),
      findings: [],
      notes: 'Authored test attestation, not a qualified human fidelity observation.',
    },
  });
  assert.ok(fidelityRecord);
  const candidates = new CandidateRepository(app);
  const run = await candidates.prepare(actor, matter, review, f.input, profile);
  assert.ok(run);
  const lease = await candidates.claim('owned-recovery-candidate', 30_000, profile);
  assert.ok(lease);
  assert.equal(lease.runId, run.id);
  const work = await candidates.load(lease, profile);
  assert.ok(work);
  const expectedText =
    f.proposal.workspace.versions[0]!.replacementText + f.extractionVersion.normalizedText.slice(5);
  const finalBytes = createCandidateDocx(expectedText);
  const finalSha256 = sha256(finalBytes);
  const synthetic = createSyntheticCandidateOutput(work);
  assert.equal(
    await candidates.recordProduced(lease, profile, {
      ...synthetic,
      finalBytes,
      receipt: {
        ...synthetic.receipt,
        finalSha256,
        finalByteLength: finalBytes.length,
        proof: {
          ...(synthetic.receipt.proof as Record<string, unknown>),
          finalCandidateSha256: finalSha256,
        },
      },
    }),
    true,
  );
  const inspection = await candidates.publish(lease, profile);
  assert.ok(inspection);
  assert.equal(inspection.approval, 'unapproved');
  const comparisons = new CandidateComparisonRepository(app);
  const source = await comparisons.source(actor, matter, review, run.id);
  assert.ok(source);
  const extracted = await extractCandidateComparisonDocument(
    finalBytes,
    finalSha256,
    finalBytes.length,
  );
  const comparison = buildCandidateComparison(source, extracted, sha256);
  assert.equal(comparison.textMatches, true);
  const observationInput = {
    operationId: randomUUID(),
    binding: comparison.binding,
    disposition: 'matches-proposal' as const,
    notes:
      'Owned synthetic recovery observation; normalized-text-only, no engine or Word acceptance.',
  };
  const observation = await comparisons.record(
    actor,
    matter,
    review,
    run.id,
    source.sourceFingerprint,
    comparison,
    observationInput,
  );
  assert.ok(observation);

  const a = await createModelReviewFixture(owner, app);
  const repository = assessmentFactory(app);
  const queued = await repository.submit(
    a.principal.id,
    a.matter.id,
    a.review.id,
    a.input,
    a.profile,
  );
  assert.ok(queued);
  const dispatch = await repository.claim('owned-recovery-assessment-journal', 30_000, [a.profile]);
  assert.ok(dispatch);
  assert.equal(dispatch.runId, queued.id);
  assert.ok(await repository.prepareDispatch(dispatch, a.profile));
  const context = (
    await owner.query<{ context: AssessmentContext }>(
      'SELECT context FROM workbench.assessment_contexts WHERE run_id=$1',
      [queued.id],
    )
  ).rows[0]!.context;
  const segment = context.segments.find(
    (item) => item.documentVersionId === a.sources[0].documentVersionId,
  );
  assert.ok(segment);
  const output: CriterionAssessmentsOutput = {
    schemaVersion: 1,
    assessments: [
      {
        criterionId: a.input.criteria[0]!.id,
        outcome: 'evidenced-issue',
        explanation: 'Authored synthetic assessment for recovery; no model quality claim.',
        limitations: ['Owned synthetic fixture only.'],
        citations: [{ segmentId: segment.id, quote: 'Notice is thirty days.' }],
        suggestion: {
          title: 'Owned synthetic notice finding',
          details: 'Inspect both owned source versions.',
        },
      },
    ],
  };
  const receipt = Buffer.from(
    JSON.stringify({
      id: 'resp_owned_recovery',
      object: 'response',
      status: 'completed',
      model: a.profile.model,
      error: null,
      incomplete_details: null,
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: JSON.stringify(output), annotations: [] }],
        },
      ],
      usage: { input_tokens: 31, output_tokens: 17, total_tokens: 48 },
    }),
  );
  assert.equal(
    await repository.storeReceipt(dispatch, {
      bytes: receipt,
      httpStatus: 200,
      providerRequestId: 'req_owned_recovery',
    }),
    true,
  );
  assert.equal(await repository.parkResponse(dispatch), true);
  const validationLease = await repository.claimValidation('owned-recovery-validator', 30_000, [
    a.profile,
  ]);
  assert.ok(validationLease);
  assert.equal(validationLease.runId, queued.id);
  const validation = await repository.loadValidation(validationLease, a.profile);
  assert.ok(validation);
  const result = await repository.publish(
    validationLease,
    a.profile,
    decodeAssessmentResponse(validation),
  );
  assert.ok(result);
  const criterionId = result.assessments[0]!.criterionId;
  const promotionInput = {
    criterionId,
    title: 'Owned human-authored recovery finding',
    details: 'Authored test promotion after synthetic receipt validation; no legal acceptance.',
    expectedReviewRevision: a.review.revision,
    idempotencyKey: randomUUID(),
  };
  const promotion = await repository.promote(
    a.principal.id,
    a.matter.id,
    a.review.id,
    result.id,
    criterionId,
    promotionInput,
  );
  assert.ok(promotion);
  return {
    fidelityRecord,
    run,
    inspection,
    comparison,
    observation,
    observationInput,
    finalBytes,
    assessment: { fixture: a, result, promotion, promotionInput, queued },
  };
}

export async function verifyRecoveryHistories(
  app: Pool,
  f: Awaited<ReturnType<typeof createCandidateFixture>>,
  saved: Awaited<ReturnType<typeof createRecoveryHistories>>,
) {
  const actor = f.principal.id,
    matter = f.matter.id,
    review = f.review.id;
  const fidelity = await new ExtractionFidelityRepository(app).workspace(
    actor,
    matter,
    f.documentVersion.id,
  );
  assert.ok(fidelity);
  assert.deepEqual(fidelity.records, [saved.fidelityRecord]);
  assert.deepEqual(
    await new CandidateRepository(app).inspect(actor, matter, review, saved.run.id),
    saved.inspection,
  );
  const comparisons = new CandidateComparisonRepository(app);
  const source = await comparisons.source(actor, matter, review, saved.run.id);
  assert.ok(source);
  assert.deepEqual(source.finalBytes, new Uint8Array(saved.finalBytes));
  assert.deepEqual(source.savedComparison, saved.comparison);
  const history = await comparisons.history(
    actor,
    matter,
    review,
    saved.run.id,
    source.sourceFingerprint,
  );
  assert.ok(history);
  assert.deepEqual(history.observations, [saved.observation]);
  assert.deepEqual(
    (await comparisons.replay(actor, matter, review, saved.run.id, saved.observationInput))?.record,
    saved.observation,
  );
  const a = saved.assessment;
  const repository = assessments(app);
  assert.deepEqual(
    await repository.getResult(
      a.fixture.principal.id,
      a.fixture.matter.id,
      a.fixture.review.id,
      a.result.id,
    ),
    a.result,
  );
  assert.deepEqual(
    await repository.promote(
      a.fixture.principal.id,
      a.fixture.matter.id,
      a.fixture.review.id,
      a.result.id,
      a.promotionInput.criterionId,
      a.promotionInput,
    ),
    a.promotion,
  );
  assert.equal(
    (
      await repository.get(
        a.fixture.principal.id,
        a.fixture.matter.id,
        a.fixture.review.id,
        a.queued.id,
      )
    )?.phase,
    'published',
  );
}
