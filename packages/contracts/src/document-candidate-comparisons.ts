import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Offset = () => Type.Integer({ minimum: 0, maximum: 2_097_152 });
const Text = () => Type.String({ maxLength: 2_097_152 });
const Warnings = () => Type.Array(Type.String({ pattern: '^[A-Z_]{1,128}$' }), { maxItems: 32 });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});

/** Exact immutable identities. An observation never follows another candidate or proposal version. */
export const CandidateComparisonBindingSchema = Type.Object(
  {
    matterId: Uuid(),
    reviewId: Uuid(),
    runId: Uuid(),
    candidateId: Uuid(),
    manifestSha256: Sha256(),
    receiptSha256: Sha256(),
    finalSha256: Sha256(),
    finalByteLength: Type.Integer({ minimum: 1, maximum: 524_288 }),
    proposalId: Uuid(),
    proposalVersionId: Uuid(),
    proposalContentVersion: Type.Integer({ minimum: 1, maximum: 500 }),
    inputSetSha256: Sha256(),
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
    selectedTextSha256: Sha256(),
    replacementSha256: Sha256(),
    startByte: Offset(),
    endByte: Offset(),
    comparisonSha256: Sha256(),
  },
  options('candidate-comparison-binding'),
);

/** Text extraction is independent of mutation; it does not represent formatting or Word layout. */
export const CandidateComparisonSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    binding: Type.Ref(CandidateComparisonBindingSchema),
    scope: Type.Literal('normalized-text-only'),
    approval: Type.Literal('unapproved'),
    originalText: Text(),
    originalPassage: Type.String({ minLength: 1, maxLength: 2_097_152 }),
    replacementText: Type.String({ minLength: 1, maxLength: 16_384 }),
    observedText: Text(),
    expectedTextSha256: Sha256(),
    observedTextSha256: Sha256(),
    textMatches: Type.Boolean(),
    originalWarnings: Warnings(),
    observedWarnings: Warnings(),
    extractor: Type.Object(
      {
        id: Type.Literal('open-legal-workbench-stdlib-text'),
        version: Type.Literal('1.0.0'),
        configurationSha256: Sha256(),
        sourceSha256: Sha256(),
      },
      { additionalProperties: false },
    ),
  },
  options('candidate-comparison'),
);

export const CandidateObservationDispositionSchema = Type.Union([
  Type.Literal('matches-proposal'),
  Type.Literal('needs-attention'),
]);

export const CreateCandidateObservationInputSchema = Type.Object(
  {
    operationId: Uuid(),
    binding: Type.Ref(CandidateComparisonBindingSchema),
    disposition: CandidateObservationDispositionSchema,
    notes: Type.String({ maxLength: 2_000 }),
  },
  options('create-candidate-observation-input'),
);

/** Append-only, authenticated human observation; not artifact or legal-content approval. */
export const CandidateObservationSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    operationId: Uuid(),
    createdBy: Uuid(),
    createdByName: Type.String({ minLength: 1, maxLength: 200 }),
    createdAt: Type.String({ format: 'date-time' }),
    submissionSha256: Sha256(),
    binding: Type.Ref(CandidateComparisonBindingSchema),
    disposition: CandidateObservationDispositionSchema,
    notes: Type.String({ maxLength: 2_000 }),
    scope: Type.Literal('normalized-text-only'),
    approval: Type.Literal('unapproved'),
  },
  options('candidate-observation'),
);

export const CandidateComparisonWorkspaceSchema = Type.Object(
  {
    comparison: Type.Ref(CandidateComparisonSchema),
    observations: Type.Array(Type.Ref(CandidateObservationSchema), { maxItems: 100 }),
  },
  options('candidate-comparison-workspace'),
);

export const candidateComparisonWireSchemas = {
  'candidate-comparison-binding': CandidateComparisonBindingSchema,
  'candidate-comparison': CandidateComparisonSchema,
  'create-candidate-observation-input': CreateCandidateObservationInputSchema,
  'candidate-observation': CandidateObservationSchema,
  'candidate-comparison-workspace': CandidateComparisonWorkspaceSchema,
  'candidate-comparison-workspace-response': Type.Object(
    { workspace: Type.Ref(CandidateComparisonWorkspaceSchema) },
    options('candidate-comparison-workspace-response'),
  ),
  'candidate-observation-response': Type.Object(
    { record: Type.Ref(CandidateObservationSchema) },
    options('candidate-observation-response'),
  ),
};

export type CandidateComparisonBinding = Static<typeof CandidateComparisonBindingSchema>;
export type CandidateComparison = Static<typeof CandidateComparisonSchema>;
export type CreateCandidateObservationInput = Static<typeof CreateCandidateObservationInputSchema>;
export type CandidateObservation = Static<typeof CandidateObservationSchema>;
export type CandidateComparisonWorkspace = Static<typeof CandidateComparisonWorkspaceSchema>;

function canonical(value: unknown, depth = 0): string {
  if (depth > 64) throw new Error('INVALID_CANDIDATE_COMPARISON');
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
    return JSON.stringify(value);
  if (Array.isArray(value)) {
    if (
      Object.keys(value).length !== value.length ||
      !Array.from({ length: value.length }, (_, index) => Object.hasOwn(value, index)).every(
        Boolean,
      )
    )
      throw new Error('INVALID_CANDIDATE_COMPARISON');
    return `[${value.map((item) => canonical(item, depth + 1)).join(',')}]`;
  }
  if (
    typeof value !== 'object' ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
  )
    throw new Error('INVALID_CANDIDATE_COMPARISON');
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(Reflect.get(value, key), depth + 1)}`)
    .join(',')}}`;
}

/**
 * Exact cross-runtime digest payload. Only the self-digest is omitted; every extraction result,
 * limitation and immutable binding participates. Callers hash these UTF-8 bytes with SHA-256.
 */
export function candidateComparisonHashPayload(comparison: CandidateComparison): string {
  const binding: Partial<CandidateComparisonBinding> = { ...comparison.binding };
  delete binding.comparisonSha256;
  return canonical({ ...comparison, binding });
}

/** Retry arguments shared by the server and CSP-safe browser; the operation ID is not an argument. */
export function candidateObservationHashPayload(
  input: Pick<CreateCandidateObservationInput, 'binding' | 'disposition' | 'notes'>,
): string {
  return canonical({ binding: input.binding, disposition: input.disposition, notes: input.notes });
}
