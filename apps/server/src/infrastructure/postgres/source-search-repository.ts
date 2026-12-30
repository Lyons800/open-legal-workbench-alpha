import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import {
  ContractValidationError,
  assertContract,
  assertDocumentVersion,
  assertExtractionVersion,
  type DocumentVersion,
  type ExtractionVersion,
  type SourceSearchInput,
  type SourceSearchResponse,
} from '@open-legal-workbench/contracts';
import {
  SourceSearchUnavailable,
  type SourceSearchStore,
} from '../../application/source-searchports.js';
import {
  SOURCE_SEARCH_PROFILE,
  SOURCE_SEARCH_LIMIT,
  SOURCE_SEARCH_MAX_BYTES,
  SourceSearchValidationError,
  SourceSearchProjectionError,
  validateSourceSearchQuery,
  planSourceSearchPassages,
  resolveSourceSearchPassage,
} from '../../modules/source-search/index.js';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import { requireLegacyCollectionProfile } from './legacy-source-profile.js';
import { transaction } from './repository.js';
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const validId = (id: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
const projectionValid = `p.profile=$2 AND p.extraction_version_id=d.initial_extraction_version_id
 AND p.document_sha256=d.metadata->>'contentSha256' AND p.extraction_sha256=e.metadata->>'textSha256'
 AND p.passage_count=(SELECT count(*) FROM workbench.source_search_passages b WHERE b.document_version_id=d.id)`;
interface SourceRow {
  id: string;
  extraction_id: string;
  document_sha256: string;
  extraction_sha256: string;
  bytes: number;
}
interface CanonicalRow {
  document: unknown;
  extraction: unknown;
  filename: string;
}
function canonical(row: CanonicalRow): {
  document: DocumentVersion;
  extraction: ExtractionVersion;
  filename: string;
} {
  try {
    assertDocumentVersion(row.document);
    assertExtractionVersion(row.extraction);
  } catch (error) {
    if (error instanceof ContractValidationError)
      throw new SourceSearchProjectionError('INVALID_IDENTITY');
    throw error;
  }
  if (
    row.document.id !== row.extraction.documentVersionId ||
    row.document.contentSha256 !== row.extraction.documentContentSha256
  )
    throw new SourceSearchProjectionError('INVALID_IDENTITY');
  return { document: row.document, extraction: row.extraction, filename: row.filename };
}
function unavailable(error: unknown): never {
  if (
    error instanceof SourceSearchProjectionError ||
    error instanceof ContractValidationError ||
    (error &&
      typeof error === 'object' &&
      'code' in error &&
      ['57014', '55P03', '40001'].includes(String(error.code)))
  )
    throw new SourceSearchUnavailable();
  throw error;
}
export class SourceSearchRepository implements SourceSearchStore {
  constructor(private readonly pool: Pool) {}
  async search(
    actor: string,
    matter: string,
    input: SourceSearchInput,
  ): Promise<SourceSearchResponse | null> {
    assertContract('source-search-input', input);
    validateSourceSearchQuery(input.query);
    if (!validId(actor) || !validId(matter)) return null;
    actor = actor.toLowerCase();
    matter = matter.toLowerCase();
    try {
      return await transaction(this.pool, async (c) => {
        await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await c.query("SET LOCAL statement_timeout='2000ms'");
        await c.query("SET LOCAL lock_timeout='250ms'");
        const authority = await c.query<{ firm: string | null }>(
          'SELECT workbench.lock_authorized_matter($1,$2) AS firm',
          [actor, matter],
        );
        const firm = authority.rows[0]?.firm;
        if (!firm) return null;
        const query = await c.query<{ nodes: number }>(
          "SELECT numnode(plainto_tsquery('simple',translate($1,chr(65279),' '))) AS nodes",
          [input.query],
        );
        if (!query.rows[0]?.nodes || query.rows[0].nodes > 31)
          throw new SourceSearchValidationError(
            'Enter one through sixteen searchable terms. Operators and stemming are not supported.',
          );
        await requireLegacyCollectionProfile(c, actor, matter, firm);
        // Current source authority precedes all projection counts, term matching and pagination.
        const sources = await c.query<{ id: string }>(
          `SELECT d.id FROM workbench.document_versions d
        JOIN workbench.document_access a ON a.document_version_id=d.id AND a.principal_id=$1 AND a.matter_id=$2 AND a.firm_id=$3 AND a.active
        WHERE d.matter_id=$2 AND d.firm_id=$3 AND d.metadata->>'mediaType'=ANY($4::text[]) ORDER BY d.id LIMIT 501`,
          [actor, matter, firm, LEGACY_SOURCE_MEDIA_TYPES],
        );
        const ids = sources.rows.slice(0, 500).map((r) => r.id);
        const locked = await c.query<{ firm: string | null }>(
          `SELECT workbench.lock_authorized_document($1,$2,id) AS firm FROM unnest($3::uuid[]) id ORDER BY id`,
          [actor, matter, sources.rows.map((row) => row.id)],
        );
        if (locked.rows.some((r) => r.firm !== firm)) return null;
        const coverageRows = await c.query<{ state: string | null }>(
          `SELECT CASE WHEN ${projectionValid} THEN p.state ELSE NULL END AS state
        FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
        LEFT JOIN workbench.source_search_projections p ON p.document_version_id=d.id WHERE d.id=ANY($1::uuid[])`,
          [ids, SOURCE_SEARCH_PROFILE],
        );
        const coverage = {
          total: ids.length,
          ready: 0,
          pending: 0,
          failed: 0,
          capped: sources.rows.length > 500,
        };
        for (const row of coverageRows.rows) {
          if (row.state === 'ready') coverage.ready++;
          else if (row.state === 'failed') coverage.failed++;
          else coverage.pending++;
        }
        const matches = await c.query<{
          id: string;
          extraction_id: string;
          start_byte: number;
          end_byte: number;
          quote: string;
          quote_sha256: string;
        }>(
          `SELECT d.id,p.extraction_version_id AS extraction_id,b.start_byte,b.end_byte,b.quote,b.quote_sha256
        FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
        JOIN workbench.source_search_projections p ON p.document_version_id=d.id
        JOIN workbench.source_search_passages b ON b.document_version_id=d.id AND b.extraction_version_id=e.id
        WHERE d.id=ANY($1::uuid[]) AND ${projectionValid} AND p.state='ready'
        AND b.terms @@ plainto_tsquery('simple',translate($3,chr(65279),' '))
        AND ($4::uuid IS NULL OR (d.id,b.start_byte)>($4::uuid,$5::bigint))
        ORDER BY d.id,b.start_byte LIMIT 21`,
          [
            ids,
            SOURCE_SEARCH_PROFILE,
            input.query,
            input.after?.documentVersionId.toLowerCase() ?? null,
            input.after?.startByte ?? 0,
          ],
        );
        const items: SourceSearchResponse['items'] = [];
        const cache = new Map<string, ReturnType<typeof canonical>>();
        for (const hit of matches.rows) {
          let source = cache.get(hit.id);
          if (!source) {
            const result = await c.query<CanonicalRow>(
              `SELECT d.metadata AS document,e.metadata AS extraction,d.filename FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3`,
              [hit.id, matter, firm],
            );
            if (!result.rows[0]) throw new SourceSearchProjectionError('STALE_PROJECTION');
            source = canonical(result.rows[0]);
            cache.set(hit.id, source);
          }
          if (
            source.document.id !== hit.id ||
            source.document.matterId !== matter ||
            source.extraction.id !== hit.extraction_id
          )
            throw new SourceSearchProjectionError('STALE_PROJECTION');
          const passage = resolveSourceSearchPassage(
            source.extraction.normalizedText,
            { startByte: hit.start_byte, endByte: hit.end_byte, quote: hit.quote },
            source.extraction.textSha256,
            sha256,
          );
          if (passage.quoteSha256 !== hit.quote_sha256)
            throw new SourceSearchProjectionError('STALE_PROJECTION');
          items.push({
            documentVersionId: hit.id,
            documentContentSha256: source.document.contentSha256,
            extractionVersionId: source.extraction.id,
            extractionTextSha256: source.extraction.textSha256,
            filename: source.filename,
            ...passage,
          });
        }
        const page = items.slice(0, SOURCE_SEARCH_LIMIT);
        const last = page.at(-1);
        const result: SourceSearchResponse = {
          schemaVersion: 1,
          matterId: matter,
          query: input.query,
          profile: SOURCE_SEARCH_PROFILE,
          scope: 'current-principal-authorized-ready-sources',
          observedAt: new Date().toISOString(),
          coverage,
          items: page,
          limit: 20,
          next:
            matches.rows.length > 20 && last
              ? { documentVersionId: last.documentVersionId, startByte: last.startByte }
              : null,
        };
        assertContract('source-search-response', result);
        return result;
      });
    } catch (error) {
      return unavailable(error);
    }
  }

  async rebuildNext(): Promise<boolean> {
    return transaction(this.pool, async (c) => {
      await c.query("SET LOCAL statement_timeout='5000ms'");
      // The transaction advisory lock covers planning and publication. No leased work survives commit.
      const candidates = await c.query<SourceRow>(
        `SELECT d.id,e.id AS extraction_id,d.metadata->>'contentSha256' AS document_sha256,e.metadata->>'textSha256' AS extraction_sha256,octet_length(e.metadata->>'normalizedText') AS bytes
        FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
        LEFT JOIN workbench.source_search_projections p ON p.document_version_id=d.id
        WHERE d.metadata->>'mediaType'=ANY($1::text[]) AND NOT COALESCE((${projectionValid}),false) ORDER BY d.id LIMIT 8`,
        [LEGACY_SOURCE_MEDIA_TYPES, SOURCE_SEARCH_PROFILE],
      );
      for (const row of candidates.rows) {
        const lock = await c.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_xact_lock(472032,hashtext($1)) AS locked',
          [row.id],
        );
        if (!lock.rows[0]?.locked) continue;
        // Recheck after lock acquisition; another worker may have committed while candidates loaded.
        const valid = await c.query(
          `SELECT 1 FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id JOIN workbench.source_search_projections p ON p.document_version_id=d.id WHERE d.id=$1 AND ${projectionValid}`,
          [row.id, SOURCE_SEARCH_PROFILE],
        );
        if (valid.rowCount) continue;
        let passages: ReturnType<typeof planSourceSearchPassages> = [];
        let failure: string | null = null;
        if (row.bytes > SOURCE_SEARCH_MAX_BYTES) failure = 'SOURCE_TOO_LARGE';
        else {
          const body = await c.query<CanonicalRow>(
            'SELECT d.metadata AS document,e.metadata AS extraction,d.filename FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id WHERE d.id=$1',
            [row.id],
          );
          try {
            if (!body.rows[0]) throw new SourceSearchProjectionError('INVALID_IDENTITY');
            const source = canonical(body.rows[0]);
            if (
              source.document.id !== row.id ||
              source.extraction.id !== row.extraction_id ||
              sha256(Buffer.from(source.extraction.normalizedText)) !== row.extraction_sha256
            )
              throw new SourceSearchProjectionError('INVALID_IDENTITY');
            passages = planSourceSearchPassages(source.extraction.normalizedText);
          } catch (error) {
            if (error instanceof SourceSearchProjectionError) failure = error.message;
            else throw error;
          }
        }
        await c.query(
          'DELETE FROM workbench.source_search_projections WHERE document_version_id=$1',
          [row.id],
        );
        await c.query(
          `INSERT INTO workbench.source_search_projections(document_version_id,extraction_version_id,profile,document_sha256,extraction_sha256,state,error_code,passage_count) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            row.id,
            row.extraction_id,
            SOURCE_SEARCH_PROFILE,
            row.document_sha256,
            row.extraction_sha256,
            failure ? 'failed' : 'ready',
            failure,
            passages.length,
          ],
        );
        if (passages.length)
          await c.query(
            `INSERT INTO workbench.source_search_passages(document_version_id,extraction_version_id,start_byte,end_byte,quote,quote_sha256)
          SELECT $1::uuid,$2::uuid,x.start_byte,x.end_byte,x.quote,x.quote_sha256 FROM jsonb_to_recordset($3::jsonb) x(start_byte integer,end_byte integer,quote text,quote_sha256 text)`,
            [
              row.id,
              row.extraction_id,
              JSON.stringify(
                passages.map((p) => ({
                  start_byte: p.startByte,
                  end_byte: p.endByte,
                  quote: p.quote,
                  quote_sha256: sha256(Buffer.from(p.quote)),
                })),
              ),
            ],
          );
        return true;
      }
      return false;
    });
  }
}
