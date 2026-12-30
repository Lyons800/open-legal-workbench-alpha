import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
/** The caller supplies exact identities, never document bytes, runtime paths or processor choices. */
export const PrepareCandidateInputSchema = Type.Object(
  {
    operationId: Uuid(),
    proposalId: Uuid(),
    proposalContentVersion: Type.Integer({ minimum: 1, maximum: 500 }),
    expectedReviewRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    inputSetSha256: Sha256(),
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
    replacementSha256: Sha256(),
  },
  options('prepare-candidate-input'),
);
export const CandidateFailureCodeSchema = Type.Union([
  Type.Literal('ACCESS_REVOKED'),
  Type.Literal('INPUT_CHANGED'),
  Type.Literal('PROFILE_CHANGED'),
  Type.Literal('PREPARATION_FAILED'),
  Type.Literal('VALIDATION_FAILED'),
  Type.Literal('ATTEMPTS_EXHAUSTED'),
]);
export const CandidateStatusSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    reviewId: Uuid(),
    proposalId: Uuid(),
    proposalContentVersion: Type.Integer({ minimum: 1, maximum: 500 }),
    status: Type.Union([
      Type.Literal('queued'),
      Type.Literal('running'),
      Type.Literal('completed'),
      Type.Literal('failed'),
      Type.Literal('cancelled'),
    ]),
    phase: Type.Union([
      Type.Literal('queued'),
      Type.Literal('preparing'),
      Type.Literal('produced'),
      Type.Literal('committed'),
      Type.Literal('failed'),
      Type.Literal('cancelled'),
    ]),
    attempt: Type.Integer({ minimum: 0, maximum: 3 }),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
    candidateId: Type.Optional(Uuid()),
    errorCode: Type.Optional(CandidateFailureCodeSchema),
  },
  options('candidate-status'),
);
/** Metadata only: private raw/final bytes and runtime receipts have no HTTP download surface. */
export const CandidateInspectionSchema = Type.Object(
  {
    candidateId: Uuid(),
    runId: Uuid(),
    approval: Type.Literal('unapproved'),
    manifestSha256: Sha256(),
    originalSha256: Sha256(),
    rawSha256: Sha256(),
    rawByteLength: Type.Integer({ minimum: 1, maximum: 524_288 }),
    finalSha256: Sha256(),
    finalByteLength: Type.Integer({ minimum: 1, maximum: 524_288 }),
    receiptSha256: Sha256(),
    createdAt: Timestamp(),
  },
  options('candidate-inspection'),
);
/** Configured execution is not a worker-health or supported-document guarantee. */
export const CandidateWorkspaceSchema = Type.Object(
  {
    reviewId: Uuid(),
    executionEnabled: Type.Boolean(),
    runs: Type.Array(Type.Ref(CandidateStatusSchema), { maxItems: 100 }),
  },
  options('candidate-workspace'),
);
export const candidateWireSchemas = {
  'prepare-candidate-input': PrepareCandidateInputSchema,
  'candidate-status': CandidateStatusSchema,
  'candidate-inspection': CandidateInspectionSchema,
  'candidate-workspace': CandidateWorkspaceSchema,
  'candidate-workspace-response': Type.Object(
    { workspace: Type.Ref(CandidateWorkspaceSchema) },
    options('candidate-workspace-response'),
  ),
  'candidate-run-response': Type.Object(
    { run: Type.Ref(CandidateStatusSchema) },
    options('candidate-run-response'),
  ),
  'candidate-run-list': Type.Object(
    { runs: Type.Array(Type.Ref(CandidateStatusSchema), { maxItems: 100 }) },
    options('candidate-run-list'),
  ),
  'candidate-inspection-response': Type.Object(
    { candidate: Type.Ref(CandidateInspectionSchema) },
    options('candidate-inspection-response'),
  ),
};
export type PrepareCandidateInput = Static<typeof PrepareCandidateInputSchema>;
export type CandidateStatus = Static<typeof CandidateStatusSchema>;
export type CandidateFailureCode = Static<typeof CandidateFailureCodeSchema>;
export type CandidateInspection = Static<typeof CandidateInspectionSchema>;
export type CandidateWorkspace = Static<typeof CandidateWorkspaceSchema>;
