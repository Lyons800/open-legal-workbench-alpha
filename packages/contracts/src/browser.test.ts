import { documentV2Fixtures } from './documents-v2.fixtures.js';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { test } from 'node:test';
import * as browser from './browser.js';
import {
  parseContract,
  ContractValidationError,
  workspaceWireSchemas,
  FIDELITY_DIMENSIONS,
  type WorkspaceContractName,
} from './index.js';

const id = '22a8dd45-9dc2-45ac-9c6d-100a506ce57b';
const digest = 'a'.repeat(64);
const createdAt = '2026-10-26T10:00:00Z';
const principal = { id, firmId: id, displayName: 'Synthetic solicitor' };
const matter = {
  id,
  reference: 'SYN',
  title: 'Synthetic matter',
  jurisdiction: 'ireland',
  createdAt,
};
const documentVersion = {
  schemaVersion: 1,
  id,
  matterId: id,
  contentSha256: digest,
  mediaType: 'text/plain',
  byteLength: 12,
  createdAt,
};
const extractionVersion = {
  schemaVersion: 1,
  id,
  documentVersionId: id,
  documentContentSha256: digest,
  normalizedText: '\ufeffÉire “café 👩🏽‍⚖️”\r\n e\u0301',
  textSha256: digest,
  textEncoding: 'utf-8',
  extractorId: 'synthetic',
  extractorVersion: '1',
  configurationSha256: digest,
  createdAt,
};
const span = {
  schemaVersion: 1,
  id,
  documentVersionId: id,
  documentContentSha256: digest,
  extractionVersionId: id,
  extractionTextSha256: digest,
  offsetUnit: 'utf8-byte',
  startByte: 0,
  endByte: 3,
  quote: 'Éire 👩🏽‍⚖️',
  quoteSha256: digest,
  createdAt,
};
const summary = {
  id,
  matterId: id,
  filename: 'synthetic.txt',
  mediaType: 'text/plain',
  byteLength: 12,
  createdAt,
  status: 'ready',
  warnings: ['Synthetic extraction'],
};
const detail = { ...summary, documentVersion, extractionVersion };
const job = {
  id,
  matterId: id,
  filename: 'source.txt',
  mediaType: 'text/plain',
  byteLength: 1,
  status: 'queued',
  attempt: 0,
  maxAttempts: 3,
  createdAt,
  updatedAt: createdAt,
};
const reviewCase = {
  schemaVersion: 1,
  id,
  matterId: id,
  title: 'Synthetic review',
  inputDocuments: [
    {
      documentVersionId: id,
      documentContentSha256: digest,
      extractionVersionId: id,
      extractionTextSha256: digest,
    },
  ],
  inputSetSha256: digest,
  createdBy: id,
  createdAt,
  revision: 1,
};
const finding = {
  schemaVersion: 1,
  id,
  reviewId: id,
  contentVersion: 1,
  inputSetSha256: digest,
  title: 'Notice period',
  details: 'Human-authored synthetic finding.',
  spanIds: [id],
  createdBy: id,
  createdAt,
};
const decision = {
  schemaVersion: 1,
  id,
  reviewId: id,
  findingId: id,
  findingContentVersion: 1,
  inputSetSha256: digest,
  disposition: 'retained',
  createdBy: id,
  createdAt,
  reviewRevision: 1,
};
const reviewDetail = { review: reviewCase, findings: [finding], decisions: [decision] };
const modelReviewCriterion = { id: 'notice', text: 'Check notice provisions.' };
const modelReviewRun = {
  id,
  matterId: id,
  reviewId: id,
  status: 'queued',
  phase: 'response-recorded',
  attempt: 1,
  createdAt,
  updatedAt: createdAt,
};
const assessmentProcessor = {
  profileId: 'review',
  configurationSha256: digest,
  adapterVersion: 'owned-v1',
  requestedModel: 'requested',
  returnedModel: 'returned',
};
const assessmentRow = {
  criterionId: 'notice',
  criterionText: 'Check notice.',
  outcome: 'evidenced-issue',
  explanation: 'Owned synthetic explanation.',
  limitations: [],
  spanIds: [id],
  suggestion: { title: 'Check notice', details: 'Human review required.' },
};
const assessmentWarnings = {
  documentVersionId: id,
  extractionVersionId: id,
  warnings: ['Synthetic warning.'],
};
const assessmentResult = {
  schemaVersion: 1,
  id,
  runId: id,
  reviewId: id,
  matterId: id,
  manifestSha256: digest,
  contextSha256: digest,
  invocationId: id,
  responseSha256: digest,
  providerResponseId: 'response-owned',
  providerRequestId: null,
  usage: null,
  processor: assessmentProcessor,
  assessments: [assessmentRow],
  warnings: [assessmentWarnings],
  createdAt,
  contentSha256: digest,
};
const assessmentRun = { ...modelReviewRun, status: 'completed', phase: 'published', resultId: id };
const assessmentPromotion = {
  id,
  resultId: id,
  criterionId: 'notice',
  findingId: id,
  createdBy: id,
  createdAt,
};
const assessmentProfileOption = {
  id: 'review',
  configurationSha256: digest,
  model: 'requested',
  processingMode: 'customer-controlled-cloud',
  declaredProcessingLocation: 'Operator-declared synthetic region',
  dataPolicyReference: 'Synthetic declared policy',
  storeResponses: false,
  available: true,
  processingAllowed: true,
  processingReason: 'allowed',
};
const assessmentPublishedSummary = {
  id,
  runId: id,
  createdAt,
  profileId: 'review',
  requestedModel: 'requested',
  returnedModel: 'returned',
  criterionCount: 1,
};
const assessmentWorkspace = {
  reviewId: id,
  inputSetSha256: digest,
  executionEnabled: true,
  supportedInputSet: true,
  profiles: [assessmentProfileOption],
  results: [assessmentPublishedSummary],
  resultsTruncated: false,
  promotions: [assessmentPromotion],
};
const assessmentRequestSummary = {
  runId: id,
  idempotencyKey: id,
  reviewId: id,
  matterId: id,
  reviewRevision: 0,
  inputSetSha256: digest,
  jurisdictionProfile: 'ireland',
  profileId: 'review',
  configurationSha256: digest,
  requestedModel: 'requested',
  inputs: [{ documentVersionId: id, extractionVersionId: id, role: 'contract' }],
  criteria: [modelReviewCriterion],
};
const fidelityBinding = {
  documentVersionId: id,
  documentContentSha256: digest,
  originalByteLength: 12,
  extractionVersionId: id,
  extractionTextSha256: digest,
  extractorId: 'synthetic',
  extractorVersion: '1',
  configurationSha256: digest,
  warningsSha256: digest,
};
const fidelityScope = {
  revisionState: 'unknown',
  revisionNotes: '',
  contentScope: 'Synthetic scoped comparison',
};
const fidelityObservation = {
  completion: 'not-started',
  coverage: 'unknown',
  application: { name: '', version: '' },
  revisionView: 'unknown',
  revisionNotes: '',
  originalOpened: false,
  extractedTextRead: false,
  warningsReviewed: false,
  comparedExactOriginal: false,
  checks: FIDELITY_DIMENSIONS.map((dimension) => ({
    dimension,
    status: 'not-assessed',
    reason: '',
  })),
  findings: [],
  notes: '',
};
const fidelityInput = {
  requestId: id,
  binding: fidelityBinding,
  scope: fidelityScope,
  review: fidelityObservation,
  display: { limitationsAcknowledged: true },
};
const fidelityRecord = {
  ...fidelityInput,
  schemaVersion: 1,
  id,
  matterId: id,
  createdBy: id,
  createdAt,
  submissionSha256: digest,
  display: { limitationsAcknowledged: true, previewPolicyVersion: 'browser-docx-preview-v1' },
  status: 'not-reviewed',
  humanReview: 'scope-specific-self-attestation',
  legalAcceptance: 'not-assessed',
};
const proposal = {
  schemaVersion: 1,
  id,
  reviewId: id,
  findingId: id,
  findingContentVersion: 1,
  inputSetSha256: digest,
  target: span,
  createdBy: id,
  createdAt,
  reviewRevision: 1,
};
const proposalVersion = {
  schemaVersion: 1,
  id,
  proposalId: id,
  reviewId: id,
  inputSetSha256: digest,
  contentVersion: 1,
  replacementText: '',
  replacementSha256: digest,
  rationale: 'Synthetic deletion.',
  createdBy: id,
  createdAt,
  reviewRevision: 1,
};
const proposalDecision = {
  schemaVersion: 1,
  id,
  proposalId: id,
  reviewId: id,
  inputSetSha256: digest,
  proposalContentVersion: 1,
  disposition: 'accepted',
  createdBy: id,
  createdAt,
  reviewRevision: 2,
};
const proposalWorkspace = {
  review: reviewCase,
  proposals: [proposal],
  versions: [proposalVersion],
  decisions: [proposalDecision],
};
const proposalReceipt = { operationId: id, proposalId: id, contentVersion: 1, reviewRevision: 1 };
const bindingTarget = {
  partUri: '/word/document.xml',
  path: ['document', 'body', 'p'].map((localName) => ({
    namespaceUri: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    localName,
    sameNameIndex: 1,
  })),
  paragraphStartByte: 0,
  paragraphEndByte: 20,
  startByte: 0,
  endByte: 3,
  paragraphTextSha256: digest,
  nodeSha256: digest,
};
const bindingInspection = {
  schemaVersion: 1,
  reviewId: id,
  reviewRevision: 1,
  proposalId: id,
  proposalVersionId: id,
  proposalContentVersion: 1,
  inputSetSha256: digest,
  sourceSpan: span,
  replacementSha256: digest,
  profileId: 'stdlib-main-single-run-v1',
  profileSha256: 'c49e995a15f7ff4ac74a91c6cbfa9dfc4a86bfc58bbe0a3ab0bb2980b1e6a1ea',
  status: 'resolved',
  target: bindingTarget,
};
const candidateInput = {
  operationId: id,
  proposalId: id,
  proposalContentVersion: 1,
  expectedReviewRevision: 1,
  inputSetSha256: digest,
  documentVersionId: id,
  documentContentSha256: digest,
  extractionVersionId: id,
  extractionTextSha256: digest,
  replacementSha256: digest,
};
const candidateStatus = {
  id,
  matterId: id,
  reviewId: id,
  proposalId: id,
  proposalContentVersion: 1,
  status: 'completed',
  phase: 'committed',
  attempt: 1,
  createdAt,
  updatedAt: createdAt,
  candidateId: id,
};
const candidateInspection = {
  candidateId: id,
  runId: id,
  approval: 'unapproved',
  manifestSha256: digest,
  originalSha256: digest,
  rawSha256: digest,
  rawByteLength: 100,
  finalSha256: digest,
  finalByteLength: 100,
  receiptSha256: digest,
  createdAt,
};
const comparisonBinding = {
  matterId: id,
  reviewId: id,
  runId: id,
  candidateId: id,
  manifestSha256: digest,
  receiptSha256: digest,
  finalSha256: digest,
  finalByteLength: 100,
  proposalId: id,
  proposalVersionId: id,
  proposalContentVersion: 1,
  inputSetSha256: digest,
  documentVersionId: id,
  documentContentSha256: digest,
  extractionVersionId: id,
  extractionTextSha256: digest,
  selectedTextSha256: digest,
  replacementSha256: digest,
  startByte: 0,
  endByte: 3,
  comparisonSha256: digest,
};
const candidateComparison = {
  schemaVersion: 1,
  binding: comparisonBinding,
  scope: 'normalized-text-only',
  approval: 'unapproved',
  originalText: 'Éire',
  originalPassage: 'É',
  replacementText: 'e\u0301',
  observedText: 'e\u0301ire',
  expectedTextSha256: digest,
  observedTextSha256: digest,
  textMatches: true,
  originalWarnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
  observedWarnings: ['TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'],
  extractor: {
    id: 'open-legal-workbench-stdlib-text',
    version: '1.0.0',
    configurationSha256: digest,
    sourceSha256: digest,
  },
};
const candidateObservationInput = {
  operationId: id,
  binding: comparisonBinding,
  disposition: 'matches-proposal',
  notes: '',
};
const candidateObservation = {
  ...candidateObservationInput,
  schemaVersion: 1,
  id,
  createdBy: id,
  createdByName: 'Synthetic solicitor',
  createdAt,
  submissionSha256: digest,
  scope: 'normalized-text-only',
  approval: 'unapproved',
};
const candidateComparisonWorkspace = {
  comparison: candidateComparison,
  observations: [candidateObservation],
};
const workTask = {
  schemaVersion: 1,
  id,
  matterId: id,
  ownerId: id,
  createdBy: id,
  subject: { kind: 'review', reviewId: id, inputSetSha256: digest },
  title: 'Inspect synthetic review',
  instructions: '',
  status: 'todo',
  dueOn: '2028-02-29',
  revision: 1,
  createdAt,
  updatedAt: createdAt,
};
const tableCriterion = { id, question: 'Is notice required?', answerType: 'boolean' };
const criteriaSet = {
  schemaVersion: 1,
  id,
  matterId: id,
  title: 'Synthetic questions',
  sourceDocuments: [reviewCase.inputDocuments[0]],
  latestVersion: 1,
  createdBy: id,
  createdAt,
};
const criteriaVersion = {
  schemaVersion: 1,
  setId: id,
  matterId: id,
  version: 1,
  title: criteriaSet.title,
  instructions: '',
  provenance: 'Owned synthetic questions',
  criteria: [tableCriterion],
  sourceDocuments: criteriaSet.sourceDocuments,
  sha256: digest,
  createdBy: id,
  createdAt,
};
const criteriaDetail = { set: criteriaSet, versions: [criteriaVersion] };
const reviewTable = {
  schemaVersion: 1,
  id,
  matterId: id,
  title: 'Synthetic table',
  inputDocuments: [reviewCase.inputDocuments[0]],
  criteriaSetId: id,
  criteriaVersion: 1,
  criteriaSha256: digest,
  inputSetSha256: digest,
  revision: 0,
  createdBy: id,
  createdAt,
};
const tableCell = {
  rowDocumentVersionId: id,
  criterionId: id,
  revision: 0,
  answerVersion: 0,
  answer: { state: 'unanswered' },
  decision: null,
  locked: false,
  updatedBy: null,
  updatedAt: null,
};
const tableDetail = { table: reviewTable, criteriaVersion, cells: [tableCell] };
const tableEvent = {
  schemaVersion: 1,
  id,
  tableId: id,
  kind: 'clear',
  cell: { ...tableCell, revision: 1, answerVersion: 1, updatedBy: id, updatedAt: createdAt },
  createdBy: id,
  createdAt,
};
const firmVersion = {
  schemaVersion: 1,
  itemId: id,
  firmId: id,
  version: 1,
  title: 'Owned firm questions',
  instructions: 'Owned instructions',
  provenance: 'Authored synthetic criteria',
  permissionStatement: 'Original synthetic material; permission attested only',
  authorship: 'independently-authored-source-free',
  sourceDocuments: [],
  criteria: [tableCriterion],
  sha256: digest,
  createdBy: id,
  createdAt,
};
const firmPublication = {
  version: 1,
  sha256: digest,
  status: 'published',
  revision: 1,
  note: '',
  createdBy: id,
  createdAt,
};
const firmDetail = {
  item: { schemaVersion: 1, id, firmId: id, revision: 1, createdBy: id, createdAt },
  versions: [firmVersion],
  publications: [firmPublication],
  history: [firmPublication],
  canPublish: true,
};
const firmAuthored = {
  title: firmVersion.title,
  instructions: firmVersion.instructions,
  provenance: firmVersion.provenance,
  permissionStatement: firmVersion.permissionStatement,
  criteria: firmVersion.criteria,
  authorshipAttested: true,
};
const firmOrigin = {
  schemaVersion: 1,
  firmId: id,
  matterId: id,
  criteriaSetId: id,
  criteriaVersion: 1,
  criteriaSha256: digest,
  itemId: id,
  itemVersion: 1,
  itemSha256: digest,
  adoptedBy: id,
  adoptedAt: createdAt,
};
const tableAssistanceRun = {
  id,
  matterId: id,
  tableId: id,
  rowDocumentVersionId: id,
  criterionId: id,
  status: 'completed',
  phase: 'validated',
  attempt: 1,
  createdAt,
  updatedAt: createdAt,
};
const tableAssistanceResult = {
  schemaVersion: 1,
  id,
  runId: id,
  matterId: id,
  tableId: id,
  rowDocumentVersionId: id,
  criterionId: id,
  expectedCellRevision: 0,
  manifestSha256: digest,
  contextSha256: digest,
  invocationId: id,
  responseSha256: digest,
  providerResponseId: 'owned',
  providerRequestId: null,
  usage: null,
  processor: {
    profileId: 'owned',
    configurationSha256: digest,
    adapterVersion: 'owned-v1',
    requestedModel: 'owned',
    returnedModel: 'owned',
  },
  explanation: 'Owned synthetic observation.',
  limitations: [],
  warnings: ['Owned extraction caveat.'],
  createdAt,
  contentSha256: digest,
  outcome: 'suggested',
  value: { type: 'boolean', boolean: false },
  spans: [span],
};
const tableAssistanceSave = {
  schemaVersion: 1,
  id,
  runId: id,
  resultId: id,
  resultContentSha256: digest,
  matterId: id,
  tableId: id,
  rowDocumentVersionId: id,
  criterionId: id,
  sourceCellRevision: 0,
  appliedCellRevision: 1,
  answerVersion: 1,
  operationId: id,
  savedBy: id,
  savedAt: createdAt,
  value: { type: 'boolean', boolean: false },
  rationale: 'Owned human correction after inspecting exact evidence.',
  spans: [span],
};
const batchSummary = {
  schemaVersion: 1,
  id,
  matterId: id,
  tableId: id,
  requestedBy: id,
  profileId: 'owned',
  configurationSha256: digest,
  manifestSha256: digest,
  createdAt,
  cancelledAt: null,
  selectedCount: 1,
  status: 'finished',
  counts: { queued: 0, running: 0, completed: 1, failed: 0, cancelled: 0, unknown: 0 },
};
const batchDetail = {
  ...batchSummary,
  cells: [
    { rowDocumentVersionId: id, criterionId: id, expectedCellRevision: 0, run: tableAssistanceRun },
  ],
};
const assistantSources = [
  {
    documentVersionId: id,
    documentContentSha256: digest,
    extractionVersionId: id,
    extractionTextSha256: digest,
  },
];
const assistantRun = {
  profileId: 'owned',
  configurationSha256: digest,
  id,
  matterId: id,
  requestedBy: id,
  question: 'What does the source state?',
  sources: assistantSources,
  manifestSha256: digest,
  status: 'completed',
  phase: 'validated',
  attempt: 1,
  createdAt,
  updatedAt: createdAt,
};
const assistantResult = {
  schemaVersion: 1,
  id,
  runId: id,
  matterId: id,
  question: assistantRun.question,
  sources: assistantSources,
  manifestSha256: digest,
  contextSha256: digest,
  invocationId: id,
  responseSha256: digest,
  providerResponseId: 'owned',
  providerRequestId: null,
  usage: null,
  processor: tableAssistanceResult.processor,
  explanation: 'Owned explanation.',
  limitations: [],
  warnings: [],
  createdAt,
  contentSha256: digest,
  outcome: 'answered',
  answer: 'Owned cited answer.',
  spans: [span],
};
const noteVersion = {
  schemaVersion: 1,
  noteId: id,
  matterId: id,
  version: 1,
  title: 'Owned note',
  body: 'Owned text',
  sources: [],
  origin: null,
  createdBy: id,
  createdAt,
  contentSha256: digest,
};
const noteDetail = { id, matterId: id, latestVersion: 1, versions: [noteVersion] };
const evidenceNoteVersion = {
  ...noteVersion,
  schemaVersion: 2,
  sources: assistantSources,
  evidence: [span],
};
const evidenceNoteDetail = { ...noteDetail, versions: [evidenceNoteVersion] };
const conversationNoteOrigin = {
  kind: 'conversation-answer',
  conversationId: id,
  savedRevision: 1,
  savedHeadTurnId: id,
  turnId: id,
  turnNumber: 1,
  runId: id,
  resultId: id,
  resultContentSha256: digest,
  planSha256: digest,
  manifestSha256: digest,
  contextSha256: digest,
  question: assistantResult.question,
  answer: assistantResult.answer,
  explanation: assistantResult.explanation,
  limitations: assistantResult.limitations,
  warnings: assistantResult.warnings,
  processor: assistantResult.processor,
  contextSources: assistantSources,
  spans: [span],
};
const conversationNoteVersion = {
  ...noteVersion,
  schemaVersion: 3,
  sources: assistantSources,
  origin: conversationNoteOrigin,
};
const conversationNoteDetail = { ...noteDetail, versions: [conversationNoteVersion] };
const conversationNoteSummary = {
  noteId: id,
  matterId: id,
  version: 1,
  schemaVersion: 3,
  title: noteVersion.title,
  sourceCount: 1,
  createdBy: id,
  createdAt,
  contentSha256: digest,
};
const retrievalPlan = {
  schemaVersion: 1,
  id,
  matterId: id,
  requestedBy: id,
  question: 'What notice?',
  profile: 'pg-ranked-terms-v1',
  terms: ['notice'],
  scope: assistantSources,
  cappedSentinel: null,
  coverage: { total: 1, ready: 1, pending: 0, failed: 0, capped: false },
  candidates: [],
  passages: [],
  outcome: 'no-matches',
  budgets: { candidates: 20, passages: 4, passageBytes: 8192, scopeSources: 500 },
  selectedBytes: 0,
  selectionPolicy: 'ranked-whole-passage-prefix-v1',
  createdAt,
  planSha256: digest,
};
const assistantSource = {
  matterId: id,
  ownerId: id,
  sources: assistantSources,
  document: documentVersion,
  extraction: extractionVersion,
  warnings: [],
};
const conversation = {
  schemaVersion: 1,
  id,
  matterId: id,
  title: 'Owned private conversation',
  createdBy: id,
  createdAt,
  updatedAt: createdAt,
  revision: 0,
  headTurnId: null,
  dependencies: [],
  continuation: { allowed: true, reason: 'ready' },
};
const { dependencies: conversationDependencies, ...conversationSummaryBase } = conversation;
void conversationDependencies;
const conversationSummary = { ...conversationSummaryBase, sourceCount: 0, firstQuestion: null };
const conversationTurn = {
  id,
  conversationId: id,
  number: 1,
  runId: id,
  planId: id,
  planSha256: digest,
  createdBy: id,
  createdAt,
};
const conversationPlan = {
  schemaVersion: 1,
  id,
  matterId: id,
  conversationId: id,
  requestedBy: id,
  expectedRevision: 0,
  expectedHeadTurnId: null,
  question: retrievalPlan.question,
  retrieval: retrievalPlan,
  history: [],
  dependencies: assistantSources,
  contextSources: [],
  passages: [],
  transcriptBytes: 2,
  passageBytes: 0,
  outcome: 'no-matches',
  budgets: {
    attempts: 8,
    dependencySources: 500,
    contextSources: 32,
    passageBytes: 32768,
    transcriptBytes: 65536,
    wireBytes: 131072,
  },
  createdAt,
  planSha256: digest,
};
const conversationEnvelope = {
  conversation,
  turn: conversationTurn,
  run: assistantRun,
  plan: conversationPlan,
};
const conversationPreflight = {
  matterId: id,
  sources: assistantSources,
  executionEnabled: false,
  profiles: [],
};
const fixtures: Record<WorkspaceContractName, unknown> = {
  ...documentV2Fixtures,
  'pdf-page-map': {
    schemaVersion: 1,
    id,
    documentVersionId: id,
    documentContentSha256: digest,
    extractionVersionId: id,
    extractionTextSha256: digest,
    extractorId: 'owned-synthetic',
    extractorVersion: '1',
    configurationSha256: digest,
    representationProfile: 'pdf-exact-page-text-lf-v1',
    offsetUnit: 'utf8-byte',
    pageCount: 1,
    pages: [
      {
        page: 1,
        startByte: 0,
        endByte: 0,
        textSha256: digest,
        state: 'no-extractable-text',
        warnings: [],
      },
    ],
    createdAt,
    sha256: digest,
  },
  'matter-conversation-note-origin': conversationNoteOrigin,
  'matter-conversation-note-version': conversationNoteVersion,
  'matter-note-version-v3': conversationNoteVersion,
  'matter-note-detail-v3': conversationNoteDetail,
  'matter-note-summary-v3': conversationNoteSummary,
  'matter-note-source-response-v3': assistantSource,
  'matter-note-mutation-v3': {
    note: conversationNoteDetail,
    receipt: { operationId: id, noteId: id, appliedVersion: 1, contentSha256: digest },
    replay: false,
  },
  'matter-note-list-v3': { matterId: id, notes: [conversationNoteSummary] },
  'create-matter-conversation-note-input': {
    noteId: id,
    operationId: id,
    title: noteVersion.title,
    body: noteVersion.body,
    expectedConversationRevision: 1,
    expectedHeadTurnId: id,
    resultId: id,
    resultContentSha256: digest,
  },
  'matter-conversation': conversation,
  'matter-conversation-summary': conversationSummary,
  'matter-conversation-turn': conversationTurn,
  'matter-conversation-run-status': assistantRun,
  'matter-conversation-result': assistantResult,
  'matter-conversation-source-response': assistantSource,
  'matter-conversation-preflight-value': conversationPreflight,
  'matter-conversation-context-turn': {
    turn: conversationTurn,
    run: assistantRun,
    retrieval: retrievalPlan,
    result: assistantResult,
    contextDisposition: 'included',
  },
  'matter-conversation-plan': conversationPlan,
  'create-matter-conversation-input': {
    conversationId: id,
    operationId: id,
    title: 'Owned private conversation',
  },
  'create-matter-conversation-plan-input': {
    planId: id,
    operationId: id,
    expectedRevision: 0,
    expectedHeadTurnId: null,
    question: 'What notice?',
  },
  'create-matter-conversation-turn-input': {
    turnId: id,
    runId: id,
    operationId: id,
    expectedRevision: 0,
    expectedHeadTurnId: null,
    planId: id,
    planSha256: digest,
    profileId: 'owned',
    configurationSha256: digest,
  },
  'matter-conversation-response': { conversation, replay: false },
  'matter-conversation-list': { matterId: id, conversations: [conversationSummary] },
  'matter-conversation-detail': {
    conversation,
    turns: [
      {
        turn: conversationTurn,
        run: assistantRun,
        retrieval: retrievalPlan,
        result: assistantResult,
      },
    ],
  },
  'matter-conversation-plan-response': { conversation, plan: conversationPlan, replay: false },
  'matter-conversation-preflight': {
    conversation,
    plan: conversationPlan,
    preflight: conversationPreflight,
  },
  'matter-conversation-turn-response': { ...conversationEnvelope, replay: false },
  'matter-conversation-result-response': { ...conversationEnvelope, result: assistantResult },
  'matter-conversation-source-envelope': {
    source: assistantSource,
    conversationId: id,
    turnId: id,
    planSha256: digest,
  },
  'create-matter-retrieval-plan-input': { planId: id, operationId: id, question: 'What notice?' },
  'matter-retrieval-plan': retrievalPlan,
  'create-matter-retrieval-run-input': {
    runId: id,
    operationId: id,
    planId: id,
    planSha256: digest,
    profileId: 'owned',
    configurationSha256: digest,
  },
  'matter-retrieval-plan-response': { plan: retrievalPlan, replay: false },
  'matter-retrieval-preflight': {
    plan: retrievalPlan,
    preflight: { matterId: id, sources: assistantSources, executionEnabled: false, profiles: [] },
  },
  'matter-retrieval-run-response': { run: assistantRun, plan: retrievalPlan, replay: false },
  'matter-retrieval-run-list': {
    matterId: id,
    items: [
      { run: assistantRun, plan: { id, planSha256: digest, scopeCount: 1, passageCount: 1 } },
    ],
  },
  'matter-retrieval-result-response': {
    run: assistantRun,
    plan: retrievalPlan,
    result: assistantResult,
  },
  'matter-retrieval-source-response': { source: assistantSource, planSha256: digest },
  'matter-evidence-note-version': evidenceNoteVersion,
  'matter-note-version-v2': evidenceNoteVersion,
  'matter-note-detail-v2': evidenceNoteDetail,
  'matter-note-list-v2': { matterId: id, notes: [noteVersion, evidenceNoteVersion] },
  'matter-note-mutation-v2': {
    note: evidenceNoteDetail,
    receipt: { operationId: id, noteId: id, appliedVersion: 1, contentSha256: digest },
    replay: false,
  },
  'create-matter-evidence-note-input': {
    noteId: id,
    operationId: id,
    title: 'Owned',
    body: 'Owned',
    evidenceIds: [id],
  },
  'matter-note-evidence-preflight-input': { evidenceIds: [id] },
  'matter-note-evidence-preflight': { matterId: id, evidence: [span], sources: assistantSources },
  'source-search-input': { query: 'notice' },
  'source-search-cursor': { documentVersionId: id, startByte: 0 },
  'source-search-hit': {
    documentVersionId: id,
    documentContentSha256: digest,
    extractionVersionId: id,
    extractionTextSha256: digest,
    filename: 'Owned.txt',
    startByte: 0,
    endByte: 6,
    quote: 'Notice',
    quoteSha256: digest,
  },
  'source-search-response': {
    schemaVersion: 1,
    matterId: id,
    query: 'notice',
    profile: 'pg-simple-words-v1',
    scope: 'current-principal-authorized-ready-sources',
    observedAt: createdAt,
    coverage: { total: 1, ready: 1, pending: 0, failed: 0, capped: false },
    items: [],
    limit: 20,
    next: null,
  },
  'matter-assistant-preflight-input': { sources: assistantSources },
  'matter-assistant-preflight': {
    matterId: id,
    sources: assistantSources,
    executionEnabled: false,
    profiles: [],
  },
  'create-matter-assistant-input': {
    runId: id,
    operationId: id,
    profileId: 'owned',
    configurationSha256: digest,
    question: assistantRun.question,
    sources: assistantSources,
  },
  'cancel-matter-assistant-input': { operationId: id },
  'matter-assistant-output': {
    schemaVersion: 1,
    outcome: 'unassessed',
    reason: 'not-found',
    answer: null,
    explanation: 'No support in supplied text.',
    limitations: [],
    citations: [],
  },
  'matter-assistant-run-status': assistantRun,
  'matter-assistant-result': assistantResult,
  'matter-assistant-source-response': {
    matterId: id,
    ownerId: id,
    sources: assistantSources,
    document: documentVersion,
    extraction: extractionVersion,
    warnings: [],
  },
  'matter-assistant-run-response': { run: assistantRun, replay: false },
  'matter-assistant-run-list': { matterId: id, runs: [assistantRun] },
  'matter-assistant-result-response': { run: assistantRun, result: assistantResult },
  'matter-note-origin': {
    runId: id,
    resultId: id,
    resultContentSha256: digest,
    question: assistantRun.question,
    answer: assistantResult.answer,
    spans: [span],
  },
  'matter-note-version': noteVersion,
  'matter-note-detail': noteDetail,
  'create-matter-note-input': {
    noteId: id,
    operationId: id,
    title: 'Owned note',
    body: 'Owned text',
    sources: [],
    origin: null,
  },
  'revise-matter-note-input': {
    operationId: id,
    expectedVersion: 1,
    title: 'Owned note',
    body: 'Revised',
  },
  'matter-note-mutation': {
    note: noteDetail,
    receipt: { operationId: id, noteId: id, appliedVersion: 1, contentSha256: digest },
    replay: false,
  },
  'matter-note-list': { matterId: id, notes: [noteVersion] },
  'create-table-assistance-batch-input': {
    batchId: id,
    operationId: id,
    profileId: 'owned',
    configurationSha256: digest,
    cells: [{ rowDocumentVersionId: id, criterionId: id, expectedCellRevision: 0 }],
  },
  'cancel-table-assistance-batch-input': { operationId: id },
  'table-assistance-batch-summary': batchSummary,
  'table-assistance-batch': batchDetail,
  'table-assistance-batch-response': { batch: batchDetail, replay: false },
  'table-assistance-batch-list': { batches: [batchSummary] },
  'save-table-assistance-input': {
    operationId: id,
    resultId: id,
    resultContentSha256: digest,
    expectedCellRevision: 0,
    value: { type: 'boolean', boolean: false },
    rationale: tableAssistanceSave.rationale,
  },
  'table-assistance-save': tableAssistanceSave,
  'table-assistance-save-history': {
    tableId: id,
    rowDocumentVersionId: id,
    criterionId: id,
    saves: [tableAssistanceSave],
  },
  'table-assistance-save-mutation': {
    table: tableDetail,
    receipt: {
      kind: 'cell',
      operationId: id,
      resourceId: id,
      rowDocumentVersionId: id,
      criterionId: id,
      appliedRevision: 1,
    },
    provenance: tableAssistanceSave,
    replay: false,
  },
  'table-assistance-preflight': {
    tableId: id,
    rowDocumentVersionId: id,
    criterionId: id,
    expectedCellRevision: 0,
    executionEnabled: true,
    profiles: [
      {
        id: 'owned',
        configurationSha256: digest,
        model: 'owned',
        processingMode: 'customer-controlled-cloud',
        declaredProcessingLocation: 'Operator-declared test region',
        dataPolicyReference: 'Owned synthetic policy',
        storeResponses: false,
        available: true,
        processingAllowed: true,
        processingReason: 'allowed',
      },
    ],
  },
  'create-table-assistance-input': {
    configurationSha256: digest,
    runId: id,
    operationId: id,
    profileId: 'owned',
    expectedCellRevision: 0,
  },
  'cancel-table-assistance-input': { operationId: id },
  'table-assistance-output': {
    schemaVersion: 1,
    outcome: 'suggested',
    value: { type: 'boolean', boolean: false },
    explanation: 'Owned synthetic observation.',
    limitations: [],
    citations: [{ segmentId: 'seg-' + digest, quote: 'Owned quote.' }],
  },
  'table-assistance-run-status': tableAssistanceRun,
  'table-assistance-result': tableAssistanceResult,
  'table-assistance-run-response': { run: tableAssistanceRun, replay: false },
  'table-assistance-run-list': { runs: [tableAssistanceRun] },
  'table-assistance-result-response': { run: tableAssistanceRun, result: tableAssistanceResult },
  'create-published-review-table-input': {
    operationId: id,
    adoptionOperationId: '33a8dd45-9dc2-45ac-9c6d-100a506ce57b',
    tableId: id,
    criteriaSetId: id,
    title: reviewTable.title,
    itemId: id,
    itemVersion: 1,
    itemSha256: digest,
    inputDocuments: reviewTable.inputDocuments,
  },
  'published-review-table-mutation': {
    table: tableDetail,
    origin: firmOrigin,
    criteriaReceipt: { kind: 'criteria', operationId: id, resourceId: id, appliedRevision: 1 },
    receipt: { kind: 'table', operationId: id, resourceId: id, appliedRevision: 0 },
    replay: false,
  },
  'review-table-input-list': {
    matterId: id,
    items: [{ document: summary, input: reviewTable.inputDocuments[0] }],
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
  },
  'firm-criteria-version': firmVersion,
  'firm-criteria-publication': firmPublication,
  'firm-criteria-item': firmDetail.item,
  'firm-criteria-detail': firmDetail,
  'publish-firm-criteria-input': { ...firmAuthored, itemId: id, operationId: id },
  'publish-firm-criteria-version-input': { ...firmAuthored, operationId: id, expectedRevision: 1 },
  'withdraw-firm-criteria-input': {
    operationId: id,
    expectedRevision: 1,
    version: 1,
    sha256: digest,
    note: 'Owned withdrawal',
  },
  'adopt-firm-criteria-input': {
    setId: id,
    operationId: id,
    itemId: id,
    version: 1,
    sha256: digest,
  },
  'firm-criteria-adoption': firmOrigin,
  'firm-criteria-list': {
    items: [],
    canPublish: false,
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
  },
  'firm-criteria-response': { firmCriteria: firmDetail },
  'firm-criteria-mutation': {
    firmCriteria: firmDetail,
    receipt: { operationId: id, itemId: id, version: 1, sha256: digest, appliedRevision: 1 },
    replay: false,
  },
  'firm-criteria-adoption-mutation': {
    criteria: criteriaDetail,
    origin: firmOrigin,
    receipt: { kind: 'criteria', operationId: id, resourceId: id, appliedRevision: 1 },
    replay: false,
  },
  'firm-criteria-adoption-response': { origin: firmOrigin },
  'library-criteria-item': {
    matterId: id,
    matterTitle: 'Synthetic matter',
    criteriaSetId: id,
    title: criteriaSet.title,
    version: 1,
    sha256: digest,
    questionCount: 1,
    sourceCount: 1,
    updatedAt: createdAt,
  },
  'library-criteria-list': {
    items: [],
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
  },
  'library-criteria-response': {
    matterId: id,
    matterTitle: 'Synthetic matter',
    criteria: criteriaDetail,
  },
  'review-table-criterion': tableCriterion,
  'review-criteria-set': criteriaSet,
  'review-criteria-version': criteriaVersion,
  'review-criteria-detail': criteriaDetail,
  'create-review-criteria-input': {
    setId: id,
    operationId: id,
    title: criteriaSet.title,
    instructions: '',
    provenance: 'Owned synthetic questions',
    criteria: [tableCriterion],
    sourceDocumentIds: [],
  },
  'revise-review-criteria-input': {
    operationId: id,
    expectedVersion: 1,
    title: criteriaSet.title,
    instructions: '',
    provenance: 'Owned synthetic questions',
    criteria: [tableCriterion],
  },
  'review-criteria-list': {
    sets: [criteriaSet],
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
  },
  'review-criteria-response': { criteria: criteriaDetail },
  'review-criteria-mutation': {
    criteria: criteriaDetail,
    receipt: { kind: 'criteria', operationId: id, resourceId: id, appliedRevision: 1 },
    replay: false,
  },
  'review-table': reviewTable,
  'create-review-table-input': {
    tableId: id,
    operationId: id,
    title: reviewTable.title,
    criteriaSetId: id,
    criteriaVersion: 1,
    documentIds: [id],
  },
  'review-table-cell': tableCell,
  'change-review-table-cell-input': {
    operationId: id,
    expectedRevision: 0,
    kind: 'answer',
    answer: {
      state: 'answered',
      value: { type: 'boolean', boolean: true },
      spanIds: [id],
      rationale: '',
    },
  },
  'review-table-detail': tableDetail,
  'review-table-list': {
    tables: [reviewTable],
    scope: 'current-principal-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
  },
  'review-table-response': { table: tableDetail },
  'review-table-mutation': {
    table: tableDetail,
    receipt: { kind: 'table', operationId: id, resourceId: id, appliedRevision: 0 },
    replay: false,
  },
  'review-table-cell-event': tableEvent,
  'review-table-cell-history': {
    tableId: id,
    rowDocumentVersionId: id,
    criterionId: id,
    events: [tableEvent],
  },

  'work-task': workTask,
  'create-work-task-input': {
    taskId: id,
    operationId: id,
    title: workTask.title,
    instructions: '',
    dueOn: null,
    reviewId: id,
  },
  'update-work-task-input': {
    operationId: id,
    expectedRevision: 1,
    title: workTask.title,
    instructions: '',
    status: 'done',
    dueOn: null,
  },
  'work-task-response': { task: workTask },
  'work-task-list': {
    tasks: [workTask],
    scope: 'current-principal-owned-authorized',
    limit: 100,
    hasMore: false,
    observedAt: createdAt,
  },
  'work-task-mutation': {
    task: workTask,
    receipt: { operationId: id, taskId: id, appliedRevision: 1 },
    replay: false,
  },
  'candidate-comparison-binding': comparisonBinding,
  'candidate-comparison': candidateComparison,
  'create-candidate-observation-input': candidateObservationInput,
  'candidate-observation': candidateObservation,
  'candidate-comparison-workspace': candidateComparisonWorkspace,
  'candidate-comparison-workspace-response': { workspace: candidateComparisonWorkspace },
  'candidate-observation-response': { record: candidateObservation },
  'candidate-workspace': { reviewId: id, executionEnabled: false, runs: [candidateStatus] },
  'candidate-workspace-response': {
    workspace: { reviewId: id, executionEnabled: false, runs: [candidateStatus] },
  },
  'prepare-candidate-input': candidateInput,
  'candidate-status': candidateStatus,
  'candidate-inspection': candidateInspection,
  'candidate-run-response': { run: candidateStatus },
  'candidate-run-list': { runs: [candidateStatus] },
  'candidate-inspection-response': { candidate: candidateInspection },
  'proposal-binding-target': bindingTarget,
  'proposal-binding-projection': {
    schemaVersion: 1,
    profileId: bindingInspection.profileId,
    profileSha256: bindingInspection.profileSha256,
    inputSha256: digest,
    extraction: {
      normalizedText: 'Éire',
      warnings: [],
      extractorId: 'open-legal-workbench-stdlib-text',
      extractorVersion: '1.0.0',
    },
    selection: { status: 'resolved', target: bindingTarget, paragraphText: 'Éire' },
  },
  'proposal-source-binding-inspection': bindingInspection,
  'proposal-source-binding-response': { inspection: bindingInspection },
  'edit-proposal': proposal,
  'edit-proposal-version': proposalVersion,
  'edit-proposal-decision': proposalDecision,
  'edit-proposal-workspace': proposalWorkspace,
  'edit-proposal-receipt': proposalReceipt,
  'edit-proposal-workspace-response': { workspace: proposalWorkspace },
  'edit-proposal-mutation-response': { workspace: proposalWorkspace, receipt: proposalReceipt },
  'create-edit-proposal-input': {
    operationId: id,
    expectedRevision: 0,
    findingId: id,
    spanId: id,
    replacementText: '',
    rationale: 'Delete this.',
  },
  'revise-edit-proposal-input': {
    operationId: id,
    expectedRevision: 1,
    expectedContentVersion: 1,
    replacementText: 'New',
    rationale: 'Revise this.',
  },
  'record-edit-proposal-decision-input': {
    operationId: id,
    expectedRevision: 1,
    proposalContentVersion: 1,
    disposition: 'accepted',
  },
  'fidelity-binding': fidelityBinding,
  'fidelity-scope': fidelityScope,
  'fidelity-observation': fidelityObservation,
  'create-fidelity-review-input': fidelityInput,
  'fidelity-review': fidelityRecord,
  'fidelity-workspace': { document: detail, binding: fidelityBinding, records: [fidelityRecord] },
  'fidelity-export': {
    schemaVersion: 1,
    kind: 'web-extraction-fidelity-export',
    exportedAt: createdAt,
    exportedBy: id,
    document: detail,
    binding: fidelityBinding,
    records: [fidelityRecord],
    historySha256: digest,
    semantics: {
      history: 'complete-authorized-source-history-at-export',
      authority: 'authenticated-source-read-at-export-not-offline-authority',
      integrity: 'content-digest-not-signature',
      admission: 'not-assessed',
    },
    sha256: digest,
  },
  'fidelity-review-response': { record: fidelityRecord },
  'assessment-profile-option': assessmentProfileOption,
  'assessment-published-result-summary': assessmentPublishedSummary,
  'assessment-workspace': assessmentWorkspace,
  'assessment-workspace-response': { workspace: assessmentWorkspace },
  'assessment-run-request-summary': assessmentRequestSummary,
  'assessment-run-request-response': { request: assessmentRequestSummary },
  'criterion-assessments-output': {
    schemaVersion: 1,
    assessments: [
      {
        criterionId: 'notice',
        outcome: 'evidenced-issue',
        explanation: 'Owned synthetic explanation.',
        limitations: [],
        citations: [{ segmentId: 'seg-' + digest, quote: 'Éire 👩🏽‍⚖️' }],
        suggestion: null,
      },
    ],
  },
  'assessment-source-warnings': assessmentWarnings,
  'assessment-processor': assessmentProcessor,
  'assessment-row': assessmentRow,
  'assessment-result': assessmentResult,
  'create-assessment-run-input': {
    profileId: 'review',
    inputs: [{ documentVersionId: id, role: 'contract' }],
    criteria: [modelReviewCriterion],
    idempotencyKey: id,
    expectedReviewRevision: 0,
  },
  'assessment-run-status': assessmentRun,
  'assessment-run-response': { run: assessmentRun },
  'assessment-run-list': { runs: [assessmentRun] },
  'assessment-result-response': { result: assessmentResult },
  'promote-assessment-input': {
    criterionId: 'notice',
    title: 'Check notice',
    details: 'Human-authored finding.',
    expectedReviewRevision: 0,
    idempotencyKey: id,
  },
  'assessment-promotion': assessmentPromotion,
  'assessment-promotion-response': { review: reviewDetail, provenance: assessmentPromotion },
  'model-review-criterion': modelReviewCriterion,
  'create-model-review-run-input': {
    profileId: 'review',
    inputs: [{ documentVersionId: id, role: 'contract' }],
    criteria: [modelReviewCriterion],
    idempotencyKey: id,
    expectedReviewRevision: 0,
  },
  'model-review-run-status': modelReviewRun,
  'model-review-run-response': { run: modelReviewRun },
  'model-review-run-list': { runs: [modelReviewRun] },
  'review-input-document': reviewCase.inputDocuments[0],
  'review-case': reviewCase,
  'review-finding': finding,
  'review-decision': decision,
  'review-detail': reviewDetail,
  'create-review-input': { title: 'Review', documentIds: [id] },
  'create-review-finding-input': {
    title: 'Notice',
    details: 'Check notice period',
    spanIds: [id],
    expectedRevision: 0,
  },
  'record-review-decision-input': { expectedRevision: 1, disposition: 'retained' },
  'review-list': { reviews: [reviewCase] },
  'review-response': { review: reviewDetail },
  'firm-team': { members: [], invitations: [] },
  'firm-invitation': {
    email: 'member@example.invalid',
    code: 'x'.repeat(32),
    expiresAt: createdAt,
  },
  'auth-config': { mode: 'local-development' },
  'auth-login': { redirectTo: '/' },
  'auth-logout': { signedOut: true },
  'ingestion-job': job,
  'ingestion-response': { job },
  'ingestion-list': { jobs: [job] },
  principal,
  matter,
  'create-matter-input': { reference: 'SYN', title: 'Synthetic matter', jurisdiction: 'ireland' },
  'upload-document-input': {
    filename: 'synthetic.txt',
    mediaType: 'text/plain',
    contentBase64: 'w4lpcmU=',
  },
  'document-summary': summary,
  'document-detail': detail,
  'create-evidence-input': { startByte: 0, endByte: 3 },
  session: { mode: 'local-development', expiresAt: createdAt, principal },
  'matter-list': { matters: [matter] },
  'matter-response': { matter },
  'matter-home': {
    matter,
    observedAt: createdAt,
    scope: 'current-principal-authorized-rows',
    limit: 5,
    files: { total: 1, items: [summary] },
    reviews: { total: 1, items: [reviewCase] },
    ingestions: { total: 1, items: [job] },
  },
  'document-list': { documents: [summary] },
  'document-response': { document: detail },
  'evidence-list': { spans: [span] },
  'evidence-response': { evidence: span },
};

