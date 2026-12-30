import { Type, type Static } from '@sinclair/typebox';
import { ReviewInputDocumentSchema } from './reviews.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maximum: number, nonblank = false) =>
  Type.String({
    ...(nonblank ? { minLength: 1 } : {}),
    maxLength: maximum,
    pattern: nonblank
      ? '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$'
      : '^[^\\u0000\\uD800-\\uDFFF]*$',
  });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
const Closed = { additionalProperties: false };
const Sources = () =>
  Type.Array(Type.Ref(ReviewInputDocumentSchema), { maxItems: 8, uniqueItems: true });
const criterionCommon = { id: Uuid(), question: Text(2_000, true) };
export const ReviewTableCriterionSchema = Type.Union(
  [
    ...(['text', 'boolean', 'date'] as const).map((answerType) =>
      Type.Object({ ...criterionCommon, answerType: Type.Literal(answerType) }, Closed),
    ),
    Type.Object(
      {
        ...criterionCommon,
        answerType: Type.Literal('choice'),
        choices: Type.Array(Text(120, true), { minItems: 2, maxItems: 20, uniqueItems: true }),
      },
      Closed,
    ),
  ],
  { $id: 'urn:open-legal-workbench:review-table-criterion:1' },
);
const Criteria = () =>
  Type.Array(Type.Ref(ReviewTableCriterionSchema), {
    minItems: 1,
    maxItems: 10,
    uniqueItems: true,
  });
