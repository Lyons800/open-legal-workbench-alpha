import type {
  CreateMatterConversationNoteInput,
  MatterNoteMutationV3,
  ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import { equalJson } from '../../tables/model.ts';
import { sameSources, validateNote } from '../model.ts';
import type { ConversationTurnSnapshot } from './model.js';

export async function validateConversationNoteMutation(
  value: MatterNoteMutationV3,
  command: {
    matterId: string;
    principalId: string;
    conversationId: string;
    turn: ConversationTurnSnapshot;
    input: CreateMatterConversationNoteInput;
    sources: ReviewInputDocument[];
  },
) {
  const invalid = () => {
    throw new Error(
      'The saved note acknowledgement could not be verified. Retry the same request.',
    );
  };
  await validateNote(value.note, command.matterId, command.input.noteId);
  const version = value.note.versions.find((item) => item.version === 1),
    result = command.turn.result;
  if (!version || version.schemaVersion !== 3 || !result || result.outcome !== 'answered')
    return invalid();
  const origin = version.origin;
  if (
    value.receipt.noteId !== command.input.noteId ||
    value.receipt.operationId !== command.input.operationId ||
    value.receipt.appliedVersion !== 1 ||
    value.receipt.contentSha256 !== version.contentSha256 ||
    (!value.replay && value.note.latestVersion !== 1) ||
    version.createdBy !== command.principalId ||
    version.title !== command.input.title ||
    version.body !== command.input.body ||
    !sameSources(version.sources, command.sources) ||
    origin.kind !== 'conversation-answer' ||
    origin.conversationId !== command.conversationId ||
    origin.turnId !== command.turn.turn.id ||
    origin.turnNumber !== command.turn.turn.number ||
    origin.runId !== command.turn.run.id ||
    origin.resultId !== result.id ||
    origin.resultId !== command.input.resultId ||
    origin.resultContentSha256 !== result.contentSha256 ||
    origin.resultContentSha256 !== command.input.resultContentSha256 ||
    origin.planSha256 !== command.turn.turn.planSha256 ||
    origin.manifestSha256 !== result.manifestSha256 ||
    origin.contextSha256 !== result.contextSha256 ||
    origin.question !== result.question ||
    origin.answer !== result.answer ||
    origin.explanation !== result.explanation ||
    !equalJson(origin.limitations, result.limitations) ||
    !equalJson(origin.warnings, result.warnings) ||
    !equalJson(origin.processor, result.processor) ||
    !equalJson(origin.spans, result.spans) ||
    !sameSources(origin.contextSources, result.sources) ||
    origin.savedRevision !== command.input.expectedConversationRevision ||
    origin.savedHeadTurnId !== command.input.expectedHeadTurnId
  )
    invalid();
}
