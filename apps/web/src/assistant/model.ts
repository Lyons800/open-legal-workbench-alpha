import type {
  CreateMatterAssistantInput,
  CreateMatterNoteInput,
  CreateMatterEvidenceNoteInput,
  MatterNoteEvidencePreflight,
  MatterAssistantPreflight,
  MatterAssistantResult,
  MatterAssistantRunStatus,
  MatterAssistantSourceResponse,
  MatterNoteDetailV3,
  MatterNoteMutationV3,
  MatterNoteVersionV3,
  ReviewInputDocument,
  ReviewTableInputList,
  ReviseMatterNoteInput,
  SourceSpan,
} from '@open-legal-workbench/contracts';
import { canonical, equalJson } from '../tables/model.ts';
import { characterOffsets } from '../selection.ts';

export type AssistantCommand = { identityKey: string; principalId: string; matterId: string } & (
  | { kind: 'start'; input: CreateMatterAssistantInput }
  | { kind: 'cancel'; run: MatterAssistantRunStatus; input: { operationId: string } }
  | { kind: 'create-note'; input: CreateMatterNoteInput; result: MatterAssistantResult | null }
  | {
      kind: 'create-evidence-note';
      input: CreateMatterEvidenceNoteInput;
      proof: MatterNoteEvidencePreflight;
    }
  | { kind: 'revise-note'; noteId: string; input: ReviseMatterNoteInput; base: MatterNoteVersionV3 }
);
export type NoteDraft = {
  title: string;
  body: string;
  base: MatterNoteVersionV3 | null;
  result: MatterAssistantResult | null;
  sources: ReviewInputDocument[];
  evidence: SourceSpan[];
};
export const pendingAssistant = (run: MatterAssistantRunStatus) =>
  run.status === 'queued' || run.status === 'running';
export const orderedSources = (sources: readonly ReviewInputDocument[]) =>
  [...sources].sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
export const sameSources = (a: readonly ReviewInputDocument[], b: readonly ReviewInputDocument[]) =>
  equalJson(orderedSources(a), orderedSources(b));
