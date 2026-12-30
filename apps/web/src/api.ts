import { ContractValidationError, parseContract } from '@open-legal-workbench/contracts/browser';
import type {
  CreateMatterInput,
  Matter,
  UploadDocumentInput,
  WorkspaceContract,
  WorkspaceContractName,
} from '@open-legal-workbench/contracts';
export type {
  CreateMatterInput,
  DocumentSummary,
  DocumentDetail,
  IngestionJob,
  ReviewCase,
  ReviewDetail,
  ReviewFinding,
  ReviewDecision,
  ReviewDisposition,
  Matter,
} from '@open-legal-workbench/contracts';
export type Jurisdiction = Matter['jurisdiction'];
export type Session = WorkspaceContract<'session'>;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string | undefined = undefined,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<N extends WorkspaceContractName>(
  name: N,
  path: string,
  options: RequestInit = {},
): Promise<WorkspaceContract<N>> {
  const response = await fetch(`/api${path}`, {
    ...options,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  if (!response.ok) {
    let detail: string | undefined;
    let code: string | undefined;
    try {
      const body: unknown = await response.json();
      if (typeof body === 'object' && body !== null && 'error' in body) {
        if (typeof body.error === 'string') detail = body.error;
        else if (typeof body.error === 'object' && body.error !== null) {
          if ('message' in body.error && typeof body.error.message === 'string')
            detail = body.error.message;
          if ('code' in body.error && typeof body.error.code === 'string') code = body.error.code;
        }
      }
    } catch {
      /* A proxy error may not return JSON. */
    }
    if (response.status === 401 && path !== '/session' && !path.startsWith('/auth/'))
      window.dispatchEvent(new Event('legal-session-expired'));
    throw new ApiError(
      response.status,
      detail ??
        (response.status === 403
          ? 'You no longer have access to this source.'
          : response.status === 413
            ? 'This source exceeds the 5 MiB upload limit.'
            : 'The workspace could not complete this request. Please try again.'),
      code,
    );
  }
  const body: unknown = await response.json();
  return parseContract(name, body);
}

const docPath = (matterId: string, documentId: string) =>
  `/matters/${encodeURIComponent(matterId)}/documents/${encodeURIComponent(documentId)}`;
const reviewPath = (matterId: string, reviewId?: string) =>
  `/matters/${encodeURIComponent(matterId)}/reviews${reviewId ? `/${encodeURIComponent(reviewId)}` : ''}`;
const assessedReviewPath = (matterId: string, reviewId: string) =>
  `/v2${reviewPath(matterId, reviewId)}`;
const tablesPath = (matterId: string) => `/matters/${encodeURIComponent(matterId)}/review-tables`;
const criteriaPath = (matterId: string) => `/matters/${encodeURIComponent(matterId)}/criteria-sets`;
const cellPath = (matterId: string, tableId: string, rowId: string, criterionId: string) =>
  `${tablesPath(matterId)}/${encodeURIComponent(tableId)}/rows/${encodeURIComponent(rowId)}/cells/${encodeURIComponent(criterionId)}`;
const assistancePath = (matterId: string, tableId: string, runId: string) =>
  `${tablesPath(matterId)}/${encodeURIComponent(tableId)}/assistance-runs/${encodeURIComponent(runId)}`;
const batchesPath = (matterId: string, tableId: string) =>
  `${tablesPath(matterId)}/${encodeURIComponent(tableId)}/assistance-batches`;
const matterAssistantPath = (matterId: string) =>
  `/matters/${encodeURIComponent(matterId)}/assistant`;
const matterNotesPath = (matterId: string) => `/matters/${encodeURIComponent(matterId)}/notes`;
const conversationsPath = (matterId: string, conversationId?: string) =>
  `${matterAssistantPath(matterId)}/conversations${conversationId ? `/${encodeURIComponent(conversationId)}` : ''}`;
export const api = {
  mixedFiles: (matter: string, cursor: string | null, signal: AbortSignal) =>
    request(
      'document-list-v2',
      `/matters/${matter}/documents-v2` + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''),
      { signal, cache: 'no-store' },
    ),
  mixedHistory: (matter: string, signal: AbortSignal, thread?: string) =>
    request(
      'local-history-v2',
      '/matters/' + matter + '/local-history-v2' + (thread ? '/' + encodeURIComponent(thread) : ''),
      { signal, cache: 'no-store' },
    ),
  question: (
    matter: string,
    input: WorkspaceContract<'local-turn-input-v2'>,
    signal: AbortSignal,
  ) =>
    request('local-history-v2', '/matters/' + matter + '/local-history-v2', {
      method: 'POST',
      body: JSON.stringify(parseContract('local-turn-input-v2', input)),
      signal,
      cache: 'no-store',
    }),
  pdfViewerCapability: (signal: AbortSignal) =>
    request('pdf-viewer-capability-v2', '/pdf-viewer-capability-v2', { signal, cache: 'no-store' }),
  pdfOriginal: (matter: string, document: string, signal: AbortSignal) =>
    request(
      'original-bytes-response-v2',
      `/matters/${matter}/documents-v2/committed/${document}/original`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  pdfCapability: (signal?: AbortSignal) =>
    request('document-capabilities-v2', '/document-capabilities-v2', {
      signal: signal ?? null,
      cache: 'no-store',
    }),
  uploadPdf: (matterId: string, input: WorkspaceContract<'upload-document-input-v2'>) =>
    request('ingestion-response-v2', `/matters/${matterId}/documents-v2`, {
      method: 'POST',
      body: JSON.stringify(parseContract('upload-document-input-v2', input)),
    }),
  pdfUploadOperation: (matterId: string, operationId: string) =>
    request(
      'ingestion-operation-response-v2',
      `/matters/${matterId}/upload-operations-v2/${operationId}`,
      {
        cache: 'no-store',
      },
    ),
  pdfIngestion: (matterId: string, jobId: string) =>
    request('ingestion-job-v2', `/matters/${matterId}/ingestions-v2/${jobId}`, {
      cache: 'no-store',
    }),
  searchMixedSources: (
    matterId: string,
    input: WorkspaceContract<'mixed-source-search-input-v2'>,
    signal?: AbortSignal,
  ) =>
    request('mixed-source-search-response-v2', `/matters/${matterId}/source-search-v2`, {
      method: 'POST',
      body: JSON.stringify(parseContract('mixed-source-search-input-v2', input)),
      cache: 'no-store',
      signal: signal ?? null,
    }),
  pdfPage: (path: string, signal?: AbortSignal) =>
    request('pdf-page-response-v2', path, { cache: 'no-store', signal: signal ?? null }),
  pdfPageEvidence: (path: string, signal?: AbortSignal) =>
    request('pdf-page-evidence-list-v2', path, { cache: 'no-store', signal: signal ?? null }),
  savePdfEvidence: (path: string, input: WorkspaceContract<'pdf-page-evidence-input-v2'>) =>
    request('pdf-page-evidence-response-v2', path, {
      method: 'POST',
      body: JSON.stringify(parseContract('pdf-page-evidence-input-v2', input)),
    }),
  createConversationNote: (
    matterId: string,
    conversationId: string,
    turnId: string,
    input: WorkspaceContract<'create-matter-conversation-note-input'>,
  ) =>
    request(
      'matter-note-mutation-v3',
      `${conversationsPath(matterId, conversationId)}/turns/${encodeURIComponent(turnId)}/notes`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('create-matter-conversation-note-input', input)),
      },
    ),
  matterNotesV3: (matterId: string, signal: AbortSignal) =>
    request('matter-note-list-v3', `${matterNotesPath(matterId)}-v3`, {
      signal,
      cache: 'no-store',
    }),
  matterNoteV3: (matterId: string, noteId: string, signal: AbortSignal) =>
    request(
      'matter-note-detail-v3',
      `${matterNotesPath(matterId)}-v3/${encodeURIComponent(noteId)}`,
      { signal, cache: 'no-store' },
    ),
  reviseMatterNoteV3: (
    matterId: string,
    noteId: string,
    input: WorkspaceContract<'revise-matter-note-input'>,
  ) =>
    request(
      'matter-note-mutation-v3',
      `${matterNotesPath(matterId)}-v3/${encodeURIComponent(noteId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('revise-matter-note-input', input)),
      },
    ),
  matterNoteSourceV3: (matterId: string, noteId: string, documentId: string, signal: AbortSignal) =>
    request(
      'matter-note-source-response-v3',
      `${matterNotesPath(matterId)}-v3/${encodeURIComponent(noteId)}/sources/${encodeURIComponent(documentId)}`,
      { signal, cache: 'no-store' },
    ),
  conversations: (matterId: string, signal: AbortSignal) =>
    request('matter-conversation-list', conversationsPath(matterId), {
      signal,
      cache: 'no-store',
    }),
  createConversation: (
    matterId: string,
    input: WorkspaceContract<'create-matter-conversation-input'>,
  ) =>
    request('matter-conversation-response', conversationsPath(matterId), {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-conversation-input', input)),
    }),
  conversation: (matterId: string, conversationId: string, signal: AbortSignal) =>
    request('matter-conversation-detail', conversationsPath(matterId, conversationId), {
      signal,
      cache: 'no-store',
    }),
  createConversationPlan: (
    matterId: string,
    conversationId: string,
    input: WorkspaceContract<'create-matter-conversation-plan-input'>,
  ) =>
    request(
      'matter-conversation-plan-response',
      `${conversationsPath(matterId, conversationId)}/plans`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('create-matter-conversation-plan-input', input)),
      },
    ),
  conversationPlan: (
    matterId: string,
    conversationId: string,
    planId: string,
    signal: AbortSignal,
  ) =>
    request(
      'matter-conversation-plan-response',
      `${conversationsPath(matterId, conversationId)}/plans/${encodeURIComponent(planId)}`,
      { signal, cache: 'no-store' },
    ),
  conversationPreflight: (
    matterId: string,
    conversationId: string,
    planId: string,
    signal: AbortSignal,
  ) =>
    request(
      'matter-conversation-preflight',
      `${conversationsPath(matterId, conversationId)}/plans/${encodeURIComponent(planId)}/preflight`,
      { signal, cache: 'no-store' },
    ),
  createConversationTurn: (
    matterId: string,
    conversationId: string,
    input: WorkspaceContract<'create-matter-conversation-turn-input'>,
  ) =>
    request(
      'matter-conversation-turn-response',
      `${conversationsPath(matterId, conversationId)}/turns`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('create-matter-conversation-turn-input', input)),
      },
    ),
  conversationTurn: (
    matterId: string,
    conversationId: string,
    turnId: string,
    signal: AbortSignal,
  ) =>
    request(
      'matter-conversation-turn-response',
      `${conversationsPath(matterId, conversationId)}/turns/${encodeURIComponent(turnId)}`,
      { signal, cache: 'no-store' },
    ),
  cancelConversationTurn: (
    matterId: string,
    conversationId: string,
    turnId: string,
    input: WorkspaceContract<'cancel-matter-assistant-input'>,
  ) =>
    request(
      'matter-conversation-turn-response',
      `${conversationsPath(matterId, conversationId)}/turns/${encodeURIComponent(turnId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('cancel-matter-assistant-input', input)),
      },
    ),
  conversationResult: (
    matterId: string,
    conversationId: string,
    turnId: string,
    signal: AbortSignal,
  ) =>
    request(
      'matter-conversation-result-response',
      `${conversationsPath(matterId, conversationId)}/turns/${encodeURIComponent(turnId)}/result`,
      { signal, cache: 'no-store' },
    ),
  conversationSource: (
    matterId: string,
    conversationId: string,
    turnId: string,
    documentId: string,
    signal: AbortSignal,
  ) =>
    request(
      'matter-conversation-source-envelope',
      `${conversationsPath(matterId, conversationId)}/turns/${encodeURIComponent(turnId)}/sources/${encodeURIComponent(documentId)}`,
      { signal, cache: 'no-store' },
    ),
  createRetrievalPlan: (
    matterId: string,
    input: WorkspaceContract<'create-matter-retrieval-plan-input'>,
  ) =>
    request('matter-retrieval-plan-response', `${matterAssistantPath(matterId)}/retrieval/plans`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-retrieval-plan-input', input)),
    }),
  retrievalPlan: (matterId: string, planId: string, signal: AbortSignal) =>
    request(
      'matter-retrieval-plan-response',
      `${matterAssistantPath(matterId)}/retrieval/plans/${encodeURIComponent(planId)}`,
      { signal, cache: 'no-store' },
    ),
  retrievalPreflight: (matterId: string, planId: string, signal: AbortSignal) =>
    request(
      'matter-retrieval-preflight',
      `${matterAssistantPath(matterId)}/retrieval/plans/${encodeURIComponent(planId)}/preflight`,
      { method: 'POST', body: '{}', signal, cache: 'no-store' },
    ),
  createRetrievalRun: (
    matterId: string,
    input: WorkspaceContract<'create-matter-retrieval-run-input'>,
  ) =>
    request('matter-retrieval-run-response', `${matterAssistantPath(matterId)}/retrieval/runs`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-retrieval-run-input', input)),
    }),
  retrievalRuns: (matterId: string, signal: AbortSignal) =>
    request('matter-retrieval-run-list', `${matterAssistantPath(matterId)}/retrieval/runs`, {
      signal,
      cache: 'no-store',
    }),
  retrievalRun: (matterId: string, runId: string, signal: AbortSignal) =>
    request(
      'matter-retrieval-run-response',
      `${matterAssistantPath(matterId)}/retrieval/runs/${encodeURIComponent(runId)}`,
      { signal, cache: 'no-store' },
    ),
  retrievalResult: (matterId: string, runId: string, signal: AbortSignal) =>
    request(
      'matter-retrieval-result-response',
      `${matterAssistantPath(matterId)}/retrieval/runs/${encodeURIComponent(runId)}/result`,
      { signal, cache: 'no-store' },
    ),
  cancelRetrievalRun: (
    matterId: string,
    runId: string,
    input: WorkspaceContract<'cancel-matter-assistant-input'>,
  ) =>
    request(
      'matter-retrieval-run-response',
      `${matterAssistantPath(matterId)}/retrieval/runs/${encodeURIComponent(runId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('cancel-matter-assistant-input', input)),
      },
    ),
  retrievalSource: (matterId: string, runId: string, documentId: string, signal: AbortSignal) =>
    request(
      'matter-retrieval-source-response',
      `${matterAssistantPath(matterId)}/retrieval/runs/${encodeURIComponent(runId)}/sources/${encodeURIComponent(documentId)}`,
      { signal, cache: 'no-store' },
    ),

  sourceSearch: (
    matterId: string,
    input: WorkspaceContract<'source-search-input'>,
    signal: AbortSignal,
  ) =>
    request('source-search-response', `/matters/${encodeURIComponent(matterId)}/source-search`, {
      method: 'POST',
      body: JSON.stringify(parseContract('source-search-input', input)),
      signal,
      cache: 'no-store',
    }),
  assistantInputs: (matterId: string, signal: AbortSignal) =>
    request('review-table-input-list', `${matterAssistantPath(matterId)}/inputs`, {
      signal,
      cache: 'no-store',
    }),
  assistantPreflight: (
    matterId: string,
    input: WorkspaceContract<'matter-assistant-preflight-input'>,
    signal: AbortSignal,
  ) =>
    request('matter-assistant-preflight', `${matterAssistantPath(matterId)}/preflight`, {
      method: 'POST',
      body: JSON.stringify(parseContract('matter-assistant-preflight-input', input)),
      signal,
      cache: 'no-store',
    }),
  assistantRuns: (matterId: string, signal: AbortSignal) =>
    request('matter-assistant-run-list', `${matterAssistantPath(matterId)}/runs`, {
      signal,
      cache: 'no-store',
    }),
  assistantRun: (matterId: string, runId: string, signal: AbortSignal) =>
    request(
      'matter-assistant-run-response',
      `${matterAssistantPath(matterId)}/runs/${encodeURIComponent(runId)}`,
      { signal, cache: 'no-store' },
    ),
  assistantResult: (matterId: string, runId: string, signal: AbortSignal) =>
    request(
      'matter-assistant-result-response',
      `${matterAssistantPath(matterId)}/runs/${encodeURIComponent(runId)}/result`,
      { signal, cache: 'no-store' },
    ),
  createAssistantRun: (
    matterId: string,
    input: WorkspaceContract<'create-matter-assistant-input'>,
  ) =>
    request('matter-assistant-run-response', `${matterAssistantPath(matterId)}/runs`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-assistant-input', input)),
    }),
  cancelAssistantRun: (
    matterId: string,
    runId: string,
    input: WorkspaceContract<'cancel-matter-assistant-input'>,
  ) =>
    request(
      'matter-assistant-run-response',
      `${matterAssistantPath(matterId)}/runs/${encodeURIComponent(runId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('cancel-matter-assistant-input', input)),
      },
    ),
  assistantSource: (matterId: string, runId: string, documentId: string, signal: AbortSignal) =>
    request(
      'matter-assistant-source-response',
      `${matterAssistantPath(matterId)}/runs/${encodeURIComponent(runId)}/sources/${encodeURIComponent(documentId)}`,
      { signal, cache: 'no-store' },
    ),
  matterNotes: (matterId: string, signal: AbortSignal) =>
    request('matter-note-list', matterNotesPath(matterId), { signal, cache: 'no-store' }),
  matterNote: (matterId: string, noteId: string, signal: AbortSignal) =>
    request('matter-note-detail', `${matterNotesPath(matterId)}/${encodeURIComponent(noteId)}`, {
      signal,
      cache: 'no-store',
    }),
  matterNotesV2: (matterId: string, signal: AbortSignal) =>
    request('matter-note-list-v2', `${matterNotesPath(matterId)}-v2`, {
      signal,
      cache: 'no-store',
    }),
  matterNoteV2: (matterId: string, noteId: string, signal: AbortSignal) =>
    request(
      'matter-note-detail-v2',
      `${matterNotesPath(matterId)}-v2/${encodeURIComponent(noteId)}`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  createMatterEvidenceNote: (
    matterId: string,
    input: WorkspaceContract<'create-matter-evidence-note-input'>,
  ) =>
    request('matter-note-mutation-v2', `${matterNotesPath(matterId)}-v2`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-evidence-note-input', input)),
    }),
  matterNoteEvidencePreflight: (matterId: string, evidenceIds: string[], signal: AbortSignal) =>
    request(
      'matter-note-evidence-preflight',
      `${matterNotesPath(matterId)}-v2/evidence-preflight`,
      {
        method: 'POST',
        body: JSON.stringify(
          parseContract('matter-note-evidence-preflight-input', { evidenceIds }),
        ),
        signal,
        cache: 'no-store',
      },
    ),
  reviseMatterNoteV2: (
    matterId: string,
    noteId: string,
    input: WorkspaceContract<'revise-matter-note-input'>,
  ) =>
    request(
      'matter-note-mutation-v2',
      `${matterNotesPath(matterId)}-v2/${encodeURIComponent(noteId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('revise-matter-note-input', input)),
      },
    ),
  matterNoteSourceV2: (matterId: string, noteId: string, documentId: string, signal: AbortSignal) =>
    request(
      'matter-assistant-source-response',
      `${matterNotesPath(matterId)}-v2/${encodeURIComponent(noteId)}/sources/${encodeURIComponent(documentId)}`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  createMatterNote: (matterId: string, input: WorkspaceContract<'create-matter-note-input'>) =>
    request('matter-note-mutation', matterNotesPath(matterId), {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-note-input', input)),
    }),
  reviseMatterNote: (
    matterId: string,
    noteId: string,
    input: WorkspaceContract<'revise-matter-note-input'>,
  ) =>
    request(
      'matter-note-mutation',
      `${matterNotesPath(matterId)}/${encodeURIComponent(noteId)}/versions`,
      { method: 'POST', body: JSON.stringify(parseContract('revise-matter-note-input', input)) },
    ),
  matterNoteSource: (matterId: string, noteId: string, documentId: string, signal: AbortSignal) =>
    request(
      'matter-assistant-source-response',
      `${matterNotesPath(matterId)}/${encodeURIComponent(noteId)}/sources/${encodeURIComponent(documentId)}`,
      { signal, cache: 'no-store' },
    ),

  tableAssistanceBatches: (matterId: string, tableId: string, signal: AbortSignal) =>
    request('table-assistance-batch-list', batchesPath(matterId, tableId), {
      signal,
      cache: 'no-store',
    }),
  tableAssistanceBatch: (matterId: string, tableId: string, batchId: string, signal: AbortSignal) =>
    request(
      'table-assistance-batch-response',
      `${batchesPath(matterId, tableId)}/${encodeURIComponent(batchId)}`,
      { signal, cache: 'no-store' },
    ),
  createTableAssistanceBatch: (
    matterId: string,
    tableId: string,
    input: WorkspaceContract<'create-table-assistance-batch-input'>,
  ) =>
    request('table-assistance-batch-response', batchesPath(matterId, tableId), {
      method: 'POST',
      body: JSON.stringify(parseContract('create-table-assistance-batch-input', input)),
    }),
  cancelTableAssistanceBatch: (
    matterId: string,
    tableId: string,
    batchId: string,
    input: WorkspaceContract<'cancel-table-assistance-batch-input'>,
  ) =>
    request(
      'table-assistance-batch-response',
      `${batchesPath(matterId, tableId)}/${encodeURIComponent(batchId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('cancel-table-assistance-batch-input', input)),
      },
    ),
  tableAssistancePreflight: (
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    signal: AbortSignal,
  ) =>
    request(
      'table-assistance-preflight',
      `${cellPath(matterId, tableId, rowId, criterionId)}/assistance-preflight`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  tableAssistanceRuns: (
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    signal: AbortSignal,
  ) =>
    request(
      'table-assistance-run-list',
      `${cellPath(matterId, tableId, rowId, criterionId)}/assistance-runs`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  createTableAssistance: (
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    input: WorkspaceContract<'create-table-assistance-input'>,
  ) =>
    request(
      'table-assistance-run-response',
      `${cellPath(matterId, tableId, rowId, criterionId)}/assistance-runs`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('create-table-assistance-input', input)),
      },
    ),
  cancelTableAssistance: (
    matterId: string,
    tableId: string,
    runId: string,
    input: WorkspaceContract<'cancel-table-assistance-input'>,
  ) =>
    request('table-assistance-run-response', `${assistancePath(matterId, tableId, runId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify(parseContract('cancel-table-assistance-input', input)),
    }),
  tableAssistanceResult: (matterId: string, tableId: string, runId: string, signal: AbortSignal) =>
    request(
      'table-assistance-result-response',
      `${assistancePath(matterId, tableId, runId)}/result`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  saveTableAssistance: (
    matterId: string,
    tableId: string,
    runId: string,
    input: WorkspaceContract<'save-table-assistance-input'>,
  ) =>
    request('table-assistance-save-mutation', `${assistancePath(matterId, tableId, runId)}/save`, {
      method: 'POST',
      body: JSON.stringify(parseContract('save-table-assistance-input', input)),
    }),
  tableAssistanceSaves: (
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    signal: AbortSignal,
  ) =>
    request(
      'table-assistance-save-history',
      `${cellPath(matterId, tableId, rowId, criterionId)}/assistance-saves`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  reviewTableInputs: (matterId: string, signal: AbortSignal) =>
    request(
      'review-table-input-list',
      `/matters/${encodeURIComponent(matterId)}/review-table-inputs`,
      { signal, cache: 'no-store' },
    ),
  createPublishedReviewTable: (
    matterId: string,
    input: WorkspaceContract<'create-published-review-table-input'>,
  ) =>
    request('published-review-table-mutation', `${tablesPath(matterId)}/from-library`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-published-review-table-input', input)),
    }),
  firmCriteria: (signal: AbortSignal) =>
    request('firm-criteria-list', '/library/firm-criteria', { signal, cache: 'no-store' }),
  firmCriteriaItem: (id: string, signal: AbortSignal) =>
    request('firm-criteria-response', `/library/firm-criteria/${encodeURIComponent(id)}`, {
      signal,
      cache: 'no-store',
    }),
  publishFirmCriteria: (input: WorkspaceContract<'publish-firm-criteria-input'>) =>
    request('firm-criteria-mutation', '/library/firm-criteria', {
      method: 'POST',
      body: JSON.stringify(parseContract('publish-firm-criteria-input', input)),
    }),
  publishFirmCriteriaVersion: (
    id: string,
    input: WorkspaceContract<'publish-firm-criteria-version-input'>,
  ) =>
    request('firm-criteria-mutation', `/library/firm-criteria/${encodeURIComponent(id)}/versions`, {
      method: 'POST',
      body: JSON.stringify(parseContract('publish-firm-criteria-version-input', input)),
    }),
  withdrawFirmCriteria: (id: string, input: WorkspaceContract<'withdraw-firm-criteria-input'>) =>
    request('firm-criteria-mutation', `/library/firm-criteria/${encodeURIComponent(id)}/withdraw`, {
      method: 'POST',
      body: JSON.stringify(parseContract('withdraw-firm-criteria-input', input)),
    }),
  adoptFirmCriteria: (matterId: string, input: WorkspaceContract<'adopt-firm-criteria-input'>) =>
    request(
      'firm-criteria-adoption-mutation',
      `/matters/${encodeURIComponent(matterId)}/criteria-adoptions`,
      { method: 'POST', body: JSON.stringify(parseContract('adopt-firm-criteria-input', input)) },
    ),
  criteriaLibraryOrigin: (matterId: string, setId: string, signal: AbortSignal) =>
    request(
      'firm-criteria-adoption-response',
      `${criteriaPath(matterId)}/${encodeURIComponent(setId)}/library-origin`,
      { signal, cache: 'no-store' },
    ),
  libraryCriteria: (signal: AbortSignal) =>
    request('library-criteria-list', '/library/criteria', { signal, cache: 'no-store' }),
  libraryCriteriaSet: (id: string, signal: AbortSignal) =>
    request('library-criteria-response', `/library/criteria/${encodeURIComponent(id)}`, {
      signal,
      cache: 'no-store',
    }),
  reviewTables: (matterId: string, signal: AbortSignal) =>
    request('review-table-list', tablesPath(matterId), { signal, cache: 'no-store' }),
  reviewTable: (matterId: string, tableId: string, signal: AbortSignal) =>
    request('review-table-response', `${tablesPath(matterId)}/${encodeURIComponent(tableId)}`, {
      signal,
      cache: 'no-store',
    }),
  createReviewTable: (matterId: string, input: WorkspaceContract<'create-review-table-input'>) =>
    request('review-table-mutation', tablesPath(matterId), {
      method: 'POST',
      body: JSON.stringify(parseContract('create-review-table-input', input)),
    }),
  criteriaSets: (matterId: string, signal: AbortSignal) =>
    request('review-criteria-list', criteriaPath(matterId), { signal, cache: 'no-store' }),
  criteriaSet: (matterId: string, setId: string, signal: AbortSignal) =>
    request('review-criteria-response', `${criteriaPath(matterId)}/${encodeURIComponent(setId)}`, {
      signal,
      cache: 'no-store',
    }),
  createCriteria: (matterId: string, input: WorkspaceContract<'create-review-criteria-input'>) =>
    request('review-criteria-mutation', criteriaPath(matterId), {
      method: 'POST',
      body: JSON.stringify(parseContract('create-review-criteria-input', input)),
    }),
  reviseCriteria: (
    matterId: string,
    setId: string,
    input: WorkspaceContract<'revise-review-criteria-input'>,
  ) =>
    request(
      'review-criteria-mutation',
      `${criteriaPath(matterId)}/${encodeURIComponent(setId)}/versions`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('revise-review-criteria-input', input)),
      },
    ),
  tableCellHistory: (
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    signal: AbortSignal,
  ) =>
    request(
      'review-table-cell-history',
      `${cellPath(matterId, tableId, rowId, criterionId)}/history`,
      { signal, cache: 'no-store' },
    ),
  changeTableCell: (
    matterId: string,
    tableId: string,
    rowId: string,
    criterionId: string,
    input: WorkspaceContract<'change-review-table-cell-input'>,
  ) =>
    request('review-table-mutation', `${cellPath(matterId, tableId, rowId, criterionId)}/change`, {
      method: 'POST',
      body: JSON.stringify(parseContract('change-review-table-cell-input', input)),
    }),

  tasks: (matterId: string | null, signal: AbortSignal) =>
    request(
      'work-task-list',
      matterId ? `/matters/${encodeURIComponent(matterId)}/tasks` : '/tasks',
      {
        signal,
        cache: 'no-store',
      },
    ),
  task: (matterId: string, taskId: string, signal: AbortSignal) =>
    request(
      'work-task-response',
      `/matters/${encodeURIComponent(matterId)}/tasks/${encodeURIComponent(taskId)}`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  createTask: (matterId: string, input: WorkspaceContract<'create-work-task-input'>) =>
    request('work-task-mutation', `/matters/${encodeURIComponent(matterId)}/tasks`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-work-task-input', input)),
    }),
  updateTask: (
    matterId: string,
    taskId: string,
    input: WorkspaceContract<'update-work-task-input'>,
  ) =>
    request(
      'work-task-mutation',
      `/matters/${encodeURIComponent(matterId)}/tasks/${encodeURIComponent(taskId)}/update`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('update-work-task-input', input)),
      },
    ),
  candidateComparison: (matterId: string, reviewId: string, runId: string, signal: AbortSignal) =>
    request(
      'candidate-comparison-workspace-response',
      `${reviewPath(matterId, reviewId)}/candidate-preparations/${encodeURIComponent(runId)}/comparison`,
      { signal, cache: 'no-store' },
    ),
  saveCandidateObservation: (
    matterId: string,
    reviewId: string,
    runId: string,
    input: WorkspaceContract<'create-candidate-observation-input'>,
  ) =>
    request(
      'candidate-observation-response',
      `${reviewPath(matterId, reviewId)}/candidate-preparations/${encodeURIComponent(runId)}/observations`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('create-candidate-observation-input', input)),
      },
    ),
  candidateWorkspace: (matterId: string, reviewId: string, signal: AbortSignal) =>
    request(
      'candidate-workspace-response',
      `${reviewPath(matterId, reviewId)}/candidate-preparations/workspace`,
      { signal, cache: 'no-store' },
    ),
  candidateRun: (matterId: string, reviewId: string, runId: string, signal: AbortSignal) =>
    request(
      'candidate-run-response',
      `${reviewPath(matterId, reviewId)}/candidate-preparations/${encodeURIComponent(runId)}`,
      { signal, cache: 'no-store' },
    ),
  prepareCandidate: (
    matterId: string,
    reviewId: string,
    input: WorkspaceContract<'prepare-candidate-input'>,
  ) =>
    request('candidate-run-response', `${reviewPath(matterId, reviewId)}/candidate-preparations`, {
      method: 'POST',
      body: JSON.stringify(parseContract('prepare-candidate-input', input)),
    }),
  cancelCandidate: (matterId: string, reviewId: string, runId: string) =>
    request(
      'candidate-run-response',
      `${reviewPath(matterId, reviewId)}/candidate-preparations/${encodeURIComponent(runId)}/cancel`,
      { method: 'POST', body: '{}' },
    ),
  inspectCandidate: (matterId: string, reviewId: string, runId: string, signal: AbortSignal) =>
    request(
      'candidate-inspection-response',
      `${reviewPath(matterId, reviewId)}/candidate-preparations/${encodeURIComponent(runId)}/inspection`,
      { signal, cache: 'no-store' },
    ),
  inspectProposalSourceBinding: (
    matterId: string,
    reviewId: string,
    proposalId: string,
    contentVersion: number,
    signal: AbortSignal,
  ) =>
    request(
      'proposal-source-binding-response',
      `${reviewPath(matterId, reviewId)}/edit-proposals/${encodeURIComponent(proposalId)}/versions/${contentVersion}/source-binding`,
      { signal, cache: 'no-store' },
    ),
  editProposals: (matterId: string, reviewId: string, signal: AbortSignal) =>
    request(
      'edit-proposal-workspace-response',
      `${reviewPath(matterId, reviewId)}/edit-proposals`,
      {
        signal,
        cache: 'no-store',
      },
    ),
  createEditProposal: (
    matterId: string,
    reviewId: string,
    input: WorkspaceContract<'create-edit-proposal-input'>,
  ) =>
    request('edit-proposal-mutation-response', `${reviewPath(matterId, reviewId)}/edit-proposals`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-edit-proposal-input', input)),
    }),
  reviseEditProposal: (
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: WorkspaceContract<'revise-edit-proposal-input'>,
  ) =>
    request(
      'edit-proposal-mutation-response',
      `${reviewPath(matterId, reviewId)}/edit-proposals/${encodeURIComponent(proposalId)}/versions`,
      { method: 'POST', body: JSON.stringify(parseContract('revise-edit-proposal-input', input)) },
    ),
  decideEditProposal: (
    matterId: string,
    reviewId: string,
    proposalId: string,
    input: WorkspaceContract<'record-edit-proposal-decision-input'>,
  ) =>
    request(
      'edit-proposal-mutation-response',
      `${reviewPath(matterId, reviewId)}/edit-proposals/${encodeURIComponent(proposalId)}/decisions`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('record-edit-proposal-decision-input', input)),
      },
    ),
  matterHome: (matterId: string, signal: AbortSignal) =>
    request('matter-home', `/matters/${encodeURIComponent(matterId)}/home`, {
      signal,
      cache: 'no-store',
    }),
  fidelityExport: (matterId: string, documentId: string, signal: AbortSignal) =>
    request('fidelity-export', `${docPath(matterId, documentId)}/fidelity-export`, {
      signal,
      cache: 'no-store',
    }),
  fidelityWorkspace: (matterId: string, documentId: string, signal?: AbortSignal) =>
    request(
      'fidelity-workspace',
      `${docPath(matterId, documentId)}/fidelity`,
      signal ? { signal } : {},
    ),
  saveFidelityReview: (
    matterId: string,
    documentId: string,
    input: WorkspaceContract<'create-fidelity-review-input'>,
    signal?: AbortSignal,
  ) =>
    request('fidelity-review-response', `${docPath(matterId, documentId)}/fidelity-reviews`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-fidelity-review-input', input)),
      ...(signal ? { signal } : {}),
    }),
  original: async (
    matterId: string,
    documentId: string,
    expectedLength: number,
    signal: AbortSignal,
  ): Promise<Uint8Array> => {
    const response = await fetch(`/api${docPath(matterId, documentId)}/original`, {
      credentials: 'same-origin',
      signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      if (response.status === 401) window.dispatchEvent(new Event('legal-session-expired'));
      throw new ApiError(
        response.status,
        'The original DOCX is unavailable. Refresh to check your source access.',
      );
    }
    if (!response.body || expectedLength < 1 || expectedLength > 5_242_880)
      throw new Error('The original DOCX exceeds the preview limit.');
    const reader = response.body.getReader();
    const bytes = new Uint8Array(expectedLength);
    let offset = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.byteLength > bytes.byteLength)
          throw new Error('The original DOCX does not match its retained byte length.');
        bytes.set(value, offset);
        offset += value.byteLength;
      }
      if (offset !== expectedLength)
        throw new Error('The original DOCX is incomplete. Refresh and try again.');
      return bytes;
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  },
  assessmentWorkspace: (matterId: string, reviewId: string, signal?: AbortSignal) =>
    request(
      'assessment-workspace-response',
      `${assessedReviewPath(matterId, reviewId)}/assessment-workspace`,
      signal ? { signal } : {},
    ),
  assessmentRunRequest: (matterId: string, reviewId: string, runId: string, signal?: AbortSignal) =>
    request(
      'assessment-run-request-response',
      `${assessedReviewPath(matterId, reviewId)}/runs/${encodeURIComponent(runId)}/request-summary`,
      signal ? { signal } : {},
    ),
  assessmentRuns: (matterId: string, reviewId: string, signal?: AbortSignal) =>
    request(
      'assessment-run-list',
      `${assessedReviewPath(matterId, reviewId)}/runs`,
      signal ? { signal } : {},
    ),
  assessmentRun: (matterId: string, reviewId: string, runId: string, signal?: AbortSignal) =>
    request(
      'assessment-run-response',
      `${assessedReviewPath(matterId, reviewId)}/runs/${encodeURIComponent(runId)}`,
      signal ? { signal } : {},
    ),
  startAssessment: (
    matterId: string,
    reviewId: string,
    input: WorkspaceContract<'create-assessment-run-input'>,
    configurationSha256: string,
  ) =>
    request('assessment-run-response', `${assessedReviewPath(matterId, reviewId)}/runs`, {
      method: 'POST',
      headers: { 'If-Match': `"${configurationSha256}"` },
      body: JSON.stringify(parseContract('create-assessment-run-input', input)),
    }),
  cancelAssessment: (matterId: string, reviewId: string, runId: string) =>
    request(
      'assessment-run-response',
      `${assessedReviewPath(matterId, reviewId)}/runs/${encodeURIComponent(runId)}/cancel`,
      {
        method: 'POST',
        body: '{}',
      },
    ),
  assessmentResult: (matterId: string, reviewId: string, resultId: string, signal?: AbortSignal) =>
    request(
      'assessment-result-response',
      `${assessedReviewPath(matterId, reviewId)}/assessments/${encodeURIComponent(resultId)}`,
      signal ? { signal } : {},
    ),
  promoteAssessment: (
    matterId: string,
    reviewId: string,
    resultId: string,
    input: WorkspaceContract<'promote-assessment-input'>,
  ) =>
    request(
      'assessment-promotion-response',
      `${assessedReviewPath(matterId, reviewId)}/assessments/${encodeURIComponent(resultId)}/promotions`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('promote-assessment-input', input)),
      },
    ),
  reviews: (matterId: string, signal?: AbortSignal) =>
    request('review-list', reviewPath(matterId), signal ? { signal } : {}),
  review: (matterId: string, reviewId: string, signal?: AbortSignal) =>
    request('review-response', reviewPath(matterId, reviewId), signal ? { signal } : {}),
  createReview: (matterId: string, input: WorkspaceContract<'create-review-input'>) =>
    request('review-response', reviewPath(matterId), {
      method: 'POST',
      body: JSON.stringify(parseContract('create-review-input', input)),
    }),
  createFinding: (
    matterId: string,
    reviewId: string,
    input: WorkspaceContract<'create-review-finding-input'>,
  ) =>
    request('review-response', `${reviewPath(matterId, reviewId)}/findings`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-review-finding-input', input)),
    }),
  decideFinding: (
    matterId: string,
    reviewId: string,
    findingId: string,
    input: WorkspaceContract<'record-review-decision-input'>,
  ) =>
    request(
      'review-response',
      `${reviewPath(matterId, reviewId)}/findings/${encodeURIComponent(findingId)}/decisions`,
      {
        method: 'POST',
        body: JSON.stringify(parseContract('record-review-decision-input', input)),
      },
    ),
  authenticate: (
    action: 'setup' | 'login' | 'join' | 'reset',
    fields: Record<string, FormDataEntryValue>,
  ) => request('auth-login', '/auth/' + action, { method: 'POST', body: JSON.stringify(fields) }),
  team: (signal?: AbortSignal) => request('firm-team', '/team', signal ? { signal } : {}),
  invite: (email: string, revoke = false) =>
    request('firm-invitation', revoke ? '/team/revoke' : '/team/invite', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  authConfig: (signal?: AbortSignal) =>
    request('auth-config', '/auth/config', signal ? { signal } : {}),
  login: () => request('auth-login', '/auth/login', { method: 'POST', body: '{}' }),
  logout: () => request('auth-logout', '/auth/logout', { method: 'POST', body: '{}' }),
  ingestions: (matterId: string, signal?: AbortSignal) =>
    request(
      'ingestion-list',
      `/matters/${encodeURIComponent(matterId)}/ingestions`,
      signal ? { signal } : {},
    ),
  cancelIngestion: (matterId: string, jobId: string) =>
    request(
      'ingestion-response',
      `/matters/${encodeURIComponent(matterId)}/ingestions/${encodeURIComponent(jobId)}/cancel`,
      { method: 'POST', body: '{}' },
    ),
  session: (signal?: AbortSignal) => request('session', '/session', signal ? { signal } : {}),
  matters: (signal?: AbortSignal) => request('matter-list', '/matters', signal ? { signal } : {}),
  createMatter: (input: CreateMatterInput) =>
    request('matter-response', '/matters', {
      method: 'POST',
      body: JSON.stringify(parseContract('create-matter-input', input)),
    }),
  documents: (matterId: string, signal?: AbortSignal) =>
    request(
      'document-list',
      `/matters/${encodeURIComponent(matterId)}/documents`,
      signal ? { signal } : {},
    ),
  reviewSourceOptions: (matterId: string, signal: AbortSignal) =>
    request('document-list', `/matters/${encodeURIComponent(matterId)}/review-source-options`, {
      signal,
    }),
  document: (matterId: string, documentId: string, signal?: AbortSignal) =>
    request('document-response', docPath(matterId, documentId), signal ? { signal } : {}),
  upload: (matterId: string, input: UploadDocumentInput) =>
    request('ingestion-response', `/matters/${encodeURIComponent(matterId)}/documents`, {
      method: 'POST',
      body: JSON.stringify(parseContract('upload-document-input', input)),
    }),
  evidence: (matterId: string, documentId: string, signal?: AbortSignal) =>
    request('evidence-list', `${docPath(matterId, documentId)}/evidence`, signal ? { signal } : {}),
  createEvidence: (
    matterId: string,
    documentId: string,
    input: WorkspaceContract<'create-evidence-input'>,
  ) =>
    request('evidence-response', `${docPath(matterId, documentId)}/evidence`, {
      method: 'POST',
      body: JSON.stringify(parseContract('create-evidence-input', input)),
    }),
  resolveEvidence: (matterId: string, documentId: string, spanId: string) =>
    request(
      'evidence-response',
      `${docPath(matterId, documentId)}/evidence/${encodeURIComponent(spanId)}`,
    ),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ContractValidationError)
    return 'The workspace returned an unexpected response. Reload and try again.';
  return error instanceof Error && error.name !== 'TypeError'
    ? error.message
    : 'The workspace is unavailable. Check the connection and try again.';
}

export async function uploadInput(file: File): Promise<UploadDocumentInput> {
  if (file.size === 0 || file.size > 5 * 1024 * 1024)
    throw new Error('Choose a nonempty source up to 5 MiB.');
  const docx = /\.docx$/iu.test(file.name);
  if (!docx && file.type !== 'text/plain' && !/\.txt$/iu.test(file.name))
    throw new Error('Choose a DOCX or plain text (.txt) source.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768)
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return {
    filename: file.name,
    mediaType: docx
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'text/plain',
    contentBase64: btoa(binary),
  };
}
