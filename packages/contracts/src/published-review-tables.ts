import { Type, type Static } from '@sinclair/typebox';
import { DocumentSummarySchema } from './document-schemas.js';
import { FirmCriteriaAdoptionSchema } from './firm-criteria.js';
import { ReviewInputDocumentSchema } from './reviews.js';
import { ReviewTableDetailSchema, ReviewTableSchema } from './review-tables.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Closed = { additionalProperties: false };
const options = (name: string) => ({ ...Closed, $id: `urn:open-legal-workbench:${name}:1` });
export const CreatePublishedReviewTableInputSchema = Type.Object(
  {
    operationId: Uuid(),
    adoptionOperationId: Uuid(),
    tableId: Uuid(),
    criteriaSetId: Uuid(),
    title: ReviewTableSchema.properties.title,
    itemId: Uuid(),
    itemVersion: Type.Integer({ minimum: 1, maximum: 30 }),
    itemSha256: Digest(),
    inputDocuments: Type.Array(Type.Ref(ReviewInputDocumentSchema), {
      minItems: 1,
      maxItems: 8,
      uniqueItems: true,
    }),
  },
  options('create-published-review-table-input'),
);
export const PublishedReviewTableMutationSchema = Type.Object(
  {
    table: Type.Ref(ReviewTableDetailSchema),
    origin: Type.Ref(FirmCriteriaAdoptionSchema),
    criteriaReceipt: Type.Object(
      {
        kind: Type.Literal('criteria'),
        operationId: Uuid(),
        resourceId: Uuid(),
        appliedRevision: Type.Literal(1),
      },
      Closed,
    ),
    receipt: Type.Object(
      {
        kind: Type.Literal('table'),
        operationId: Uuid(),
        resourceId: Uuid(),
        appliedRevision: Type.Literal(0),
      },
      Closed,
    ),
    replay: Type.Boolean(),
  },
  options('published-review-table-mutation'),
);
export const ReviewTableInputListSchema = Type.Object(
  {
    matterId: Uuid(),
    items: Type.Array(
      Type.Object(
        { document: Type.Ref(DocumentSummarySchema), input: Type.Ref(ReviewInputDocumentSchema) },
        Closed,
      ),
      { maxItems: 100 },
    ),
    scope: Type.Literal('current-principal-authorized'),
    limit: Type.Literal(100),
    hasMore: Type.Boolean(),
    observedAt: Type.String({ format: 'date-time' }),
  },
  options('review-table-input-list'),
);
export const publishedReviewTableWireSchemas = Object.freeze({
  'create-published-review-table-input': CreatePublishedReviewTableInputSchema,
  'published-review-table-mutation': PublishedReviewTableMutationSchema,
  'review-table-input-list': ReviewTableInputListSchema,
});
export type CreatePublishedReviewTableInput = Static<typeof CreatePublishedReviewTableInputSchema>;
export type PublishedReviewTableMutation = Static<typeof PublishedReviewTableMutationSchema>;
export type ReviewTableInputList = Static<typeof ReviewTableInputListSchema>;
