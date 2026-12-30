import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateTableAssistanceBatchInput,
  type CreateTableAssistanceInput,
  type TableAssistanceBatch,
  type TableAssistanceBatchSummary,
  type TableAssistanceRunStatus,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import { TableAssistanceError } from '../../application/table-assistanceports.js';
import {
  normalizeCreateTableAssistanceBatchInput,
  summarizeTableAssistanceBatchRuns,
} from '../../modules/table-assistance/index.js';
import { canonicalReviewTableJson } from '../../modules/review-tables/index.js';
import { transaction } from './repository.js';
import { databaseNow } from './execution-repository.js';
import { requestHash, sha256, validIds } from './review-table-records.js';
import { authorizedTable, status, type TableAssistanceRow } from './table-assistance-records.js';

interface ChildCommands {
  enqueue(
    client: PoolClient,
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
    input: CreateTableAssistanceInput,
    profile: ConfiguredProcessor,
  ): Promise<{ run: TableAssistanceRunStatus; replay: boolean } | null>;
  cancel(
    client: PoolClient,
    actor: string,
    matter: string,
    table: string,
    run: string,
    operationId: string,
  ): Promise<{ run: TableAssistanceRunStatus; replay: boolean } | null>;
}
interface BatchRow {
  id: string;
  firm_id: string;
  matter_id: string;
  table_id: string;
  subject_id: string;
  profile_id: string;
  configuration_sha256: string;
  manifest_sha256: string;
  created_at: Date;
}
const conflict = (): never => {
  throw new TableAssistanceError('RUN_CONFLICT');
};
const enqueueHash = (matter: string, table: string, input: CreateTableAssistanceBatchInput) =>
  requestHash({ kind: 'table-assistance-batch-enqueue', matter, table, ...input });
async function lockOperation(c: PoolClient, actor: string, operation: string) {
  await c.query(
    "SELECT pg_advisory_xact_lock(hashtextextended('table-assistance-batch-operation:'||$1::text||':'||$2::text,0))",
    [actor, operation],
  );
}

/** Durable local grouping only. Existing child owners retain dispatch, budgets, results and saves. */
export class TableAssistanceBatchRepository {
  constructor(
    private readonly pool: Pool,
    private readonly children: ChildCommands,
  ) {}

  private async read(
    c: PoolClient,
    matter: string,
    table: string,
    batchId: string,
  ): Promise<TableAssistanceBatch | null> {
    const found = await c.query<BatchRow>(
      'SELECT * FROM workbench.table_assistance_batches WHERE id=$1 AND matter_id=$2 AND table_id=$3',
      [batchId, matter, table],
    );
    const batch = found.rows[0];
    if (!batch) return null;
    const items = await c.query<
      TableAssistanceRow & { expected_cell_revision: number; cancelled_at: Date | null }
    >(
      `SELECT j.id,j.matter_id,j.table_id,j.document_version_id,j.criterion_id,j.phase,j.error_code,j.created_at,j.updated_at,e.snapshot AS run,i.expected_cell_revision,
       (SELECT min(o.created_at) FROM workbench.table_assistance_batch_operations o WHERE o.batch_id=i.batch_id AND o.kind='cancel') AS cancelled_at
       FROM workbench.table_assistance_batch_items i
       JOIN workbench.table_assistance_runs j ON j.id=i.run_id
       JOIN workbench.execution_runs e ON e.id=j.id
       WHERE i.batch_id=$1 ORDER BY i.ordinal`,
      [batchId],
    );
    const cells = items.rows.map((item) => ({
      rowDocumentVersionId: item.document_version_id,
      criterionId: item.criterion_id,
      expectedCellRevision: item.expected_cell_revision,
      run: status(item),
    }));
    const result: TableAssistanceBatch = {
      schemaVersion: 1,
      id: batch.id,
      matterId: batch.matter_id,
      tableId: batch.table_id,
      requestedBy: batch.subject_id,
      profileId: batch.profile_id,
      configurationSha256: batch.configuration_sha256,
      manifestSha256: batch.manifest_sha256,
      createdAt: batch.created_at.toISOString(),
      cancelledAt: items.rows[0]?.cancelled_at?.toISOString() ?? null,
      selectedCount: cells.length,
      ...summarizeTableAssistanceBatchRuns(cells.map((cell) => cell.run)),
      cells,
    };
    assertContract('table-assistance-batch', result);
    return result;
  }

