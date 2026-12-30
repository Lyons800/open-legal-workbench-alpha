import { documentV2WireSchemas } from './documents-v2.js';
import { pdfPageMapWireSchemas } from './pdf-page-map.js';
import { matterEvidenceNoteWireSchemas } from './matter-evidence-notes.js';
import { matterConversationNoteWireSchemas } from './matter-conversation-notes.js';
import { sourceSearchWireSchemas } from './source-search.js';
import { matterAssistantWireSchemas } from './matter-assistant.js';
import { matterRetrievalWireSchemas } from './matter-retrieval.js';
import { matterConversationWireSchemas } from './matter-conversations.js';
import { Type, type Static } from '@sinclair/typebox';
import { candidateWireSchemas } from './document-candidates.js';
import { candidateComparisonWireSchemas } from './document-candidate-comparisons.js';
import { editProposalWireSchemas } from './edit-proposals.js';
import { proposalSourceBindingWireSchemas } from './proposal-source-binding.js';
import { SourceSpanSchema } from './evidence.js';
import {
  MediaTypeSchema,
  UploadDocumentInputSchema,
  DocumentSummarySchema,
  DocumentDetailSchema,
} from './document-schemas.js';
export {
  MediaTypeSchema,
  UploadDocumentInputSchema,
  DocumentSummarySchema,
  DocumentDetailSchema,
} from './document-schemas.js';
import { reviewWireSchemas, ReviewCaseSchema } from './reviews.js';
import { modelReviewWireSchemas } from './model-review.js';
import { assessmentWireSchemas } from './assessments.js';
import { assessmentWorkspaceWireSchemas } from './assessment-workspace.js';
import { taskWireSchemas } from './tasks.js';
import { reviewTableWireSchemas } from './review-tables.js';
import { firmCriteriaWireSchemas } from './firm-criteria.js';
import { tableAssistanceWireSchemas } from './table-assistance.js';
import { tableAssistanceBatchWireSchemas } from './table-assistance-batches.js';
import { publishedReviewTableWireSchemas } from './published-review-tables.js';
import {
  extractionFidelityWireSchemas,
  FidelityBindingSchema,
  FidelityReviewSchema,
} from './extraction-fidelity.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Timestamp = () => Type.String({ format: 'date-time' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});

export const JurisdictionSchema = Type.Union([
  Type.Literal('england-wales'),
  Type.Literal('scotland'),
  Type.Literal('northern-ireland'),
  Type.Literal('ireland'),
]);
export const PrincipalSchema = Type.Object(
  {
    id: Uuid(),
    firmId: Uuid(),
    displayName: Type.String({ minLength: 1, maxLength: 180 }),
  },
  options('principal'),
);
export const MatterSchema = Type.Object(
  {
    id: Uuid(),
    reference: Type.String({ minLength: 1, maxLength: 80 }),
    title: Type.String({ minLength: 1, maxLength: 180 }),
    jurisdiction: JurisdictionSchema,
    createdAt: Timestamp(),
  },
  options('matter'),
);
export const CreateMatterInputSchema = Type.Object(
  {
    reference: MatterSchema.properties.reference,
    title: MatterSchema.properties.title,
    jurisdiction: JurisdictionSchema,
  },
  options('create-matter-input'),
);
export const CreateEvidenceInputSchema = Type.Object(
  {
    startByte: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    endByte: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  },
  options('create-evidence-input'),
);