export function assistantStateName(run: MatterAssistantRunStatus) {
  if (run.phase === 'unknown') return 'Outcome unknown';
  return (
    {
      queued: 'Queued',
      running: run.phase === 'response-recorded' ? 'Validating response' : 'Processing',
      completed: 'Completed',
      failed: 'Failed',
      cancelled: 'Cancelled',
    } as const
  )[run.status];
}
const invalid = (): never => {
  throw new Error('This answer, note or source could not be verified. Refresh before continuing.');
};
export async function textDigest(text: string) {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))),
    (byte) => byte.toString(16).padStart(2, '0'),
  ).join('');
}
async function verifyDigest(value: { contentSha256: string }) {
  const { contentSha256, ...content } = value;
  if ((await textDigest(canonical(content))) !== contentSha256) invalid();
}
export function validateRun(run: MatterAssistantRunStatus, matterId: string, runId?: string) {
  if (
    run.matterId !== matterId ||
    (runId && run.id !== runId) ||
    (run.status === 'completed') !== (run.phase === 'validated') ||
    new Set(run.sources.map((source) => source.documentVersionId)).size !== run.sources.length ||
    !equalJson(run.sources, orderedSources(run.sources))
  )
    invalid();
}
export function validatePreflight(
  value: MatterAssistantPreflight,
  matterId: string,
  sources: readonly ReviewInputDocument[],
) {
  if (
    value.matterId !== matterId ||
    !sameSources(value.sources, sources) ||
    new Set(value.profiles.map((profile) => profile.id)).size !== value.profiles.length
  )
    invalid();
}
export async function validateSource(
  value: MatterAssistantSourceResponse,
  matterId: string,
  ownerId: string,
  sources: readonly ReviewInputDocument[],
  documentId?: string,
) {
  const binding = sources.find((source) => source.documentVersionId === value.document.id);
  if (
    !binding ||
    (documentId !== undefined && value.document.id !== documentId) ||
    value.matterId !== matterId ||
    value.ownerId !== ownerId ||
    !sameSources(value.sources, sources) ||
    value.document.matterId !== matterId ||
    value.document.contentSha256 !== binding.documentContentSha256 ||
    value.extraction.documentVersionId !== binding.documentVersionId ||
    value.extraction.documentContentSha256 !== binding.documentContentSha256 ||
    value.extraction.id !== binding.extractionVersionId ||
    value.extraction.textSha256 !== binding.extractionTextSha256 ||
    (await textDigest(value.extraction.normalizedText)) !== binding.extractionTextSha256
  )
    invalid();
}
export async function validateSpans(
  spans: readonly SourceSpan[],
  sources: readonly ReviewInputDocument[],
  documents: ReadonlyMap<string, MatterAssistantSourceResponse>,
) {
  if (new Set(spans.map((span) => span.id)).size !== spans.length) invalid();
  for (const span of spans) {
    const binding = sources.find((source) => source.documentVersionId === span.documentVersionId);
    const source = documents.get(span.documentVersionId) ?? invalid();
    if (
      !binding ||
      !source ||
      span.offsetUnit !== 'utf8-byte' ||
      span.documentContentSha256 !== binding.documentContentSha256 ||
      span.extractionVersionId !== binding.extractionVersionId ||
      span.extractionTextSha256 !== binding.extractionTextSha256 ||
      (await textDigest(span.quote)) !== span.quoteSha256
    )
      invalid();
    characterOffsets(source.extraction.normalizedText, span);
  }
}
export async function validateResult(
  result: MatterAssistantResult,
  run: MatterAssistantRunStatus,
  documents: ReadonlyMap<string, MatterAssistantSourceResponse>,
) {
  validateRun(run, result.matterId, result.runId);
  if (
    run.status !== 'completed' ||
    run.question !== result.question ||
    run.profileId !== result.processor.profileId ||
    run.configurationSha256 !== result.processor.configurationSha256 ||
    !sameSources(run.sources, result.sources) ||
    run.manifestSha256 !== result.manifestSha256
  )
    invalid();
  await verifyDigest(result);
  await validateSpans(result.spans, result.sources, documents);
}
export async function validateNoteVersion(
  note: MatterNoteVersionV3,
  matterId: string,
  noteId?: string,
) {
  if (
    note.matterId !== matterId ||
    (noteId && note.noteId !== noteId) ||
    new Set(note.sources.map((source) => source.documentVersionId)).size !== note.sources.length ||
    !equalJson(note.sources, orderedSources(note.sources)) ||
    (note.origin && note.sources.length === 0)
  )
    invalid();
  if (note.schemaVersion === 2) {
    if (note.origin !== null) invalid();
    await validateEvidenceSelection(
      { matterId, sources: note.sources, evidence: note.evidence },
      matterId,
      note.evidence.map((span) => span.id),
    );
  }
  if (note.schemaVersion === 3) {
    const origin = note.origin;
    if (
      origin.kind !== 'conversation-answer' ||
      note.sources.length > 500 ||
      origin.contextSources.length === 0 ||
      origin.contextSources.length > 32 ||
      !equalJson(origin.contextSources, orderedSources(origin.contextSources)) ||
      new Set(origin.contextSources.map((source) => source.documentVersionId)).size !==
        origin.contextSources.length ||
      origin.contextSources.some(
        (source) => !note.sources.some((bound) => equalJson(bound, source)),
      )
    )
      invalid();
    await validateLiteralBindings(origin.spans, origin.contextSources);
  }
  await verifyDigest(note);
}
export async function validateNote(note: MatterNoteDetailV3, matterId: string, noteId: string) {
  if (
    note.id !== noteId ||
    note.matterId !== matterId ||
    note.versions.length !== note.latestVersion
  )
    invalid();
  const first = note.versions.find((version) => version.version === 1) ?? invalid();
  const versions = new Set<number>();
  for (const version of note.versions) {
    await validateNoteVersion(version, matterId, noteId);
    if (
      versions.has(version.version) ||
      version.version > note.latestVersion ||
      !sameSources(version.sources, first.sources) ||
      !equalJson(version.origin, first.origin) ||
      !equalJson(noteEvidence(version), noteEvidence(first)) ||
      version.schemaVersion !== first.schemaVersion
    )
      invalid();
    versions.add(version.version);
  }
}
export async function validateNoteMutation(
  value: MatterNoteMutationV3,
  command: Extract<
    AssistantCommand,
    { kind: 'create-note' | 'create-evidence-note' | 'revise-note' }
  >,
) {
  const id = command.kind !== 'revise-note' ? command.input.noteId : command.noteId;
  const applied = command.kind !== 'revise-note' ? 1 : command.input.expectedVersion + 1;
  await validateNote(value.note, command.matterId, id);
  const version = value.note.versions.find((item) => item.version === applied) ?? invalid();
  if (
    value.receipt.noteId !== id ||
    value.receipt.operationId !== command.input.operationId ||
    value.receipt.appliedVersion !== applied ||
    value.receipt.contentSha256 !== version.contentSha256 ||
    version.title !== command.input.title ||
    version.body !== command.input.body ||
    version.createdBy !== command.principalId ||
    (!value.replay && value.note.latestVersion !== applied)
  )
    invalid();
  if (command.kind === 'create-evidence-note') {
    if (
      version.schemaVersion !== 2 ||
      version.origin !== null ||
      !sameSources(version.sources, command.proof.sources) ||
      !equalJson(version.evidence, command.proof.evidence)
    )
      invalid();
  } else if (command.kind === 'create-note') {
    if (!sameSources(version.sources, command.input.sources)) invalid();
    const origin = version.origin,
      result = command.result;
    if (result) {
      if (
        result.outcome !== 'answered' ||
        !origin ||
        origin.runId !== result.runId ||
        origin.resultId !== result.id ||
        origin.resultContentSha256 !== result.contentSha256 ||
        origin.question !== result.question ||
        origin.answer !== result.answer ||
        !equalJson(origin.spans, result.spans)
      )
        invalid();
    } else if (origin !== null) invalid();
  } else if (
    !sameSources(version.sources, command.base.sources) ||
    !equalJson(version.origin, command.base.origin) ||
    !equalJson(noteEvidence(version), noteEvidence(command.base)) ||
    version.schemaVersion !== command.base.schemaVersion
  )
    invalid();
}

