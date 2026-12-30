import { setTimeout as delay } from 'node:timers/promises';
import { createSourceSpan, resolveEvidence } from '../../modules/evidence/index.js';
import {
  planSourceSearchPassages,
  SourceSearchProjectionError,
  SourceSearchValidationError,
  validateSourceSearchQuery,
} from '../../modules/source-search/domain.js';
import {
  MixedSourceSearchQueryError,
  PdfPageSelectionError,
  SourceInventoryCursorError,
  type MixedDocumentReadPort,
  type MixedDocumentReference,
  type PdfPageTarget,
} from '../../application/mixed-document-readports.js';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertDocumentVersion,
  assertExtractionVersion,
  ContractValidationError,
  parseContract,
  type DocumentVersion,
  type ExtractionVersion,
  type DocumentDetailV2,
  type DocumentSummaryV2,
  type WorkspaceContract,
  type WorkspaceContractName,
} from '@open-legal-workbench/contracts';
import {
  EvidenceError,
  PdfPageMapError,
  PdfParserConfigurationError,
} from '../../modules/evidence/index.js';
import { readStoredPdfInTransaction } from './pdf-page-evidence-repository.js';
import {
  WorkbenchRepository,
  RepositoryAccessDenied,
  RepositoryConflict,
  transaction,
} from './repository.js';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u;
const ENVELOPE = { schemaVersion: 2 as const, profile: 'mixed-docx-txt-pdf-v1' as const };
const PAGE_SIZE = 20;
const MAX_METADATA_BYTES = 262144;
const LEGACY = [
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const busy = () => new RepositoryConflict('Source inventory changed or is busy; refresh the view');
function ownReference(raw: unknown): MixedDocumentReference {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null) ||
    Reflect.ownKeys(raw).length !== 2
  )
    throw new TypeError('Invalid source reference');
  const k = Object.getOwnPropertyDescriptor(raw, 'kind'),
    i = Object.getOwnPropertyDescriptor(raw, 'id');
  if (
    !k ||
    !i ||
    !Object.hasOwn(k, 'value') ||
    !Object.hasOwn(i, 'value') ||
    !k.enumerable ||
    !i.enumerable ||
    (k.value !== 'committed' && k.value !== 'retained-intake') ||
    typeof i.value !== 'string' ||
    i.value.length !== 36 ||
    !UUID.test(i.value.toLowerCase())
  )
    throw new TypeError('Invalid source reference');
  return Object.freeze({
    kind: k.value as MixedDocumentReference['kind'],
    id: i.value.toLowerCase(),
  });
}
interface Key {
  source_id: string;
  owner_id: string;
  rank: number;
  seen_at: string;
  job_id: string | null;
}
interface Cursor {
  version: 2;
  profile: 'mixed-document-originals-keyset-v1';
  actor: string;
  matter: string;
  time: string;
  id: string;
  rank: number;
}
// Isolate a client retry key from global evidence IDs, including legacy IDs.
function pageEvidenceId(
  firm: string,
  actor: string,
  matter: string,
  document: string,
  operation: string,
) {
  const hex = hash(
    JSON.stringify(['pdf-page-evidence-v2', firm, actor, matter, document, operation]),
  );
  const variant = ((Number.parseInt(hex.slice(16, 17), 16) & 3) | 8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function canonical(id: string): string {
  if (typeof id !== 'string' || id.length !== 36 || !UUID.test(id.toLowerCase()))
    throw new RepositoryAccessDenied();
  return id.toLowerCase();
}
function cloneFrozen<T>(value: T): T {
  const copy: T = structuredClone(value);
  const freeze = (v: unknown): void => {
    if (v && typeof v === 'object') {
      for (const child of Object.values(v)) freeze(child);
      Object.freeze(v);
    }
  };
  freeze(copy);
  return copy;
}
function wire<N extends WorkspaceContractName>(name: N, value: unknown): WorkspaceContract<N> {
  return cloneFrozen(parseContract(name, value));
}
function cursorFor(actor: string, matter: string, row: Key): string {
  return Buffer.from(
    JSON.stringify({
      version: 2,
      profile: 'mixed-document-originals-keyset-v1',
      actor,
      matter,
      time: row.seen_at,
      id: row.source_id,
      rank: row.rank,
    }),
  ).toString('base64url');
}
function parseCursor(raw: string | null | undefined, actor: string, matter: string): Cursor | null {
  if (raw == null) return null;
  const invalid = () => {
    throw new SourceInventoryCursorError();
  };
  if (typeof raw !== 'string' || raw.length > 2048 || !/^[A-Za-z0-9_-]+$/u.test(raw))
    return invalid();
  let value: unknown;
  try {
    const bytes = Buffer.from(raw, 'base64url');
    if (bytes.toString('base64url') !== raw || bytes.length > 1024) return invalid();
    value = JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    return invalid();
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  const v = value as Record<string, unknown>;
  if (
    Object.keys(v).sort().join(',') !== 'actor,id,matter,profile,rank,time,version' ||
    v.version !== 2 ||
    v.profile !== 'mixed-document-originals-keyset-v1' ||
    v.actor !== actor ||
    v.matter !== matter ||
    typeof v.id !== 'string' ||
    !UUID.test(v.id) ||
    (v.rank !== 0 && v.rank !== 1) ||
    typeof v.time !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(v.time)
  )
    return invalid();
  const date = new Date(v.time);
  if (
    Number(v.time.slice(0, 4)) < 1 ||
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 23) !== v.time.slice(0, 23)
  )
    return invalid();
  return {
    version: 2,
    profile: 'mixed-document-originals-keyset-v1',
    actor,
    matter,
    time: v.time,
    id: v.id,
    rank: v.rank,
  };
}
async function authority(c: PoolClient, actor: string, matter: string): Promise<string> {
  const rows = await c.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_matter($1,$2) AS firm_id',
    [actor, matter],
  );
  if (!rows.rows[0]?.firm_id) throw new RepositoryAccessDenied();
  return rows.rows[0].firm_id;
}
async function lockDocument(c: PoolClient, actor: string, matter: string, id: string) {
  const result = await c.query<{ firm_id: string | null }>(
    'SELECT workbench.lock_authorized_document($1,$2,$3) AS firm_id',
    [actor, matter, id],
  );
  if (!result.rows[0]?.firm_id) throw new RepositoryAccessDenied();
}
class JobReadBusy extends RepositoryConflict {}
async function lockJobs(
  c: PoolClient,
  actor: string,
  firm: string,
  matter: string,
  ids: readonly string[],
) {
  if (!ids.length) return;
  try {
    await c.query(
      `SELECT r.id FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r
      ON (r.id,r.firm_id,r.matter_id,r.subject_id)=(j.id,j.firm_id,j.matter_id,j.subject_id)
      WHERE j.firm_id=$1 AND j.matter_id=$2 AND j.id=ANY($3::uuid[]) AND j.subject_id=$4 ORDER BY r.id FOR SHARE OF r NOWAIT`,
      [firm, matter, [...new Set(ids)].sort(), actor],
    );
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      Object.getOwnPropertyDescriptor(error, 'code')?.value === '55P03'
    )
      throw new JobReadBusy('Source inventory changed or is busy; refresh the view');
    throw error;
  }
}
/** IDs only, with full current authority before ordering/pagination. The sentinel loads no blobs.
 * No media/representation predicate can silently remove unsupported or unfinished originals. */