export const AuthenticationModeSchema = Type.Union([
  Type.Literal('oidc'),
  Type.Literal('local-development'),
]);
export const IngestionJobSchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    filename: UploadDocumentInputSchema.properties.filename,
    mediaType: MediaTypeSchema,
    byteLength: Type.Integer({ minimum: 1, maximum: 5_242_880 }),
    status: Type.Union(
      (['queued', 'running', 'succeeded', 'failed', 'cancelled'] as const).map((value) =>
        Type.Literal(value),
      ),
    ),
    attempt: Type.Integer({ minimum: 0, maximum: 3 }),
    maxAttempts: Type.Literal(3),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
    documentId: Type.Optional(Uuid()),
    errorCode: Type.Optional(
      Type.Union(
        (
          [
            'INVALID_DOCUMENT',
            'EXTRACTION_UNAVAILABLE',
            'EXTRACTION_TIMEOUT',
            'ATTEMPTS_EXHAUSTED',
            'ACCESS_REVOKED',
            'INTERNAL_ERROR',
          ] as const
        ).map((value) => Type.Literal(value)),
      ),
    ),
  },
  options('ingestion-job'),
);

export const workspaceWireSchemas = Object.freeze({
  ...documentV2WireSchemas,
  ...pdfPageMapWireSchemas,
  ...sourceSearchWireSchemas,
  ...matterEvidenceNoteWireSchemas,
  ...matterConversationNoteWireSchemas,
  ...tableAssistanceWireSchemas,
  ...matterAssistantWireSchemas,
  ...matterRetrievalWireSchemas,
  ...matterConversationWireSchemas,
  ...tableAssistanceBatchWireSchemas,
  ...extractionFidelityWireSchemas,
  ...reviewWireSchemas,
  ...editProposalWireSchemas,
  ...proposalSourceBindingWireSchemas,
  ...candidateWireSchemas,
  ...candidateComparisonWireSchemas,
  ...modelReviewWireSchemas,
  ...assessmentWireSchemas,
  ...assessmentWorkspaceWireSchemas,
  ...taskWireSchemas,
  ...reviewTableWireSchemas,
  ...firmCriteriaWireSchemas,
  ...publishedReviewTableWireSchemas,
  principal: PrincipalSchema,
  'ingestion-job': IngestionJobSchema,
  'ingestion-list': Type.Object(
    { jobs: Type.Array(Type.Ref(IngestionJobSchema)) },
    options('ingestion-list'),
  ),
  'ingestion-response': Type.Object(
    { job: Type.Ref(IngestionJobSchema) },
    options('ingestion-response'),
  ),
  'auth-config': Type.Object(
    {
      mode: AuthenticationModeSchema,
      accounts: Type.Optional(Type.Union([Type.Literal('setup'), Type.Literal('login')])),
    },
    options('auth-config'),
  ),
  'firm-team': Type.Object(
    {
      members: Type.Array(
        Type.Object(
          { email: Type.String(), name: Type.String(), admin: Type.Boolean() },
          { additionalProperties: false },
        ),
      ),
      invitations: Type.Array(
        Type.Object(
          { email: Type.String(), expiresAt: Timestamp() },
          { additionalProperties: false },
        ),
      ),
    },
    options('firm-team'),
  ),
  'firm-invitation': Type.Union(
    [
      Type.Object(
        {
          email: Type.String(),
          code: Type.String({ pattern: '^[A-Za-z0-9_-]{32}$' }),
          expiresAt: Timestamp(),
        },
        { additionalProperties: false },
      ),
      Type.Object({ revoked: Type.Literal(true) }, { additionalProperties: false }),
    ],
    { $id: options('firm-invitation').$id },
  ),
  'auth-login': Type.Object(
    { redirectTo: Type.String({ minLength: 1, maxLength: 8192 }) },
    options('auth-login'),
  ),
  'auth-logout': Type.Object({ signedOut: Type.Literal(true) }, options('auth-logout')),
  matter: MatterSchema,
  'create-matter-input': CreateMatterInputSchema,
  'upload-document-input': UploadDocumentInputSchema,
  'document-summary': DocumentSummarySchema,
  'document-detail': DocumentDetailSchema,
  'fidelity-workspace': Type.Object(
    {
      document: Type.Ref(DocumentDetailSchema),
      binding: Type.Ref(FidelityBindingSchema),
      records: Type.Array(Type.Ref(FidelityReviewSchema), { maxItems: 100 }),
    },
    options('fidelity-workspace'),
  ),
  'fidelity-export': Type.Object(
    {
      schemaVersion: Type.Literal(1),
      kind: Type.Literal('web-extraction-fidelity-export'),
      exportedAt: Timestamp(),
      exportedBy: Uuid(),
      document: Type.Ref(DocumentDetailSchema),
      binding: Type.Ref(FidelityBindingSchema),
      records: Type.Array(Type.Ref(FidelityReviewSchema), { maxItems: 100 }),
      historySha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
      semantics: Type.Object(
        {
          history: Type.Literal('complete-authorized-source-history-at-export'),
          authority: Type.Literal('authenticated-source-read-at-export-not-offline-authority'),
          integrity: Type.Literal('content-digest-not-signature'),
          admission: Type.Literal('not-assessed'),
        },
        { additionalProperties: false },
      ),
      sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
    },
    options('fidelity-export'),
  ),
  'create-evidence-input': CreateEvidenceInputSchema,
  session: Type.Object(
    {
      mode: AuthenticationModeSchema,
      account: Type.Optional(
        Type.Object(
          { firm: Type.String(), admin: Type.Boolean(), email: Type.String() },
          { additionalProperties: false },
        ),
      ),
      principal: Type.Ref(PrincipalSchema),
      expiresAt: Timestamp(),
    },
    options('session'),
  ),
  'matter-list': Type.Object(
    { matters: Type.Array(Type.Ref(MatterSchema)) },
    options('matter-list'),
  ),
  'matter-response': Type.Object({ matter: Type.Ref(MatterSchema) }, options('matter-response')),
  'matter-home': Type.Object(
    {
      matter: Type.Ref(MatterSchema),
      observedAt: Timestamp(),
      scope: Type.Literal('current-principal-authorized-rows'),
      limit: Type.Literal(5),
      files: Type.Object(
        {
          total: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
          items: Type.Array(Type.Ref(DocumentSummarySchema), { maxItems: 5 }),
        },
        { additionalProperties: false },
      ),
      reviews: Type.Object(
        {
          total: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
          items: Type.Array(Type.Ref(ReviewCaseSchema), { maxItems: 5 }),
        },
        { additionalProperties: false },
      ),
      ingestions: Type.Object(
        {
          total: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
          items: Type.Array(Type.Ref(IngestionJobSchema), { maxItems: 5 }),
        },
        { additionalProperties: false },
      ),
    },
    options('matter-home'),
  ),
  'document-list': Type.Object(
    { documents: Type.Array(Type.Ref(DocumentSummarySchema)) },
    options('document-list'),
  ),
  'document-response': Type.Object(
    { document: Type.Ref(DocumentDetailSchema) },
    options('document-response'),
  ),
  'evidence-list': Type.Object(
    { spans: Type.Array(Type.Ref(SourceSpanSchema)) },
    options('evidence-list'),
  ),
  'evidence-response': Type.Object(
    { evidence: Type.Ref(SourceSpanSchema) },
    options('evidence-response'),
  ),
});
export type WorkspaceContractName = keyof typeof workspaceWireSchemas;
export type WorkspaceContract<N extends WorkspaceContractName> = Static<
  (typeof workspaceWireSchemas)[N]
>;
export type Matter = Static<typeof MatterSchema>;
export type Principal = Static<typeof PrincipalSchema>;
export type DocumentSummary = Static<typeof DocumentSummarySchema>;
export type DocumentDetail = Static<typeof DocumentDetailSchema>;
export type CreateMatterInput = Static<typeof CreateMatterInputSchema>;
export type UploadDocumentInput = Static<typeof UploadDocumentInputSchema>;

export type IngestionJob = Static<typeof IngestionJobSchema>;

export type FidelityWorkspace = Static<(typeof workspaceWireSchemas)['fidelity-workspace']>;
export type FidelityExport = Static<(typeof workspaceWireSchemas)['fidelity-export']>;
export type MatterHome = Static<(typeof workspaceWireSchemas)['matter-home']>;