export type AssistantSourceLabel = {
  name: string;
  documentVersionId: string;
  extractionVersionId: string;
  versions: string;
};
const shortIdentity = (id: string) => `${id.slice(0, 8)}…${id.slice(-8)}`;
/** A display name may come only from currently authorized metadata for this exact source tuple. */
export function assistantSourceLabel(
  binding: ReviewInputDocument,
  inputs: ReviewTableInputList | null,
): AssistantSourceLabel {
  const exact = inputs?.items.find(
    (item) =>
      item.document.matterId === inputs.matterId &&
      item.document.id === binding.documentVersionId &&
      equalJson(item.input, binding),
  );
  return {
    name: exact?.document.filename ?? `Document ${shortIdentity(binding.documentVersionId)}`,
    documentVersionId: binding.documentVersionId,
    extractionVersionId: binding.extractionVersionId,
    versions: `Document ${shortIdentity(binding.documentVersionId)} · Extraction ${shortIdentity(binding.extractionVersionId)}`,
  };
}

export const noteEvidence = (note: MatterNoteVersionV3): SourceSpan[] =>
  note.schemaVersion === 2 ? note.evidence : [];

/** A selected record keeps its exact identity and complete inherited source union. */
export async function validateEvidenceSelection(
  proof: MatterNoteEvidencePreflight,
  matterId: string,
  evidenceIds: readonly string[],
) {
  if (
    proof.matterId !== matterId ||
    proof.sources.length < 1 ||
    proof.sources.length > 4 ||
    proof.evidence.length < 1 ||
    proof.evidence.length > 16 ||
    new Set(proof.sources.map((source) => source.documentVersionId)).size !==
      proof.sources.length ||
    !equalJson(proof.sources, orderedSources(proof.sources)) ||
    new Set(proof.evidence.map((span) => span.id)).size !== proof.evidence.length ||
    !equalJson([...evidenceIds].sort(), proof.evidence.map((span) => span.id).sort())
  )
    invalid();
  if (
    proof.evidence.reduce((bytes, span) => bytes + new TextEncoder().encode(span.quote).length, 0) >
    65_536
  )
    invalid();
  for (const span of proof.evidence) {
    const binding = proof.sources.find(
      (source) => source.documentVersionId === span.documentVersionId,
    );
    if (
      !binding ||
      span.documentContentSha256 !== binding.documentContentSha256 ||
      span.extractionVersionId !== binding.extractionVersionId ||
      span.extractionTextSha256 !== binding.extractionTextSha256 ||
      span.startByte >= span.endByte ||
      span.endByte - span.startByte !== new TextEncoder().encode(span.quote).length ||
      (await textDigest(span.quote)) !== span.quoteSha256
    )
      invalid();
  }
}

/** Check the immutable quotation identities without preloading entire source bodies. */
export async function validateLiteralBindings(
  spans: readonly SourceSpan[],
  sources: readonly ReviewInputDocument[],
) {
  if (new Set(spans.map((span) => span.id)).size !== spans.length) invalid();
  for (const span of spans) {
    const binding = sources.find((source) => source.documentVersionId === span.documentVersionId);
    if (
      !binding ||
      span.offsetUnit !== 'utf8-byte' ||
      !span.quote.isWellFormed() ||
      span.quote.includes('\0') ||
      span.documentContentSha256 !== binding.documentContentSha256 ||
      span.extractionVersionId !== binding.extractionVersionId ||
      span.extractionTextSha256 !== binding.extractionTextSha256 ||
      span.startByte >= span.endByte ||
      span.endByte - span.startByte !== new TextEncoder().encode(span.quote).length ||
      (await textDigest(span.quote)) !== span.quoteSha256
    )
      invalid();
  }
}
