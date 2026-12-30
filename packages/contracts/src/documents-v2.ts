import { SourceSearchCursorSchema, SourceSearchHitSchema } from './source-search.js';
import { Type, type Static, type TProperties } from '@sinclair/typebox';
import { DocumentVersionSchema, ExtractionVersionSchema, SourceSpanSchema } from './evidence.js';
import { MediaTypeSchema, UploadDocumentInputSchema } from './document-schemas.js';
import { PdfPageMapSchema } from './pdf-page-map.js';

// These contracts describe future v2 consumers; registration does not enable admission.
// Shape validation cannot establish current authority, byte hashes, page/offset bindings,
// exact parser execution, index coverage or whole-collection completeness.
const Uuid = () => Type.String({ format: 'uuid' });
const Sha = () => Type.String({ pattern: '^[a-f0-9]{64}$' });
const Timestamp = () => Type.String({ format: 'date-time' });
const ObjectOf = <P extends TProperties>(properties: P) =>
  Type.Object(properties, { additionalProperties: false });
const named = (name: string) => ({ $id: `urn:open-legal-workbench:${name}:2` });
const literals = <T extends readonly string[]>(values: T) =>
  Type.Union(values.map((value) => Type.Literal(value)));
const Filename = UploadDocumentInputSchema.properties.filename;
const Content = UploadDocumentInputSchema.properties.contentBase64;
const Size = Type.Integer({ minimum: 1, maximum: 5_242_880 });
const PdfMedia = Type.Literal('application/pdf');
const MixedMedia = Type.Union([MediaTypeSchema, PdfMedia]);
const Profile = Type.Literal('mixed-docx-txt-pdf-v1');
const TextState = literals(['text-present', 'no-extractable-text'] as const);
// Read disclosures preserve historical committed warning text and order.
const Warnings = Type.Array(Type.String());
const Cursor = Type.Union([Type.Null(), Type.String({ minLength: 1, maxLength: 2048 })]);
const Envelope = { schemaVersion: Type.Literal(2), profile: Profile };

export const PDF_INTAKE_ERROR_CODES = [
  'PDF_INVALID_INPUT',
  'PDF_INPUT_TOO_LARGE',
  'PDF_INVALID_DOCUMENT',
  'PDF_PAGE_LIMIT',
  'PDF_TEXT_LIMIT',
  'PDF_ENCRYPTED',
  'PDF_UNSUPPORTED_FORM_OR_XFA',
  'PDF_UNAPPLIED_REDACTION',
  'PDF_JAVASCRIPT_NOT_SUPPORTED',
  'PDF_UNSUPPORTED_STRUCTURE',
  'PDF_OPTIONAL_FEATURE_UNAVAILABLE',
  'PDF_UNSUPPORTED_UNICODE',
  'PDF_UNSUPPORTED_CONTROL',
  'PDF_RESOURCE_LIMIT',
  'PDF_PARSER_UNAVAILABLE',
  'PDF_RUNTIME_UNAVAILABLE',
  'PDF_TIMEOUT',
  'PDF_OUTPUT_LIMIT',
  'PDF_CLEANUP_UNCONFIRMED',
  'PDF_INVALID_RESPONSE',
] as const;
const GenericError = literals([
  'INVALID_DOCUMENT',
  'EXTRACTION_UNAVAILABLE',
  'EXTRACTION_TIMEOUT',
  'ATTEMPTS_EXHAUSTED',
  'ACCESS_REVOKED',
  'INTERNAL_ERROR',
] as const);

export const OriginalReferenceV2Schema = Type.Union(
  [
    ObjectOf({ kind: Type.Literal('committed'), documentVersion: Type.Ref(DocumentVersionSchema) }),
    ObjectOf({
      kind: Type.Literal('retained-intake'),
      intakeId: Uuid(),
      matterId: Uuid(),
      reservedDocumentVersionId: Uuid(),
      contentSha256: Sha(),
      mediaType: MixedMedia,
      byteLength: Size,
    }),
  ],
  named('original-reference'),
);

