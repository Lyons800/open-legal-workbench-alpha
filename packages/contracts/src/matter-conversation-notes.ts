import { Type, type Static } from '@sinclair/typebox';
import {
  MatterNoteVersionSchema,
  MatterAssistantSourceResponseSchema,
  MatterAssistantResultSchema,
} from './matter-assistant.js';
import { MatterEvidenceNoteVersionSchema } from './matter-evidence-notes.js';
import { ReviewInputDocumentSchema } from './reviews.js';
import { SourceSpanSchema } from './evidence.js';

const Closed = { additionalProperties: false };
const options = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:1`, ...Closed });
const Uuid = () => Type.String({ format: 'uuid' });
const Digest = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Text = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$' });
const Sources = (maxItems: number) =>
  Type.Array(Type.Ref(ReviewInputDocumentSchema), { minItems: 1, maxItems, uniqueItems: true });

/** Only the selected answer is deliberately published; private ancestor transcripts are not copied. */
export const MatterConversationNoteOriginSchema = Type.Object(
  {
    kind: Type.Literal('conversation-answer'),
    conversationId: Uuid(),
    savedRevision: Type.Integer({ minimum: 1, maximum: 8 }),
    savedHeadTurnId: Uuid(),
    turnId: Uuid(),
    turnNumber: Type.Integer({ minimum: 1, maximum: 8 }),
    runId: Uuid(),
    resultId: Uuid(),
    resultContentSha256: Digest(),
    planSha256: Digest(),
    manifestSha256: Digest(),
    contextSha256: Digest(),
    question: Text(2000),
    answer: Text(12000),
    explanation: MatterAssistantResultSchema.anyOf[0].properties.explanation,
    limitations: MatterAssistantResultSchema.anyOf[0].properties.limitations,
    warnings: MatterAssistantResultSchema.anyOf[0].properties.warnings,
    processor: MatterAssistantResultSchema.anyOf[0].properties.processor,
    contextSources: Sources(32),
    spans: Type.Array(Type.Ref(SourceSpanSchema), { minItems: 1, maxItems: 16, uniqueItems: true }),
  },
  options('matter-conversation-note-origin'),
);
export const MatterConversationNoteVersionSchema = Type.Object(
  {
    ...MatterNoteVersionSchema.properties,
    schemaVersion: Type.Literal(3),
    sources: Sources(500),
    origin: Type.Ref(MatterConversationNoteOriginSchema),
  },
  options('matter-conversation-note-version'),
);
export const MatterNoteVersionV3Schema = Type.Union(
  [
    Type.Ref(MatterNoteVersionSchema),
    Type.Ref(MatterEvidenceNoteVersionSchema),
    Type.Ref(MatterConversationNoteVersionSchema),
  ],
  { $id: 'urn:open-legal-workbench:matter-note-version-v3:1' },
);
export const MatterNoteDetailV3Schema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    latestVersion: Type.Integer({ minimum: 1, maximum: 100 }),
    versions: Type.Array(Type.Ref(MatterNoteVersionV3Schema), { minItems: 1, maxItems: 100 }),
  },
  options('matter-note-detail-v3'),
);
export const MatterNoteSummaryV3Schema = Type.Object(
  {
    noteId: Uuid(),
    matterId: Uuid(),
    version: Type.Integer({ minimum: 1, maximum: 100 }),
    schemaVersion: Type.Union([Type.Literal(1), Type.Literal(2), Type.Literal(3)]),
    title: Text(200),
    sourceCount: Type.Integer({ minimum: 0, maximum: 500 }),
    createdBy: Uuid(),
    createdAt: Timestamp(),
    contentSha256: Digest(),
  },
  options('matter-note-summary-v3'),
);
export const MatterNoteSourceResponseV3Schema = Type.Object(
  { ...MatterAssistantSourceResponseSchema.properties, sources: Sources(500) },
  options('matter-note-source-response-v3'),
);
export const CreateMatterConversationNoteInputSchema = Type.Object(
  {
    noteId: Uuid(),
    operationId: Uuid(),
    title: Text(200),
    body: Text(12000),
    expectedConversationRevision: Type.Integer({ minimum: 1, maximum: 8 }),
    expectedHeadTurnId: Uuid(),
    resultId: Uuid(),
    resultContentSha256: Digest(),
  },
  options('create-matter-conversation-note-input'),
);
export const MatterNoteMutationV3Schema = Type.Object(
  {
    note: Type.Ref(MatterNoteDetailV3Schema),
    receipt: Type.Object(
      {
        operationId: Uuid(),
        noteId: Uuid(),
        appliedVersion: Type.Integer({ minimum: 1, maximum: 100 }),
        contentSha256: Digest(),
      },
      Closed,
    ),
    replay: Type.Boolean(),
  },
  options('matter-note-mutation-v3'),
);
export const matterConversationNoteWireSchemas = Object.freeze({
  'matter-conversation-note-origin': MatterConversationNoteOriginSchema,
  'matter-conversation-note-version': MatterConversationNoteVersionSchema,
  'matter-note-version-v3': MatterNoteVersionV3Schema,
  'matter-note-detail-v3': MatterNoteDetailV3Schema,
  'matter-note-summary-v3': MatterNoteSummaryV3Schema,
  'matter-note-source-response-v3': MatterNoteSourceResponseV3Schema,
  'create-matter-conversation-note-input': CreateMatterConversationNoteInputSchema,
  'matter-note-mutation-v3': MatterNoteMutationV3Schema,
  'matter-note-list-v3': Type.Object(
    { matterId: Uuid(), notes: Type.Array(Type.Ref(MatterNoteSummaryV3Schema), { maxItems: 100 }) },
    options('matter-note-list-v3'),
  ),
});
export type MatterConversationNoteOrigin = Static<typeof MatterConversationNoteOriginSchema>;
export type MatterConversationNoteVersion = Static<typeof MatterConversationNoteVersionSchema>;
export type MatterNoteVersionV3 = Static<typeof MatterNoteVersionV3Schema>;
export type MatterNoteDetailV3 = Static<typeof MatterNoteDetailV3Schema>;
export type MatterNoteSummaryV3 = Static<typeof MatterNoteSummaryV3Schema>;
export type MatterNoteSourceResponseV3 = Static<typeof MatterNoteSourceResponseV3Schema>;
export type CreateMatterConversationNoteInput = Static<
  typeof CreateMatterConversationNoteInputSchema
>;
export type MatterNoteMutationV3 = Static<typeof MatterNoteMutationV3Schema>;
