import type { PoolClient } from 'pg';
import {
  assertContract,
  assertSourceSpan,
  type ReviewInputDocument,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import { resolveEvidence } from '../../modules/evidence/index.js';
import {
  normalizeMatterAssistantSources,
  sameMatterAssistantValue,
} from '../../modules/matter-assistant/index.js';
import { MatterAssistantError } from '../../application/matter-assistantports.js';
import {
  authorizedHumanNoteSources,
  authorizeLegacySourceBindings,
  noteProfileRefusal,
  type LegacySourceDisposition,
} from './matter-assistant-records.js';
import { matterAuthority, lockSources, sha256 } from './review-table-records.js';
const limited = (): never => {
  throw new MatterAssistantError('INPUT_LIMIT');
};
interface Selected {
  evidence: SourceSpan[];
  sources: ReviewInputDocument[];
  tables: string[];
}
const historical = (relation: 'review_table_cells' | 'review_table_cell_events') => {
  const answer =
    relation === 'review_table_cells' ? "c.metadata->'answer'" : "c.metadata->'cell'->'answer'";
  return `SELECT inputs.document_version_id,inputs.extraction_version_id FROM workbench.${relation} c
  CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(${answer}->'spanIds')='array' THEN ${answer}->'spanIds' ELSE '[]'::jsonb END) cited(id)
  JOIN workbench.assessment_result_spans linked ON linked.span_id::text=lower(cited.id)
  JOIN workbench.assessment_results result ON result.id=linked.result_id
  JOIN workbench.review_inputs inputs ON inputs.review_id=result.review_id WHERE c.table_id=ANY($1::uuid[])`;
};
async function selection(c: PoolClient, ids: readonly string[]): Promise<Selected | null> {
  const rows = await c.query<{
    metadata: unknown;
    document_version_id: string;
    extraction_version_id: string;
  }>(
    'SELECT metadata,document_version_id,extraction_version_id FROM workbench.evidence_spans WHERE id=ANY($1::uuid[]) ORDER BY id',
    [ids],
  );
  if (rows.rowCount !== ids.length) return null;
  const evidence: SourceSpan[] = [];
  for (const row of rows.rows) {
    assertSourceSpan(row.metadata);
    if (
      row.metadata.documentVersionId !== row.document_version_id ||
      row.metadata.extractionVersionId !== row.extraction_version_id
    )
      return null;
    evidence.push(row.metadata);
  }
  const tables = (
    await c.query<{ id: string }>(
      'SELECT DISTINCT saved.table_id AS id FROM workbench.table_assistance_saved_spans linked JOIN workbench.table_assistance_saves saved ON saved.id=linked.save_id WHERE linked.span_id=ANY($1::uuid[]) ORDER BY id',
      [ids],
    )
  ).rows.map((r) => r.id);
  const inherited = await c.query<{ document_version_id: string; extraction_version_id: string }>(
    `SELECT i.document_version_id,i.extraction_version_id FROM workbench.assessment_result_spans linked JOIN workbench.assessment_results result ON result.id=linked.result_id JOIN workbench.review_inputs i ON i.review_id=result.review_id WHERE linked.span_id=ANY($1::uuid[])`,
    [ids],
  );
  // Preserve the exact extraction of every inherited row, criteria source and historical assessment.
  const tableRefs = tables.length
    ? (
        await c.query<{ document_version_id: string; extraction_version_id: string }>(
          `SELECT document_version_id,extraction_version_id FROM workbench.review_table_rows WHERE table_id=ANY($1::uuid[])
  UNION SELECT s.document_version_id,s.extraction_version_id FROM workbench.review_tables t JOIN workbench.review_criteria_sources s ON s.criteria_set_id=t.criteria_set_id WHERE t.id=ANY($1::uuid[])
  UNION ${historical('review_table_cells')} UNION ${historical('review_table_cell_events')}`,
          [tables],
        )
      ).rows
    : [];
  const refs = [
    ...evidence.map((s) => ({
      document_version_id: s.documentVersionId,
      extraction_version_id: s.extractionVersionId,
    })),
    ...inherited.rows,
    ...tableRefs,
  ];
  const byDocument = new Map<string, string>();
  for (const ref of refs) {
    if (
      byDocument.has(ref.document_version_id) &&
      byDocument.get(ref.document_version_id) !== ref.extraction_version_id
    )
      return null;
    byDocument.set(ref.document_version_id, ref.extraction_version_id);
  }
  const sources: ReviewInputDocument[] = [];
  for (const [document, extraction] of [...byDocument].sort(([a], [b]) => a.localeCompare(b))) {
    const r = await c.query<{ document_content_sha256: string; extraction_text_sha256: string }>(
      "SELECT d.metadata->>'contentSha256' AS document_content_sha256,e.metadata->>'textSha256' AS extraction_text_sha256 FROM workbench.document_versions d JOIN workbench.extraction_versions e ON e.document_version_id=d.id AND e.id=$2 WHERE d.id=$1",
      [document, extraction],
    );
    if (!r.rows[0]) return null;
    sources.push({
      documentVersionId: document,
      extractionVersionId: extraction,
      documentContentSha256: r.rows[0].document_content_sha256,
      extractionTextSha256: r.rows[0].extraction_text_sha256,
    });
  }
  return { evidence, sources: normalizeMatterAssistantSources(sources), tables };
}
/** Resolve saved identities and all inherited restrictions; a span ID is never an authority token. */
export async function resolveMatterNoteEvidence(
  c: PoolClient,
  actor: string,
  matter: string,
  raw: readonly string[],
  disposition: LegacySourceDisposition = 'conceal',
) {
  const ids = raw.map((id) => id.toLowerCase()).sort();
  if (ids.length < 1 || ids.length > 16 || new Set(ids).size !== ids.length) return limited();
  const firm = await matterAuthority(c, actor, matter);
  if (!firm) return null;
  const selected = await selection(c, ids);
  if (!selected) return null;
  if (
    !(await lockSources(
      c,
      actor,
      matter,
      firm,
      selected.sources.map((s) => s.documentVersionId),
    ))
  )
    return null;

  const invalidOwners = await c.query(
    `SELECT 1 FROM workbench.assessment_result_spans linked JOIN workbench.assessment_results result ON result.id=linked.result_id
    WHERE linked.span_id=ANY($1::uuid[]) AND (result.firm_id<>$2 OR result.matter_id<>$3 OR NOT EXISTS(SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=result.review_id))
    UNION SELECT 1 FROM workbench.table_assistance_saved_spans linked JOIN workbench.table_assistance_saves saved ON saved.id=linked.save_id JOIN workbench.review_tables owner ON owner.id=saved.table_id
    WHERE linked.span_id=ANY($1::uuid[]) AND (saved.firm_id<>$2 OR saved.matter_id<>$3 OR owner.firm_id<>$2 OR owner.matter_id<>$3)`,
    [ids, firm, matter],
  );
  if (invalidOwners.rowCount) return null;
  // Table evidence can acquire additional historical restrictions. Hold its mutable cells while
  // rechecking the union, then keep these locks through create/read/replay and source inspection.
  if (selected.tables.length) {
    await c.query(
      'SELECT table_id FROM workbench.review_table_cells WHERE table_id=ANY($1::uuid[]) ORDER BY table_id,document_version_id,criterion_id FOR SHARE',
      [selected.tables],
    );
  }
  const confirmed = await selection(c, ids);
  if (!confirmed || !sameMatterAssistantValue(selected, confirmed)) return null;
  if (confirmed.sources.length > 4) {
    const refusal = disposition === 'refuse' ? noteProfileRefusal : undefined;
    if (!(await authorizeLegacySourceBindings(c, matter, firm, confirmed.sources, refusal)))
      return null;
    return limited();
  }
  const access = await authorizedHumanNoteSources(c, actor, matter, confirmed.sources, disposition);
  if (!access) return null;
  if (
    confirmed.evidence.reduce((total, span) => total + Buffer.byteLength(span.quote, 'utf8'), 0) >
    65536
  )
    return limited();
  for (const span of confirmed.evidence) {
    const source = access.sources.find(
      (s) =>
        s.document.id === span.documentVersionId && s.extraction.id === span.extractionVersionId,
    );
    if (!source) return null;
    resolveEvidence(
      { documentVersion: source.document, extractionVersion: source.extraction, span },
      sha256,
    );
  }
  const result = { matterId: matter, evidence: selected.evidence, sources: selected.sources };
  assertContract('matter-note-evidence-preflight', result);
  return { ...result, access };
}
