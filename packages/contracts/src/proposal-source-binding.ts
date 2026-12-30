import { Type, type Static } from '@sinclair/typebox';
import { SourceSpanSchema } from './evidence.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Offset = () => Type.Integer({ minimum: 0, maximum: 2_097_152 });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
export const ProposalBindingTargetSchema = Type.Object(
  {
    partUri: Type.Literal('/word/document.xml'),
    path: Type.Array(
      Type.Object(
        {
          namespaceUri: Type.Literal(
            'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
          ),
          localName: Type.Union([
            Type.Literal('document'),
            Type.Literal('body'),
            Type.Literal('p'),
          ]),
          sameNameIndex: Type.Integer({ minimum: 1, maximum: 100_000 }),
        },
        { additionalProperties: false },
      ),
      { minItems: 3, maxItems: 3 },
    ),
    paragraphStartByte: Offset(),
    paragraphEndByte: Offset(),
    startByte: Offset(),
    endByte: Offset(),
    paragraphTextSha256: Sha256(),
    nodeSha256: Sha256(),
  },
  options('proposal-binding-target'),
);
export const ProposalBindingUnsupportedReasonSchema = Type.Union([
  Type.Literal('non_docx'),
  Type.Literal('unsupported_extractor'),
  Type.Literal('extraction_reproduction_mismatch'),
  Type.Literal('protected_document'),
  Type.Literal('unsupported_target'),
  Type.Literal('generated_boundary'),
  Type.Literal('unsupported_replacement'),
]);
const common = {
  schemaVersion: Type.Literal(1),
  reviewId: Uuid(),
  reviewRevision: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
  proposalId: Uuid(),
  proposalVersionId: Uuid(),
  proposalContentVersion: Type.Integer({ minimum: 1, maximum: 500 }),
  inputSetSha256: Sha256(),
  sourceSpan: Type.Ref(SourceSpanSchema),
  replacementSha256: Sha256(),
  profileId: Type.Literal('stdlib-main-single-run-v1'),
  profileSha256: Type.Literal('c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea'),
};
/** Separate bounded subprocess protocol; never returned wholesale by the HTTP inspection. */
export const ProposalBindingProjectionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    profileId: Type.Literal('stdlib-main-single-run-v1'),
    profileSha256: Type.Literal('c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea'),
    inputSha256: Sha256(),
    extraction: Type.Object(
      {
        normalizedText: Type.String({ maxLength: 2_097_152 }),
        warnings: Type.Array(Type.String({ pattern: '^[A-Z_]{1,128}$' }), { maxItems: 32 }),
        extractorId: Type.Literal('open-legal-workbench-stdlib-text'),
        extractorVersion: Type.Literal('1.0.0'),
      },
      { additionalProperties: false },
    ),
    selection: Type.Union([
      Type.Object(
        {
          status: Type.Literal('resolved'),
          target: Type.Ref(ProposalBindingTargetSchema),
          paragraphText: Type.String({ maxLength: 65_536 }),
        },
        { additionalProperties: false },
      ),
      Type.Object(
        {
          status: Type.Literal('unsupported'),
          reason: Type.Union([
            Type.Literal('protected_document'),
            Type.Literal('unsupported_target'),
            Type.Literal('generated_boundary'),
          ]),
        },
        { additionalProperties: false },
      ),
    ]),
  },
  options('proposal-binding-projection'),
);
/** A read-time observation; it grants no editing, preparation or artifact authority. */
export const ProposalSourceBindingInspectionSchema = Type.Union(
  [
    Type.Object(
      {
        ...common,
        status: Type.Literal('resolved'),
        target: Type.Ref(ProposalBindingTargetSchema),
      },
      { additionalProperties: false },
    ),
    Type.Object(
      {
        ...common,
        status: Type.Literal('unsupported'),
        reason: ProposalBindingUnsupportedReasonSchema,
      },
      { additionalProperties: false },
    ),
  ],
  { $id: 'urn:open-legal-workbench:proposal-source-binding-inspection:1' },
);
export const ProposalSourceBindingResponseSchema = Type.Object(
  {
    inspection: Type.Ref(ProposalSourceBindingInspectionSchema),
  },
  options('proposal-source-binding-response'),
);
export const proposalSourceBindingWireSchemas = {
  'proposal-binding-target': ProposalBindingTargetSchema,
  'proposal-binding-projection': ProposalBindingProjectionSchema,
  'proposal-source-binding-inspection': ProposalSourceBindingInspectionSchema,
  'proposal-source-binding-response': ProposalSourceBindingResponseSchema,
};
export type ProposalBindingTarget = Static<typeof ProposalBindingTargetSchema>;
export type ProposalBindingProjection = Static<typeof ProposalBindingProjectionSchema>;
export type ProposalBindingUnsupportedReason = Static<
  typeof ProposalBindingUnsupportedReasonSchema
>;
export type ProposalSourceBindingInspection = Static<typeof ProposalSourceBindingInspectionSchema>;
export type ProposalSourceBindingResponse = Static<typeof ProposalSourceBindingResponseSchema>;