export const ReviewCriteriaSetSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    title: Text(200, true),
    sourceDocuments: Sources(),
    latestVersion: Type.Integer({ minimum: 1, maximum: 30 }),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('review-criteria-set'),
);
export const ReviewCriteriaVersionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    setId: Uuid(),
    matterId: Uuid(),
    version: Type.Integer({ minimum: 1, maximum: 30 }),
    title: Text(200, true),
    instructions: Text(4_000),
    provenance: Text(2_000, true),
    criteria: Criteria(),
    sourceDocuments: Sources(),
    sha256: Digest(),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('review-criteria-version'),
);
export const ReviewCriteriaDetailSchema = Type.Object(
  {
    set: Type.Ref(ReviewCriteriaSetSchema),
    versions: Type.Array(Type.Ref(ReviewCriteriaVersionSchema), { minItems: 1, maxItems: 30 }),
  },
  options('review-criteria-detail'),
);
const authoredCriteria = {
  title: Text(200, true),
  instructions: Text(4_000),
  provenance: Text(2_000, true),
  criteria: Criteria(),
};
export const CreateReviewCriteriaInputSchema = Type.Object(
  {
    setId: Uuid(),
    operationId: Uuid(),
    ...authoredCriteria,
    sourceDocumentIds: Type.Array(Uuid(), { maxItems: 8, uniqueItems: true }),
  },
  options('create-review-criteria-input'),
);
export const ReviseReviewCriteriaInputSchema = Type.Object(
  {
    operationId: Uuid(),
    expectedVersion: Type.Integer({ minimum: 1, maximum: 30 }),
    ...authoredCriteria,
  },
  options('revise-review-criteria-input'),
);
export const ReviewTableSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    title: Text(200, true),
    inputDocuments: Type.Array(Type.Ref(ReviewInputDocumentSchema), {
      minItems: 1,
      maxItems: 8,
      uniqueItems: true,
    }),
    criteriaSetId: Uuid(),
    criteriaVersion: Type.Integer({ minimum: 1, maximum: 30 }),
    criteriaSha256: Digest(),
    inputSetSha256: Digest(),
    revision: Type.Integer({ minimum: 0, maximum: 8_000 }),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('review-table'),
);
export const CreateReviewTableInputSchema = Type.Object(
  {
    tableId: Uuid(),
    operationId: Uuid(),
    title: Text(200, true),
    criteriaSetId: Uuid(),
    criteriaVersion: Type.Integer({ minimum: 1, maximum: 30 }),
    documentIds: Type.Array(Uuid(), { minItems: 1, maxItems: 8, uniqueItems: true }),
  },
  options('create-review-table-input'),
);
export const ReviewTableValueSchema = Type.Union([
  Type.Object({ type: Type.Literal('text'), text: Text(4_000, true) }, Closed),
  Type.Object({ type: Type.Literal('boolean'), boolean: Type.Boolean() }, Closed),
  Type.Object(
    {
      type: Type.Literal('date'),
      date: Type.String({ format: 'date', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' }),
    },
    Closed,
  ),
  Type.Object({ type: Type.Literal('choice'), choice: Text(120, true) }, Closed),
]);
const AuthoredAnswerSchema = Type.Union([
  Type.Object(
    {
      state: Type.Literal('answered'),
      value: ReviewTableValueSchema,
      spanIds: Type.Array(Uuid(), { minItems: 1, maxItems: 8, uniqueItems: true }),
      rationale: Text(4_000),
    },
    Closed,
  ),
  Type.Object({ state: Type.Literal('not-found'), rationale: Text(4_000, true) }, Closed),
  Type.Object({ state: Type.Literal('interpretation'), rationale: Text(4_000, true) }, Closed),
]);
export const ReviewTableAnswerSchema = Type.Union([
  Type.Object({ state: Type.Literal('unanswered') }, Closed),
  AuthoredAnswerSchema,
]);
const Disposition = () =>
  Type.Union([Type.Literal('accepted'), Type.Literal('rejected'), Type.Literal('needs-review')]);
export const ReviewTableCellSchema = Type.Object(
  {
    rowDocumentVersionId: Uuid(),
    criterionId: Uuid(),
    revision: Type.Integer({ minimum: 0, maximum: 100 }),
    answerVersion: Type.Integer({ minimum: 0, maximum: 100 }),
    answer: ReviewTableAnswerSchema,
    decision: Type.Union([
      Type.Null(),
      Type.Object(
        {
          answerVersion: Type.Integer({ minimum: 1, maximum: 100 }),
          disposition: Disposition(),
          note: Text(2_000),
          createdBy: Uuid(),
          createdAt: Timestamp(),
        },
        Closed,
      ),
    ]),
    locked: Type.Boolean(),
    updatedBy: Type.Union([Uuid(), Type.Null()]),
    updatedAt: Type.Union([Timestamp(), Type.Null()]),
  },
  options('review-table-cell'),
);
const changeCommon = {
  operationId: Uuid(),
  expectedRevision: Type.Integer({ minimum: 0, maximum: 100 }),
};
export const ChangeReviewTableCellInputSchema = Type.Union(
  [
    Type.Object(
      { ...changeCommon, kind: Type.Literal('answer'), answer: AuthoredAnswerSchema },
      Closed,
    ),
    Type.Object({ ...changeCommon, kind: Type.Literal('clear') }, Closed),
    Type.Object(
      {
        ...changeCommon,
        kind: Type.Literal('decision'),
        expectedAnswerVersion: Type.Integer({ minimum: 1, maximum: 100 }),
        disposition: Disposition(),
        note: Text(2_000),
      },
      Closed,
    ),
    Type.Object({ ...changeCommon, kind: Type.Literal('lock'), locked: Type.Boolean() }, Closed),
  ],
  { $id: 'urn:open-legal-workbench:change-review-table-cell-input:1' },
);
export const ReviewTableDetailSchema = Type.Object(
  {
    table: Type.Ref(ReviewTableSchema),
    criteriaVersion: Type.Ref(ReviewCriteriaVersionSchema),
    cells: Type.Array(Type.Ref(ReviewTableCellSchema), { minItems: 1, maxItems: 80 }),
  },
  options('review-table-detail'),
);
export const ReviewTableCellEventSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    tableId: Uuid(),
    kind: Type.Union(
      (['answer', 'clear', 'decision', 'lock'] as const).map((kind) => Type.Literal(kind)),
    ),
    cell: Type.Ref(ReviewTableCellSchema),
    createdBy: Uuid(),
    createdAt: Timestamp(),
  },
  options('review-table-cell-event'),
);
const criteriaReceipt = Type.Object(
  {
    kind: Type.Literal('criteria'),
    operationId: Uuid(),
    resourceId: Uuid(),
    appliedRevision: Type.Integer({ minimum: 1, maximum: 30 }),
  },
  Closed,
);
const tableReceipt = Type.Union([
  Type.Object(
    {
      kind: Type.Literal('table'),
      operationId: Uuid(),
      resourceId: Uuid(),
      appliedRevision: Type.Literal(0),
    },
    Closed,
  ),
  Type.Object(
    {
      kind: Type.Literal('cell'),
      operationId: Uuid(),
      resourceId: Uuid(),
      rowDocumentVersionId: Uuid(),
      criterionId: Uuid(),
      appliedRevision: Type.Integer({ minimum: 1, maximum: 100 }),
    },
    Closed,
  ),
]);
const listMetadata = {
  scope: Type.Literal('current-principal-authorized'),
  limit: Type.Literal(100),
  hasMore: Type.Boolean(),
  observedAt: Timestamp(),
};
/** A read projection of existing matter criteria; this grants no publication or reuse rights. */
export const LibraryCriteriaItemSchema = Type.Object(
  {
    matterId: Uuid(),
    matterTitle: Type.String({ minLength: 1, maxLength: 180 }),
    criteriaSetId: Uuid(),
    title: Text(200, true),
    version: Type.Integer({ minimum: 1, maximum: 30 }),
    sha256: Digest(),
    questionCount: Type.Integer({ minimum: 1, maximum: 10 }),
    sourceCount: Type.Integer({ minimum: 0, maximum: 8 }),
    updatedAt: Timestamp(),
  },
  options('library-criteria-item'),
);
export const LibraryCriteriaListSchema = Type.Object(
  {
    items: Type.Array(Type.Ref(LibraryCriteriaItemSchema), { maxItems: 100 }),
    ...listMetadata,
  },
  options('library-criteria-list'),
);
export const LibraryCriteriaResponseSchema = Type.Object(
  {
    matterId: Uuid(),
    matterTitle: Type.String({ minLength: 1, maxLength: 180 }),
    criteria: Type.Ref(ReviewCriteriaDetailSchema),
  },
  options('library-criteria-response'),
);
export const reviewTableWireSchemas = Object.freeze({
  'library-criteria-item': LibraryCriteriaItemSchema,
  'library-criteria-list': LibraryCriteriaListSchema,
  'library-criteria-response': LibraryCriteriaResponseSchema,
  'review-table-criterion': ReviewTableCriterionSchema,
  'review-criteria-set': ReviewCriteriaSetSchema,
  'review-criteria-version': ReviewCriteriaVersionSchema,
  'review-criteria-detail': ReviewCriteriaDetailSchema,
  'create-review-criteria-input': CreateReviewCriteriaInputSchema,
  'revise-review-criteria-input': ReviseReviewCriteriaInputSchema,
  'review-criteria-list': Type.Object(
    { sets: Type.Array(Type.Ref(ReviewCriteriaSetSchema), { maxItems: 100 }), ...listMetadata },
    options('review-criteria-list'),
  ),
  'review-criteria-response': Type.Object(
    { criteria: Type.Ref(ReviewCriteriaDetailSchema) },
    options('review-criteria-response'),
  ),
  'review-criteria-mutation': Type.Object(
    {
      criteria: Type.Ref(ReviewCriteriaDetailSchema),
      receipt: criteriaReceipt,
      replay: Type.Boolean(),
    },
    options('review-criteria-mutation'),
  ),
  'review-table': ReviewTableSchema,
  'create-review-table-input': CreateReviewTableInputSchema,
  'review-table-cell': ReviewTableCellSchema,
  'change-review-table-cell-input': ChangeReviewTableCellInputSchema,
  'review-table-detail': ReviewTableDetailSchema,
  'review-table-list': Type.Object(
    { tables: Type.Array(Type.Ref(ReviewTableSchema), { maxItems: 100 }), ...listMetadata },
    options('review-table-list'),
  ),
  'review-table-response': Type.Object(
    { table: Type.Ref(ReviewTableDetailSchema) },
    options('review-table-response'),
  ),
  'review-table-mutation': Type.Object(
    { table: Type.Ref(ReviewTableDetailSchema), receipt: tableReceipt, replay: Type.Boolean() },
    options('review-table-mutation'),
  ),
  'review-table-cell-event': ReviewTableCellEventSchema,
  'review-table-cell-history': Type.Object(
    {
      tableId: Uuid(),
      rowDocumentVersionId: Uuid(),
      criterionId: Uuid(),
      events: Type.Array(Type.Ref(ReviewTableCellEventSchema), { maxItems: 100 }),
    },
    options('review-table-cell-history'),
  ),
});
export type ReviewTableCriterion = Static<typeof ReviewTableCriterionSchema>;
export type ReviewCriteriaSet = Static<typeof ReviewCriteriaSetSchema>;
export type ReviewCriteriaVersion = Static<typeof ReviewCriteriaVersionSchema>;
export type ReviewCriteriaDetail = Static<typeof ReviewCriteriaDetailSchema>;
export type CreateReviewCriteriaInput = Static<typeof CreateReviewCriteriaInputSchema>;
export type ReviseReviewCriteriaInput = Static<typeof ReviseReviewCriteriaInputSchema>;
export type ReviewTable = Static<typeof ReviewTableSchema>;
export type CreateReviewTableInput = Static<typeof CreateReviewTableInputSchema>;
export type ReviewTableAnswer = Static<typeof ReviewTableAnswerSchema>;
export type ReviewTableValue = Static<typeof ReviewTableValueSchema>;
export type ReviewTableCell = Static<typeof ReviewTableCellSchema>;
export type ChangeReviewTableCellInput = Static<typeof ChangeReviewTableCellInputSchema>;
export type ReviewTableDetail = Static<typeof ReviewTableDetailSchema>;
export type ReviewTableCellEvent = Static<typeof ReviewTableCellEventSchema>;
export type ReviewTableCellHistory = Static<
  (typeof reviewTableWireSchemas)['review-table-cell-history']
>;
export type ReviewCriteriaList = Static<(typeof reviewTableWireSchemas)['review-criteria-list']>;
export type ReviewTableList = Static<(typeof reviewTableWireSchemas)['review-table-list']>;
export type ReviewCriteriaMutation = Static<
  (typeof reviewTableWireSchemas)['review-criteria-mutation']
>;
export type ReviewTableMutation = Static<(typeof reviewTableWireSchemas)['review-table-mutation']>;
export type LibraryCriteriaItem = Static<typeof LibraryCriteriaItemSchema>;
export type LibraryCriteriaList = Static<typeof LibraryCriteriaListSchema>;
export type LibraryCriteriaResponse = Static<typeof LibraryCriteriaResponseSchema>;