function parity(name: WorkspaceContractName, value: unknown, valid: boolean): void {
  for (const parse of [parseContract, browser.parseContract]) {
    if (valid) assert.equal(parse(name, value), value);
    else assert.throws(() => parse(name, value), ContractValidationError);
  }
}

test('conversation context admits more than four sources only inside its additive contracts and compact history remains closed', () => {
  const sources = Array.from({ length: 5 }, (_, index) => ({
    ...assistantSources[0]!,
    documentVersionId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    extractionVersionId: `00000000-0000-4000-8000-${String(index + 11).padStart(12, '0')}`,
  }));
  for (const [legacy, current, value] of [
    ['matter-assistant-run-status', 'matter-conversation-run-status', { ...assistantRun, sources }],
    ['matter-assistant-result', 'matter-conversation-result', { ...assistantResult, sources }],
    [
      'matter-assistant-source-response',
      'matter-conversation-source-response',
      { ...assistantSource, sources },
    ],
    [
      'matter-assistant-preflight',
      'matter-conversation-preflight-value',
      { ...conversationPreflight, sources },
    ],
  ] as const) {
    parity(legacy, value, false);
    parity(current, value, true);
  }
  parity('matter-conversation-summary', { ...conversationSummary, dependencies: [] }, false);
});

test('browser interpreter accepts every canonical request/response reference and rejects unknown fields', () => {
  assert.deepEqual(Object.keys(fixtures).sort(), Object.keys(workspaceWireSchemas).sort());
  for (const name of Object.keys(fixtures) as WorkspaceContractName[]) {
    const value = fixtures[name];
    parity(name, value, true);
    parity(name, { ...(value as object), unsupported: true }, false);
    // A note's origin deliberately admits null; its object variant remains closed above.
    parity(name, null, name === 'matter-note-origin');
    parity(name, {}, false);
  }
  parity(
    'session',
    { mode: 'local-development', principal: { ...principal, unsupported: true } },
    false,
  );
  parity(
    'document-response',
    { document: { ...detail, extractionVersion: { ...extractionVersion, unsupported: true } } },
    false,
  );
  parity('evidence-list', { spans: [{ ...span, endByte: 0.5 }] }, false);
  parity('matter-list', { matters: [{ ...matter, jurisdiction: 'unified-uk' }] }, false);
  parity(
    'upload-document-input',
    { filename: '  ', mediaType: 'text/plain', contentBase64: 'YQ==' },
    false,
  );
  parity(
    'upload-document-input',
    { filename: '\u00a0\uFEFF', mediaType: 'text/plain', contentBase64: 'YQ==' },
    false,
  );
});

