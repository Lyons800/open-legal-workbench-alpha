import { Type, type Static } from '@sinclair/typebox';
import { TableAssistanceRunStatusSchema } from './table-assistance.js';

const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Closed = { additionalProperties: false };
const options = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:1`, ...Closed });
const Selection = {
  rowDocumentVersionId: Uuid(),
  criterionId: Uuid(),
  expectedCellRevision: Type.Integer({ minimum: 0, maximum: 100 }),
};
export const CreateTableAssistanceBatchInputSchema = Type.Object(
  {
    batchId: Uuid(),
    operationId: Uuid(),
    profileId: Type.String({
      minLength: 1,
      maxLength: 64,
      pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
    }),
    configurationSha256: Digest(),
    cells: Type.Array(Type.Object(Selection, Closed), {
      minItems: 1,
      maxItems: 8,
      uniqueItems: true,
    }),
  },
  options('create-table-assistance-batch-input'),
);
export const CancelTableAssistanceBatchInputSchema = Type.Object(
  { operationId: Uuid() },
  options('cancel-table-assistance-batch-input'),
);
const Count = () => Type.Integer({ minimum: 0, maximum: 8 });
const Summary = {
  schemaVersion: Type.Literal(1),
  id: Uuid(),
  matterId: Uuid(),
  tableId: Uuid(),
  requestedBy: Uuid(),
  profileId: Type.String({
    minLength: 1,
    maxLength: 64,
    pattern: '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$',
  }),
  configurationSha256: Digest(),
  manifestSha256: Digest(),
  createdAt: Timestamp(),
  cancelledAt: Type.Union([Timestamp(), Type.Null()]),
  selectedCount: Type.Integer({ minimum: 1, maximum: 8 }),
  status: Type.Union([Type.Literal('running'), Type.Literal('finished')]),
  counts: Type.Object(
    {
      queued: Count(),
      running: Count(),
      completed: Count(),
      failed: Count(),
      cancelled: Count(),
      // A subset of status counts, not another mutually exclusive outcome.
      unknown: Count(),
    },
    Closed,
  ),
};
export const TableAssistanceBatchSummarySchema = Type.Object(
  Summary,
  options('table-assistance-batch-summary'),
);
export const TableAssistanceBatchSchema = Type.Object(
  {
    ...Summary,
    cells: Type.Array(
      Type.Object({ ...Selection, run: Type.Ref(TableAssistanceRunStatusSchema) }, Closed),
      { minItems: 1, maxItems: 8 },
    ),
  },
  options('table-assistance-batch'),
);
export const TableAssistanceBatchResponseSchema = Type.Object(
  { batch: Type.Ref(TableAssistanceBatchSchema), replay: Type.Boolean() },
  options('table-assistance-batch-response'),
);
export const TableAssistanceBatchListSchema = Type.Object(
  { batches: Type.Array(Type.Ref(TableAssistanceBatchSummarySchema), { maxItems: 100 }) },
  options('table-assistance-batch-list'),
);
export const tableAssistanceBatchWireSchemas = Object.freeze({
  'create-table-assistance-batch-input': CreateTableAssistanceBatchInputSchema,
  'cancel-table-assistance-batch-input': CancelTableAssistanceBatchInputSchema,
  'table-assistance-batch-summary': TableAssistanceBatchSummarySchema,
  'table-assistance-batch': TableAssistanceBatchSchema,
  'table-assistance-batch-response': TableAssistanceBatchResponseSchema,
  'table-assistance-batch-list': TableAssistanceBatchListSchema,
});
export type CreateTableAssistanceBatchInput = Static<typeof CreateTableAssistanceBatchInputSchema>;
export type CancelTableAssistanceBatchInput = Static<typeof CancelTableAssistanceBatchInputSchema>;
export type TableAssistanceBatchSummary = Static<typeof TableAssistanceBatchSummarySchema>;
export type TableAssistanceBatch = Static<typeof TableAssistanceBatchSchema>;
export type TableAssistanceBatchResponse = Static<typeof TableAssistanceBatchResponseSchema>;
export type TableAssistanceBatchList = Static<typeof TableAssistanceBatchListSchema>;
