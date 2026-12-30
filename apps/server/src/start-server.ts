import { readConfiguredPdfIntake } from './infrastructure/documents/configured-pdf-intake.js';
import { MixedDocumentUploads } from './application/mixed-document-uploads.js';
import { DocumentUploadOperationRepository } from './infrastructure/postgres/document-upload-repository.js';
import { MixedDocumentReadRepository } from './infrastructure/postgres/mixed-document-read-repository.js';
import { MatterConversationNotes } from './application/matter-conversation-notes.js';
import { MatterConversationNotesRepository } from './infrastructure/postgres/matter-conversation-notes.js';
import { SourceSearch } from './application/source-search.js';
import { SourceSearchRepository } from './infrastructure/postgres/source-search-repository.js';
import { MatterAssistant } from './application/matter-assistant.js';
import { MatterConversations } from './application/matter-conversations.js';
import { MatterConversationRepository } from './infrastructure/postgres/matter-conversation-repository.js';
import { MatterRetrieval } from './application/matter-retrieval.js';
import { MatterRetrievalRepository } from './infrastructure/postgres/matter-retrieval-repository.js';
import { MatterAssistantRepository } from './infrastructure/postgres/matter-assistant-repository.js';
import {
  planMatterAssistantDispatch,
  decodeMatterAssistantResponse,
} from './infrastructure/models/matter-assistant.js';
import { TableAssistance } from './application/table-assistance.js';
import { TableAssistanceRepository } from './infrastructure/postgres/table-assistance-repository.js';
import {
  planTableAssistanceDispatch,
  decodeTableAssistanceResponse,
} from './infrastructure/models/table-assistance.js';
import { resolveCompositionSecrets } from './infrastructure/configuration/secrets.js';
import { inspectDatabasePreflight } from './infrastructure/postgres/preflight.js';
import { ApiReadiness } from './infrastructure/postgres/api-readiness.js';
import { parserProfile } from './infrastructure/documents/parser-sandbox.js';
import { verifyDocumentRuntime } from './infrastructure/documents/runtime-verification.js';
import { ReviewTables } from './application/review-tables.js';
import { FirmCriteria } from './application/firm-criteria.js';
import { FirmCriteriaRepository } from './infrastructure/postgres/firm-criteria-repository.js';
import { ReviewTableRepository } from './infrastructure/postgres/review-table-repository.js';
import { CandidateComparisons } from './application/candidate-comparisons.js';
import { Tasks } from './application/tasks.js';
import { TaskRepository } from './infrastructure/postgres/task-repository.js';
import { CandidateComparisonRepository } from './infrastructure/postgres/candidate-comparison-repository.js';
import { createCandidateComparisonExtractor } from './infrastructure/documents/candidate-comparison.js';
import { ExtractionFidelity } from './application/extraction-fidelity.js';
import { ExtractionFidelityRepository } from './infrastructure/postgres/extraction-fidelity-repository.js';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { DocumentCandidates } from './application/candidates.js';
import { CandidateRepository } from './infrastructure/postgres/candidate-repository.js';
import { loadCandidateProfile } from './candidate-configuration.js';
import { Workbench } from './application/workbench.js';
import { WorkbenchRepository } from './infrastructure/postgres/index.js';
import { createHttpServer } from './transport/http.js';

import { readServerConfiguration } from './configuration.js';
import type { HttpOptions } from './transport/http.js';
import { Authentication } from './infrastructure/identity/index.js';
import { IdentityRepository } from './infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from './infrastructure/postgres/ingestion-repository.js';
import { Reviews } from './application/reviews.js';
import { ProposalSourceBindings } from './application/proposal-bindings.js';
import { createProposalDocumentInspector } from './infrastructure/documents/proposal-binding.js';
import { ReviewRepository } from './infrastructure/postgres/review-repository.js';
import { ModelReviews } from './application/model-reviews.js';
import { ModelReviewRepository } from './infrastructure/postgres/model-review-repository.js';
import { Assessments } from './application/assessments.js';
import { AssessmentRepository } from './infrastructure/postgres/assessment-repository.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from './infrastructure/models/responses.js';
import {
  assertNoModelCredentials,
  assessmentExecutionEnabled,
  tableAssistanceExecutionEnabled,
  matterAssistanceExecutionEnabled,
  loadProcessingProfiles,
} from './infrastructure/configuration/processing-profiles.js';