const upload = { ...Envelope, operationId: Uuid(), filename: Filename, contentBase64: Content };
export const UploadDocumentInputV2Schema = Type.Union(
  [
    ObjectOf({
      ...upload,
      mediaType: MediaTypeSchema,
      intakeProfile: Type.Literal('docx-txt-intake-v1'),
    }),
    ObjectOf({
      ...upload,
      mediaType: PdfMedia,
      intakeProfile: Type.Literal('native-pdf-intake-v1'),
      configurationSha256: Sha(),
    }),
  ],
  named('upload-document-input'),
);

const job = {
  schemaVersion: Type.Literal(2),
  id: Uuid(),
  matterId: Uuid(),
  filename: Filename,
  byteLength: Size,
  attempt: Type.Integer({ minimum: 0, maximum: 3 }),
  maxAttempts: Type.Literal(3),
  createdAt: Timestamp(),
  updatedAt: Timestamp(),
};
const legacy = { intakeProfile: Type.Literal('docx-txt-intake-v1'), mediaType: MediaTypeSchema };
const pdf = {
  intakeProfile: Type.Literal('native-pdf-intake-v1'),
  mediaType: PdfMedia,
  configurationSha256: Sha(),
};
// Pending/failed/cancelled originals retain a creator-only intake identity. They do not
// manufacture committed documents, extractions or maps. Success requires current document grants.
const retainedOriginal = ObjectOf({
  kind: Type.Literal('retained-intake'),
  intakeId: Uuid(),
  matterId: Uuid(),
  reservedDocumentVersionId: Uuid(),
  contentSha256: Sha(),
  mediaType: MixedMedia,
  byteLength: Size,
});
const retainedOriginalOf = (mediaType: typeof MediaTypeSchema | typeof PdfMedia) =>
  ObjectOf({
    ...retainedOriginal.properties,
    mediaType,
  });
const committedOriginal = ObjectOf({
  kind: Type.Literal('committed'),
  documentVersion: Type.Ref(DocumentVersionSchema),
});
const originalOf = (mediaType: typeof MediaTypeSchema | typeof PdfMedia) =>
  ObjectOf({
    kind: Type.Literal('committed'),
    documentVersion: ObjectOf({ ...DocumentVersionSchema.properties, mediaType }),
  });
const legacyOriginal = originalOf(MediaTypeSchema);
const pdfOriginal = originalOf(PdfMedia);
const failed = {
  status: Type.Literal('failed'),
  original: retainedOriginal,
  errorCode: GenericError,
};
const activeJobs = <P extends TProperties>(
  profile: P,
  original: ReturnType<typeof retainedOriginalOf>,
) => [
  ObjectOf({
    ...job,
    ...profile,
    status: Type.Literal('queued'),
    original,
    errorCode: Type.Optional(GenericError),
  }),
  ObjectOf({ ...job, ...profile, status: Type.Literal('running'), original }),
  ObjectOf({
    ...job,
    ...profile,
    status: Type.Literal('cancelled'),
    original,
    errorCode: Type.Optional(Type.Literal('ACCESS_REVOKED')),
  }),
];
const retainedJobs = [
  ...activeJobs(legacy, retainedOriginalOf(MediaTypeSchema)),
  ...activeJobs(pdf, retainedOriginalOf(PdfMedia)),
  ObjectOf({ ...job, ...legacy, ...failed, original: retainedOriginalOf(MediaTypeSchema) }),
  ObjectOf({
    ...job,
    ...pdf,
    ...failed,
    original: retainedOriginalOf(PdfMedia),
    pdfErrorCode: Type.Optional(literals(PDF_INTAKE_ERROR_CODES)),
  }),
] as const;
export const RetainedIngestionJobV2Schema = Type.Union(
  [...retainedJobs],
  named('retained-ingestion-job'),
);
export const IngestionJobV2Schema = Type.Union(
  [
    Type.Ref(RetainedIngestionJobV2Schema),
    ObjectOf({ ...job, ...legacy, status: Type.Literal('succeeded'), original: legacyOriginal }),
    ObjectOf({ ...job, ...pdf, status: Type.Literal('succeeded'), original: pdfOriginal }),
  ],
  named('ingestion-job'),
);

