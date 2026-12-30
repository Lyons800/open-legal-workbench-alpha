import type {
  CreateMatterConversationNoteInput,
  ReviseMatterNoteInput,
  MatterNoteDetailV3,
  MatterNoteMutationV3,
  MatterNoteSourceResponseV3,
  MatterNoteSummaryV3,
} from '@open-legal-workbench/contracts';

/** Creation deliberately publishes only an exact selected answer and edited human prose.
 * Under the creator-private thread lock, the store compares the supplied revision/head and result,
 * freezes every currently admitted attempt's dependencies, and atomically writes the ordinary
 * note journal, immutable origin links, principal-scoped receipt and outbox event.
 * Note reads/revisions/replays require current matter and the entire frozen source union, rather
 * than permission to read the private conversation. Later thread growth never rebinds the note. */
export interface MatterConversationNoteStore {
  create(
    actor: string,
    matter: string,
    conversation: string,
    turn: string,
    input: CreateMatterConversationNoteInput,
  ): Promise<MatterNoteMutationV3 | null>;
  list(actor: string, matter: string): Promise<readonly MatterNoteSummaryV3[] | null>;
  detail(actor: string, matter: string, note: string): Promise<MatterNoteDetailV3 | null>;
  revise(
    actor: string,
    matter: string,
    note: string,
    input: ReviseMatterNoteInput,
  ): Promise<MatterNoteMutationV3 | null>;
  source(
    actor: string,
    matter: string,
    note: string,
    document: string,
  ): Promise<MatterNoteSourceResponseV3 | null>;
}