type PreviewServices = Pick<
  HttpOptions,
  'accounts' | 'localQuestion' | 'localThreads' | 'previewPdfText'
>;
type PreviewFactory = (
  reader: MixedDocumentReadRepository,
  env: NodeJS.ProcessEnv,
  pool: Pool,
) => PreviewServices;

export function startServer(preview?: PreviewFactory) {
  void main(preview).catch(() => {
    console.error('The API refused or could not load its explicit configuration.');
    process.exitCode = 1;
  });
}

async function main(preview?: PreviewFactory): Promise<void> {
  assertNoModelCredentials(process.env);
  const environment = await resolveCompositionSecrets(process.env, 'api');
  const configuration = readServerConfiguration(environment);
  const selectedParserProfile = parserProfile(
    environment,
    configuration.mode === 'local-development',
  );
  await verifyDocumentRuntime(selectedParserProfile);
  const candidateProfile = await loadCandidateProfile(environment);
  const assessmentEnabled = assessmentExecutionEnabled(environment);
  const tableAssistanceEnabled = tableAssistanceExecutionEnabled(environment);
  const matterAssistanceEnabled = matterAssistanceExecutionEnabled(environment);
  const profiles =
    assessmentEnabled || tableAssistanceEnabled || matterAssistanceEnabled
      ? await loadProcessingProfiles(environment)
      : [];
  const assessmentProfiles = assessmentEnabled ? profiles : [];
  const tableProfiles = tableAssistanceEnabled ? profiles : [];
  const matterProfiles = matterAssistanceEnabled ? profiles : [];
  if ((assessmentEnabled && !profiles.length) || profiles.some((profile) => !profile.reviewBudget))
    throw new Error('Enabled assistance requires explicit configured processors and budgets.');
  const { databaseUrl: connectionString, port, host } = configuration;
  const pool = new Pool({
    connectionString,
    max: 8,
    connectionTimeoutMillis: 3_000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    application_name: 'open-legal-workbench-api',
  });
  pool.on('error', () => {
    console.error('The application database connection was interrupted.');
  });
  if (environment.LEGAL_RELEASE_PROFILE !== undefined) {
    const check = await inspectDatabasePreflight(pool);
    if (check.status !== 'compatible') {
      await pool.end();
      throw new Error('Release database unavailable.');
    }
  }
  const readiness = new ApiReadiness(connectionString);
  const store = new WorkbenchRepository(pool);
  const authentication = new Authentication({
    repository: new IdentityRepository(pool),
    ...(configuration.oidc
      ? { oidc: configuration.oidc }
      : { localDevelopmentPrincipalId: configuration.localDevelopmentPrincipalId! }),
  });
  const workbench = new Workbench({
    store,
    newId: randomUUID,
    now: () => new Date(),
    sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
  });
  const pdfIntake = await readConfiguredPdfIntake(process.env);
  const mixedDocumentReads = new MixedDocumentReadRepository(pool);
  const services =
    configuration.mode === 'local-development'
      ? preview?.(mixedDocumentReads, environment, pool)
      : undefined;
  if (configuration.mode === 'local-development') {
    const { rows } = await pool.query<{ installed: boolean }>(
      "SELECT to_regclass('legal_preview.firm') IS NOT NULL AS installed",
    );
    if (
      rows[0]?.installed !== Boolean(services?.accounts) ||
      Boolean(services?.accounts) !== (environment.LEGAL_PREVIEW_CONTAINER === '1')
    ) {
      await pool.end();
      throw new Error('Preview account configuration does not match the database.');
    }
  }
  const server = createHttpServer({
    ...(process.env.LEGAL_PDF_RENDERER_ORIGIN
      ? { pdfRendererOrigin: process.env.LEGAL_PDF_RENDERER_ORIGIN }
      : {}),
    ...services,
    mixedDocumentReads,
    pdfIntakeCapability: pdfIntake.capability,
    mixedDocumentUploads: new MixedDocumentUploads(
      new DocumentUploadOperationRepository(pool, () => pdfIntake.intake),
      mixedDocumentReads,
    ),
    readiness: () => readiness.check(),
    sourceSearch: new SourceSearch({ store: new SourceSearchRepository(pool) }),
    matterConversationNotes: new MatterConversationNotes({
      store: new MatterConversationNotesRepository(pool),
    }),
    matterConversations: new MatterConversations({
      store: new MatterConversationRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles: matterProfiles,
      availableDispatchers: new Set(matterProfiles.map((p) => p.id)),
    }),
    matterRetrieval: new MatterRetrieval({
      plans: new MatterRetrievalRepository(pool),
      runs: new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles: matterProfiles,
      availableDispatchers: new Set(matterProfiles.map((p) => p.id)),
    }),
    matterAssistant: new MatterAssistant({
      store: new MatterAssistantRepository(pool, {
        planDispatch: planMatterAssistantDispatch,
        decodeReceipt: decodeMatterAssistantResponse,
      }),
      profiles: matterProfiles,
      availableDispatchers: new Set(matterProfiles.map((p) => p.id)),
    }),
    tableAssistance: new TableAssistance({
      store: new TableAssistanceRepository(pool, {
        planDispatch: planTableAssistanceDispatch,
        decodeReceipt: decodeTableAssistanceResponse,
      }),
      profiles: tableProfiles,
      availableDispatchers: new Set(tableProfiles.map((profile) => profile.id)),
    }),
    reviewTables: new ReviewTables({ store: new ReviewTableRepository(pool) }),
    firmCriteria: new FirmCriteria({ store: new FirmCriteriaRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench,
    authentication,
    ingestions: new IngestionRepository(pool),
    extractionFidelity: new ExtractionFidelity({ store: new ExtractionFidelityRepository(pool) }),
    candidateComparisons: new CandidateComparisons({
      store: new CandidateComparisonRepository(pool),
      extract: createCandidateComparisonExtractor(selectedParserProfile),
      sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
    }),
    candidates: new DocumentCandidates({
      store: new CandidateRepository(pool),
      ...(candidateProfile ? { profile: candidateProfile } : {}),
    }),
    reviews: new Reviews({ store: new ReviewRepository(pool) }),
    proposalSourceBindings: new ProposalSourceBindings({
      store: new ReviewRepository(pool),
      inspect: createProposalDocumentInspector(selectedParserProfile),
      sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
    }),
    // Legacy receipt-only resources retain their original semantics. New assessed work uses v2.
    modelReviews: new ModelReviews({
      store: new ModelReviewRepository(pool),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: assessmentProfiles,
      availableDispatchers: new Set(assessmentProfiles.map((profile) => profile.id)),
    }),
    authenticationMode: configuration.mode,
    publicOrigin: configuration.publicOrigin,
    secureCookies: configuration.secureCookies,
    allowedOrigins: configuration.allowedOrigins,
    webRoot: fileURLToPath(new URL('../../web/dist/', import.meta.url)),
  });
  server.on('error', () => {
    console.error('The API could not bind its configured address.');
    void readiness.stop();
    void pool.end();
    process.exitCode = 1;
  });
  server.listen(port, host, () => {
    console.log(`Legal workbench API started (${configuration.mode}).`);
  });
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void readiness.stop();
    server.close(() => {
      void pool.end();
    });
    server.closeIdleConnections();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