test('UUID/date-time formats and uncoerced primitive constraints match the server', () => {
  for (const malformed of ['not-a-uuid', '', '22a8dd45-9dc2-45ac-9c6d-100a506ce57']) {
    parity('principal', { ...principal, id: malformed }, false);
  }
  for (const malformed of [
    '2026-10-26',
    '2026-02-30T10:00:00Z',
    '2025-02-29T10:00:00Z',
    '2026-10-26T25:00:00Z',
    '2026-10-26T10:00:00+99:99',
  ]) {
    parity('matter', { ...matter, createdAt: malformed }, false);
  }
  for (const valid of ['2024-02-29T10:00:00Z', '2026-10-26T10:00:00.123+01:00'])
    parity('matter', { ...matter, createdAt: valid }, true);
  for (const dueOn of ['2026-02-30', '2026-02-29', '1900-02-29', '2026-10-29T00:00:00Z'])
    parity('work-task-response', { task: { ...workTask, dueOn } }, false);
  for (const dueOn of [null, '2028-02-29', '2000-02-29'])
    parity('work-task-response', { task: { ...workTask, dueOn } }, true);
  parity('principal', { ...principal, id: id.toUpperCase() }, true);
  for (const invalid of [
    { startByte: '0', endByte: 3 },
    { startByte: -1, endByte: 3 },
    { startByte: 0, endByte: Infinity },
    { startByte: 0, endByte: Number.MAX_SAFE_INTEGER + 1 },
  ])
    parity('create-evidence-input', invalid, false);
  parity(
    'upload-document-input',
    { filename: '../private.txt', mediaType: 'text/plain', contentBase64: 'YQ==' },
    false,
  );
});

