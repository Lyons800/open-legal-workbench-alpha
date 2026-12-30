import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Revision = () => Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
// Unicode-mode validators admit paired astral characters, but reject unpaired surrogates and NUL.
const Title = () =>
  Type.String({
    minLength: 1,
    maxLength: 200,
    pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$',
  });
const Instructions = () =>
  Type.String({ maxLength: 4_000, pattern: '^[^\\u0000\\uD800-\\uDFFF]*$' });
const DueOn = () =>
  Type.Union([
    Type.String({ format: 'date', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' }),
    Type.Null(),
  ]);

export const WorkTaskStatusSchema = Type.Union([
  Type.Literal('todo'),
  Type.Literal('in-progress'),
  Type.Literal('done'),
]);
export const WorkTaskSubjectSchema = Type.Union([
  Type.Object({ kind: Type.Literal('matter') }, { additionalProperties: false }),
  Type.Object(
    {
      kind: Type.Literal('review'),
      reviewId: Uuid(),
      inputSetSha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
    },
    { additionalProperties: false },
  ),
]);

/** A human task is distinct from review decisions and background execution state. */
export const WorkTaskSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    ownerId: Uuid(),
    createdBy: Uuid(),
    subject: WorkTaskSubjectSchema,
    title: Title(),
    instructions: Instructions(),
    status: WorkTaskStatusSchema,
    dueOn: DueOn(),
    revision: Revision(),
    createdAt: Timestamp(),
    updatedAt: Timestamp(),
  },
  options('work-task'),
);
export const CreateWorkTaskInputSchema = Type.Object(
  {
    taskId: Uuid(),
    operationId: Uuid(),
    title: Title(),
    instructions: Instructions(),
    dueOn: DueOn(),
    reviewId: Type.Union([Uuid(), Type.Null()]),
  },
  options('create-work-task-input'),
);
export const UpdateWorkTaskInputSchema = Type.Object(
  {
    operationId: Uuid(),
    expectedRevision: Revision(),
    title: Title(),
    instructions: Instructions(),
    status: WorkTaskStatusSchema,
    dueOn: DueOn(),
  },
  options('update-work-task-input'),
);
export const WorkTaskResponseSchema = Type.Object(
  { task: Type.Ref(WorkTaskSchema) },
  options('work-task-response'),
);
export const WorkTaskListSchema = Type.Object(
  {
    tasks: Type.Array(Type.Ref(WorkTaskSchema), { maxItems: 100 }),
    scope: Type.Literal('current-principal-owned-authorized'),
    limit: Type.Literal(100),
    hasMore: Type.Boolean(),
    observedAt: Timestamp(),
  },
  options('work-task-list'),
);
export const WorkTaskMutationReceiptSchema = Type.Object(
  { operationId: Uuid(), taskId: Uuid(), appliedRevision: Revision() },
  { additionalProperties: false },
);
/** Replays disclose the current authorized task, with the original operation's revision receipt. */
export const WorkTaskMutationSchema = Type.Object(
  {
    task: Type.Ref(WorkTaskSchema),
    receipt: WorkTaskMutationReceiptSchema,
    replay: Type.Boolean(),
  },
  options('work-task-mutation'),
);

export const taskWireSchemas = Object.freeze({
  'work-task': WorkTaskSchema,
  'create-work-task-input': CreateWorkTaskInputSchema,
  'update-work-task-input': UpdateWorkTaskInputSchema,
  'work-task-response': WorkTaskResponseSchema,
  'work-task-list': WorkTaskListSchema,
  'work-task-mutation': WorkTaskMutationSchema,
});
export type WorkTaskStatus = Static<typeof WorkTaskStatusSchema>;
export type WorkTaskSubject = Static<typeof WorkTaskSubjectSchema>;
export type WorkTask = Static<typeof WorkTaskSchema>;
export type CreateWorkTaskInput = Static<typeof CreateWorkTaskInputSchema>;
export type UpdateWorkTaskInput = Static<typeof UpdateWorkTaskInputSchema>;
export type WorkTaskResponse = Static<typeof WorkTaskResponseSchema>;
export type WorkTaskList = Static<typeof WorkTaskListSchema>;
export type WorkTaskMutationReceipt = Static<typeof WorkTaskMutationReceiptSchema>;
export type WorkTaskMutation = Static<typeof WorkTaskMutationSchema>;