async function keys(
  c: PoolClient,
  actor: string,
  matter: string,
  after: Cursor | null,
  size: 20 | 64,
): Promise<Key[]> {
  const result = await c.query<Key>(
    `WITH sources AS (
    SELECT d.id AS source_id,d.id AS owner_id,0 AS rank,COALESCE(j.created_at,d.stored_at) AS seen,
      j.id AS job_id FROM workbench.document_versions d
    JOIN workbench.matters m ON m.id=d.matter_id AND m.firm_id=d.firm_id
    JOIN workbench.firms f ON f.id=m.firm_id AND f.active
    JOIN workbench.principals p ON p.id=$1 AND p.firm_id=f.id AND p.active
    JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.firm_id=f.id AND mm.principal_id=p.id AND mm.active
    JOIN workbench.document_access da ON da.document_version_id=d.id AND da.matter_id=m.id AND da.firm_id=f.id AND da.principal_id=p.id AND da.active
    LEFT JOIN workbench.ingestion_jobs j ON j.document_version_id=d.id AND j.content_sha256=d.metadata->>'contentSha256'
      AND j.matter_id=m.id AND j.firm_id=f.id AND j.subject_id=p.id
    WHERE m.id=$2
    UNION ALL
    SELECT j.document_version_id,j.id,1,j.created_at,j.id FROM workbench.ingestion_jobs j
    JOIN workbench.execution_runs r ON (r.id,r.firm_id,r.matter_id,r.subject_id)=(j.id,j.firm_id,j.matter_id,j.subject_id)
    JOIN workbench.matters m ON m.id=j.matter_id AND m.firm_id=j.firm_id
    JOIN workbench.firms f ON f.id=m.firm_id AND f.active
    JOIN workbench.principals p ON p.id=$1 AND p.id=j.subject_id AND p.firm_id=f.id AND p.active
    JOIN workbench.matter_memberships mm ON mm.matter_id=m.id AND mm.firm_id=f.id AND mm.principal_id=p.id AND mm.active
    WHERE m.id=$2 AND r.snapshot->>'status' IS DISTINCT FROM 'completed'
  ) SELECT source_id,owner_id,rank,job_id,to_char(seen AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS seen_at
    FROM sources WHERE ($3::timestamptz IS NULL OR (seen,source_id,rank)>($3::timestamptz,$4::uuid,$5::integer))
    ORDER BY seen,source_id,rank LIMIT ${size + 1}`,
    [actor, matter, after?.time ?? null, after?.id ?? null, after?.rank ?? null],
  );
  return result.rows;
}
interface JobRow {
  id: string;
  firm_id: string;
  matter_id: string;
  subject_id: string;
  filename: string;
  media_type: string;
  byte_length: number;
  content_sha256: string;
  document_version_id: string;
  intake_profile: string;
  pdf_configuration_sha256: string | null;
  pdf_error_code: string | null;
  error_code: string | null;
  created_at: Date;
  updated_at: Date;
  max_attempts: number;
  snapshot: { status: string; attempt: number };
}
async function jobRow(c: PoolClient, actor: string, matter: string, id: string): Promise<JobRow> {
  const bound = await c.query<{ size: number }>(
    `SELECT octet_length(j.filename)+octet_length(jsonb_build_object('status',r.snapshot->'status','attempt',r.snapshot->'attempt')::text) AS size
    FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON
      (r.id,r.firm_id,r.matter_id,r.subject_id)=(j.id,j.firm_id,j.matter_id,j.subject_id)
    WHERE j.id=$1 AND j.subject_id=$2 AND j.matter_id=$3`,
    [id, actor, matter],
  );
  if (!bound.rows[0]) throw new RepositoryAccessDenied();
  if (bound.rows[0].size > MAX_METADATA_BYTES)
    throw new RepositoryConflict('Stored input metadata exceeds this read profile');
  const r = await c.query<JobRow>(
    `SELECT j.id,j.firm_id,j.matter_id,j.subject_id,j.filename,j.media_type,
    octet_length(j.original_bytes) AS byte_length,j.content_sha256,j.document_version_id,j.intake_profile,
    j.pdf_configuration_sha256,j.pdf_error_code,j.error_code,j.created_at,j.updated_at,j.max_attempts,
    jsonb_build_object('status',r.snapshot->'status','attempt',r.snapshot->'attempt') AS snapshot
    FROM workbench.ingestion_jobs j JOIN workbench.execution_runs r ON
      (r.id,r.firm_id,r.matter_id,r.subject_id)=(j.id,j.firm_id,j.matter_id,j.subject_id)
    WHERE j.id=$1 AND j.subject_id=$2 AND j.matter_id=$3`,
    [id, actor, matter],
  );
  if (!r.rows[0]) throw new RepositoryAccessDenied();
  return r.rows[0];
}
function retainedOriginal(j: JobRow) {
  return {
    kind: 'retained-intake',
    intakeId: j.id,
    matterId: j.matter_id,
    reservedDocumentVersionId: j.document_version_id,
    contentSha256: j.content_sha256,
    mediaType: j.media_type,
    byteLength: j.byte_length,
  };
}
function retainedJob(j: JobRow) {
  return wire('retained-ingestion-job-v2', {
    schemaVersion: 2,
    id: j.id,
    matterId: j.matter_id,
    filename: j.filename,
    mediaType: j.media_type,
    byteLength: j.byte_length,
    intakeProfile: j.intake_profile,
    ...(j.intake_profile === 'native-pdf-intake-v1'
      ? { configurationSha256: j.pdf_configuration_sha256 }
      : {}),
    status: j.snapshot.status,
    attempt: j.snapshot.attempt,
    maxAttempts: j.max_attempts,
    createdAt: j.created_at.toISOString(),
    updatedAt: j.updated_at.toISOString(),
    original: retainedOriginal(j),
    ...(j.error_code ? { errorCode: j.error_code } : {}),
    ...(j.snapshot.status === 'failed' && j.pdf_error_code
      ? { pdfErrorCode: j.pdf_error_code }
      : {}),
  });
}
function completedJob(j: JobRow, documentVersion: DocumentVersion) {
  return wire('ingestion-job-v2', {
    schemaVersion: 2,
    id: j.id,
    matterId: j.matter_id,
    filename: j.filename,
    mediaType: j.media_type,
    byteLength: j.byte_length,
    intakeProfile: j.intake_profile,
    ...(j.intake_profile === 'native-pdf-intake-v1'
      ? { configurationSha256: j.pdf_configuration_sha256 }
      : {}),
    status: 'succeeded',
    attempt: j.snapshot.attempt,
    maxAttempts: j.max_attempts,
    createdAt: j.created_at.toISOString(),
    updatedAt: j.updated_at.toISOString(),
    original: { kind: 'committed', documentVersion },
  });
}
interface DocRow {
  metadata: DocumentVersion;
  filename: string;
  warnings: string[];
  extraction_id: string | null;
  has_map: boolean;
  map_profile: string | null;
  metadata_bytes: number;
}
async function committed(
  c: PoolClient,
  actor: string,
  matter: string,
  id: string,
): Promise<DocumentDetailV2> {
  await lockDocument(c, actor, matter, id);
  // Bound metadata before bringing it into Node. A refused page is never replaced by a partial list.
  const bound = await c.query<{ size: number }>(
    `SELECT octet_length(filename)+octet_length(metadata::text)+octet_length(warnings::text) AS size FROM workbench.document_versions WHERE id=$1 AND matter_id=$2`,
    [id, matter],
  );
  if (!bound.rows[0] || bound.rows[0].size > MAX_METADATA_BYTES)
    throw new RepositoryConflict('Stored source metadata exceeds this read profile');
  const r = await c.query<DocRow>(
    `SELECT d.metadata,d.filename,d.warnings,e.id AS extraction_id,
    (pm.id IS NOT NULL) AS has_map,pm.metadata->>'representationProfile' AS map_profile
    FROM workbench.document_versions d LEFT JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
    LEFT JOIN workbench.pdf_page_maps pm ON pm.extraction_version_id=e.id AND pm.document_version_id=d.id AND pm.matter_id=d.matter_id AND pm.firm_id=d.firm_id
    WHERE d.id=$1 AND d.matter_id=$2`,
    [id, matter],
  );
  const row = r.rows[0];
  if (!row) throw new RepositoryAccessDenied();
  assertDocumentVersion(row.metadata);
  if (row.metadata.id.toLowerCase() !== id || row.metadata.matterId.toLowerCase() !== matter)
    throw new RepositoryConflict('Stored original identity does not match');
  const base = {
    schemaVersion: 2,
    kind: 'committed',
    filename: row.filename,
    original: { kind: 'committed', documentVersion: row.metadata },
  };
  const unavailable = (reason: string) =>
    wire('document-detail-v2', { ...base, representation: { state: 'unavailable', reason } });
  if (row.metadata.byteLength < 1 || row.metadata.byteLength > 5242880)
    return unavailable('input-limit');
  if (!LEGACY.includes(row.metadata.mediaType) && row.metadata.mediaType !== 'application/pdf')
    return unavailable('unsupported-profile');
  if (!row.extraction_id) return unavailable('missing-extraction');
  const size = await c.query<{ text_bytes: number | null; metadata_bytes: number }>(
    `SELECT octet_length(metadata->>'normalizedText') AS text_bytes,
      octet_length(metadata::text)-COALESCE(octet_length((metadata->'normalizedText')::text),0) AS metadata_bytes
    FROM workbench.extraction_versions WHERE id=$1 AND document_version_id=$2`,
    [row.extraction_id, id],
  );
  if (!size.rows[0]) return unavailable('missing-extraction');
  if ((size.rows[0].text_bytes ?? 0) > 2097152 || size.rows[0].metadata_bytes > MAX_METADATA_BYTES)
    return unavailable('input-limit');
  if (row.metadata.mediaType === 'application/pdf') {
    if (!row.has_map) return unavailable('missing-page-map');
    if (row.map_profile !== 'pdf-exact-page-text-lf-v1') return unavailable('unsupported-profile');
    try {
      const stored = await readStoredPdfInTransaction(c, actor, matter, id, row.extraction_id);
      if (!stored) return unavailable('invalid-representation');
      return wire('document-detail-v2', {
        ...base,
        representation: {
          state: 'pdf-page-text',
          textState: stored.pageEvidence.pageMap.pages.some((p) => p.state === 'text-present')
            ? 'text-present'
            : 'no-extractable-text',
          warnings: stored.warnings,
          extractionVersion: stored.extractionVersion,
          pageMap: stored.pageEvidence.pageMap,
        },
      });
    } catch (error) {
      if (
        error instanceof TypeError ||
        error instanceof EvidenceError ||
        error instanceof PdfPageMapError ||
        error instanceof PdfParserConfigurationError ||
        error instanceof ContractValidationError
      )
        return unavailable('invalid-representation');
      throw error;
    }
  }
  const extraction = await c.query<{ metadata: ExtractionVersion }>(
    'SELECT metadata FROM workbench.extraction_versions WHERE id=$1 AND document_version_id=$2',
    [row.extraction_id, id],
  );
  const ev = extraction.rows[0]?.metadata;
  try {
    assertExtractionVersion(ev);
    if (
      ev.id.toLowerCase() !== row.extraction_id ||
      ev.documentVersionId.toLowerCase() !== id ||
      ev.documentContentSha256 !== row.metadata.contentSha256 ||
      !ev.normalizedText.isWellFormed() ||
      ev.normalizedText.includes('\0') ||
      hash(ev.normalizedText) !== ev.textSha256
    )
      throw new TypeError('Invalid stored extraction');
  } catch (error) {
    if (error instanceof TypeError || error instanceof ContractValidationError)
      return unavailable('invalid-representation');
    throw error;
  }
  try {
    return wire('document-detail-v2', {
      ...base,
      representation: {
        state: 'canonical-text',
        textState: ev.normalizedText.trim() ? 'text-present' : 'no-extractable-text',
        warnings: row.warnings,
        extractionVersion: ev,
      },
    });
  } catch (error) {
    if (error instanceof ContractValidationError) return unavailable('invalid-representation');
    throw error;
  }
}
async function retained(
  c: PoolClient,
  actor: string,
  matter: string,
  id: string,
): Promise<DocumentDetailV2> {
  const j = await jobRow(c, actor, matter, id);
  if (j.snapshot.status === 'completed') {
    const doc = await committed(c, actor, matter, j.document_version_id);
    if (
      doc.kind !== 'committed' ||
      doc.original.documentVersion.contentSha256 !== j.content_sha256 ||
      doc.original.documentVersion.byteLength !== j.byte_length ||
      doc.original.documentVersion.mediaType !== j.media_type ||
      doc.filename !== j.filename
    )
      throw new RepositoryConflict('Completed input identity does not match');
    return doc;
  }
  return wire('document-detail-v2', {
    schemaVersion: 2,
    kind: 'retained-intake',
    filename: j.filename,
    original: retainedOriginal(j),
    job: retainedJob(j),
    representation: null,
  });
}
function summary(detail: DocumentDetailV2): DocumentSummaryV2 {
  if (detail.kind === 'retained-intake' || detail.representation.state === 'unavailable')
    return wire('document-summary-v2', detail);
  const { representation, ...base } = detail;
  if (representation.state === 'canonical-text')
    return wire('document-summary-v2', {
      ...base,
      representation: {
        state: representation.state,
        textState: representation.textState,
        warnings: representation.warnings,
        extractionVersionId: representation.extractionVersion.id,
        extractionTextSha256: representation.extractionVersion.textSha256,
      },
    });
  return wire('document-summary-v2', {
    ...base,
    representation: {
      state: representation.state,
      textState: representation.textState,
      warnings: representation.warnings,
      extractionVersionId: representation.extractionVersion.id,
      extractionTextSha256: representation.extractionVersion.textSha256,
      representationProfile: representation.pageMap.representationProfile,
      pageMapId: representation.pageMap.id,
      pageMapSha256: representation.pageMap.sha256,
      configurationSha256: representation.pageMap.configurationSha256,
      pageCount: representation.pageMap.pageCount,
    },
  });
}
/** Inactive v2 source owner; never collection/model eligibility or PDF admission. */
export class MixedDocumentReadRepository implements MixedDocumentReadPort {
  constructor(private readonly pool: Pool) {}
  async list(actor: string, matter: string, rawCursor?: string | null) {
    return this.inventory(actor, matter, rawCursor, PAGE_SIZE);
  }
  // Local inference needs one locked scope, never a concatenation of independently authorized pages.
  async questionScope(actor: string, matter: string) {
    return this.inventory(actor, matter, null, 64);
  }
  private async inventory(
    actor: string,
    matter: string,
    rawCursor: string | null | undefined,
    size: 20 | 64,
  ) {
    return this.withInventory(actor, matter, rawCursor, size, (_, page) => Promise.resolve(page));
  }
  async withQuestionScope<T>(
    actor: string,
    matter: string,
    run: (c: PoolClient, page: WorkspaceContract<'document-list-v2'>) => Promise<T>,
  ) {
    return this.withInventory(actor, matter, null, 64, run);
  }
  private async withInventory<T>(
    actor: string,
    matter: string,
    rawCursor: string | null | undefined,
    size: 20 | 64,
    run: (c: PoolClient, page: WorkspaceContract<'document-list-v2'>) => Promise<T>,
  ) {
    actor = canonical(actor);
    matter = canonical(matter);
    const after = parseCursor(rawCursor, actor, matter);
    return transaction(this.pool, async (c) => {
      const firm = await authority(c, actor, matter);
      const selected = await keys(c, actor, matter, after, size);
      await lockJobs(
        c,
        actor,
        firm,
        matter,
        selected.flatMap((k) => (k.job_id ? [k.job_id] : [])),
      );
      for (const id of selected
        .filter((k) => k.rank === 0)
        .map((k) => k.source_id)
        .sort())
        await lockDocument(c, actor, matter, id);
      const stable = await keys(c, actor, matter, after, size);
      if (JSON.stringify(stable) !== JSON.stringify(selected)) throw busy();
      const documents: DocumentSummaryV2[] = [];
      for (const k of selected.slice(0, size))
        documents.push(
          summary(
            k.rank === 0
              ? await committed(c, actor, matter, k.owner_id)
              : await retained(c, actor, matter, k.owner_id),
          ),
        );
      if (JSON.stringify(await keys(c, actor, matter, after, size)) !== JSON.stringify(selected))
        throw busy();
      return run(
        c,
        wire('document-list-v2', {
          ...ENVELOPE,
          matterId: matter,
          documents,
          nextCursor: selected.length > size ? cursorFor(actor, matter, selected[size - 1]!) : null,
        }),
      );
    });
  }
  async detail(actor: string, matter: string, raw: MixedDocumentReference) {
    const ref = ownReference(raw);
    actor = canonical(actor);
    matter = canonical(matter);
    const kind = ref.kind,
      id = ref.id;
    return transaction(this.pool, async (c) => {
      const firm = await authority(c, actor, matter);
      if (kind === 'retained-intake') await lockJobs(c, actor, firm, matter, [id]);
      const document =
        kind === 'committed'
          ? await committed(c, actor, matter, id)
          : await retained(c, actor, matter, id);
      return wire('document-response-v2', { ...ENVELOPE, document });
    });
  }
  async search(
    actor: string,
    matter: string,
    input: WorkspaceContract<'mixed-source-search-input-v2'>,
  ) {
    actor = canonical(actor);
    matter = canonical(matter);
    let query: string;
    try {
      query = validateSourceSearchQuery(input.query);
    } catch (error) {
      if (error instanceof SourceSearchValidationError) throw new MixedSourceSearchQueryError();
      throw error;
    }
    const after = input.after
      ? {
          documentVersionId: canonical(input.after.documentVersionId),
          startByte: input.after.startByte,
        }
      : null;
    return transaction(this.pool, async (c) => {
      await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await c.query("SET LOCAL statement_timeout='5000ms'");
      await c.query("SET LOCAL lock_timeout='500ms'");
      const firm = await authority(c, actor, matter);
      const { rows: originals } = await c.query<{ id: string; pdf_bytes: number }>(
        `SELECT d.id, CASE WHEN d.metadata->>'mediaType'='application/pdf'
             THEN octet_length(d.original_bytes) ELSE 0 END AS pdf_bytes
         FROM workbench.document_versions d
         JOIN workbench.document_access a ON a.document_version_id=d.id AND a.matter_id=d.matter_id
           AND a.firm_id=d.firm_id AND a.principal_id=$1 AND a.active
         WHERE d.matter_id=$2 AND d.firm_id=$3 ORDER BY d.id LIMIT 65`,
        [actor, matter, firm],
      );
      const overLimit = () =>
        new RepositoryConflict('This matter exceeds the current mixed Search limits');
      const originalBytes = originals.reduce((total, row) => total + row.pdf_bytes, 0);
      if (originals.length > 64 || originalBytes > 16 * 1024 * 1024) {
        for (const { id } of originals) await lockDocument(c, actor, matter, id);
        throw overLimit();
      }

      type Hit = WorkspaceContract<'mixed-source-search-response-v2'>['items'][number];
      const hits: Hit[] = [];
      const termRows: string[] = [];
      let termBytes = 2;
      let searchable = 0;
      let readBytes = 0;
      for (const { id } of originals) {
        const document = await committed(c, actor, matter, id);
        if (document.kind !== 'committed') throw busy();
        const representation = document.representation;
        if (
          representation.state === 'unavailable' ||
          representation.textState === 'no-extractable-text'
        )
          continue;
        const extraction = representation.extractionVersion;
        const source = document.original.documentVersion;
        const bytes = Buffer.from(extraction.normalizedText, 'utf8');
        readBytes += bytes.length;
        if (readBytes > 8 * 1024 * 1024) throw overLimit();
        const documentHits: Hit[] = [];
        const add = (text: string, offset: number, location: Hit['location']) => {
          const passages = planSourceSearchPassages(text);
          if (after && id < after.documentVersionId) return;
          for (const passage of passages) {
            const startByte = offset + passage.startByte;
            if (after && id === after.documentVersionId && startByte <= after.startByte) continue;
            documentHits.push({
              documentVersionId: source.id,
              documentContentSha256: source.contentSha256,
              extractionVersionId: extraction.id,
              extractionTextSha256: extraction.textSha256,
              filename: document.filename,
              startByte,
              endByte: offset + passage.endByte,
              quote: passage.quote,
              quoteSha256: hash(passage.quote),
              location,
            });
          }
        };
        try {
          if (representation.state === 'pdf-page-text') {
            for (const page of representation.pageMap.pages) {
              if (page.state === 'text-present') {
                add(bytes.subarray(page.startByte, page.endByte).toString('utf8'), page.startByte, {
                  kind: 'pdf-page',
                  page: page.page,
                  pageMapSha256: representation.pageMap.sha256,
                });
              }
            }
          } else {
            add(extraction.normalizedText, 0, { kind: 'canonical-text' });
          }
        } catch (error) {
          if (
            error instanceof SourceSearchProjectionError &&
            ['INVALID_TEXT', 'SOURCE_TOO_LARGE', 'TOKEN_TOO_LARGE'].includes(error.message)
          )
            continue;
          throw error;
        }
        searchable++;
        for (const hit of documentHits) {
          const row = JSON.stringify({ sequence: hits.length, quote: hit.quote });
          termBytes += Buffer.byteLength(row) + (hits.length > 0 ? 1 : 0);
          if (termBytes > 16 * 1024 * 1024) throw overLimit();
          hits.push(hit);
          termRows.push(row);
        }
      }
      const terms = '[' + termRows.join(',') + ']';
      const { rows: matched } = await c.query<{ sequence: number }>(
        `SELECT sequence FROM jsonb_to_recordset($1::jsonb) AS w(sequence integer, quote text)
         WHERE to_tsvector('simple', replace(quote, chr(65279), ' ')) @@ plainto_tsquery('simple', $2)
         ORDER BY sequence LIMIT 21`,
        [terms, query],
      );
      const items = matched.slice(0, 20).map(({ sequence }) => hits[sequence]!);
      const last = items.at(-1);
      return wire('mixed-source-search-response-v2', {
        ...ENVELOPE,
        matterId: matter,
        query,
        searchProfile: 'pg-live-mixed-page-words-v1',
        scope: 'current-principal-authorized-committed-originals',
        coverage: {
          total: originals.length,
          searchable,
          unavailable: originals.length - searchable,
        },
        items,
        next:
          matched.length > 20 && last
            ? { documentVersionId: last.documentVersionId, startByte: last.startByte }
            : null,
      });
    });
  }
  private async exactPage(c: PoolClient, actor: string, matter: string, target: PdfPageTarget) {
    const { documentVersionId, extractionVersionId, pageMapSha256, page: pageNumber } = target;
    await authority(c, actor, matter);
    const document = await committed(c, actor, matter, canonical(documentVersionId));
    if (document.kind !== 'committed' || document.representation.state !== 'pdf-page-text')
      throw new RepositoryAccessDenied();
    const { extractionVersion, pageMap } = document.representation;
    if (
      extractionVersion.id.toLowerCase() !== extractionVersionId.toLowerCase() ||
      pageMap.sha256 !== pageMapSha256
    )
      throw new RepositoryConflict('The requested PDF page binding no longer matches');
    if (!Number.isSafeInteger(pageNumber) || pageNumber < 1 || pageNumber > pageMap.pageCount)
      throw new RepositoryAccessDenied();
    const page = pageMap.pages[pageNumber - 1];
    if (!page || page.page !== pageNumber) throw new RepositoryAccessDenied();
    const bytes = Buffer.from(extractionVersion.normalizedText, 'utf8').subarray(
      page.startByte,
      page.endByte,
    );
    if (hash(bytes) !== page.textSha256)
      throw new RepositoryConflict('The requested PDF page binding no longer matches');
    return { document, extractionVersion, pageMap, page, bytes };
  }

