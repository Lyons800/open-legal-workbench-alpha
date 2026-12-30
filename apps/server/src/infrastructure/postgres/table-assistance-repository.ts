import { randomUUID } from 'node:crypto';
import { TableAssistanceBatchRepository } from './table-assistance-batches.js';
import { saveTableAssistance, tableAssistanceSaveHistory } from './table-assistance-saves.js';
import type { Pool, PoolClient } from 'pg';
import {
  assertContract,
  type CreateTableAssistanceInput,
  type CreateTableAssistanceBatchInput,
  type TableAssistanceRunStatus,
  type SaveTableAssistanceInput,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import {
  TableAssistanceError,
  type TableAssistanceStore,
  type TableAssistanceWorkerStore,
  type TableAssistancePlanner,
  type PreparedTableAssistance,
  type TableAssistanceReceiptDecoder,
  type TableAssistanceDraft,
} from '../../application/table-assistanceports.js';
import type {
  ModelReviewLease,
  ModelReviewReceipt,
  ModelReviewResponseMetadata,
} from '../../application/model-reviewports.js';
import {
  createRun,
  claimRun,
  cancelRun,
  failRun,
  completeRun,
  heartbeatRun,
  checkpointRun,
  exhaustRun,
  type Run,
} from '../../modules/execution/domain.js';
import { normalizeModelResponseMetadata } from '../../modules/model-review/index.js';
import { canonicalReviewTableJson } from '../../modules/review-tables/index.js';
import {
  createTableAssistanceManifest,
  createTableAssistanceRequest,
  createTableAssistanceResult,
  createTableAssistanceContext,
  normalizeCreateTableAssistanceInput,
} from '../../modules/table-assistance/index.js';
import { transaction } from './repository.js';
import { databaseNow, persistRunTransition } from './execution-repository.js';
import { validIds, requestHash, sha256 } from './review-table-records.js';
import {
  authorizedTable,
  validLease,
  status,
  joined,
  rowColumns,
  type TableAssistanceRow,
  type AuthorizedTableAssistance,
} from './table-assistance-records.js';
const same = (a: unknown, b: unknown) =>
  canonicalReviewTableJson(a) === canonicalReviewTableJson(b);
const profileMatches = (row: TableAssistanceRow, p: ConfiguredProcessor) =>
  row.profile_id === p.id && row.configuration_sha256 === p.configurationSha256;
const failure = (code: TableAssistanceError['code']): never => {
  throw new TableAssistanceError(code);
};
const normalize = (...ids: string[]) => ids.map((v) => v.toLowerCase());
const enqueueHash = (
  matter: string,
  table: string,
  rowId: string,
  criterion: string,
  input: CreateTableAssistanceInput,
) =>
  requestHash({
    kind: 'table-assistance-enqueue',
    matter,
    table,
    rowId,
    criterion,
    ...input,
  });

export class TableAssistanceRepository implements TableAssistanceStore, TableAssistanceWorkerStore {
  constructor(
    private readonly pool: Pool,
    private readonly options: {
      readonly planDispatch: TableAssistancePlanner;
      readonly decodeReceipt: TableAssistanceReceiptDecoder;
    },
  ) {}
  private batches() {
    return new TableAssistanceBatchRepository(this.pool, {
      enqueue: (...args) => this.enqueueInTransaction(...args),
      cancel: (...args) => this.cancelInTransaction(...args),
    });
  }
  replaySubmitBatch(
    actor: string,
    matter: string,
    table: string,
    input: CreateTableAssistanceBatchInput,
  ) {
    return this.batches().replaySubmit(actor, matter, table, input);
  }
  submitBatch(
    actor: string,
    matter: string,
    table: string,
    input: CreateTableAssistanceBatchInput,
    profile: ConfiguredProcessor,
  ) {
    return this.batches().submit(actor, matter, table, input, profile);
  }
  listBatches(actor: string, matter: string, table: string) {
    return this.batches().list(actor, matter, table);
  }
  getBatch(actor: string, matter: string, table: string, batch: string) {
    return this.batches().get(actor, matter, table, batch);
  }
  cancelBatch(actor: string, matter: string, table: string, batch: string, operationId: string) {
    return this.batches().cancel(actor, matter, table, batch, operationId);
  }
  async save(
    actor: string,
    matter: string,
    table: string,
    run: string,
    input: SaveTableAssistanceInput,
  ) {
    return saveTableAssistance(this.pool, actor, matter, table, run, input);
  }
  async saveHistory(actor: string, matter: string, table: string, row: string, criterion: string) {
    return tableAssistanceSaveHistory(this.pool, actor, matter, table, row, criterion);
  }
  private async row(c: PoolClient, id: string, lock = false): Promise<TableAssistanceRow | null> {
    const r = await c.query<TableAssistanceRow>(
      `SELECT ${rowColumns} ${joined} WHERE j.id=$1${lock ? ' FOR UPDATE OF j,e' : ''}`,
      [id],
    );
    return r.rows[0] ?? null;
  }
  private async workerRow(
    c: PoolClient,
    id: string,
    profile?: ConfiguredProcessor,
  ): Promise<TableAssistanceRow | null> {
    const coords = await c.query<{
      subject_id: string;
      matter_id: string;
      table_id: string;
      document_version_id: string;
    }>(
      'SELECT subject_id,matter_id,table_id,document_version_id FROM workbench.table_assistance_runs WHERE id=$1',
      [id],
    );
    const found = coords.rows[0];
    if (!found) return null;
    // Authorize before taking the execution mutation locks, matching enqueue/cancel order.
    const access = await authorizedTable(
      c,
      found.subject_id,
      found.matter_id,
      found.table_id,
      found.document_version_id,
      profile,
    );
    if (!access) return null;
    return this.row(c, id, true);
  }
  private async event(
    c: PoolClient,
    row: Pick<TableAssistanceRow, 'id' | 'subject_id' | 'matter_id'>,
    type: string,
    extra: Record<string, unknown> = {},
  ) {
    await c.query(
      'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
      [
        randomUUID(),
        type,
        row.id,
        JSON.stringify({
          runId: row.id,
          principalId: row.subject_id,
          matterId: row.matter_id,
          ...extra,
        }),
      ],
    );
  }
  private async persist(
    c: PoolClient,
    row: TableAssistanceRow,
    next: Run,
    phase = row.phase,
    error: TableAssistanceRunStatus['errorCode'] | null = null,
  ) {
    await persistRunTransition(c, row.run, next);
    const active = next.status === 'queued' || next.status === 'running';
    await c.query(
      'UPDATE workbench.table_assistance_runs SET active=$2,phase=$3,error_code=$4,updated_at=clock_timestamp() WHERE id=$1',
      [row.id, active, phase, error],
    );
    row.run = next;
    row.phase = phase;
    row.error_code = error;
    row.active = active;
    const r = await c.query<{ updated_at: Date }>(
      'SELECT updated_at FROM workbench.table_assistance_runs WHERE id=$1',
      [row.id],
    );
    row.updated_at = r.rows[0]!.updated_at;
  }
  private async authorized(
    c: PoolClient,
    actor: string,
    matter: string,
    table: string,
    run: string,
  ) {
    // No manifest, row text or result is loaded until complete current table authority is held.
    const access = await authorizedTable(c, actor, matter, table);
    if (!access) return null;
    const row = await this.row(c, run);
    if (!row || row.table_id !== table || row.matter_id !== matter || row.firm_id !== access.firmId)
      return null;
    return { row, access };
  }
  async preflight(
    actor: string,
    matter: string,
    table: string,
    rowId: string,
    criterion: string,
    profiles: readonly ConfiguredProcessor[],
  ) {
    if (!validIds(actor, matter, table, rowId, criterion) || profiles.length > 32) return null;
    return transaction(this.pool, async (c) => {
      // Hold the policy epoch before all table grants, consistently with enqueue/dispatch.
      const coordinate = await c.query<{ firm_id: string }>(
        'SELECT firm_id FROM workbench.review_tables WHERE id=$1 AND matter_id=$2',
        [table, matter],
      );
      if (!coordinate.rows[0]) return null;
      await c.query('SELECT workbench.lock_processing_policy($1)', [coordinate.rows[0].firm_id]);
      const initial = await authorizedTable(c, actor, matter, table, rowId);
      if (!initial) return null;
      const cell = initial.table.cells.find(
        (v) => v.rowDocumentVersionId === rowId && v.criterionId === criterion,
      );
      if (!cell) return null;
      const processing = [];
      for (const profile of profiles) {
        const access = await authorizedTable(c, actor, matter, table, rowId, profile);
        if (!access) return null;
        processing.push({
          profileId: profile.id,
          configurationSha256: profile.configurationSha256,
          allowed:
            access.processingAllowed &&
            Boolean(profile.reviewBudget) &&
            !cell.locked &&
            cell.revision < 100,
        });
      }
      return { expectedCellRevision: cell.revision, processing };
    });
  }
  async replaySubmit(
    actor: string,
    matter: string,
    table: string,
    rowId: string,
    criterion: string,
    raw: CreateTableAssistanceInput,
  ): Promise<
    { run: TableAssistanceRunStatus; replay: true } | { run: null; replay: false } | null
  > {
    const input = normalizeCreateTableAssistanceInput(raw);
    if (!validIds(actor, matter, table, rowId, criterion)) return null;
    [actor, matter, table, rowId, criterion] = normalize(
      actor,
      matter,
      table,
      rowId,
      criterion,
    ) as [string, string, string, string, string];
    return transaction(this.pool, async (c) => {
      const access = await authorizedTable(c, actor, matter, table, rowId);
      if (
        !access ||
        !access.table.cells.some(
          (cell) => cell.rowDocumentVersionId === rowId && cell.criterionId === criterion,
        )
      )
        return null;
      await c.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('table-assistance-operation:'||$1::text||':'||$2::text,0))",
        [actor, input.operationId],
      );
      const prior = await c.query<{ run_id: string; request_sha256: string; kind: string }>(
        'SELECT run_id,request_sha256,kind FROM workbench.table_assistance_operations WHERE actor_id=$1 AND operation_id=$2',
        [actor, input.operationId],
      );
      const receipt = prior.rows[0];
      if (!receipt) return { run: null, replay: false };
      if (
        receipt.kind !== 'enqueue' ||
        receipt.request_sha256 !== enqueueHash(matter, table, rowId, criterion, input) ||
        receipt.run_id !== input.runId
      )
        return failure('RUN_CONFLICT');
      const existing = await this.row(c, input.runId);
      if (
        !existing ||
        existing.subject_id !== actor ||
        existing.firm_id !== access.firmId ||
        existing.matter_id !== matter ||
        existing.table_id !== table ||
        existing.document_version_id !== rowId ||
        existing.criterion_id !== criterion
      )
        return failure('RUN_CONFLICT');
      return { run: status(existing), replay: true };
    });
  }
  async submit(
    actor: string,
    matter: string,
    table: string,
    rowId: string,
    criterion: string,
    raw: CreateTableAssistanceInput,
    profile: ConfiguredProcessor,
  ): Promise<{ run: TableAssistanceRunStatus; replay: boolean } | null> {
    return transaction(this.pool, (c) =>
      this.enqueueInTransaction(c, actor, matter, table, rowId, criterion, raw, profile),
    );
  }
  private async enqueueInTransaction(
    c: PoolClient,
    actor: string,
    matter: string,
    table: string,
    rowId: string,
    criterion: string,
    raw: CreateTableAssistanceInput,
    profile: ConfiguredProcessor,
  ): Promise<{ run: TableAssistanceRunStatus; replay: boolean } | null> {
    assertContract('create-table-assistance-input', raw);
    if (!validIds(actor, matter, table, rowId, criterion)) return null;
    [actor, matter, table, rowId, criterion] = normalize(
      actor,
      matter,
      table,
      rowId,
      criterion,
    ) as [string, string, string, string, string];
    const input = normalizeCreateTableAssistanceInput(raw);
    if (
      profile.id !== input.profileId ||
      profile.configurationSha256 !== input.configurationSha256 ||
      !profile.reviewBudget
    )
      return failure('PROCESSOR_UNAVAILABLE');
    const access = await authorizedTable(c, actor, matter, table, rowId, profile, true);
    if (!access) return null;
    if (!access.processingAllowed || access.policyRevision === null)
      return failure('PROCESSING_DENIED');
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('table-assistance-operation:'||$1::text||':'||$2::text,0))",
      [actor, input.operationId],
    );
    const hash = enqueueHash(matter, table, rowId, criterion, input);
    const prior = await c.query<{ run_id: string; request_sha256: string }>(
      'SELECT run_id,request_sha256 FROM workbench.table_assistance_operations WHERE actor_id=$1 AND operation_id=$2',
      [actor, input.operationId],
    );
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== hash || prior.rows[0].run_id !== input.runId)
        return failure('RUN_CONFLICT');
      const existing = await this.row(c, input.runId);
      if (!existing) return failure('RUN_CONFLICT');
      return { run: status(existing), replay: true };
    }
    // Serialize with the table owner before freezing the selected cell revision/lock state.
    await c.query('SELECT id FROM workbench.review_tables WHERE id=$1 FOR UPDATE', [table]);
    const current = await authorizedTable(c, actor, matter, table, rowId, profile);
    if (!current || !current.processingAllowed) return failure('PROCESSING_DENIED');
    const cell = current.table.cells.find(
      (v) => v.rowDocumentVersionId === rowId && v.criterionId === criterion,
    );
    if (!cell) return null;
    if (cell.revision !== input.expectedCellRevision || cell.locked || cell.revision >= 100)
      return failure('REVISION_CONFLICT');
    const already = await c.query(
      'SELECT id FROM workbench.table_assistance_runs WHERE id=$1 OR (table_id=$2 AND document_version_id=$3 AND criterion_id=$4 AND active)',
      [input.runId, table, rowId, criterion],
    );
    if (already.rowCount) return failure('RUN_CONFLICT');
    const row = current.table.table.inputDocuments.find((v) => v.documentVersionId === rowId)!;
    const plan = this.options.planDispatch({
      runId: input.runId,
      firmId: current.firmId,
      matterId: matter,
      principalId: actor,
      table: current.table,
      row,
      criterionId: criterion,
      expectedCellRevision: input.expectedCellRevision,
      origin: current.origin,
      policyRevision: current.policyRevision!,
      profile,
      source: current.source!,
    });
    const reconstructed = createTableAssistanceManifest({ ...plan.manifest }, sha256);
    if (
      !same(reconstructed, plan.manifest) ||
      plan.manifest.id !== input.runId ||
      plan.manifest.table.id !== table ||
      plan.manifest.criterionId !== criterion ||
      !same(plan.manifest.row, row) ||
      plan.manifest.expectedCellRevision !== input.expectedCellRevision ||
      !same(plan.manifest.budget, profile.reviewBudget) ||
      !same(plan.manifest.table, current.table.table) ||
      !same(plan.manifest.criteriaVersion, current.table.criteriaVersion) ||
      !same(plan.manifest.origin, current.origin) ||
      plan.manifest.principalId !== actor ||
      plan.manifest.firmId !== current.firmId ||
      plan.manifest.matterId !== matter ||
      plan.manifest.policyRevision !== current.policyRevision ||
      plan.manifest.processor.profileId !== profile.id ||
      plan.manifest.processor.configurationSha256 !== profile.configurationSha256
    )
      return failure('PROCESSOR_UNAVAILABLE');
    const expected = createTableAssistanceRequest(plan.manifest, current.source!, sha256);
    if (
      sha256(Buffer.from(plan.body)) !== plan.requestSha256 ||
      plan.contextSha256 !== expected.context.contextSha256
    )
      return failure('PROCESSOR_UNAVAILABLE');
    if (
      Buffer.byteLength(current.source!.extraction.normalizedText) > profile.limits.maxInputBytes ||
      Buffer.byteLength(plan.body) > 131072
    )
      return failure('INPUT_LIMIT');
    const now = new Date(await databaseNow(c)).toISOString();
    const run = createRun({
      id: input.runId,
      firmId: current.firmId,
      matterId: matter,
      subjectId: actor,
      inputSha256: plan.manifest.manifestSha256,
    });
    await c.query(
      'INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,0,$5::jsonb)',
      [run.id, run.firmId, matter, actor, JSON.stringify(run)],
    );
    await c.query(
      `INSERT INTO workbench.table_assistance_runs(id,firm_id,matter_id,subject_id,table_id,document_version_id,criterion_id,profile_id,configuration_sha256,operation_id,request_sha256,manifest_sha256,manifest,limits,prepared_body,prepared_sha256,context_sha256,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb,$14::jsonb,$15,$16,$17,$18,$18)`,
      [
        run.id,
        run.firmId,
        matter,
        actor,
        table,
        rowId,
        criterion,
        profile.id,
        profile.configurationSha256,
        input.operationId,
        hash,
        plan.manifest.manifestSha256,
        JSON.stringify(plan.manifest),
        JSON.stringify(profile.limits),
        plan.body,
        plan.requestSha256,
        plan.contextSha256,
        now,
      ],
    );
    await c.query(
      "INSERT INTO workbench.table_assistance_operations(actor_id,operation_id,run_id,kind,request_sha256) VALUES($1,$2,$3,'enqueue',$4)",
      [actor, input.operationId, run.id, hash],
    );
    await this.event(
      c,
      { id: run.id, subject_id: actor, matter_id: matter },
      'table-assistance-enqueued',
      { operationId: input.operationId },
    );
    return { run: status((await this.row(c, run.id))!), replay: false };
  }
  async list(actor: string, matter: string, table: string, rowId: string, criterion: string) {
    if (!validIds(actor, matter, table, rowId, criterion)) return null;
    return transaction(this.pool, async (c) => {
      if (!(await authorizedTable(c, actor, matter, table))) return null;
      const r = await c.query<TableAssistanceRow>(
        `SELECT ${rowColumns} ${joined} WHERE j.table_id=$1 AND j.document_version_id=$2 AND j.criterion_id=$3 ORDER BY j.created_at DESC,j.id DESC LIMIT 100`,
        [table, rowId, criterion],
      );
      return r.rows.map(status);
    });
  }
  async get(actor: string, matter: string, table: string, run: string) {
    if (!validIds(actor, matter, table, run)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, table, run);
      return found ? status(found.row) : null;
    });
  }
  async cancel(actor: string, matter: string, table: string, run: string, operationId: string) {
    return transaction(this.pool, (c) =>
      this.cancelInTransaction(c, actor, matter, table, run, operationId),
    );
  }
  private async cancelInTransaction(
    c: PoolClient,
    actor: string,
    matter: string,
    table: string,
    run: string,
    operationId: string,
  ) {
    if (!validIds(actor, matter, table, run, operationId)) return null;
    const found = await this.authorized(c, actor, matter, table, run);
    if (!found || found.row.subject_id !== actor) return null;
    await c.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('table-assistance-operation:'||$1::text||':'||$2::text,0))",
      [actor, operationId],
    );
    const hash = requestHash({ kind: 'table-assistance-cancel', matter, table, run });
    const prior = await c.query<{ request_sha256: string }>(
      'SELECT request_sha256 FROM workbench.table_assistance_operations WHERE actor_id=$1 AND operation_id=$2',
      [actor, operationId],
    );
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== hash) return failure('RUN_CONFLICT');
      return { run: status((await this.row(c, run))!), replay: true };
    }
    const row = (await this.row(c, run, true))!;
    if (row.run.status === 'completed' || row.run.status === 'failed')
      return failure('RUN_CONFLICT');
    await this.persist(c, row, cancelRun(row.run));
    await c.query(
      "INSERT INTO workbench.table_assistance_operations(actor_id,operation_id,run_id,kind,request_sha256) VALUES($1,$2,$3,'cancel',$4)",
      [actor, operationId, run, hash],
    );
    await this.event(c, row, 'table-assistance-cancelled', { operationId });
    return { run: status(row), replay: false };
  }
  async getResult(actor: string, matter: string, table: string, run: string) {
    if (!validIds(actor, matter, table, run)) return null;
    return transaction(this.pool, async (c) => {
      const found = await this.authorized(c, actor, matter, table, run);
      if (!found || found.row.run.status !== 'completed') return null;
      const r = await c.query<{ metadata: unknown }>(
        'SELECT metadata FROM workbench.table_assistance_results WHERE run_id=$1',
        [run],
      );
      const result = r.rows[0]?.metadata;
      assertContract('table-assistance-result', result);
      return result;
    });
  }
  private async workerAccess(
    c: PoolClient,
    row: TableAssistanceRow,
    profile: ConfiguredProcessor,
    requireCell = true,
  ): Promise<AuthorizedTableAssistance | null> {
    if (!profileMatches(row, profile) || !same(row.limits, profile.limits)) return null;
    const access = await authorizedTable(
      c,
      row.subject_id,
      row.matter_id,
      row.table_id,
      row.document_version_id,
      profile,
    );
    if (!access || !access.processingAllowed) return null;
    if (
      !same(access.table.table.inputDocuments, row.manifest.table.inputDocuments) ||
      access.table.table.inputSetSha256 !== row.manifest.table.inputSetSha256 ||
      !same(access.table.criteriaVersion, row.manifest.criteriaVersion)
    )
      return null;
    const cell = access.table.cells.find(
      (v) =>
        v.rowDocumentVersionId === row.document_version_id && v.criterionId === row.criterion_id,
    );
    if (
      requireCell &&
      (!cell || cell.revision !== row.manifest.expectedCellRevision || cell.locked)
    )
      return null;
    return access;
  }
  async claim(workerId: string, leaseMs: number, profiles: readonly ConfiguredProcessor[]) {
    return this.claimKind(workerId, leaseMs, profiles, false);
  }
  async claimValidation(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
  ) {
    return this.claimKind(workerId, leaseMs, profiles, true);
  }
  private async claimKind(
    workerId: string,
    leaseMs: number,
    profiles: readonly ConfiguredProcessor[],
    validation: boolean,
  ): Promise<ModelReviewLease | null> {
    return transaction(this.pool, async (c) => {
      const candidates = await c.query<{ id: string }>(
        `SELECT j.id ${joined} WHERE j.active AND j.phase=$1 AND (e.snapshot->>'status'='queued' OR (e.snapshot->>'status'='running' AND (e.snapshot->'lease'->>'expiresAtMs')::bigint <= floor(extract(epoch FROM clock_timestamp())*1000))) ORDER BY j.created_at,j.id LIMIT 100`,
        [validation ? 'response-recorded' : 'not-dispatched'],
      );
      // Expired dispatch intent without a durable receipt is unknown, never a second dispatch.
      if (!validation) {
        const unknown = await c.query<TableAssistanceRow>(
          `SELECT ${rowColumns} ${joined} WHERE j.active AND j.phase='dispatching' AND (e.snapshot->'lease'->>'expiresAtMs')::bigint<=floor(extract(epoch FROM clock_timestamp())*1000) FOR UPDATE OF j,e SKIP LOCKED LIMIT 100`,
        );
        for (const row of unknown.rows) {
          const now = await databaseNow(c);
          await c.query(
            "INSERT INTO workbench.table_assistance_uncertainties(run_id,metadata) VALUES($1,'{}'::jsonb)",
            [row.id],
          );
          if (row.run.attempt >= 100) {
            await this.persist(
              c,
              row,
              exhaustRun(row.run, now, 100),
              'unknown',
              'DISPATCH_OUTCOME_UNKNOWN',
            );
            await this.event(c, row, 'table-assistance-unknown');
            continue;
          }
          const next = claimRun(row.run, workerId, now, leaseMs, 100);
          await this.persist(c, row, next);
          await this.persist(
            c,
            row,
            failRun(next, workerId, next.fence, await databaseNow(c), false, 100),
            'unknown',
            'DISPATCH_OUTCOME_UNKNOWN',
          );
          await this.event(c, row, 'table-assistance-unknown');
        }
      }
      for (const candidate of candidates.rows) {
        const identity = await this.row(c, candidate.id);
        if (!identity) continue;
        const profile = profiles.find((p) => p.id === identity.profile_id);
        const current = await authorizedTable(
          c,
          identity.subject_id,
          identity.matter_id,
          identity.table_id,
          identity.document_version_id,
          profile,
        );
        const access =
          profile && profileMatches(identity, profile)
            ? await this.workerAccess(c, identity, profile)
            : null;
        const r = await c.query<TableAssistanceRow>(
          `SELECT ${rowColumns} ${joined} WHERE j.id=$1 FOR UPDATE OF j,e SKIP LOCKED`,
          [candidate.id],
        );
        const row = r.rows[0];
        if (
          !row ||
          !row.active ||
          row.phase !== (validation ? 'response-recorded' : 'not-dispatched')
        )
          continue;
        const now = await databaseNow(c);
        if (row.run.lease && row.run.lease.expiresAtMs > now) continue;
        const maxAttempts = validation ? 100 : 3;
        if (row.run.attempt >= maxAttempts) {
          await this.persist(
            c,
            row,
            exhaustRun(row.run, now, maxAttempts),
            row.phase,
            'ATTEMPTS_EXHAUSTED',
          );
          await this.event(c, row, 'table-assistance-failed');
          continue;
        }
        const next = claimRun(row.run, workerId, now, leaseMs, maxAttempts);
        if (!access) {
          await this.persist(c, row, next);
          await this.persist(
            c,
            row,
            failRun(next, workerId, next.fence, now, false, 100),
            row.phase,
            !current
              ? 'ACCESS_REVOKED'
              : !profile || !profileMatches(row, profile) || !same(row.limits, profile.limits)
                ? 'PROCESSOR_UNAVAILABLE'
                : !current.processingAllowed
                  ? 'PROCESSING_DENIED'
                  : 'CELL_CHANGED',
          );
          await this.event(c, row, 'table-assistance-failed');
          continue;
        }
        await this.persist(c, row, next);
        return {
          runId: row.id,
          workerId,
          fence: next.fence,
          profileId: row.profile_id,
          configurationSha256: row.configuration_sha256,
          hasReceipt: validation,
        };
      }
      return null;
    });
  }
  private prepared(
    row: TableAssistanceRow,
    access: AuthorizedTableAssistance,
    invocationId: string,
  ): PreparedTableAssistance {
    return {
      manifest: row.manifest,
      invocationId,
      body: row.prepared_body,
      requestSha256: row.prepared_sha256,
      contextSha256: row.context_sha256,
      source: access.source!,
    };
  }
  async prepareDispatch(lease: ModelReviewLease, profile: ConfiguredProcessor) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (!row || !validLease(row, lease, await databaseNow(c)) || row.phase !== 'not-dispatched')
        return null;
      const access = await this.workerAccess(c, row, profile);
      if (!access) {
        await this.persist(
          c,
          row,
          failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
          row.phase,
          'PROCESSING_DENIED',
        );
        return null;
      }
      const replanned = this.options.planDispatch({
        runId: row.id,
        firmId: row.firm_id,
        matterId: row.matter_id,
        principalId: row.subject_id,
        table: { ...access.table, table: row.manifest.table },
        row: row.manifest.row,
        criterionId: row.criterion_id,
        expectedCellRevision: row.manifest.expectedCellRevision,
        origin: row.manifest.origin,
        policyRevision: row.manifest.policyRevision,
        profile,
        source: access.source!,
      });
      if (
        !same(replanned.manifest, row.manifest) ||
        replanned.body !== row.prepared_body ||
        replanned.requestSha256 !== row.prepared_sha256 ||
        replanned.contextSha256 !== row.context_sha256
      )
        return failure('PROCESSOR_UNAVAILABLE');
      const budget = row.manifest.budget;
      if (!profile.reviewBudget || !same(budget, profile.reviewBudget)) return null;
      await c.query(
        'INSERT INTO workbench.model_review_budget_guards(firm_id,profile_id,currency) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [row.firm_id, row.profile_id, budget.currency],
      );
      const guard = await c.query<{ currency: string }>(
        'SELECT currency FROM workbench.model_review_budget_guards WHERE firm_id=$1 AND profile_id=$2 FOR UPDATE',
        [row.firm_id, row.profile_id],
      );
      const held = await c.query<{ amount: string }>(
        `SELECT COALESCE(sum(amount_micros),0)::text AS amount FROM (SELECT amount_micros FROM workbench.model_review_budget_reservations WHERE firm_id=$1 AND profile_id=$2 UNION ALL SELECT amount_micros FROM workbench.table_assistance_budget_holds WHERE firm_id=$1 AND profile_id=$2 UNION ALL SELECT amount_micros FROM workbench.matter_assistant_budget_holds WHERE firm_id=$1 AND profile_id=$2) b`,
        [row.firm_id, row.profile_id],
      );
      const concurrent = await c.query<{ count: number }>(
        `SELECT ((SELECT count(*) FROM workbench.model_invocations WHERE firm_id=$1 AND profile_id=$2 AND snapshot->>'state'='dispatching')+(SELECT count(*) FROM workbench.table_assistance_runs WHERE firm_id=$1 AND profile_id=$2 AND phase='dispatching')+(SELECT count(*) FROM workbench.matter_assistant_runs WHERE firm_id=$1 AND profile_id=$2 AND phase='dispatching'))::integer AS count`,
        [row.firm_id, row.profile_id],
      );
      if (!validLease(row, lease, await databaseNow(c))) return null;
      if (
        guard.rows[0]?.currency !== budget.currency ||
        BigInt(held.rows[0]!.amount) + BigInt(budget.reservationMicros) >
          BigInt(budget.maxOutstandingMicros) ||
        concurrent.rows[0]!.count >= budget.maxConcurrentInvocations
      ) {
        await this.persist(
          c,
          row,
          failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
          row.phase,
          'BUDGET_UNAVAILABLE',
        );
        return null;
      }
      const invocationId = randomUUID();
      await c.query(
        'INSERT INTO workbench.table_assistance_dispatches(run_id,invocation_id,firm_id,profile_id,request_sha256,dispatched_at) VALUES($1,$2,$3,$4,$5,clock_timestamp())',
        [row.id, invocationId, row.firm_id, row.profile_id, row.prepared_sha256],
      );
      await c.query(
        'INSERT INTO workbench.table_assistance_budget_holds(invocation_id,firm_id,profile_id,currency,amount_micros) VALUES($1,$2,$3,$4,$5)',
        [invocationId, row.firm_id, row.profile_id, budget.currency, budget.reservationMicros],
      );
      await this.persist(c, row, row.run, 'dispatching');
      await this.event(c, row, 'table-assistance-dispatching');
      return this.prepared(row, access, invocationId);
    });
  }
  async heartbeat(lease: ModelReviewLease, leaseMs: number, profile: ConfiguredProcessor) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        !(await this.workerAccess(c, row, profile))
      )
        return false;
      await this.persist(
        c,
        row,
        heartbeatRun(row.run, lease.workerId, lease.fence, await databaseNow(c), leaseMs),
      );
      return true;
    });
  }
  async storeReceipt(lease: ModelReviewLease, receipt: ModelReviewReceipt) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId);
      if (!row || !validLease(row, lease, await databaseNow(c)) || row.phase !== 'dispatching')
        return false;
      if (
        receipt.bytes.byteLength < 1 ||
        receipt.bytes.byteLength > Math.min(262144, row.limits.maxResponseBytes)
      )
        return false;
      const metadata = {
        ...(receipt.httpStatus === undefined ? {} : { httpStatus: receipt.httpStatus }),
        ...(receipt.providerRequestId === undefined
          ? {}
          : { providerRequestId: receipt.providerRequestId }),
        ...(receipt.usage === undefined ? {} : { usage: receipt.usage }),
      };
      normalizeModelResponseMetadata(metadata);
      await c.query(
        'INSERT INTO workbench.table_assistance_receipts(run_id,response_bytes,response_sha256,metadata) VALUES($1,$2,$3,$4::jsonb)',
        [row.id, Buffer.from(receipt.bytes), sha256(receipt.bytes), JSON.stringify(metadata)],
      );
      await this.persist(c, row, row.run, 'response-recorded');
      await this.event(c, row, 'table-assistance-response-recorded');
      return true;
    });
  }
  async parkResponse(lease: ModelReviewLease) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        row.phase !== 'response-recorded'
      )
        return false;
      await this.persist(
        c,
        row,
        checkpointRun(row.run, lease.workerId, lease.fence, await databaseNow(c)),
      );
      return true;
    });
  }
  async fail(
    lease: ModelReviewLease,
    code: NonNullable<TableAssistanceRunStatus['errorCode']>,
    metadata?: ModelReviewResponseMetadata,
  ) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId);
      if (!row || !validLease(row, lease, await databaseNow(c))) return false;
      const phase = row.phase === 'dispatching' ? 'unknown' : row.phase;
      if (phase === 'unknown')
        await c.query(
          'INSERT INTO workbench.table_assistance_uncertainties(run_id,metadata) VALUES($1,$2::jsonb)',
          [row.id, JSON.stringify(normalizeModelResponseMetadata(metadata ?? {}))],
        );
      await this.persist(
        c,
        row,
        failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
        phase,
        phase === 'unknown' ? 'DISPATCH_OUTCOME_UNKNOWN' : code,
      );
      await this.event(c, row, 'table-assistance-failed');
      return true;
    });
  }
  async loadValidation(lease: ModelReviewLease, profile: ConfiguredProcessor) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        row.phase !== 'response-recorded'
      )
        return null;
      const access = await this.workerAccess(c, row, profile);
      if (!access) return null;
      const receipt = await c.query<{
        response_bytes: Buffer;
        metadata: ModelReviewResponseMetadata;
      }>(
        'SELECT response_bytes,metadata FROM workbench.table_assistance_receipts WHERE run_id=$1',
        [row.id],
      );
      const dispatch = await c.query<{ invocation_id: string }>(
        'SELECT invocation_id FROM workbench.table_assistance_dispatches WHERE run_id=$1',
        [row.id],
      );
      if (!receipt.rows[0] || !dispatch.rows[0]) return null;
      return {
        ...this.prepared(row, access, dispatch.rows[0].invocation_id),
        profile,
        receipt: { bytes: receipt.rows[0].response_bytes, ...receipt.rows[0].metadata },
      };
    });
  }
  async publish(
    lease: ModelReviewLease,
    profile: ConfiguredProcessor,
    draft: TableAssistanceDraft,
  ) {
    return transaction(this.pool, async (c) => {
      const row = await this.workerRow(c, lease.runId, profile);
      if (
        !row ||
        !validLease(row, lease, await databaseNow(c)) ||
        row.phase !== 'response-recorded'
      )
        return null;
      const access = await this.workerAccess(c, row, profile);
      if (!access) {
        await this.persist(
          c,
          row,
          failRun(row.run, lease.workerId, lease.fence, await databaseNow(c), false, 100),
          row.phase,
          'PROCESSING_DENIED',
        );
        return null;
      }
      const receipt = await c.query<{
        response_bytes: Buffer;
        response_sha256: string;
        metadata: ModelReviewResponseMetadata;
      }>(
        'SELECT response_bytes,response_sha256,metadata FROM workbench.table_assistance_receipts WHERE run_id=$1',
        [row.id],
      );
      const dispatch = await c.query<{ invocation_id: string }>(
        'SELECT invocation_id FROM workbench.table_assistance_dispatches WHERE run_id=$1',
        [row.id],
      );
      if (!receipt.rows[0] || !dispatch.rows[0]) return null;
      const input = {
        ...this.prepared(row, access, dispatch.rows[0].invocation_id),
        profile,
        receipt: { bytes: receipt.rows[0].response_bytes, ...receipt.rows[0].metadata },
      };
      // Decode the immutable bounded bytes again inside the publication transaction. A worker's
      // claimed interpretation cannot substitute a different value under the same byte digest.
      const decoded = this.options.decodeReceipt(input);
      if (!same(decoded, draft)) return failure('RUN_CONFLICT');
      const context = createTableAssistanceContext(row.manifest, access.source!, sha256);
      const result = createTableAssistanceResult(
        row.manifest,
        context,
        access.source!,
        decoded.output,
        {
          id: randomUUID(),
          invocationId: dispatch.rows[0].invocation_id,
          responseSha256: receipt.rows[0].response_sha256,
          createdAt: new Date(await databaseNow(c)).toISOString(),
          processor: {
            profileId: profile.id,
            configurationSha256: profile.configurationSha256,
            adapterVersion: 'table-cell-responses-v1',
            requestedModel: profile.model,
            returnedModel: decoded.returnedModel,
          },
          providerResponseId: decoded.providerResponseId,
          ...(receipt.rows[0].metadata.providerRequestId === undefined
            ? {}
            : { providerRequestId: receipt.rows[0].metadata.providerRequestId }),
          ...(decoded.usage === undefined ? {} : { usage: decoded.usage }),
          newSpanId: randomUUID,
        },
        sha256,
      );
      await c.query(
        'INSERT INTO workbench.table_assistance_results(run_id,id,manifest_sha256,response_sha256,metadata) VALUES($1,$2,$3,$4,$5::jsonb)',
        [row.id, result.id, row.manifest_sha256, result.responseSha256, JSON.stringify(result)],
      );
      const next = completeRun(row.run, lease.workerId, lease.fence, await databaseNow(c), {
        idempotencyKey: row.id,
        argumentsSha256: result.contentSha256,
        artifactVersionId: result.id,
      });
      await this.persist(c, row, next, 'validated');
      await this.event(c, row, 'table-assistance-completed', { resultId: result.id });
      return result;
    });
  }
}