test('target inspection discriminants, pinned profile and nested fields match under browser CSP', () => {
  const common = Object.fromEntries(
    Object.entries(bindingInspection).filter(([key]) => key !== 'target'),
  );
  for (const reason of [
    'non_docx',
    'unsupported_extractor',
    'extraction_reproduction_mismatch',
    'protected_document',
    'unsupported_target',
    'generated_boundary',
    'unsupported_replacement',
  ])
    parity(
      'proposal-source-binding-response',
      { inspection: { ...common, status: 'unsupported', reason } },
      true,
    );
  parity(
    'proposal-source-binding-response',
    { inspection: { ...bindingInspection, profileSha256: digest } },
    false,
  );
  parity(
    'proposal-source-binding-response',
    { inspection: { ...bindingInspection, reason: 'non_docx' } },
    false,
  );
  parity(
    'proposal-source-binding-response',
    { inspection: { ...common, status: 'unsupported', reason: 'unknown' } },
    false,
  );
  parity(
    'proposal-source-binding-response',
    {
      inspection: {
        ...bindingInspection,
        target: {
          ...bindingTarget,
          path: [{ ...bindingTarget.path[0], unsupported: true }, ...bindingTarget.path.slice(1)],
        },
      },
    },
    false,
  );
  parity(
    'proposal-source-binding-response',
    {
      inspection: {
        ...bindingInspection,
        target: {
          ...bindingTarget,
          path: bindingTarget.path.slice(1),
        },
      },
    },
    false,
  );
});

