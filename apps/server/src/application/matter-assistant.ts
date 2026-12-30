import {
  assertContract,
  type MatterAssistantPreflight,
  type CreateMatterAssistantInput,
  type MatterAssistantPreflightInput,
} from '@open-legal-workbench/contracts';
import {
  normalizeCreateMatterAssistantInput,
  normalizeMatterAssistantSources,
} from '../modules/matter-assistant/index.js';
import type { ConfiguredProcessor } from '../processing-configuration.js';
import type { MatterAssistantStore } from './matter-assistantports.js';
import { ApplicationError } from './workbench.js';
const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
export class MatterAssistant {
  constructor(
    private readonly options: {
      readonly store: MatterAssistantStore;
      readonly profiles: readonly ConfiguredProcessor[];
      readonly availableDispatchers: ReadonlySet<string>;
    },
  ) {}
  async preflight(actor: string, matter: string, input: MatterAssistantPreflightInput) {
    assertContract('matter-assistant-preflight-input', input);
    const sources = normalizeMatterAssistantSources(input.sources),
      snapshot = await this.options.store.preflight(actor, matter, sources, this.options.profiles);
    if (!snapshot) throw unavailable();
    const value: MatterAssistantPreflight = {
      matterId: matter,
      sources,
      executionEnabled: this.options.profiles.some((p) =>
        this.options.availableDispatchers.has(p.id),
      ),
      profiles: this.options.profiles.map((profile) => {
        const available =
            this.options.availableDispatchers.has(profile.id) && Boolean(profile.reviewBudget),
          processingAllowed =
            available &&
            snapshot.processing.some(
              (d) =>
                d.profileId === profile.id &&
                d.configurationSha256 === profile.configurationSha256 &&
                d.allowed,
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
    assertContract('matter-assistant-preflight', value);
    return value;
  }
  async submit(actor: string, matter: string, raw: CreateMatterAssistantInput) {
    const input = normalizeCreateMatterAssistantInput(raw),
      replay = await this.options.store.replaySubmit(actor, matter, input);
    if (!replay) throw unavailable();
    if (replay.run) return replay;
    const profile = this.options.profiles.find((p) => p.id === input.profileId);
    if (profile && profile.configurationSha256 !== input.configurationSha256)
      throw new ApplicationError(
        'PROCESSOR_CHANGED',
        412,
        'The configured processor changed. Inspect its current details before requesting assistance.',
      );
    if (!profile?.reviewBudget || !this.options.availableDispatchers.has(profile.id))
      throw new ApplicationError(
        'PROCESSOR_UNAVAILABLE',
        503,
        'Matter assistance is unavailable for this processor.',
      );
    const response = await this.options.store.submit(actor, matter, input, profile);
    if (!response) throw unavailable();
    return response;
  }
  async list(actor: string, matter: string) {
    const runs = await this.options.store.list(actor, matter);
    if (!runs) throw unavailable();
    return { matterId: matter, runs };
  }
  async get(actor: string, matter: string, run: string) {
    const value = await this.options.store.get(actor, matter, run);
    if (!value) throw unavailable();
    return { run: value, replay: false };
  }
  async cancel(actor: string, matter: string, run: string, input: unknown) {
    assertContract('cancel-matter-assistant-input', input);
    const response = await this.options.store.cancel(actor, matter, run, input.operationId);
    if (!response) throw unavailable();
    return response;
  }
  async result(actor: string, matter: string, runId: string) {
    const result = await this.options.store.getResult(actor, matter, runId),
      run = await this.options.store.get(actor, matter, runId);
    if (!result || !run) throw unavailable();
    return { run, result };
  }
  async source(actor: string, matter: string, owner: string, document: string, note = false) {
    const source = await this.options.store.source(actor, matter, owner, document, note);
    if (!source) throw unavailable();
    return source;
  }
  async listNotes(actor: string, matter: string) {
    const notes = await this.options.store.listNotes(actor, matter);
    if (!notes) throw unavailable();
    return { matterId: matter, notes };
  }
  async getNote(actor: string, matter: string, id: string) {
    const note = await this.options.store.getNote(actor, matter, id);
    if (!note) throw unavailable();
    return note;
  }
  async createNote(actor: string, matter: string, input: unknown) {
    assertContract('create-matter-note-input', input);
    const value = await this.options.store.createNote(actor, matter, input);
    if (!value) throw unavailable();
    return value;
  }
  async reviseNote(actor: string, matter: string, id: string, input: unknown) {
    assertContract('revise-matter-note-input', input);
    const value = await this.options.store.reviseNote(actor, matter, id, input);
    if (!value) throw unavailable();
    return value;
  }
  async preflightNoteEvidence(actor: string, matter: string, input: unknown) {
    assertContract('matter-note-evidence-preflight-input', input);
    const value = await this.options.store.preflightNoteEvidence(actor, matter, input.evidenceIds);
    if (!value) throw unavailable();
    return value;
  }
  async createEvidenceNote(actor: string, matter: string, input: unknown) {
    assertContract('create-matter-evidence-note-input', input);
    const value = await this.options.store.createEvidenceNote(actor, matter, input);
    if (!value) throw unavailable();
    return value;
  }
  async listNotesV2(actor: string, matter: string) {
    const notes = await this.options.store.listNotesV2(actor, matter);
    if (!notes) throw unavailable();
    return { matterId: matter, notes };
  }
  async getNoteV2(actor: string, matter: string, note: string) {
    const value = await this.options.store.getNoteV2(actor, matter, note);
    if (!value) throw unavailable();
    return value;
  }
  async reviseNoteV2(actor: string, matter: string, note: string, input: unknown) {
    assertContract('revise-matter-note-input', input);
    const value = await this.options.store.reviseNoteV2(actor, matter, note, input);
    if (!value) throw unavailable();
    return value;
  }
  async noteSourceV2(actor: string, matter: string, note: string, document: string) {
    const value = await this.options.store.noteSourceV2(actor, matter, note, document);
    if (!value) throw unavailable();
    return value;
  }
}
