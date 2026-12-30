import { Type, type Static } from '@sinclair/typebox';
import { MatterNoteVersionSchema } from './matter-assistant.js';
import { ReviewInputDocumentSchema } from './reviews.js';
import { SourceSpanSchema } from './evidence.js';
const Uuid = () => Type.String({ format: 'uuid' });
const Text = (maxLength: number) =>
  Type.String({ minLength: 1, maxLength, pattern: '^(?=[\\s\\S]*\\S)[^\\u0000\\uD800-\\uDFFF]*$' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
const EvidenceIds = () => Type.Array(Uuid(), { minItems: 1, maxItems: 16, uniqueItems: true });
const Sources = () =>
  Type.Array(Type.Ref(ReviewInputDocumentSchema), { minItems: 1, maxItems: 4, uniqueItems: true });
export const MatterEvidenceNoteVersionSchema = Type.Object(
  {
    ...MatterNoteVersionSchema.properties,
    schemaVersion: Type.Literal(2),
    origin: Type.Null(),
    sources: Sources(),
    evidence: Type.Array(Type.Ref(SourceSpanSchema), {
      minItems: 1,
      maxItems: 16,
      uniqueItems: true,
    }),
  },
  options('matter-evidence-note-version'),
);
export const MatterNoteVersionV2Schema = Type.Union(
  [Type.Ref(MatterNoteVersionSchema), Type.Ref(MatterEvidenceNoteVersionSchema)],
  { $id: 'urn:open-legal-workbench:matter-note-version-v2:1' },
);
export const MatterNoteDetailV2Schema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    latestVersion: Type.Integer({ minimum: 1, maximum: 100 }),
    versions: Type.Array(Type.Ref(MatterNoteVersionV2Schema), { minItems: 1, maxItems: 100 }),
  },
  options('matter-note-detail-v2'),
);
export const CreateMatterEvidenceNoteInputSchema = Type.Object(
  {
    noteId: Uuid(),
    operationId: Uuid(),
    title: Text(200),
    body: Text(12000),
    evidenceIds: EvidenceIds(),
  },
  options('create-matter-evidence-note-input'),
);
export const MatterNoteEvidencePreflightInputSchema = Type.Object(
  { evidenceIds: EvidenceIds() },
  options('matter-note-evidence-preflight-input'),
);
export const MatterNoteEvidencePreflightSchema = Type.Object(
  {
    matterId: Uuid(),
    evidence: Type.Array(Type.Ref(SourceSpanSchema), {
      minItems: 1,
      maxItems: 16,
      uniqueItems: true,
    }),
    sources: Sources(),
  },
  options('matter-note-evidence-preflight'),
);
export const MatterNoteMutationV2Schema = Type.Object(
  {
    note: Type.Ref(MatterNoteDetailV2Schema),
    receipt: Type.Object(
      {
        operationId: Uuid(),
        noteId: Uuid(),
        appliedVersion: Type.Integer({ minimum: 1, maximum: 100 }),
        contentSha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
      },
      { additionalProperties: false },
    ),
    replay: Type.Boolean(),
  },
  options('matter-note-mutation-v2'),
);
export const matterEvidenceNoteWireSchemas = Object.freeze({
  'matter-evidence-note-version': MatterEvidenceNoteVersionSchema,
  'matter-note-version-v2': MatterNoteVersionV2Schema,
  'matter-note-detail-v2': MatterNoteDetailV2Schema,
  'create-matter-evidence-note-input': CreateMatterEvidenceNoteInputSchema,
  'matter-note-evidence-preflight-input': MatterNoteEvidencePreflightInputSchema,
  'matter-note-evidence-preflight': MatterNoteEvidencePreflightSchema,
  'matter-note-mutation-v2': MatterNoteMutationV2Schema,
  'matter-note-list-v2': Type.Object(
    { matterId: Uuid(), notes: Type.Array(Type.Ref(MatterNoteVersionV2Schema), { maxItems: 100 }) },
    options('matter-note-list-v2'),
  ),
});
export type MatterEvidenceNoteVersion = Static<typeof MatterEvidenceNoteVersionSchema>;
export type MatterNoteVersionV2 = Static<typeof MatterNoteVersionV2Schema>;
export type MatterNoteDetailV2 = Static<typeof MatterNoteDetailV2Schema>;
export type MatterNoteMutationV2 = Static<typeof MatterNoteMutationV2Schema>;
export type CreateMatterEvidenceNoteInput = Static<typeof CreateMatterEvidenceNoteInputSchema>;
export type MatterNoteEvidencePreflightInput = Static<
  typeof MatterNoteEvidencePreflightInputSchema
>;
export type MatterNoteEvidencePreflight = Static<typeof MatterNoteEvidencePreflightSchema>;
