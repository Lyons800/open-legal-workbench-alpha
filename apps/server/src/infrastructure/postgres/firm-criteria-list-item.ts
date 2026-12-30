import type { PoolClient } from 'pg';
import { assertContract, type FirmCriteriaList } from '@open-legal-workbench/contracts';
import { validateFirmCriteriaVersion } from '../../modules/review-tables/index.js';
import { sha256 } from './review-table-records.js';
/** History identity projections are bounded; only the selected visible version body is loaded. */
export async function readFirmCriteriaListItem(
  c: PoolClient,
  id: string,
  firm: string,
  canPublish: boolean,
): Promise<FirmCriteriaList['items'][number]> {
  const items = await c.query<{
    firm_id: string;
    revision: number;
    created_by: string;
    created_at: Date;
    updated_at: Date;
  }>(
    'SELECT firm_id,revision,created_by,created_at,updated_at FROM workbench.firm_criteria_items WHERE id=$1',
    [id],
  );
  const item = items.rows[0];
  if (!item || item.firm_id !== firm) throw new Error('Invalid firm Library item coordinates');
  const versions = await c.query<{
    version: number;
    digest: string;
    created_by: string;
    created_at: string;
  }>(
    "SELECT version,digest,created_by,metadata->>'createdAt' AS created_at FROM workbench.firm_criteria_versions WHERE item_id=$1 ORDER BY version",
    [id],
  );
  const history = await c.query<{
    revision: number;
    version: number;
    digest: string;
    status: 'published' | 'withdrawn';
    actor_id: string;
    created_at: Date;
    empty_note: boolean;
    nonblank_note: boolean;
  }>(
    "SELECT revision,version,digest,status,actor_id,created_at,(note='') AS empty_note,(length(btrim(note))>0) AS nonblank_note FROM workbench.firm_criteria_publication_events WHERE item_id=$1 ORDER BY revision",
    [id],
  );
  const states = new Map<number, (typeof history.rows)[number]>();
  let born = 0;
  let previousTime = item.created_at.getTime();
  if (
    history.rows.length !== item.revision ||
    versions.rows.length < 1 ||
    versions.rows.length > 30
  )
    throw new Error('Invalid firm Library history extent');
  for (const [index, v] of versions.rows.entries())
    if (v.version !== index + 1) throw new Error('Invalid firm Library version sequence');
  for (const [index, e] of history.rows.entries()) {
    const v = versions.rows[e.version - 1];
    const prior = states.get(e.version);
    if (
      !v ||
      e.revision !== index + 1 ||
      e.digest !== v.digest ||
      e.created_at.getTime() < previousTime ||
      (e.status === 'published'
        ? !!prior ||
          !e.empty_note ||
          e.version !== ++born ||
          e.actor_id !== v.created_by ||
          e.created_at.toISOString() !== v.created_at
        : !prior || prior.status !== 'published' || !e.nonblank_note)
    )
      throw new Error('Invalid firm Library publication history');
    states.set(e.version, e);
    previousTime = e.created_at.getTime();
  }
  if (
    born !== versions.rows.length ||
    versions.rows[0]!.created_by !== item.created_by ||
    versions.rows[0]!.created_at !== item.created_at.toISOString() ||
    previousTime !== item.updated_at.getTime()
  )
    throw new Error('Invalid firm Library item history');
  const publication = [...states.values()]
    .filter((e) => canPublish || e.status === 'published')
    .sort((a, b) => a.version - b.version)
    .at(-1);
  if (!publication) throw new Error('Missing visible firm Library version');
  const selected = await c.query<{
    metadata: unknown;
    firm_id: string;
    digest: string;
    created_by: string;
  }>(
    'SELECT metadata,firm_id,digest,created_by FROM workbench.firm_criteria_versions WHERE item_id=$1 AND version=$2',
    [id, publication.version],
  );
  const row = selected.rows[0];
  if (!row) throw new Error('Missing immutable firm Library version');
  assertContract('firm-criteria-version', row.metadata);
  const v = validateFirmCriteriaVersion(row.metadata, (text) => sha256(Buffer.from(text)));
  if (
    v.itemId !== id ||
    v.firmId !== firm ||
    row.firm_id !== firm ||
    v.version !== publication.version ||
    v.sha256 !== publication.digest ||
    row.digest !== v.sha256 ||
    v.createdBy !== row.created_by ||
    v.createdAt !== versions.rows[v.version - 1]!.created_at
  )
    throw new Error('Invalid firm Library version coordinates');
  return {
    itemId: id,
    title: v.title,
    version: v.version,
    sha256: v.sha256,
    status: publication.status,
    revision: item.revision,
    updatedAt: publication.created_at.toISOString(),
  };
}
