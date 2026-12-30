import { Type, type Static } from '@sinclair/typebox';

const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const Nonempty = () => Type.String({ minLength: 1 });

/** Original bytes are immutable; extracted text is a separate versioned representation. */
export const DocumentVersionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    matterId: Uuid(),
    contentSha256: Sha256(),
    mediaType: Nonempty(),
    byteLength: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    createdAt: Timestamp(),
  },
  { $id: 'urn:open-legal-workbench:document-version:1', additionalProperties: false },
);

export type DocumentVersion = Static<typeof DocumentVersionSchema>;

/** Offsets always address the immutable normalizedText encoded as UTF-8. */
export const ExtractionVersionSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    normalizedText: Type.String(),
    textSha256: Sha256(),
    textEncoding: Type.Literal('utf-8'),
    extractorId: Nonempty(),
    extractorVersion: Nonempty(),
    configurationSha256: Sha256(),
    createdAt: Timestamp(),
  },
  { $id: 'urn:open-legal-workbench:extraction-version:1', additionalProperties: false },
);

export type ExtractionVersion = Static<typeof ExtractionVersionSchema>;

/** A nonempty half-open byte interval, bound to one document AND extraction. */
export const SourceSpanSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    id: Uuid(),
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
    offsetUnit: Type.Literal('utf8-byte'),
    startByte: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    endByte: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    quote: Nonempty(),
    quoteSha256: Sha256(),
    createdAt: Timestamp(),
  },
  { $id: 'urn:open-legal-workbench:source-span:1', additionalProperties: false },
);

export type SourceSpan = Static<typeof SourceSpanSchema>;

/** JSON Schema generation and runtime validation consume the same schema instances. */
export const wireSchemas = Object.freeze({
  'document-version': DocumentVersionSchema,
  'extraction-version': ExtractionVersionSchema,
  'source-span': SourceSpanSchema,
});