export const IngestionResponseV2Schema = Type.Object(
  {
    ...Envelope,
    operationId: Uuid(),
    replay: Type.Boolean(),
    job: Type.Ref(IngestionJobV2Schema),
  },
  { ...named('ingestion-response'), additionalProperties: false },
);
export const IngestionOperationResponseV2Schema = Type.Object(
  {
    ...Envelope,
    matterId: Uuid(),
    operationId: Uuid(),
    outcome: Type.Union([
      ObjectOf({ kind: Type.Literal('not-staged') }),
      ObjectOf({ kind: Type.Literal('staged'), job: Type.Ref(IngestionJobV2Schema) }),
    ]),
  },
  { ...named('ingestion-operation-response'), additionalProperties: false },
);
export const IngestionListV2Schema = Type.Object(
  {
    ...Envelope,
    matterId: Uuid(),
    jobs: Type.Array(Type.Ref(IngestionJobV2Schema), { maxItems: 500 }),
    nextCursor: Cursor,
  },
  { ...named('ingestion-list'), additionalProperties: false },
);

const unavailable = ObjectOf({
  state: Type.Literal('unavailable'),
  reason: literals([
    'missing-extraction',
    'missing-page-map',
    'unsupported-profile',
    'invalid-representation',
    'input-limit',
  ] as const),
});
const legacyRepresentation = ObjectOf({
  state: Type.Literal('canonical-text'),
  textState: TextState,
  extractionVersionId: Uuid(),
  extractionTextSha256: Sha(),
  warnings: Warnings,
});
const pdfRepresentation = ObjectOf({
  state: Type.Literal('pdf-page-text'),
  textState: TextState,
  extractionVersionId: Uuid(),
  extractionTextSha256: Sha(),
  representationProfile: Type.Literal('pdf-exact-page-text-lf-v1'),
  pageMapId: Uuid(),
  pageMapSha256: Sha(),
  configurationSha256: Sha(),
  pageCount: Type.Integer({ minimum: 1, maximum: 128 }),
  warnings: Warnings,
});
// Historical committed owners accepted any nonempty label. Preserve it as text;
// upload validation and creator-retained job names retain their stricter boundary.
const source = { schemaVersion: Type.Literal(2), filename: Type.String({ minLength: 1 }) };
const committed = { ...source, kind: Type.Literal('committed'), original: committedOriginal };
const retained = {
  ...source,
  filename: Filename,
  kind: Type.Literal('retained-intake'),
  original: retainedOriginal,
  job: Type.Ref(RetainedIngestionJobV2Schema),
  representation: Type.Null(),
};

// Lists never carry canonical text or imply that a page/candidate cap is full corpus coverage.
// The owner must join all committed originals with creator-retained jobs, deduplicate success,
// preserve unavailable records, authorize before status/count disclosure, and bind every ID.
export const DocumentSummaryV2Schema = Type.Union(
  [
    ObjectOf({ ...committed, original: legacyOriginal, representation: legacyRepresentation }),
    ObjectOf({ ...committed, original: pdfOriginal, representation: pdfRepresentation }),
    ObjectOf({ ...committed, representation: unavailable }),
    ObjectOf(retained),
  ],
  named('document-summary'),
);
export const DocumentListV2Schema = Type.Object(
  {
    ...Envelope,
    matterId: Uuid(),
    documents: Type.Array(Type.Ref(DocumentSummaryV2Schema), { maxItems: 500 }),
    nextCursor: Cursor,
  },
  { ...named('document-list'), additionalProperties: false },
);

