import { Type, type Static } from '@sinclair/typebox';
import { ReviewCriteriaDetailSchema, ReviewTableCriterionSchema } from './review-tables.js';
const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maxLength: number, required = false) =>
  Type.String({
    maxLength,
    ...(required ? { minLength: 1 } : {}),
    pattern: required
      ? '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$'
      : '^[^\\u0000\\uD800-\\uDFFF]*$',
  });
const Closed = { additionalProperties: false };
const options = (name: string) => ({ ...Closed, $id: `urn:open-legal-workbench:${name}:1` });
const Revision = () => Type.Integer({ minimum: 1, maximum: 100 });
const Version = () => Type.Integer({ minimum: 1, maximum: 30 });
const Authored = {
  title: Text(200, true),
  instructions: Text(4_000),
  provenance: Text(2_000, true),
  permissionStatement: Text(2_000, true),
  criteria: Type.Array(Type.Ref(ReviewTableCriterionSchema), { minItems: 1, maxItems: 10 }),
};
const State = () => Type.Union([Type.Literal('published'), Type.Literal('withdrawn')]);
export const FirmCriteriaVersionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    itemId: Uuid(),
    firmId: Uuid(),
    version: Version(),
    ...Authored,
    authorship: Type.Literal('independently-authored-source-free'),
    sourceDocuments: Type.Array(Type.Never(), { maxItems: 0 }),
    sha256: Digest(),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('firm-criteria-version'),
);
export const FirmCriteriaPublicationSchema = Type.Object(
  {
    version: Version(),
    sha256: Digest(),
    status: State(),
    revision: Revision(),
    note: Text(2_000),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('firm-criteria-publication'),
);
export const FirmCriteriaItemSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    firmId: Uuid(),
    revision: Revision(),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('firm-criteria-item'),
);
export const FirmCriteriaDetailSchema = Type.Object(
  {
    item: Type.Ref(FirmCriteriaItemSchema),
    versions: Type.Array(Type.Ref(FirmCriteriaVersionSchema), { minItems: 1, maxItems: 30 }),
    publications: Type.Array(Type.Ref(FirmCriteriaPublicationSchema), {
      minItems: 1,
      maxItems: 30,
    }),
    history: Type.Array(Type.Ref(FirmCriteriaPublicationSchema), { minItems: 1, maxItems: 100 }),
    canPublish: Type.Boolean(),
  },
  options('firm-criteria-detail'),
);
export const PublishFirmCriteriaInputSchema = Type.Object(
  { itemId: Uuid(), operationId: Uuid(), ...Authored, authorshipAttested: Type.Literal(true) },
  options('publish-firm-criteria-input'),
);
export const PublishFirmCriteriaVersionInputSchema = Type.Object(
  {
    operationId: Uuid(),
    expectedRevision: Revision(),
    ...Authored,
    authorshipAttested: Type.Literal(true),
  },
  options('publish-firm-criteria-version-input'),
);
export const WithdrawFirmCriteriaInputSchema = Type.Object(
  {
    operationId: Uuid(),
    expectedRevision: Revision(),
    version: Version(),
    sha256: Digest(),
    note: Text(2_000, true),
  },
  options('withdraw-firm-criteria-input'),
);
export const AdoptFirmCriteriaInputSchema = Type.Object(
  { setId: Uuid(), operationId: Uuid(), itemId: Uuid(), version: Version(), sha256: Digest() },
  options('adopt-firm-criteria-input'),
);
export const FirmCriteriaAdoptionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    firmId: Uuid(),
    matterId: Uuid(),
    criteriaSetId: Uuid(),
    criteriaVersion: Type.Literal(1),
    criteriaSha256: Digest(),
    itemId: Uuid(),
    itemVersion: Version(),
    itemSha256: Digest(),
    adoptedBy: Uuid(),
    adoptedAt: Timestamp(),
  },
  options('firm-criteria-adoption'),
);
const Receipt = Type.Object(
  {
    operationId: Uuid(),
    itemId: Uuid(),
    version: Version(),
    sha256: Digest(),
    appliedRevision: Revision(),
  },
  Closed,
);
export const firmCriteriaWireSchemas = Object.freeze({
  'firm-criteria-version': FirmCriteriaVersionSchema,
  'firm-criteria-publication': FirmCriteriaPublicationSchema,
  'firm-criteria-item': FirmCriteriaItemSchema,
  'firm-criteria-detail': FirmCriteriaDetailSchema,
  'publish-firm-criteria-input': PublishFirmCriteriaInputSchema,
  'publish-firm-criteria-version-input': PublishFirmCriteriaVersionInputSchema,
  'withdraw-firm-criteria-input': WithdrawFirmCriteriaInputSchema,
  'adopt-firm-criteria-input': AdoptFirmCriteriaInputSchema,
  'firm-criteria-adoption': FirmCriteriaAdoptionSchema,
  'firm-criteria-list': Type.Object(
    {
      items: Type.Array(
        Type.Object(
          {
            itemId: Uuid(),
            title: Text(200, true),
            version: Version(),
            sha256: Digest(),
            status: State(),
            revision: Revision(),
            updatedAt: Timestamp(),
          },
          Closed,
        ),
        { maxItems: 100 },
      ),
      canPublish: Type.Boolean(),
      scope: Type.Literal('current-principal-authorized'),
      limit: Type.Literal(100),
      hasMore: Type.Boolean(),
      observedAt: Timestamp(),
    },
    options('firm-criteria-list'),
  ),
  'firm-criteria-response': Type.Object(
    { firmCriteria: Type.Ref(FirmCriteriaDetailSchema) },
    options('firm-criteria-response'),
  ),
  'firm-criteria-mutation': Type.Object(
    { firmCriteria: Type.Ref(FirmCriteriaDetailSchema), receipt: Receipt, replay: Type.Boolean() },
    options('firm-criteria-mutation'),
  ),
  'firm-criteria-adoption-mutation': Type.Object(
    {
      criteria: Type.Ref(ReviewCriteriaDetailSchema),
      origin: Type.Ref(FirmCriteriaAdoptionSchema),
      receipt: Type.Object(
        {
          kind: Type.Literal('criteria'),
          operationId: Uuid(),
          resourceId: Uuid(),
          appliedRevision: Type.Literal(1),
        },
        Closed,
      ),
      replay: Type.Boolean(),
    },
    options('firm-criteria-adoption-mutation'),
  ),
  'firm-criteria-adoption-response': Type.Object(
    { origin: Type.Union([Type.Ref(FirmCriteriaAdoptionSchema), Type.Null()]) },
    options('firm-criteria-adoption-response'),
  ),
});
export type FirmCriteriaVersion = Static<typeof FirmCriteriaVersionSchema>;
export type FirmCriteriaPublication = Static<typeof FirmCriteriaPublicationSchema>;
export type FirmCriteriaItem = Static<typeof FirmCriteriaItemSchema>;
export type FirmCriteriaDetail = Static<typeof FirmCriteriaDetailSchema>;
export type PublishFirmCriteriaInput = Static<typeof PublishFirmCriteriaInputSchema>;
export type PublishFirmCriteriaVersionInput = Static<typeof PublishFirmCriteriaVersionInputSchema>;
export type WithdrawFirmCriteriaInput = Static<typeof WithdrawFirmCriteriaInputSchema>;
export type AdoptFirmCriteriaInput = Static<typeof AdoptFirmCriteriaInputSchema>;
export type FirmCriteriaAdoption = Static<typeof FirmCriteriaAdoptionSchema>;
export type FirmCriteriaList = Static<(typeof firmCriteriaWireSchemas)['firm-criteria-list']>;
export type FirmCriteriaMutation = Static<
  (typeof firmCriteriaWireSchemas)['firm-criteria-mutation']
>;
export type FirmCriteriaAdoptionMutation = Static<
  (typeof firmCriteriaWireSchemas)['firm-criteria-adoption-mutation']
>;