  async page(actor: string, matter: string, target: PdfPageTarget) {
    const { document, extractionVersion, pageMap, page, bytes } = await transaction(
      this.pool,
      (c) => this.exactPage(c, canonical(actor), canonical(matter), target),
    );
    return wire('pdf-page-response-v2', {
      ...ENVELOPE,
      original: document.original,
      extractionVersionId: extractionVersion.id,
      extractionTextSha256: extractionVersion.textSha256,
      configurationSha256: pageMap.configurationSha256,
      pageMapId: pageMap.id,
      pageMapSha256: pageMap.sha256,
      pageCount: pageMap.pageCount,
      page,
      canonicalText: bytes.toString('utf8'),
    });
  }
  async savePageEvidence(
    actor: string,
    matter: string,
    target: PdfPageTarget,
    input: WorkspaceContract<'pdf-page-evidence-input-v2'>,
  ) {
    actor = canonical(actor);
    matter = canonical(matter);
    const operation = canonical(input.operationId);
    const { startByte, endByte } = input;
    return transaction(this.pool, async (c) => {
      await c.query("SET LOCAL lock_timeout='500ms'");
      const firm = await authority(c, actor, matter);
      const id = pageEvidenceId(
        firm,
        actor,
        matter,
        canonical(target.documentVersionId),
        operation,
      );
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('pdf-page-evidence-v2:'||$1,0))",
        [id],
      );
      const { document, extractionVersion, pageMap, page, bytes } = await this.exactPage(
        c,
        actor,
        matter,
        target,
      );
      if (startByte < page.startByte || endByte > page.endByte || endByte <= startByte)
        throw new PdfPageSelectionError();
      const selected = bytes.subarray(startByte - page.startByte, endByte - page.startByte);
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(selected);
      } catch {
        throw new PdfPageSelectionError();
      }
      const original = document.original.documentVersion;
      const store = new WorkbenchRepository(this.pool);
      const existing = await store.getEvidenceBindingFrom(c, actor, matter, original.id, id);
      if (
        existing &&
        (existing.span.extractionVersionId !== extractionVersion.id ||
          existing.span.startByte !== startByte ||
          existing.span.endByte !== endByte ||
          existing.span.quoteSha256 !== hash(selected))
      ) {
        throw new RepositoryConflict('The evidence identifier already has another binding');
      }
      let span = existing?.span;
      if (!span) {
        try {
          span = await store.storeEvidenceInTransaction(
            c,
            actor,
            matter,
            original.id,
            createSourceSpan(
              {
                documentVersion: original,
                extractionVersion,
                id,
                startByte,
                endByte,
                createdAt: new Date().toISOString(),
              },
              hash,
            ),
          );
        } catch (error) {
          if (error && typeof error === 'object' && 'code' in error && error.code === '23505')
            throw new RepositoryConflict('The evidence identifier already has another binding');
          throw error;
        }
      }
      return wire('pdf-page-evidence-response-v2', {
        ...ENVELOPE,
        pageMapSha256: pageMap.sha256,
        page: page.page,
        span,
      });
    });
  }

  async listPageEvidence(actor: string, matter: string, target: PdfPageTarget, after?: string) {
    actor = canonical(actor);
    matter = canonical(matter);
    return transaction(this.pool, async (c) => {
      const { document, extractionVersion, page } = await this.exactPage(c, actor, matter, target);
      const rows = await new WorkbenchRepository(this.pool).listEvidenceFrom(
        c,
        actor,
        matter,
        document.original.documentVersion.id,
        undefined,
        {
          extractionVersionId: extractionVersion.id,
          startByte: page.startByte,
          endByte: page.endByte,
          ...(after ? { after: canonical(after) } : {}),
        },
      );
      for (const span of rows) {
        resolveEvidence(
          { documentVersion: document.original.documentVersion, extractionVersion, span },
          hash,
        );
      }
      const items = rows.slice(0, 20);
      return wire('pdf-page-evidence-list-v2', {
        ...ENVELOPE,
        items,
        next: rows.length > items.length ? (items.at(-1)?.id ?? null) : null,
      });
    });
  }

  async pageEvidence(actor: string, matter: string, target: PdfPageTarget, id: string) {
    actor = canonical(actor);
    matter = canonical(matter);
    id = canonical(id);
    return transaction(this.pool, async (c) => {
      const { document, extractionVersion, pageMap, page } = await this.exactPage(
        c,
        actor,
        matter,
        target,
      );
      const existing = await new WorkbenchRepository(this.pool).getEvidenceBindingFrom(
        c,
        actor,
        matter,
        document.original.documentVersion.id,
        id,
      );
      const span = existing?.span;
      if (
        !span ||
        span.extractionVersionId !== extractionVersion.id ||
        span.startByte < page.startByte ||
        span.endByte > page.endByte
      )
        throw new RepositoryAccessDenied();
      return wire('pdf-page-evidence-response-v2', {
        ...ENVELOPE,
        pageMapSha256: pageMap.sha256,
        page: page.page,
        span,
      });
    });
  }

  async ingestion(actor: string, matter: string, id: string) {
    actor = canonical(actor);
    matter = canonical(matter);
    id = canonical(id);
    // A worker can claim the job between upload commit and the receipt read.
    // Retry only that read in a fresh authorized transaction, never the upload.
    for (let attempt = 0; ; attempt++) {
      try {
        return await transaction(this.pool, async (c) => {
          const firm = await authority(c, actor, matter);
          await lockJobs(c, actor, firm, matter, [id]);
          const j = await jobRow(c, actor, matter, id);
          if (j.snapshot.status !== 'completed') return wire('ingestion-job-v2', retainedJob(j));
          const doc = await retained(c, actor, matter, id);
          if (doc.kind !== 'committed') throw busy();
          return completedJob(j, doc.original.documentVersion);
        });
      } catch (error) {
        if (!(error instanceof JobReadBusy) || attempt >= 3) throw error;
        await delay(25 * 2 ** attempt);
      }
    }
  }
  async original(actor: string, matter: string, raw: MixedDocumentReference) {
    const ref = ownReference(raw);
    actor = canonical(actor);
    matter = canonical(matter);
    const kind = ref.kind,
      id = ref.id;
    return transaction(this.pool, async (c) => {
      const firm = await authority(c, actor, matter);
      let documentId: string | null = kind === 'committed' ? id : null;
      let original: unknown;
      let completedInput: ReturnType<typeof retainedOriginal> | null = null;
      if (kind === 'retained-intake') {
        await lockJobs(c, actor, firm, matter, [id]);
        const j = await jobRow(c, actor, matter, id);
        if (j.snapshot.status === 'completed') {
          documentId = j.document_version_id;
          completedInput = retainedOriginal(j);
        } else original = retainedOriginal(j);
      }
      let bytes: Buffer;
      if (documentId) {
        await lockDocument(c, actor, matter, documentId);
        const bound = await c.query<{ size: number; byte_length: number }>(
          'SELECT octet_length(metadata::text) AS size,octet_length(original_bytes) AS byte_length FROM workbench.document_versions WHERE id=$1 AND matter_id=$2',
          [documentId, matter],
        );
        if (!bound.rows[0] || bound.rows[0].size > MAX_METADATA_BYTES)
          throw new RepositoryConflict('Stored original metadata exceeds this read profile');
        if (bound.rows[0].byte_length > 5242880)
          throw new RepositoryConflict('Original is outside this read profile');
        const r = await c.query<{ metadata: DocumentVersion; original_bytes: Buffer }>(
          'SELECT metadata,original_bytes FROM workbench.document_versions WHERE id=$1 AND matter_id=$2',
          [documentId, matter],
        );
        const row = r.rows[0];
        if (!row) throw new RepositoryAccessDenied();
        assertDocumentVersion(row.metadata);
        if (
          row.metadata.id.toLowerCase() !== documentId ||
          row.metadata.matterId.toLowerCase() !== matter ||
          row.original_bytes.length !== row.metadata.byteLength ||
          hash(row.original_bytes) !== row.metadata.contentSha256
        )
          throw new RepositoryConflict('Stored original integrity does not match');
        if (
          completedInput &&
          (row.metadata.contentSha256 !== completedInput.contentSha256 ||
            row.metadata.byteLength !== completedInput.byteLength ||
            row.metadata.mediaType !== completedInput.mediaType)
        )
          throw new RepositoryConflict('Completed input original identity does not match');
        original = { kind: 'committed', documentVersion: row.metadata };
        bytes = row.original_bytes;
      } else {
        const bound = await c.query<{ byte_length: number }>(
          'SELECT octet_length(original_bytes) AS byte_length FROM workbench.ingestion_jobs WHERE id=$1 AND subject_id=$2 AND matter_id=$3',
          [id, actor, matter],
        );
        if (!bound.rows[0]) throw new RepositoryAccessDenied();
        if (bound.rows[0].byte_length < 1 || bound.rows[0].byte_length > 5242880)
          throw new RepositoryConflict('Original is outside this read profile');
        const r = await c.query<{ original_bytes: Buffer }>(
          'SELECT original_bytes FROM workbench.ingestion_jobs WHERE id=$1 AND subject_id=$2 AND matter_id=$3',
          [id, actor, matter],
        );
        if (!r.rows[0]) throw new RepositoryAccessDenied();
        bytes = r.rows[0].original_bytes;
        const expected = retainedOriginal(await jobRow(c, actor, matter, id));
        if (bytes.length !== expected.byteLength || hash(bytes) !== expected.contentSha256)
          throw new RepositoryConflict('Retained original integrity does not match');
      }
      if (bytes.length > 5242880)
        throw new RepositoryConflict('Original is outside this read profile');
      return wire('original-bytes-response-v2', {
        ...ENVELOPE,
        original,
        contentBase64: bytes.toString('base64'),
      });
    });
  }
}