test('JSON Schema string limits count Unicode code points and preserve exact body text', () => {
  for (const [length, valid] of [
    [180, true],
    [181, false],
  ] as const) {
    parity('principal', { ...principal, displayName: '😀'.repeat(length) }, valid);
    parity(
      'create-matter-input',
      { reference: 'SYN', title: '😀'.repeat(length), jurisdiction: 'ireland' },
      valid,
    );
  }
  for (const [length, valid] of [
    [255, true],
    [256, false],
  ] as const)
    parity(
      'upload-document-input',
      { filename: '😀'.repeat(length), mediaType: 'text/plain', contentBase64: 'YQ==' },
      valid,
    );
  for (const [length, valid] of [
    [512, true],
    [513, false],
  ] as const)
    parity(
      'document-list',
      { documents: [{ ...summary, warnings: ['😀'.repeat(length)] }] },
      valid,
    );
  const body = browser.parseContract('document-response', fixtures['document-response']);
  assert.equal(body.document.extractionVersion.normalizedText, extractionVersion.normalizedText);
  assert.deepEqual(browser.wireSchemas, { ...browser.wireSchemas, ...workspaceWireSchemas });
});

test('human evidence v2 shapes preserve v1 closure and reject machine origins or caller spans', () => {
  parity('matter-note-version', evidenceNoteVersion, false);
  parity('matter-note-version-v2', noteVersion, true);
  parity('matter-evidence-note-version', { ...evidenceNoteVersion, evidence: [] }, false);
  parity(
    'matter-evidence-note-version',
    { ...evidenceNoteVersion, origin: assistantResult },
    false,
  );
  parity(
    'create-matter-evidence-note-input',
    { ...(fixtures['create-matter-evidence-note-input'] as object), evidence: [span] },
    false,
  );
  parity(
    'create-matter-evidence-note-input',
    { noteId: id, operationId: id, title: 'Human', body: 'Owned', evidenceIds: [id, id] },
    false,
  );
  parity('matter-note-evidence-preflight-input', { evidenceIds: [] }, false);
});

