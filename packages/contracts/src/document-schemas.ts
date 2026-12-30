import { Type } from '@sinclair/typebox';
import { DocumentVersionSchema, ExtractionVersionSchema } from './evidence.js';
const Uuid = () => Type.String({ format: 'uuid' });
const Timestamp = () => Type.String({ format: 'date-time' });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});

export const MediaTypeSchema = Type.Union([
  Type.Literal('text/plain'),
  Type.Literal('application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
]);
export const UploadDocumentInputSchema = Type.Object(
  {
    filename: Type.String({
      minLength: 1,
      maxLength: 255,
      pattern: '^(?!\\s*$)[^\\x00-\\x1F\\x7F/\\\\]+$',
    }),
    mediaType: MediaTypeSchema,
    contentBase64: Type.String({
      minLength: 4,
      maxLength: 6_990_508,
      pattern: '^[A-Za-z0-9+/]+={0,2}$',
    }),
  },
  options('upload-document-input'),
);
export const DocumentSummarySchema = Type.Object(
  {
    id: Uuid(),
    matterId: Uuid(),
    filename: UploadDocumentInputSchema.properties.filename,
    mediaType: MediaTypeSchema,
    byteLength: Type.Integer({ minimum: 1, maximum: 5_242_880 }),
    createdAt: Timestamp(),
    status: Type.Literal('ready'),
    warnings: Type.Array(Type.String({ maxLength: 512 }), { maxItems: 32 }),
  },
  options('document-summary'),
);
export const DocumentDetailSchema = Type.Object(
  {
    ...DocumentSummarySchema.properties,
    documentVersion: Type.Ref(DocumentVersionSchema),
    extractionVersion: Type.Ref(ExtractionVersionSchema),
  },
  options('document-detail'),
);
