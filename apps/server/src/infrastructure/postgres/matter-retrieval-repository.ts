import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  ContractValidationError,
  assertDocumentVersion,
  assertExtractionVersion,
  type CreateMatterRetrievalPlanInput,
  type MatterRetrievalPlan,
  type DocumentVersion,
  type ExtractionVersion,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import {
  MatterRetrievalError,
  type MatterRetrievalPlanStore,
} from '../../application/matter-retrievalports.js';
import {
  createRetrievalPlan,
  selectRetrievalTerms,
  selectRetrievalPassages,
  MATTER_RETRIEVAL_PROFILE,
} from '../../modules/matter-assistant/index.js';
import {
  resolveSourceSearchPassage,
  SourceSearchProjectionError,
} from '../../modules/source-search/index.js';
import { LEGACY_SOURCE_MEDIA_TYPES } from '../../application/source-profile.js';
import { requireLegacyCollectionProfile } from './legacy-source-profile.js';
import { transaction, RepositoryConflict } from './repository.js';
import {
  authorizeRetrievalDependencies,
  authorizeRetrievalScope,
  lockRetrievalSources,
  scopeReference,
} from './matter-retrieval-records.js';
import { matterAuthority, validIds, requestHash, sha256 } from './review-table-records.js';
interface ScopeRow {
  id: string;
  document_sha256: string;
  extraction_id: string;
  extraction_sha256: string;
  state: string | null;
}
export class MatterRetrievalRepository implements MatterRetrievalPlanStore {
  constructor(private readonly pool: Pool) {}
  private async existing(
    c: PoolClient,
    actor: string,
    matter: string,
    input: CreateMatterRetrievalPlanInput,
  ) {
    const prior = await c.query<{
      id: string;
      request_sha256: string;
      metadata: MatterRetrievalPlan;
      conversation_owned: boolean;
    }>(
      'SELECT id,request_sha256,metadata,EXISTS(SELECT 1 FROM workbench.matter_conversation_plans cp WHERE cp.id=p.id) AS conversation_owned FROM workbench.matter_retrieval_plans p WHERE subject_id=$1 AND operation_id=$2',
      [actor, input.operationId],
    );
    const found = prior.rows[0];
    if (!found) return undefined;
    if (found.conversation_owned) return null;
    if (!(await authorizeRetrievalScope(c, actor, matter, found.metadata))) return null;
    if (
      found.id !== input.planId ||
      found.request_sha256 !== requestHash({ kind: 'matter-retrieval-plan', matter, ...input })
    )
      throw new MatterRetrievalError('RETRIEVAL_CONFLICT');
    return { plan: found.metadata, replay: true };
  }
  async get(actor: string, matter: string, id: string) {
    if (!validIds(actor, matter, id)) return null;
    [actor, matter, id] = [actor, matter, id].map((v) => v.toLowerCase()) as [
      string,
      string,
      string,
    ];
    return transaction(this.pool, async (c) => {
      const result = await c.query<{ metadata: MatterRetrievalPlan }>(
        'SELECT metadata FROM workbench.matter_retrieval_plans p WHERE id=$1 AND matter_id=$2 AND NOT EXISTS(SELECT 1 FROM workbench.matter_conversation_plans cp WHERE cp.id=p.id)',
        [id, matter],
      );
      const plan = result.rows[0]?.metadata;
      return plan && (await authorizeRetrievalScope(c, actor, matter, plan)) ? plan : null;
    });
  }
  /** Caller owns the repeatable-read transaction. Extra dependencies share one sorted lock set. */
  async createInTransaction(
    c: PoolClient,
    actor: string,
    matter: string,
    input: CreateMatterRetrievalPlanInput,
    options: {
      readonly additionalDependencies: readonly ReviewInputDocument[];
      readonly allowExisting: boolean;
    } = { additionalDependencies: [], allowExisting: true },
  ) {
    assertContract('create-matter-retrieval-plan-input', input);
    const previous = await this.existing(c, actor, matter, input);
    if (previous !== undefined) {
      if (!options.allowExisting) throw new MatterRetrievalError('RETRIEVAL_CONFLICT');
      return previous;
    }
    const firm = await matterAuthority(c, actor, matter);
    if (!firm) return null;
    const priorSources = options.additionalDependencies;
    if (!priorSources.length) await requireLegacyCollectionProfile(c, actor, matter, firm);
    const candidatesForLock = await c.query<{ id: string }>(
      `SELECT d.id FROM workbench.document_versions d
    JOIN workbench.document_access a ON a.document_version_id=d.id AND a.principal_id=$1 AND a.matter_id=$2 AND a.firm_id=$3 AND a.active
    JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
    WHERE d.matter_id=$2 AND d.firm_id=$3 AND d.metadata->>'mediaType'=ANY($4::text[]) ORDER BY d.id LIMIT 501`,
      [actor, matter, firm, LEGACY_SOURCE_MEDIA_TYPES],
    );
    const ids = candidatesForLock.rows.map((row) => row.id);
    if (
      !(await lockRetrievalSources(c, actor, matter, firm, [
        ...ids,
        ...priorSources.map((ref) => ref.documentVersionId),
      ]))
    )
      return null;
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('matter-retrieval-plan:'||$1::text||':'||$2::text,0))",
      [actor, input.operationId],
    );
    const replay = await this.existing(c, actor, matter, input);
    if (replay !== undefined) return replay;
    if (priorSources.length) {
      // A new profile refusal must not reveal an otherwise concealed conversation.
      if (
        !(await authorizeRetrievalDependencies(c, actor, matter, priorSources, undefined, 'legacy'))
      )
        return null;
      await requireLegacyCollectionProfile(c, actor, matter, firm);
    }
    const scopeRows = await c.query<ScopeRow>(
      `SELECT d.id,d.metadata->>'contentSha256' AS document_sha256,e.id AS extraction_id,e.metadata->>'textSha256' AS extraction_sha256,
    CASE WHEN p.profile='pg-simple-words-v1' AND p.extraction_version_id=e.id AND p.document_sha256=d.metadata->>'contentSha256' AND p.extraction_sha256=e.metadata->>'textSha256'
    AND p.passage_count=(SELECT count(*) FROM workbench.source_search_passages b WHERE b.document_version_id=d.id) THEN p.state ELSE NULL END AS state
    FROM workbench.document_versions d
    JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id
    LEFT JOIN workbench.source_search_projections p ON p.document_version_id=d.id
    WHERE d.id=ANY($1::uuid[]) ORDER BY d.id`,
      [ids],
    );
    const supportedQuery = input.question
      .split(/[\t\n\v\f\r \uFEFF]/u)
      .every((token) => Buffer.byteLength(token, 'utf8') <= 1024);
    const tokens = await c.query<{ terms: string[] }>(
      "SELECT tsvector_to_array(to_tsvector('simple',translate($1,chr(65279),' '))) AS terms",
      [supportedQuery ? input.question : ''],
    );
    const normalized = selectRetrievalTerms(tokens.rows[0]!.terms),
      rows = scopeRows.rows.slice(0, 500);
    const scope = rows.map(scopeReference),
      coverage = {
        total: scope.length,
        ready: 0,
        pending: 0,
        failed: 0,
        capped: scopeRows.rows.length > 500,
      };
    for (const row of rows) {
      if (row.state === 'ready') coverage.ready++;
      else if (row.state === 'failed') coverage.failed++;
      else coverage.pending++;
    }
    let outcome: MatterRetrievalPlan['outcome'] = coverage.capped
      ? 'scope-capped'
      : coverage.pending || coverage.failed
        ? 'incomplete-index'
        : !supportedQuery
          ? 'unsupported-query'
          : normalized.length > 16
            ? 'too-many-terms'
            : !normalized.length
              ? 'no-searchable-terms'
              : 'no-matches';
    const candidates: MatterRetrievalPlan['candidates'] = [];
    if (outcome === 'no-matches' && scope.length) {
      const hits = await c.query<{
        id: string;
        extraction_id: string;
        start_byte: number;
        end_byte: number;
        quote: string;
        quote_sha256: string;
      }>(
        `WITH query AS (SELECT string_agg(quote_literal(term),' | ' ORDER BY term)::tsquery AS q FROM unnest($2::text[]) term)
      SELECT b.document_version_id AS id,b.extraction_version_id AS extraction_id,b.start_byte,b.end_byte,b.quote,b.quote_sha256
      FROM workbench.source_search_passages b CROSS JOIN query WHERE b.document_version_id=ANY($1::uuid[]) AND b.terms @@ query.q
      ORDER BY (SELECT count(*) FROM unnest($2::text[]) term WHERE b.terms @@ quote_literal(term)::tsquery) DESC,
      ts_rank_cd(b.terms,query.q) DESC,b.document_version_id,b.start_byte LIMIT 20`,
        [scope.map((ref) => ref.documentVersionId), normalized],
      );
      const cache = new Map<
        string,
        {
          document: DocumentVersion;
          extraction: ExtractionVersion;
          filename: string;
        }
      >();
      for (const hit of hits.rows) {
        let canonical = cache.get(hit.id);
        if (!canonical) {
          const body = await c.query<{
            document: unknown;
            extraction: unknown;
            filename: string;
          }>(
            'SELECT d.metadata AS document,e.metadata AS extraction,d.filename FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.id=d.initial_extraction_version_id AND e.document_version_id=d.id WHERE d.id=$1 AND d.matter_id=$2 AND d.firm_id=$3',
            [hit.id, matter, firm],
          );
          const row = body.rows[0];
          if (!row) throw new MatterRetrievalError('RETRIEVAL_UNAVAILABLE');
          assertDocumentVersion(row.document);
          assertExtractionVersion(row.extraction);
          canonical = {
            document: row.document,
            extraction: row.extraction,
            filename: row.filename,
          };
          cache.set(hit.id, canonical);
        }
        const ref = scope.find((value) => value.documentVersionId === hit.id)!;
        if (
          canonical.document.id !== ref.documentVersionId ||
          canonical.document.matterId !== matter ||
          canonical.document.contentSha256 !== ref.documentContentSha256 ||
          canonical.extraction.id !== ref.extractionVersionId ||
          canonical.extraction.documentVersionId !== canonical.document.id ||
          canonical.extraction.documentContentSha256 !== ref.documentContentSha256 ||
          canonical.extraction.textSha256 !== ref.extractionTextSha256 ||
          hit.extraction_id !== ref.extractionVersionId
        )
          throw new MatterRetrievalError('RETRIEVAL_UNAVAILABLE');
        const passage = resolveSourceSearchPassage(
          canonical.extraction.normalizedText,
          { startByte: hit.start_byte, endByte: hit.end_byte, quote: hit.quote },
          ref.extractionTextSha256,
          sha256,
        );
        if (passage.quoteSha256 !== hit.quote_sha256)
          throw new MatterRetrievalError('RETRIEVAL_UNAVAILABLE');
        candidates.push({ ...ref, filename: canonical.filename, ...passage });
      }
      if (candidates.length) outcome = 'ready';
    }
    const plan = createRetrievalPlan(
      {
        schemaVersion: 1,
        id: input.planId,
        matterId: matter,
        requestedBy: actor,
        question: input.question,
        profile: MATTER_RETRIEVAL_PROFILE,
        terms: normalized.length > 16 ? [] : normalized,
        scope,
        cappedSentinel: scopeRows.rows[500] ? scopeReference(scopeRows.rows[500]) : null,
        coverage,
        candidates,
        ...selectRetrievalPassages(candidates),
        outcome,
        budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
        selectionPolicy: 'ranked-whole-passage-prefix-v1',
        createdAt: new Date().toISOString(),
      },
      sha256,
    );
    await c.query(
      'INSERT INTO workbench.matter_retrieval_plans(id,firm_id,matter_id,subject_id,operation_id,request_sha256,plan_sha256,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)',
      [
        plan.id,
        firm,
        matter,
        actor,
        input.operationId,
        requestHash({ kind: 'matter-retrieval-plan', matter, ...input }),
        plan.planSha256,
        JSON.stringify(plan),
      ],
    );
    return { plan, replay: false };
  }
  async create(actor: string, matter: string, raw: CreateMatterRetrievalPlanInput) {
    assertContract('create-matter-retrieval-plan-input', raw);
    if (!validIds(actor, matter)) return null;
    [actor, matter] = [actor, matter].map((v) => v.toLowerCase()) as [string, string];
    const input = {
      ...raw,
      planId: raw.planId.toLowerCase(),
      operationId: raw.operationId.toLowerCase(),
    };
    try {
      return await transaction(this.pool, async (c) => {
        await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        await c.query("SET LOCAL statement_timeout='5000ms'");
        await c.query("SET LOCAL lock_timeout='500ms'");
        return this.createInTransaction(c, actor, matter, input);
      });
    } catch (error) {
      if (error instanceof ContractValidationError || error instanceof SourceSearchProjectionError)
        throw new MatterRetrievalError('RETRIEVAL_UNAVAILABLE');
      if (
        error instanceof RepositoryConflict ||
        (error && typeof error === 'object' && 'code' in error && String(error.code) === '40001')
      ) {
        // A repeatable-read concurrent preview can lose the insert race after its first snapshot.
        // Reconcile only the exact immutable receipt under fresh current authorization.
        return transaction(this.pool, async (c) => {
          const prior = await this.existing(c, actor, matter, input);
          if (prior !== undefined) return prior;
          throw new MatterRetrievalError('RETRIEVAL_CONFLICT');
        });
      }
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        ['57014', '55P03', '40001', '23505'].includes(String(error.code))
      )
        throw new MatterRetrievalError('RETRIEVAL_UNAVAILABLE');
      throw error;
    }
  }
}