test('browser evidence assertions reject malformed shapes and share the safe error class', () => {
  browser.assertDocumentVersion(documentVersion);
  browser.assertExtractionVersion(extractionVersion);
  browser.assertSourceSpan(span);
  assert.equal(
    browser.isDocumentVersion({ ...documentVersion, contentSha256: 'A'.repeat(64) }),
    false,
  );
  assert.equal(
    browser.isExtractionVersion({ ...extractionVersion, textEncoding: 'utf-16' }),
    false,
  );
  assert.equal(browser.isSourceSpan({ ...span, quote: '' }), false);
  const confidential = 'PRIVATE SOURCE TEXT';
  const invalid = Object.freeze({ ...principal, displayName: { confidential } });
  assert.throws(
    () => browser.parseContract('principal', invalid),
    (error: unknown) => {
      assert.ok(error instanceof ContractValidationError);
      assert.equal(JSON.stringify(error).includes(confidential), false);
      assert.ok(Object.isFrozen(error.issues));
      return true;
    },
  );
});

test('fresh browser entry imports and validates under CSP with dynamic Function disabled', async () => {
  const moduleUrl = new URL('./browser.js', import.meta.url).href;
  const script = `
    const original = globalThis.Function;
    globalThis.Function = new Proxy(original, {
      apply() { throw new Error('CSP forbids Function'); },
      construct() { throw new Error('CSP forbids Function'); }
    });
    try {
      const browser = await import(${JSON.stringify(moduleUrl)});
      const { readFileSync } = await import('node:fs');
      const fixtures = JSON.parse(readFileSync(0, 'utf8'));
      for (const [name, value] of Object.entries(fixtures)) browser.parseContract(name, value);
      try { browser.parseContract('principal', {}); throw new Error('Invalid principal accepted'); }
      catch (error) { if (!(error instanceof browser.ContractValidationError)) throw error; }
      console.log('CSP-safe');
    } finally { globalThis.Function = original; }
  `;
  // Fixture growth must not hit the operating system's per-argument limit. Keep the child fresh
  // and code generation disabled; only owned test JSON travels over its bounded stdin stream.
  const execution = promisify(execFile)(
    process.execPath,
    ['--disallow-code-generation-from-strings', '--input-type=module', '-e', script],
    { encoding: 'utf8' },
  );
  execution.child.stdin!.end(JSON.stringify(fixtures));
  const { stdout: output } = await execution;
  assert.match(output, /CSP-safe/);
});
