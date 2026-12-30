import type { Pool } from 'pg';
import {
  assertContract,
  type PublishFirmCriteriaInput,
  type PublishFirmCriteriaVersionInput,
  type WithdrawFirmCriteriaInput,
  type AdoptFirmCriteriaInput,
  type FirmCriteriaList,
} from '@open-legal-workbench/contracts';
import {
  FirmCriteriaConflict,
  type FirmCriteriaStore,
} from '../../application/firm-criteriaports.js';
import { LibraryReadUnavailable } from '../../application/review-tableports.js';
import {
  createFirmCriteriaVersion,
  normalizeFirmCriteriaInput,
} from '../../modules/review-tables/index.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import {
  requestHash,
  validIds,
  sha256,
  matterAuthority,
  resourceAuthority,
} from './review-table-records.js';
import {
  appendFirmEvent,
  firmActor,
  firmOperation,
  firmReceipt,
  lockFirmItem,
  readAdoption,
  readFirmCriteria,
} from './firm-criteria-records.js';
import { ReviewTableRepository } from './review-table-repository.js';
import { readFirmCriteriaListItem } from './firm-criteria-list-item.js';
const now = async (c: Parameters<typeof databaseNow>[0]) =>
  new Date(await databaseNow(c)).toISOString();
export class FirmCriteriaRepository implements FirmCriteriaStore {
  constructor(private readonly pool: Pool) {}
  async list(actor: string): Promise<FirmCriteriaList | null> {
    if (!validIds(actor)) return null;
    actor = actor.toLowerCase();
    try {
      return await transaction(this.pool, async (c) => {
        await c.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        const authority = await firmActor(c, actor);
        if (!authority) return null;
        const rows = await c.query<{ id: string }>(
          `SELECT i.id FROM workbench.firm_criteria_items i WHERE i.firm_id=$1 AND ($2 OR EXISTS(SELECT 1 FROM workbench.firm_criteria_publication_events e WHERE e.item_id=i.id AND e.status='published' AND NOT EXISTS(SELECT 1 FROM workbench.firm_criteria_publication_events w WHERE w.item_id=e.item_id AND w.version=e.version AND w.status='withdrawn'))) ORDER BY i.updated_at DESC,i.id DESC LIMIT 101`,
          [authority.firm, authority.canPublish],
        );
        for (const id of rows.rows.map((r) => r.id).sort())
          if (!(await lockFirmItem(c, id, authority.firm))) return null;
        const items: FirmCriteriaList['items'] = [];
        for (const row of rows.rows.slice(0, 100))
          items.push(
            await readFirmCriteriaListItem(c, row.id, authority.firm, authority.canPublish),
          );
        const result = {
          items,
          canPublish: authority.canPublish,
          scope: 'current-principal-authorized' as const,
          limit: 100 as const,
          hasMore: rows.rows.length > 100,
          observedAt: await now(c),
        };
        assertContract('firm-criteria-list', result);
        return result;
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === '40001')
        throw new LibraryReadUnavailable();
      throw error;
    }
  }
  async get(actor: string, id: string) {
    if (!validIds(actor, id)) return null;
    actor = actor.toLowerCase();
    id = id.toLowerCase();
    return transaction(this.pool, async (c) => {
      const a = await firmActor(c, actor);
      if (!a || !(await lockFirmItem(c, id, a.firm))) return null;
      return readFirmCriteria(c, id, a.canPublish);
    });
  }
  async publish(actor: string, raw: PublishFirmCriteriaInput) {
    assertContract('publish-firm-criteria-input', raw);
    if (!validIds(actor)) return null;
    actor = actor.toLowerCase();
    const input = normalizeFirmCriteriaInput(raw);
    return transaction(this.pool, async (c) => {
      const a = await firmActor(c, actor, true);
      if (!a) return null;
      const exists = await lockFirmItem(c, input.itemId, a.firm, true);
      const coordinates = await c.query<{ firm_id: string }>(
        'SELECT firm_id FROM workbench.firm_criteria_items WHERE id=$1',
        [input.itemId],
      );
      if (coordinates.rows[0] && coordinates.rows[0].firm_id !== a.firm) return null;
      const hash = requestHash({ kind: 'publish-firm-criteria', ...input });
      const prior = await firmOperation(c, actor, input.operationId, hash);
      if (prior) {
        if (!exists || prior.item_id !== input.itemId) throw new FirmCriteriaConflict();
        return {
          firmCriteria: await readFirmCriteria(c, input.itemId, true),
          receipt: firmReceipt(input.operationId, prior),
          replay: true,
        };
      }
      if (exists) throw new FirmCriteriaConflict();
      const time = await now(c);
      const v = createFirmCriteriaVersion(input, {
        itemId: input.itemId,
        firmId: a.firm,
        version: 1,
        principalId: actor,
        createdAt: time,
        sha256: (text) => sha256(Buffer.from(text)),
      });
      await c.query(
        'INSERT INTO workbench.firm_criteria_items(id,firm_id,revision,created_by,created_at,updated_at) VALUES($1,$2,1,$3,$4,$4)',
        [input.itemId, a.firm, actor, time],
      );
      await c.query(
        'INSERT INTO workbench.firm_criteria_versions(item_id,firm_id,version,digest,created_by,operation_id,metadata) VALUES($1,$2,1,$3,$4,$5,$6::jsonb)',
        [input.itemId, a.firm, v.sha256, actor, input.operationId, JSON.stringify(v)],
      );
      return appendFirmEvent(
        c,
        actor,
        input.itemId,
        input.operationId,
        1,
        v,
        'published',
        '',
        time,
        hash,
      );
    });
  }
  async publishVersion(actor: string, id: string, raw: PublishFirmCriteriaVersionInput) {
    assertContract('publish-firm-criteria-version-input', raw);
    return this.change(actor, id, normalizeFirmCriteriaInput(raw));
  }
  async withdraw(actor: string, id: string, raw: WithdrawFirmCriteriaInput) {
    assertContract('withdraw-firm-criteria-input', raw);
    return this.change(actor, id, { ...raw, operationId: raw.operationId.toLowerCase() });
  }
  private async change(
    actor: string,
    id: string,
    input: PublishFirmCriteriaVersionInput | WithdrawFirmCriteriaInput,
  ) {
    if (!validIds(actor, id)) return null;
    actor = actor.toLowerCase();
    id = id.toLowerCase();
    return transaction(this.pool, async (c) => {
      const a = await firmActor(c, actor, true);
      if (!a || !(await lockFirmItem(c, id, a.firm, true))) return null;
      const hash = requestHash({
        kind: 'note' in input ? 'withdraw-firm-criteria' : 'publish-firm-criteria-version',
        id,
        ...input,
      });
      const prior = await firmOperation(c, actor, input.operationId, hash);
      const current = await readFirmCriteria(c, id, true);
      if (prior)
        return {
          firmCriteria: current,
          receipt: firmReceipt(input.operationId, prior),
          replay: true,
        };
      if (current.item.revision !== input.expectedRevision || current.item.revision >= 100)
        throw new FirmCriteriaConflict();
      const time = await now(c);
      let version;
      if ('note' in input) {
        version = current.versions[input.version - 1];
        if (
          !version ||
          version.sha256 !== input.sha256 ||
          current.publications[input.version - 1]?.status !== 'published'
        )
          throw new FirmCriteriaConflict();
      } else {
        if (current.versions.length >= 30) throw new FirmCriteriaConflict();
        version = createFirmCriteriaVersion(input, {
          itemId: id,
          firmId: a.firm,
          version: current.versions.length + 1,
          principalId: actor,
          createdAt: time,
          sha256: (text) => sha256(Buffer.from(text)),
        });
        await c.query(
          'INSERT INTO workbench.firm_criteria_versions(item_id,firm_id,version,digest,created_by,operation_id,metadata) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)',
          [
            id,
            a.firm,
            version.version,
            version.sha256,
            actor,
            input.operationId,
            JSON.stringify(version),
          ],
        );
      }
      const revision = current.item.revision + 1;
      await c.query(
        'UPDATE workbench.firm_criteria_items SET revision=$2,updated_at=$3 WHERE id=$1',
        [id, revision, time],
      );
      return appendFirmEvent(
        c,
        actor,
        id,
        input.operationId,
        revision,
        version,
        'note' in input ? 'withdrawn' : 'published',
        'note' in input ? input.note : '',
        time,
        hash,
      );
    });
  }
  adopt(actor: string, matter: string, input: AdoptFirmCriteriaInput) {
    return new ReviewTableRepository(this.pool).adoptFirmCriteria(actor, matter, input);
  }
  async adoptionOrigin(actor: string, matter: string, set: string) {
    if (!validIds(actor, matter, set)) return undefined;
    [actor, matter, set] = [actor, matter, set].map((v) => v.toLowerCase()) as [
      string,
      string,
      string,
    ];
    return transaction(this.pool, async (c) => {
      const firm = await matterAuthority(c, actor, matter);
      if (!firm || !(await resourceAuthority(c, actor, matter, firm, 'criteria', set)))
        return undefined;
      const origin = await readAdoption(c, set);
      if (
        origin &&
        (origin.firmId !== firm || origin.matterId !== matter || origin.criteriaSetId !== set)
      )
        throw new Error('Invalid Library adoption coordinates');
      return origin;
    });
  }
}
