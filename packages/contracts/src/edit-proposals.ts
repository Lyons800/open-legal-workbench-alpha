import { Type, type Static } from '@sinclair/typebox';
import { SourceSpanSchema } from './evidence.js';
import { ReviewCaseSchema } from './reviews.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Revision = () => Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const Version = () => Type.Integer({ minimum: 1, maximum: 500 });
const Text = (maximum: number) => Type.String({ minLength: 1, maxLength: maximum, pattern: '\\S' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
const Attribution = {
  createdBy: Uuid(),
  createdAt: Type.String({ format: 'date-time' }),
  reviewRevision: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
};

/** Frozen extraction-text target. It is not an editable DOCX location. */
export const EditProposalSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    reviewId: Uuid(),
    findingId: Uuid(),
    findingContentVersion: Type.Literal(1),
    inputSetSha256: Sha256(),
    target: Type.Ref(SourceSpanSchema),
    ...Attribution,
  },
  options('edit-proposal'),
);
export const EditProposalVersionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    proposalId: Uuid(),
    reviewId: Uuid(),
    inputSetSha256: Sha256(),
    contentVersion: Version(),
    replacementText: Type.String({ maxLength: 12_000 }),
    replacementSha256: Sha256(),
    rationale: Text(4_000),
    ...Attribution,
  },
  options('edit-proposal-version'),
);
export const EditProposalDispositionSchema = Type.Union([
  Type.Literal('unreviewed'),
  Type.Literal('accepted'),
  Type.Literal('rejected'),
]);
export const EditProposalDecisionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    proposalId: Uuid(),
    reviewId: Uuid(),
    inputSetSha256: Sha256(),
    proposalContentVersion: Version(),
    disposition: EditProposalDispositionSchema,
    note: Type.Optional(Text(2_000)),
    ...Attribution,
  },
  options('edit-proposal-decision'),
);
export const EditProposalWorkspaceSchema = Type.Object(
  {
    review: Type.Ref(ReviewCaseSchema),
    proposals: Type.Array(Type.Ref(EditProposalSchema), { maxItems: 100 }),
    versions: Type.Array(Type.Ref(EditProposalVersionSchema), { maxItems: 500 }),
    decisions: Type.Array(Type.Ref(EditProposalDecisionSchema), { maxItems: 1_000 }),
  },
  options('edit-proposal-workspace'),
);
export const EditProposalReceiptSchema = Type.Object(
  {
    operationId: Uuid(),
    proposalId: Uuid(),
    contentVersion: Version(),
    reviewRevision: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  },
  options('edit-proposal-receipt'),
);
const Content = { replacementText: Type.String({ maxLength: 12_000 }), rationale: Text(4_000) };
const Command = { operationId: Uuid(), expectedRevision: Revision() };
export const CreateEditProposalInputSchema = Type.Object(
  { ...Command, findingId: Uuid(), spanId: Uuid(), ...Content },
  options('create-edit-proposal-input'),
);
export const ReviseEditProposalInputSchema = Type.Object(
  { ...Command, expectedContentVersion: Version(), ...Content },
  options('revise-edit-proposal-input'),
);
export const RecordEditProposalDecisionInputSchema = Type.Object(
  {
    ...Command,
    proposalContentVersion: Version(),
    disposition: EditProposalDispositionSchema,
    note: Type.Optional(Text(2_000)),
  },
  options('record-edit-proposal-decision-input'),
);
export const editProposalWireSchemas = Object.freeze({
  'edit-proposal': EditProposalSchema,
  'edit-proposal-version': EditProposalVersionSchema,
  'edit-proposal-decision': EditProposalDecisionSchema,
  'edit-proposal-workspace': EditProposalWorkspaceSchema,
  'edit-proposal-receipt': EditProposalReceiptSchema,
  'create-edit-proposal-input': CreateEditProposalInputSchema,
  'revise-edit-proposal-input': ReviseEditProposalInputSchema,
  'record-edit-proposal-decision-input': RecordEditProposalDecisionInputSchema,
  'edit-proposal-workspace-response': Type.Object(
    { workspace: Type.Ref(EditProposalWorkspaceSchema) },
    options('edit-proposal-workspace-response'),
  ),
  'edit-proposal-mutation-response': Type.Object(
    {
      workspace: Type.Ref(EditProposalWorkspaceSchema),
      receipt: Type.Ref(EditProposalReceiptSchema),
    },
    options('edit-proposal-mutation-response'),
  ),
});
export type EditProposal = Static<typeof EditProposalSchema>;
export type EditProposalVersion = Static<typeof EditProposalVersionSchema>;
export type EditProposalDecision = Static<typeof EditProposalDecisionSchema>;
export type EditProposalDisposition = Static<typeof EditProposalDispositionSchema>;
export type EditProposalWorkspace = Static<typeof EditProposalWorkspaceSchema>;
export type EditProposalReceipt = Static<typeof EditProposalReceiptSchema>;
export type CreateEditProposalInput = Static<typeof CreateEditProposalInputSchema>;
export type ReviseEditProposalInput = Static<typeof ReviseEditProposalInputSchema>;
export type RecordEditProposalDecisionInput = Static<typeof RecordEditProposalDecisionInputSchema>;
export type EditProposalMutation = {
  workspace: EditProposalWorkspace;
  receipt: EditProposalReceipt;
};
