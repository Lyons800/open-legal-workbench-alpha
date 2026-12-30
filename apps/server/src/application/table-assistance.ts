import {
  assertContract,
  type TableAssistancePreflight,
  type CreateTableAssistanceInput,
  type CreateTableAssistanceBatchInput,
} from '@open-legal-workbench/contracts';
import { normalizeCreateTableAssistanceBatchInput } from '../modules/table-assistance/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type { TableAssistanceStore } from './table-assistanceports.js';
import { ApplicationError } from './workbench.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');

/** Exact cell execution is independent from manual answers and existing review-case assessments. */
export class TableAssistance {
  constructor(
    private readonly options: {
      readonly store: TableAssistanceStore;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly availableDispatchers: ReadonlySet<string>;
    },
  ) {}

  async submitBatch(
    actor: string,
    matter: string,
    table: string,
    raw: CreateTableAssistanceBatchInput,
  ) {
    const input = normalizeCreateTableAssistanceBatchInput(raw);
    const replay = await this.options.store.replaySubmitBatch(actor, matter, table, input);
    if (!replay) throw unavailable();
    if (replay.batch) return { batch: replay.batch, replay: true };
    const profile = this.options.profiles.find((item) => item.id === input.profileId);
    if (profile && profile.configurationSha256 !== input.configurationSha256)
      throw new ApplicationError(
        'PROCESSOR_CHANGED',
        412,
        'The configured processor changed. Review its current details before starting cell assistance.',
      );
    if (!profile?.reviewBudget || !this.options.availableDispatchers.has(profile.id))
      throw new ApplicationError(
        'PROCESSOR_UNAVAILABLE',
        503,
        'Cell assistance is unavailable for this processor.',
      );
    const response = await this.options.store.submitBatch(actor, matter, table, input, profile);
    if (!response) throw unavailable();
    return response;
  }
  async listBatches(actor: string, matter: string, table: string) {
    const batches = await this.options.store.listBatches(actor, matter, table);
    if (!batches) throw unavailable();
    return { batches };
  }
  async getBatch(actor: string, matter: string, table: string, batchId: string) {
    const batch = await this.options.store.getBatch(actor, matter, table, batchId);
    if (!batch) throw unavailable();
    return { batch, replay: false };
  }
  async cancelBatch(actor: string, matter: string, table: string, batchId: string, input: unknown) {
    assertContract('cancel-table-assistance-batch-input', input);
    const response = await this.options.store.cancelBatch(
      actor,
      matter,
      table,
      batchId,
      input.operationId,
    );
    if (!response) throw unavailable();
    return response;
  }

  async preflight(actor: string, matter: string, table: string, row: string, criterion: string) {
    const { profiles, availableDispatchers } = this.options;
    const snapshot = await this.options.store.preflight(
      actor,
      matter,
      table,
      row,
      criterion,
      profiles,
    );
    if (!snapshot) throw unavailable();
    const value: TableAssistancePreflight = {
      tableId: table,
      rowDocumentVersionId: row,
      criterionId: criterion,
      expectedCellRevision: snapshot.expectedCellRevision,
      executionEnabled: profiles.some((profile) => availableDispatchers.has(profile.id)),
      profiles: profiles.map((profile) => {
        const available =
          availableDispatchers.has(profile.id) && profile.reviewBudget !== undefined;
        const processingAllowed =
          available &&
          snapshot.processing.some(
            (decision) =>
              decision.profileId === profile.id &&
              decision.configurationSha256 === profile.configurationSha256 &&
              decision.allowed,
          );
        return {
          id: profile.id,
          configurationSha256: profile.configurationSha256,
          model: profile.model,
          processingMode: profile.processingMode,
          declaredProcessingLocation: profile.processingLocation,
          dataPolicyReference: profile.dataPolicyReference,
          storeResponses: false,
          available,
          processingAllowed,
          processingReason: !available
            ? 'unavailable'
            : processingAllowed
              ? 'allowed'
              : 'approval-required',
        };
      }),
    };
    assertContract('table-assistance-preflight', value);
    return value;
  }

  async submit(
    actor: string,
    matter: string,
    table: string,
    row: string,
    criterion: string,
    input: CreateTableAssistanceInput,
  ) {
    assertContract('create-table-assistance-input', input);
    const replay = await this.options.store.replaySubmit(
      actor,
      matter,
      table,
      row,
      criterion,
      input,
    );
    if (!replay) throw unavailable();
    if (replay.run) return replay;
    const profile = this.options.profiles.find((item) => item.id === input.profileId);
    if (profile && profile.configurationSha256 !== input.configurationSha256)
      throw new ApplicationError(
        'PROCESSOR_CHANGED',
        412,
        'The configured processor changed. Review its current details before starting cell assistance.',
      );
    if (!profile?.reviewBudget || !this.options.availableDispatchers.has(profile.id))
      throw new ApplicationError(
        'PROCESSOR_UNAVAILABLE',
        503,
        'Cell assistance is unavailable for this processor.',
      );
    const response = await this.options.store.submit(
      actor,
      matter,
      table,
      row,
      criterion,
      input,
      profile,
    );
    if (!response) throw unavailable();
    return response;
  }

  async list(actor: string, matter: string, table: string, row: string, criterion: string) {
    const runs = await this.options.store.list(actor, matter, table, row, criterion);
    if (!runs) throw unavailable();
    return { runs };
  }

  async get(actor: string, matter: string, table: string, runId: string) {
    const run = await this.options.store.get(actor, matter, table, runId);
    if (!run) throw unavailable();
    return { run, replay: false };
  }

  async cancel(actor: string, matter: string, table: string, runId: string, input: unknown) {
    assertContract('cancel-table-assistance-input', input);
    const response = await this.options.store.cancel(
      actor,
      matter,
      table,
      runId,
      input.operationId,
    );
    if (!response) throw unavailable();
    return response;
  }

  async result(actor: string, matter: string, table: string, runId: string) {
    const result = await this.options.store.getResult(actor, matter, table, runId);
    if (!result) throw unavailable();
    const run = await this.options.store.get(actor, matter, table, runId);
    if (!run) throw unavailable();
    return { run, result };
  }

  async save(actor: string, matter: string, table: string, runId: string, input: unknown) {
    assertContract('save-table-assistance-input', input);
    const response = await this.options.store.save(actor, matter, table, runId, input);
    if (!response) throw unavailable();
    return response;
  }

  async saveHistory(actor: string, matter: string, table: string, row: string, criterion: string) {
    const history = await this.options.store.saveHistory(actor, matter, table, row, criterion);
    if (!history) throw unavailable();
    return history;
  }
}
