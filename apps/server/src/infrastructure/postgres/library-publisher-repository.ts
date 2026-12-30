import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { FirmCriteriaConflict } from '../../application/firm-criteriaports.js';
import { transaction } from './repository.js';
import { validIds } from './review-table-records.js';
export interface PublisherChange {
  firmId: string;
  principalId: string;
  active: boolean;
  expectedRevision: number;
}
export class LibraryPublisherRepository {
  constructor(private readonly pool: Pool) {}
  async inspectPublisher(input: Pick<PublisherChange, 'firmId' | 'principalId'>, operator: string) {
    if (
      !validIds(input.firmId, input.principalId) ||
      !operator.trim() ||
      [...operator].length > 180 ||
      !operator.isWellFormed() ||
      /[\u0000-\u001f\u007f]/u.test(operator)
    )
      throw new Error('Invalid publisher policy input');
    return transaction(this.pool, async (c) => {
      const current = await c.query<{ firm_id: string | null }>(
        'SELECT workbench.lock_active_principal($1) AS firm_id',
        [input.principalId.toLowerCase()],
      );
      if (current.rows[0]?.firm_id !== input.firmId.toLowerCase())
        throw new Error('Publisher principal unavailable');
      const r = await c.query<{ revision: number; active: boolean }>(
        'SELECT revision,active FROM workbench.criteria_library_publishers WHERE principal_id=$1 AND firm_id=$2 FOR SHARE',
        [input.principalId.toLowerCase(), input.firmId.toLowerCase()],
      );
      return r.rows[0] ?? { revision: 0, active: false };
    });
  }
  async getPublisher(principalId: string) {
    if (!validIds(principalId)) throw new Error('Invalid publisher principal');
    const r = await this.pool.query<{ revision: number; active: boolean }>(
      'SELECT revision,active FROM workbench.criteria_library_publishers WHERE principal_id=$1',
      [principalId.toLowerCase()],
    );
    return r.rows[0] ?? null;
  }
  async setPublisher(input: PublisherChange, operator: string) {
    if (
      !validIds(input.firmId, input.principalId) ||
      typeof input.active !== 'boolean' ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 0 ||
      input.expectedRevision >= 2147483647 ||
      !operator.trim() ||
      [...operator].length > 180 ||
      !operator.isWellFormed() ||
      /[\u0000-\u001f\u007f]/u.test(operator)
    )
      throw new Error('Invalid publisher policy input');
    const firm = input.firmId.toLowerCase(),
      principal = input.principalId.toLowerCase();
    return transaction(this.pool, async (c) => {
      // Hold active-state authority through commit in firm -> principal order. The firm
      // needs only SHARE; upgrading it to UPDATE can deadlock with ordinary authorized
      // readers that hold the firm while waiting for this principal. Principal UPDATE
      // also serializes first-time policy inserts before a publisher row exists.
      const firmAuthority = await c.query<{ active: boolean }>(
        'SELECT active FROM workbench.firms WHERE id=$1 FOR SHARE',
        [firm],
      );
      if (!firmAuthority.rows[0]) throw new Error('Publisher principal unavailable');
      const principalAuthority = await c.query<{ active: boolean }>(
        'SELECT active FROM workbench.principals WHERE id=$1 AND firm_id=$2 FOR UPDATE',
        [principal, firm],
      );
      if (
        !principalAuthority.rows[0] ||
        (input.active && (!firmAuthority.rows[0].active || !principalAuthority.rows[0].active))
      )
        throw new Error('Publisher principal unavailable');
      const current = await c.query<{ revision: number }>(
        'SELECT revision FROM workbench.criteria_library_publishers WHERE principal_id=$1 FOR UPDATE',
        [principal],
      );
      if ((current.rows[0]?.revision ?? 0) !== input.expectedRevision)
        throw new FirmCriteriaConflict();
      const revision = input.expectedRevision + 1;
      await c.query(
        'INSERT INTO workbench.criteria_library_publishers(principal_id,firm_id,active,revision) VALUES($1,$2,$3,$4) ON CONFLICT(principal_id) DO UPDATE SET active=EXCLUDED.active,revision=EXCLUDED.revision',
        [principal, firm, input.active, revision],
      );
      await c.query(
        'INSERT INTO workbench.criteria_library_publisher_audit(id,principal_id,firm_id,revision,active,operator) VALUES($1,$2,$3,$4,$5,$6)',
        [randomUUID(), principal, firm, revision, input.active, operator],
      );
      return { revision, active: input.active };
    });
  }
}