// v1 immutable records remain byte-for-byte unchanged. This new consumer applies its own
// supported PDF bound without redefining the policy-neutral historical map schema.
const boundedMap = Type.Object(
  {
    ...PdfPageMapSchema.properties,
    pageCount: Type.Integer({ minimum: 1, maximum: 128 }),
    pages: Type.Array(PdfPageMapSchema.properties.pages.items, { minItems: 1, maxItems: 128 }),
  },
  { additionalProperties: false },
);
const legacyDetail = ObjectOf({
  state: Type.Literal('canonical-text'),
  textState: TextState,
  warnings: Warnings,
  extractionVersion: Type.Ref(ExtractionVersionSchema),
});
const pdfDetail = ObjectOf({
  state: Type.Literal('pdf-page-text'),
  textState: TextState,
  warnings: Warnings,
  extractionVersion: Type.Ref(ExtractionVersionSchema),
  pageMap: boundedMap,
});
export const DocumentDetailV2Schema = Type.Union(
  [
    ObjectOf({ ...committed, original: legacyOriginal, representation: legacyDetail }),
    ObjectOf({ ...committed, original: pdfOriginal, representation: pdfDetail }),
    ObjectOf({ ...committed, representation: unavailable }),
    ObjectOf(retained),
  ],
  named('document-detail'),
);
export const DocumentResponseV2Schema = Type.Object(
  {
    ...Envelope,
    document: Type.Ref(DocumentDetailV2Schema),
  },
  { ...named('document-response'), additionalProperties: false },
);
export const OriginalBytesResponseV2Schema = Type.Union(
  [
    ObjectOf({
      ...Envelope,
      original: ObjectOf({
        kind: Type.Literal('committed'),
        documentVersion: ObjectOf({
          ...DocumentVersionSchema.properties,
          byteLength: Type.Integer({ minimum: 0, maximum: 5_242_880 }),
        }),
      }),
      // Genuine historical committed originals can be empty; new uploads cannot.
      contentBase64: Type.Union([Type.Literal(''), Content]),
    }),
    ObjectOf({ ...Envelope, original: retainedOriginal, contentBase64: Content }),
  ],
  named('original-bytes-response'),
);

/** A single mapped canonical page from an exact, authorized PDF representation. */
export const PdfPageResponseV2Schema = Type.Object(
  {
    ...Envelope,
    original: pdfOriginal,
    extractionVersionId: Uuid(),
    extractionTextSha256: Sha(),
    configurationSha256: Sha(),
    pageMapId: Uuid(),
    pageMapSha256: Sha(),
    pageCount: Type.Integer({ minimum: 1, maximum: 128 }),
    page: boundedMap.properties.pages.items,
    canonicalText: Type.String({ maxLength: 2_097_152 }),
  },
  { ...named('pdf-page-response'), additionalProperties: false },
);

export const PdfPageEvidenceInputV2Schema = Type.Object(
  {
    ...Envelope,
    operationId: Uuid(),
    startByte: Type.Integer({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }),
    endByte: Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER }),
  },
  { ...named('pdf-page-evidence-input'), additionalProperties: false },
);
export const PdfPageEvidenceResponseV2Schema = Type.Object(
  {
    ...Envelope,
    pageMapSha256: Sha(),
    page: Type.Integer({ minimum: 1, maximum: 128 }),
    span: Type.Ref(SourceSpanSchema),
  },
  { ...named('pdf-page-evidence-response'), additionalProperties: false },
);

export const PdfPageEvidenceListV2Schema = Type.Object(
  {
    ...Envelope,
    items: Type.Array(Type.Ref(SourceSpanSchema), { maxItems: 20 }),
    next: Type.Union([Uuid(), Type.Null()]),
  },
  { ...named('pdf-page-evidence-list'), additionalProperties: false },
);

