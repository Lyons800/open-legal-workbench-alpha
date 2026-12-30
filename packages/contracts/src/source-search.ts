import { Type, type Static } from '@sinclair/typebox';
const Uuid = () => Type.String({ format: 'uuid' });
const Sha256 = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Byte = () => Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER });
const options = (name: string) => ({
  $id: `urn:open-legal-workbench:${name}:1`,
  additionalProperties: false,
});
export const SourceSearchCursorSchema = Type.Object(
  { documentVersionId: Uuid(), startByte: Byte() },
  options('source-search-cursor'),
);
/** Query bodies are confidential; no operator language or stemming is enabled. */
export const SourceSearchInputSchema = Type.Object(
  {
    query: Type.String({ minLength: 1, maxLength: 200 }),
    after: Type.Optional(Type.Ref(SourceSearchCursorSchema)),
  },
  options('source-search-input'),
);
/** An unsaved, literal canonical passage. Its range never means a query-term highlight. */
export const SourceSearchHitSchema = Type.Object(
  {
    documentVersionId: Uuid(),
    documentContentSha256: Sha256(),
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha256(),
    filename: Type.String({ minLength: 1, maxLength: 255 }),
    startByte: Byte(),
    endByte: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
    quote: Type.String({ minLength: 1, maxLength: 4096 }),
    quoteSha256: Sha256(),
  },
  options('source-search-hit'),
);
export const SourceSearchResponseSchema = Type.Object(
  {
    schemaVersion: Type.Literal(1),
    matterId: Uuid(),
    query: Type.String({ minLength: 1, maxLength: 200 }),
    profile: Type.Literal('pg-simple-words-v1'),
    scope: Type.Literal('current-principal-authorized-ready-sources'),
    observedAt: Type.String({ format: 'date-time' }),
    coverage: Type.Object(
      {
        total: Type.Integer({ minimum: 0, maximum: 500 }),
        ready: Type.Integer({ minimum: 0, maximum: 500 }),
        pending: Type.Integer({ minimum: 0, maximum: 500 }),
        failed: Type.Integer({ minimum: 0, maximum: 500 }),
        capped: Type.Boolean(),
      },
      { additionalProperties: false },
    ),
    items: Type.Array(Type.Ref(SourceSearchHitSchema), { maxItems: 20 }),
    limit: Type.Literal(20),
    next: Type.Union([Type.Ref(SourceSearchCursorSchema), Type.Null()]),
  },
  options('source-search-response'),
);
export type SourceSearchInput = Static<typeof SourceSearchInputSchema>;
export type SourceSearchCursor = Static<typeof SourceSearchCursorSchema>;
export type SourceSearchHit = Static<typeof SourceSearchHitSchema>;
export type SourceSearchResponse = Static<typeof SourceSearchResponseSchema>;
export const sourceSearchWireSchemas = Object.freeze({
  'source-search-input': SourceSearchInputSchema,
  'source-search-cursor': SourceSearchCursorSchema,
  'source-search-hit': SourceSearchHitSchema,
  'source-search-response': SourceSearchResponseSchema,
});
