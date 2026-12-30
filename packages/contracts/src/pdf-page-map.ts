import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Offset = () => Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });

/** Exact canonical-text locations, not PDF binary offsets or visual coordinates. */
export const PdfPageMapSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
    extractorId: Type.String({ minLength: 1 }),
    extractorVersion: Type.String({ minLength: 1 }),
    configurationSha256: Sha256(),
    representationProfile: Type.Literal('pdf-exact-page-text-lf-v1'),
    offsetUnit: Type.Literal('utf8-byte'),
    pageCount: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    pages: Type.Array(
      Type.Object(
        {
          page: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
          startByte: Offset(),
          endByte: Offset(),
          textSha256: Sha256(),
          state: Type.Union([Type.Literal('text-present'), Type.Literal('no-extractable-text')]),
          warnings: Type.Array(Type.String({ pattern: '^[A-Z][A-Z0-9_]{0,63}$' }), {
            maxItems: 32,
            uniqueItems: true,
          }),
        },
        { additionalProperties: false },
      ),
      { minItems: 1 },
    ),
    createdAt: Type.String({ format: 'date-time' }),
    sha256: Sha256(),
  },
  { $id: 'urn:open-legal-workbench:pdf-page-map:1', additionalProperties: false },
);

export type PdfPageMap = Static<typeof PdfPageMapSchema>;
export const pdfPageMapWireSchemas = Object.freeze({ 'pdf-page-map': PdfPageMapSchema });