const searchQuery = Type.String({ minLength: 1, maxLength: 200 });
export const MixedSourceSearchInputV2Schema = Type.Object(
  { ...Envelope, query: searchQuery, after: Type.Optional(Type.Ref(SourceSearchCursorSchema)) },
  { ...named('mixed-source-search-input'), additionalProperties: false },
);
const mixedSearchHit = ObjectOf({
  ...SourceSearchHitSchema.properties,
  filename: Type.String({ minLength: 1 }),
  location: Type.Union([
    ObjectOf({ kind: Type.Literal('canonical-text') }),
    ObjectOf({
      kind: Type.Literal('pdf-page'),
      page: Type.Integer({ minimum: 1, maximum: 128 }),
      pageMapSha256: Sha(),
    }),
  ]),
});
const searchCount = Type.Integer({ minimum: 0, maximum: 64 });
export const MixedSourceSearchResponseV2Schema = Type.Object(
  {
    ...Envelope,
    matterId: Uuid(),
    query: searchQuery,
    searchProfile: Type.Literal('pg-live-mixed-page-words-v1'),
    scope: Type.Literal('current-principal-authorized-committed-originals'),
    coverage: ObjectOf({ total: searchCount, searchable: searchCount, unavailable: searchCount }),
    items: Type.Array(mixedSearchHit, { maxItems: 20 }),
    next: Type.Union([Type.Ref(SourceSearchCursorSchema), Type.Null()]),
  },
  { ...named('mixed-source-search-response'), additionalProperties: false },
);

export const PdfViewerCapabilityV2Schema = Type.Object(
  {
    ...Envelope,
    origin: Type.Union([
      Type.Null(),
      Type.String({ minLength: 1, maxLength: 253, pattern: '^https?://[^/?#]+$' }),
    ]),
  },
  { ...named('pdf-viewer-capability'), additionalProperties: false },
);

export const DocumentCapabilitiesV2Schema = Type.Object(
  {
    ...Envelope,
    legacy: ObjectOf({ available: Type.Boolean(), maxInputBytes: Type.Literal(5_242_880) }),
    pdf: Type.Union([
      ObjectOf({
        available: Type.Literal(false),
        reason: literals([
          'admission-disabled',
          'runtime-unconfigured',
          'runtime-unavailable',
          'unsupported-platform',
          'profile-mismatch',
        ] as const),
      }),
      ObjectOf({
        available: Type.Literal(true),
        configurationSha256: Sha(),
        representationProfile: Type.Literal('pdf-exact-page-text-lf-v1'),
        maxInputBytes: Type.Literal(5_242_880),
        maxPages: Type.Literal(128),
        maxTextBytes: Type.Literal(2_097_152),
      }),
    ]),
  },
  { ...named('document-capabilities'), additionalProperties: false },
);

export type OriginalReferenceV2 = Static<typeof OriginalReferenceV2Schema>;
export type UploadDocumentInputV2 = Static<typeof UploadDocumentInputV2Schema>;
export type IngestionJobV2 = Static<typeof IngestionJobV2Schema>;
export type DocumentSummaryV2 = Static<typeof DocumentSummaryV2Schema>;
export type DocumentDetailV2 = Static<typeof DocumentDetailV2Schema>;
export const QWEN_PREVIEW = 'local-qwen-synthetic-v1';
export const OPENAI_PREVIEW = 'openai-gpt-5.4-mini-2026-03-17-v1';
const localQuestion = Type.Object(
  {
    ...Envelope,
    question: Type.String({ minLength: 1, maxLength: 800 }),
    documents: Type.Array(Uuid(), { minItems: 1, maxItems: 64, uniqueItems: true }),
    processor: Type.Literal(QWEN_PREVIEW),
  },
  { ...named('local-question-input'), additionalProperties: false },
);
const localAnswer = Type.Object(
  {
    ...Envelope,
    matterId: Uuid(),
    considered: Type.Integer({ minimum: 1, maximum: 64 }),
    supplied: Type.Integer({ minimum: 0, maximum: 32 }),
    claims: Type.Array(
      ObjectOf({ text: Type.String({ minLength: 1, maxLength: 600 }), citation: mixedSearchHit }),
      { maxItems: 6 },
    ),
  },
  { ...named('local-answer'), additionalProperties: false },
);

