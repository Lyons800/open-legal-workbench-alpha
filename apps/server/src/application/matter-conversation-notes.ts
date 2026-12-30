import {
  assertContract,
  type CreateMatterConversationNoteInput,
  type ReviseMatterNoteInput,
  type MatterNoteDetailV3,
  type MatterNoteMutationV3,
} from '@open-legal-workbench/contracts';
import { sameMatterAssistantValue } from '../modules/matter-assistant/index.js';
import type { MatterConversationNoteStore } from './matter-conversation-noteports.js';
import { ApplicationError } from './workbench.js';

const unavailable = () =>
  new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
const sameId = (left: string, right: string) => left === right.toLowerCase();

export class MatterConversationNotes {
  constructor(private readonly options: { readonly store: MatterConversationNoteStore }) {}

  private detailBinding(detail: MatterNoteDetailV3, matter: string, note: string) {
    assertContract('matter-note-detail-v3', detail);
    if (!sameId(detail.id, note) || !sameId(detail.matterId, matter)) throw unavailable();
    if (detail.versions.length !== detail.latestVersion) throw unavailable();
    const first = detail.versions[0]!;
    for (const [index, version] of detail.versions.entries()) {
      if (
        version.version !== index + 1 ||
        version.noteId !== detail.id ||
        version.matterId !== detail.matterId ||
        version.schemaVersion !== first.schemaVersion ||
        !sameMatterAssistantValue(version.sources, first.sources) ||
        !sameMatterAssistantValue(version.origin, first.origin) ||
        (version.schemaVersion === 2 &&
          first.schemaVersion === 2 &&
          !sameMatterAssistantValue(version.evidence, first.evidence))
      )
        throw unavailable();
    }
  }

  private mutationBinding(
    value: MatterNoteMutationV3,
    actor: string,
    matter: string,
    note: string,
    input: { operationId: string; title: string; body: string },
  ) {
    assertContract('matter-note-mutation-v3', value);
    this.detailBinding(value.note, matter, note);
    const applied = value.note.versions.find((v) => v.version === value.receipt.appliedVersion);
    if (
      !sameId(value.receipt.operationId, input.operationId) ||
      !sameId(value.receipt.noteId, note) ||
      !applied ||
      applied.contentSha256 !== value.receipt.contentSha256 ||
      !sameId(applied.createdBy, actor) ||
      applied.title !== input.title ||
      applied.body !== input.body
    )
      throw unavailable();
    return applied;
  }

  async create(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    input: CreateMatterConversationNoteInput,
  ) {
    assertContract('create-matter-conversation-note-input', input);
    const value = await this.options.store.create(actor, matter, conversation, turn, input);
    if (!value) throw unavailable();
    const applied = this.mutationBinding(value, actor, matter, input.noteId, input);
    if (
      value.receipt.appliedVersion !== 1 ||
      applied.schemaVersion !== 3 ||
      !sameId(applied.origin.conversationId, conversation) ||
      !sameId(applied.origin.turnId, turn) ||
      applied.origin.savedRevision !== input.expectedConversationRevision ||
      !sameId(applied.origin.savedHeadTurnId, input.expectedHeadTurnId) ||
      !sameId(applied.origin.resultId, input.resultId) ||
      applied.origin.resultContentSha256 !== input.resultContentSha256
    )
      throw unavailable();
    return value;
  }

  async list(actor: string, matter: string) {
    const notes = await this.options.store.list(actor, matter);
    if (!notes) throw unavailable();
    const value = { matterId: matter.toLowerCase(), notes };
    assertContract('matter-note-list-v3', value);
    if (
      new Set(notes.map((note) => note.noteId)).size !== notes.length ||
      notes.some((note) => note.matterId !== value.matterId)
    )
      throw unavailable();
    return value;
  }

  async detail(actor: string, matter: string, note: string) {
    const value = await this.options.store.detail(actor, matter, note);
    if (!value) throw unavailable();
    this.detailBinding(value, matter, note);
    return value;
  }

  async revise(actor: string, matter: string, note: string, input: ReviseMatterNoteInput) {
    assertContract('revise-matter-note-input', input);
    const value = await this.options.store.revise(actor, matter, note, input);
    if (!value) throw unavailable();
    this.mutationBinding(value, actor, matter, note, input);
    if (value.receipt.appliedVersion !== input.expectedVersion + 1) throw unavailable();
    return value;
  }

  async source(actor: string, matter: string, note: string, document: string) {
    const value = await this.options.store.source(actor, matter, note, document);
    if (!value) throw unavailable();
    assertContract('matter-note-source-response-v3', value);
    if (
      !sameId(value.matterId, matter) ||
      !sameId(value.ownerId, note) ||
      !sameId(value.document.id, document) ||
      value.document.matterId !== value.matterId ||
      value.extraction.documentVersionId !== value.document.id ||
      value.extraction.documentContentSha256 !== value.document.contentSha256 ||
      !value.sources.some((source) =>
        sameMatterAssistantValue(source, {
          documentVersionId: value.document.id,
          documentContentSha256: value.document.contentSha256,
          extractionVersionId: value.extraction.id,
          extractionTextSha256: value.extraction.textSha256,
        }),
      )
    )
      throw unavailable();
    return value;
  }
}