  async replaySubmit(
    actor: string,
    matter: string,
    table: string,
    raw: CreateTableAssistanceBatchInput,
  ) {
    const input = normalizeCreateTableAssistanceBatchInput(raw);
    if (!validIds(actor, matter, table)) return null;
    [actor, matter, table] = [actor, matter, table].map((id) => id.toLowerCase()) as [
      string,
      string,
      string,
    ];
    return transaction(this.pool, async (c) => {
      if (!(await authorizedTable(c, actor, matter, table))) return null;
      await lockOperation(c, actor, input.operationId);
      const receipt = await c.query<{ batch_id: string; kind: string; request_sha256: string }>(
        'SELECT batch_id,kind,request_sha256 FROM workbench.table_assistance_batch_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      const prior = receipt.rows[0];
      if (!prior) return { batch: null, replay: false as const };
      if (
        prior.kind !== 'enqueue' ||
        prior.batch_id !== input.batchId ||
        prior.request_sha256 !== enqueueHash(matter, table, input)
      )
        return conflict();
      const batch = await this.read(c, matter, table, input.batchId);
      if (!batch || batch.requestedBy !== actor) return conflict();
      return { batch, replay: true as const };
    });
  }

  async submit(
    actor: string,
    matter: string,
    table: string,
    raw: CreateTableAssistanceBatchInput,
    profile: ConfiguredProcessor,
  ) {
    const input = normalizeCreateTableAssistanceBatchInput(raw);
    if (!validIds(actor, matter, table)) return null;
    [actor, matter, table] = [actor, matter, table].map((id) => id.toLowerCase()) as [
      string,
      string,
      string,
    ];
    if (
      profile.id !== input.profileId ||
      profile.configurationSha256 !== input.configurationSha256 ||
      !profile.reviewBudget
    )
      throw new TableAssistanceError('PROCESSOR_UNAVAILABLE');
    return transaction(this.pool, async (c) => {
      // Policy epoch and complete sorted source authority precede the table/operation/run locks.
      const access = await authorizedTable(
        c,
        actor,
        matter,
        table,
        input.cells[0]!.rowDocumentVersionId,
        profile,
        true,
      );
      if (!access) return null;
      await lockOperation(c, actor, input.operationId);
      const receipt = await c.query<{ batch_id: string; kind: string; request_sha256: string }>(
        'SELECT batch_id,kind,request_sha256 FROM workbench.table_assistance_batch_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      const prior = receipt.rows[0];
      const hash = enqueueHash(matter, table, input);
      if (prior) {
        if (
          prior.kind !== 'enqueue' ||
          prior.batch_id !== input.batchId ||
          prior.request_sha256 !== hash
        )
          return conflict();
        const batch = await this.read(c, matter, table, input.batchId);
        if (!batch || batch.requestedBy !== actor) return conflict();
        return { batch, replay: true };
      }
      if (!access.processingAllowed) throw new TableAssistanceError('PROCESSING_DENIED');
      if (
        (
          await c.query('SELECT id FROM workbench.table_assistance_batches WHERE id=$1', [
            input.batchId,
          ])
        ).rowCount
      )
        return conflict();
      // Validate every coordinate before creating any children. Any later refusal rolls back all children.
      for (const selected of input.cells) {
        const cell = access.table.cells.find(
          (candidate) =>
            candidate.rowDocumentVersionId === selected.rowDocumentVersionId &&
            candidate.criterionId === selected.criterionId,
        );
        if (!cell) return null;
        if (cell.revision !== selected.expectedCellRevision || cell.locked || cell.revision >= 100)
          throw new TableAssistanceError('REVISION_CONFLICT');
      }
      const children: {
        runId: string;
        operationId: string;
        manifestSha256: string;
        rowDocumentVersionId: string;
        criterionId: string;
        expectedCellRevision: number;
      }[] = [];
      // Stable cell lock/admission order, while preserving the explicitly selected manifest order.
      const allocated = input.cells.map((cell) => ({
        ...cell,
        runId: randomUUID(),
        operationId: randomUUID(),
      }));
      for (const child of [...allocated].sort((a, b) =>
        `${a.rowDocumentVersionId}:${a.criterionId}`.localeCompare(
          `${b.rowDocumentVersionId}:${b.criterionId}`,
        ),
      )) {
        const created = await this.children.enqueue(
          c,
          actor,
          matter,
          table,
          child.rowDocumentVersionId,
          child.criterionId,
          {
            runId: child.runId,
            operationId: child.operationId,
            expectedCellRevision: child.expectedCellRevision,
            profileId: profile.id,
            configurationSha256: profile.configurationSha256,
          },
          profile,
        );
        if (!created || created.replay) return conflict();
      }
      for (const child of allocated) {
        const run = await c.query<{ manifest_sha256: string }>(
          'SELECT manifest_sha256 FROM workbench.table_assistance_runs WHERE id=$1',
          [child.runId],
        );
        if (!run.rows[0]) return conflict();
        children.push({ ...child, manifestSha256: run.rows[0].manifest_sha256 });
      }
      const createdAt = new Date(await databaseNow(c)).toISOString();
      const manifest = {
        schemaVersion: 1,
        id: input.batchId,
        firmId: access.firmId,
        matterId: matter,
        tableId: table,
        principalId: actor,
        profileId: profile.id,
        configurationSha256: profile.configurationSha256,
        table: access.table.table,
        criteriaVersion: access.table.criteriaVersion,
        origin: access.origin,
        createdAt,
        cells: children,
      };
      const text = canonicalReviewTableJson(manifest);
      const manifestSha256 = sha256(Buffer.from(text));
      await c.query(
        `INSERT INTO workbench.table_assistance_batches(id,firm_id,matter_id,table_id,subject_id,profile_id,configuration_sha256,operation_id,request_sha256,manifest_sha256,manifest,manifest_text,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)`,
        [
          input.batchId,
          access.firmId,
          matter,
          table,
          actor,
          profile.id,
          profile.configurationSha256,
          input.operationId,
          hash,
          manifestSha256,
          JSON.stringify(manifest),
          text,
          createdAt,
        ],
      );
      for (const [ordinal, child] of children.entries())
        await c.query(
          `INSERT INTO workbench.table_assistance_batch_items(batch_id,ordinal,run_id,firm_id,matter_id,table_id,subject_id,profile_id,configuration_sha256,document_version_id,criterion_id,expected_cell_revision,manifest_sha256)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            input.batchId,
            ordinal,
            child.runId,
            access.firmId,
            matter,
            table,
            actor,
            profile.id,
            profile.configurationSha256,
            child.rowDocumentVersionId,
            child.criterionId,
            child.expectedCellRevision,
            child.manifestSha256,
          ],
        );
      await c.query(
        "INSERT INTO workbench.table_assistance_batch_operations(actor_id,operation_id,batch_id,kind,request_sha256,created_at) VALUES($1,$2,$3,'enqueue',$4,$5)",
        [actor, input.operationId, input.batchId, hash, createdAt],
      );
      await this.event(
        c,
        actor,
        matter,
        input.batchId,
        'table-assistance-batch-enqueued',
        input.operationId,
      );
      return { batch: (await this.read(c, matter, table, input.batchId))!, replay: false };
    });
  }

  async list(
    actor: string,
    matter: string,
    table: string,
  ): Promise<readonly TableAssistanceBatchSummary[] | null> {
    if (!validIds(actor, matter, table)) return null;
    [actor, matter, table] = [actor, matter, table].map((id) => id.toLowerCase()) as [
      string,
      string,
      string,
    ];
    return transaction(this.pool, async (c) => {
      if (!(await authorizedTable(c, actor, matter, table))) return null;
      const rows = await c.query<{ id: string }>(
        'SELECT id FROM workbench.table_assistance_batches WHERE matter_id=$1 AND table_id=$2 ORDER BY created_at DESC,id DESC LIMIT 100',
        [matter, table],
      );
      const summaries: TableAssistanceBatchSummary[] = [];
      for (const row of rows.rows) {
        const detail = await this.read(c, matter, table, row.id);
        if (!detail) return conflict();
        const { cells, ...summary } = detail;
        void cells;
        summaries.push(summary);
      }
      return summaries;
    });
  }
  async get(actor: string, matter: string, table: string, batchId: string) {
    if (!validIds(actor, matter, table, batchId)) return null;
    [actor, matter, table, batchId] = [actor, matter, table, batchId].map((id) =>
      id.toLowerCase(),
    ) as [string, string, string, string];
    return transaction(this.pool, async (c) => {
      if (!(await authorizedTable(c, actor, matter, table))) return null;
      return this.read(c, matter, table, batchId);
    });
  }
  async cancel(actor: string, matter: string, table: string, batchId: string, operationId: string) {
    if (!validIds(actor, matter, table, batchId, operationId)) return null;
    [actor, matter, table, batchId, operationId] = [actor, matter, table, batchId, operationId].map(
      (id) => id.toLowerCase(),
    ) as [string, string, string, string, string];
    return transaction(this.pool, async (c) => {
      if (!(await authorizedTable(c, actor, matter, table))) return null;
      const initial = await this.read(c, matter, table, batchId);
      if (!initial || initial.requestedBy !== actor) return null;
      await lockOperation(c, actor, operationId);
      const hash = requestHash({ kind: 'table-assistance-batch-cancel', matter, table, batchId });
      const receipt = await c.query<{ batch_id: string; kind: string; request_sha256: string }>(
        'SELECT batch_id,kind,request_sha256 FROM workbench.table_assistance_batch_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, operationId],
      );
      if (receipt.rows[0]) {
        if (
          receipt.rows[0].batch_id !== batchId ||
          receipt.rows[0].kind !== 'cancel' ||
          receipt.rows[0].request_sha256 !== hash
        )
          return conflict();
        return { batch: (await this.read(c, matter, table, batchId))!, replay: true };
      }
      // A worker can finish before these locks; preserve that outcome. No cancelled child can revive.
      const locked = await c.query<TableAssistanceRow>(
        `SELECT j.*,e.snapshot AS run FROM workbench.table_assistance_batch_items i JOIN workbench.table_assistance_runs j ON j.id=i.run_id JOIN workbench.execution_runs e ON e.id=j.id WHERE i.batch_id=$1 ORDER BY j.id FOR UPDATE OF j,e`,
        [batchId],
      );
      for (const child of locked.rows) {
        if (child.run.status !== 'queued' && child.run.status !== 'running') continue;
        if (!(await this.children.cancel(c, actor, matter, table, child.id, randomUUID())))
          return conflict();
      }
      await c.query(
        "INSERT INTO workbench.table_assistance_batch_operations(actor_id,operation_id,batch_id,kind,request_sha256,created_at) VALUES($1,$2,$3,'cancel',$4,clock_timestamp())",
        [actor, operationId, batchId, hash],
      );
      await this.event(c, actor, matter, batchId, 'table-assistance-batch-cancelled', operationId);
      return { batch: (await this.read(c, matter, table, batchId))!, replay: false };
    });
  }
  private async event(
    c: PoolClient,
    actor: string,
    matter: string,
    batch: string,
    type: string,
    operationId: string,
  ) {
    await c.query(
      'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
      [
        randomUUID(),
        type,
        batch,
        JSON.stringify({ batchId: batch, principalId: actor, matterId: matter, operationId }),
      ],
    );
  }
}