const turnFields = {
  ...localQuestion.properties,
  threadId: Uuid(),
  turnId: Uuid(),
  parentId: Type.Union([Type.Null(), Uuid()]),
};
const localTurnInput = Type.Union(
  [
    ObjectOf(turnFields),
    ObjectOf({
      ...turnFields,
      processor: Type.Literal(OPENAI_PREVIEW),
      sendToOpenAI: Type.Literal(true),
    }),
  ],
  named('local-turn-input'),
);
const localTurn = ObjectOf({
  // Only Qwen was available before processor attribution.
  processor: Type.Optional(Type.Union([Type.Literal(QWEN_PREVIEW), Type.Literal(OPENAI_PREVIEW)])),
  id: Uuid(),
  question: localQuestion.properties.question,
  createdAt: Timestamp(),
  supplied: localAnswer.properties.supplied,
  claims: localAnswer.properties.claims,
  coverage: Type.Array(
    ObjectOf({
      documentVersionId: Uuid(),
      status: literals(['included', 'no-match', 'limit'] as const),
      passages: Type.Integer({ minimum: 0, maximum: 32 }),
      sample: Type.Union([Type.Null(), mixedSearchHit]),
    }),
    { minItems: 1, maxItems: 64 },
  ),
});
const localHistory = Type.Object(
  {
    ...Envelope,
    matterId: Uuid(),
    threads: Type.Array(
      ObjectOf({ id: Uuid(), title: localQuestion.properties.question, updatedAt: Timestamp() }),
      { maxItems: 100 },
    ),
    current: Type.Union([
      Type.Null(),
      ObjectOf({ id: Uuid(), turns: Type.Array(localTurn, { minItems: 1, maxItems: 8 }) }),
    ]),
  },
  { ...named('local-history'), additionalProperties: false },
);

export const documentV2WireSchemas = Object.freeze({
  'original-reference-v2': OriginalReferenceV2Schema,
  'upload-document-input-v2': UploadDocumentInputV2Schema,
  'ingestion-job-v2': IngestionJobV2Schema,
  'retained-ingestion-job-v2': RetainedIngestionJobV2Schema,
  'ingestion-response-v2': IngestionResponseV2Schema,
  'ingestion-operation-response-v2': IngestionOperationResponseV2Schema,
  'ingestion-list-v2': IngestionListV2Schema,
  'document-summary-v2': DocumentSummaryV2Schema,
  'document-list-v2': DocumentListV2Schema,
  'document-detail-v2': DocumentDetailV2Schema,
  'document-response-v2': DocumentResponseV2Schema,
  'original-bytes-response-v2': OriginalBytesResponseV2Schema,
  'document-capabilities-v2': DocumentCapabilitiesV2Schema,
  'pdf-viewer-capability-v2': PdfViewerCapabilityV2Schema,
  'pdf-page-response-v2': PdfPageResponseV2Schema,
  'pdf-page-evidence-input-v2': PdfPageEvidenceInputV2Schema,
  'pdf-page-evidence-response-v2': PdfPageEvidenceResponseV2Schema,
  'pdf-page-evidence-list-v2': PdfPageEvidenceListV2Schema,
  'local-turn-input-v2': localTurnInput,
  'local-history-v2': localHistory,
  'local-question-input-v2': localQuestion,
  'local-answer-v2': localAnswer,
  'mixed-source-search-input-v2': MixedSourceSearchInputV2Schema,
  'mixed-source-search-response-v2': MixedSourceSearchResponseV2Schema,
});
