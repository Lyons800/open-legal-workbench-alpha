import type { PreviewAccounts } from '../development/accounts.js';
import type { LocalThreads } from '../application/local-threads.js';
import type { LocalQuestion } from '../application/local-question.js';
import type { WorkspaceContract } from '@open-legal-workbench/contracts';
import {
  DocumentUploadUnavailable,
  MixedDocumentUploadInputError,
  type MixedDocumentUploads,
} from '../application/mixed-document-uploads.js';
import {
  MixedSourceSearchQueryError,
  PdfPageSelectionError,
  SourceInventoryCursorError,
  type MixedDocumentReadPort,
} from '../application/mixed-document-readports.js';
import type { MatterConversationNotes } from '../application/matter-conversation-notes.js';
import type { SourceSearch } from '../application/source-search.js';
import type { MatterAssistant } from '../application/matter-assistant.js';
import { MatterAssistantError } from '../application/matter-assistantports.js';
import type { MatterConversations } from '../application/matter-conversations.js';
import { MatterConversationError } from '../application/matter-conversationports.js';
import type { MatterRetrieval } from '../application/matter-retrieval.js';
import { MatterRetrievalError } from '../application/matter-retrievalports.js';
import {
  SourceProfileUnsupported,
  SourceProfileUnavailable,
} from '../application/source-profile.js';
import {
  MatterAssistantDomainError,
  MatterConversationDomainError,
} from '../modules/matter-assistant/index.js';
import type { TableAssistance } from '../application/table-assistance.js';
import { TableAssistanceError } from '../application/table-assistanceports.js';
import {
  TableAssistanceSaveError,
  TableAssistanceBatchDomainError,
} from '../modules/table-assistance/index.js';
import type { ReviewTables } from '../application/review-tables.js';
import type { FirmCriteria } from '../application/firm-criteria.js';
import { FirmCriteriaConflict } from '../application/firm-criteriaports.js';
import { FirmCriteriaError } from '../modules/review-tables/index.js';
import { ReviewTableConflict } from '../application/review-tableports.js';
import { ReviewTableError } from '../modules/review-tables/index.js';
import type { CandidateComparisons } from '../application/candidate-comparisons.js';
import type { Tasks } from '../application/tasks.js';
import { TaskConflict } from '../application/taskports.js';
import { WorkTaskError } from '../modules/tasks/index.js';
import { CandidateComparisonError } from '../modules/candidate-comparisons/index.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, relative, extname } from 'node:path';
import {
  assertContract,
  ContractValidationError,
  type WorkspaceContractName,
} from '@open-legal-workbench/contracts';
import { ApplicationError, type Workbench } from '../application/workbench.js';
import { type Reviews, ReviewCapacityError } from '../application/reviews.js';
import type { DocumentCandidates } from '../application/candidates.js';
import { CandidateConflict } from '../application/candidateports.js';
import type { ProposalSourceBindings } from '../application/proposal-bindings.js';
import type { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { FidelityError } from '../modules/extraction-fidelity/index.js';
import type { ModelReviews } from '../application/model-reviews.js';
import { ModelReviewExecutionError } from '../application/model-reviewports.js';
import type { Assessments } from '../application/assessments.js';
import { EditProposalError, ReviewError } from '../modules/reviews/index.js';
import { EvidenceError } from '../modules/evidence/index.js';
import { RepositoryAccessDenied, RepositoryConflict } from '../infrastructure/postgres/index.js';

import { type Authentication, AuthenticationError } from '../infrastructure/identity/index.js';
import type { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { allowsLocalPreviewOrigin } from './request-origin.js';

const MAX_JSON_BYTES = 7_100_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

async function readBody(request: IncomingMessage, maximumBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    length += bytes.length;
    if (length > maximumBytes)
      throw new ApplicationError('BODY_LIMIT', 413, 'The upload is too large.');
    chunks.push(bytes);
  }
  return Buffer.concat(chunks);
}

async function jsonBody(request: IncomingMessage, maximumBytes = MAX_JSON_BYTES): Promise<unknown> {
  if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
    throw new ApplicationError('CONTENT_TYPE', 415, 'Send an application/json request.');
  }
  const bytes = await readBody(request, maximumBytes);
  try {
    return JSON.parse(bytes.toString('utf8')) as unknown;
  } catch {
    throw new ApplicationError('INVALID_JSON', 400, 'The request is not valid JSON.');
  }
}

function sendJson(
  response: ServerResponse,
  status: number,
  value: unknown,
  contract?: WorkspaceContractName,
) {
  if (contract) {
    try {
      assertContract(contract, value);
    } catch (error) {
      throw new Error('Invalid application response contract', { cause: error });
    }
  }
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function cookie(request: IncomingMessage, name: string): string {
  const values =
    request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${name}=`)) ?? [];
  return values.length === 1 ? values[0]!.slice(name.length + 1) : '';
}

export interface HttpOptions {
  accounts?: PreviewAccounts;
  localQuestion?: LocalQuestion;
  localThreads?: LocalThreads;
  mixedDocumentReads?: MixedDocumentReadPort;
  mixedDocumentUploads?: MixedDocumentUploads;
  pdfRendererOrigin?: string;
  previewPdfText?: (pdf: Buffer) => Promise<string>;
  pdfIntakeCapability?: () => WorkspaceContract<'document-capabilities-v2'>['pdf'];
  readonly sourceSearch?: SourceSearch;
  readonly reviewTables: ReviewTables;
  readonly tableAssistance?: TableAssistance;
  readonly matterAssistant?: MatterAssistant;
  readonly matterRetrieval?: MatterRetrieval;
  readonly matterConversations?: MatterConversations;
  readonly matterConversationNotes?: MatterConversationNotes;
  readonly firmCriteria?: FirmCriteria;
  readonly tasks: Tasks;
  readonly workbench: Workbench;
  readonly authentication: Authentication;
  readonly ingestions: IngestionRepository;
  readonly reviews: Reviews;
  readonly proposalSourceBindings?: ProposalSourceBindings;
  readonly candidates?: DocumentCandidates;
  readonly candidateComparisons?: CandidateComparisons;
  readonly extractionFidelity: ExtractionFidelity;
  readonly modelReviews: ModelReviews;
  readonly assessments: Assessments;
  readonly authenticationMode: 'local-development' | 'oidc';
  readonly publicOrigin: string;
  readonly secureCookies: boolean;
  readonly allowedOrigins: ReadonlySet<string>;
  readonly webRoot?: string;
  /** Composition-owned bounded API/database snapshot; absence refuses readiness. */
  readonly readiness?: () => Promise<boolean>;
}

/** HTTP composition: identity is resolved before every protected application operation. */
export function createHttpServer(options: HttpOptions) {
  const publicUrl = new URL(options.publicOrigin);
  const renderer = options.pdfRendererOrigin ? new URL(options.pdfRendererOrigin) : null;
  if (
    renderer &&
    (renderer.origin !== options.pdfRendererOrigin ||
      renderer.hostname === publicUrl.hostname ||
      options.allowedOrigins.has(renderer.origin) ||
      !(
        renderer.protocol === 'https:' ||
        (!options.secureCookies &&
          renderer.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(renderer.hostname) &&
          ['localhost', '127.0.0.1'].includes(publicUrl.hostname))
      ))
  )
    throw new Error('Invalid separate PDF renderer origin');
  const frameOrigins = renderer ? `'self' ${renderer.origin}` : "'self'";
  if (
    publicUrl.origin !== options.publicOrigin ||
    !options.allowedOrigins.has(options.publicOrigin) ||
    (options.authenticationMode === 'oidc' && !options.secureCookies) ||
    (options.secureCookies && publicUrl.protocol !== 'https:')
  )
    throw new Error('Invalid HTTP identity origin configuration');
  const { accounts } = options;
  if (accounts && (options.authenticationMode !== 'local-development' || options.secureCookies))
    throw new Error('Invalid preview account profile.');
  const sessionCookie = accounts
    ? 'legal_account_session'
    : options.secureCookies
      ? '__Host-legal_session'
      : 'legal_local_session';
  const correlationCookie = options.secureCookies ? '__Host-legal_login' : 'legal_local_login';
  const setCookie = (name: string, value: string, maxAge: number, lax = false) =>
    `${name}=${value}; Path=/; HttpOnly; SameSite=${lax ? 'Lax' : 'Strict'}; Max-Age=${maxAge}${options.secureCookies ? '; Secure' : ''}`;
  const clearCookies = () => [
    setCookie(sessionCookie, '', 0),
    setCookie(correlationCookie, '', 0, true),
  ];
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src ${frameOrigins}; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
    );
    void handle(request, response).catch((error: unknown) => {
      if (response.headersSent || response.destroyed) {
        response.destroy();
        return;
      }
      if (error instanceof FirmCriteriaConflict || error instanceof FirmCriteriaError) {
        sendJson(
          response,
          error instanceof FirmCriteriaConflict || error.code === 'FIRM_CRITERIA_CONFLICT'
            ? 409
            : 422,
          {
            error: {
              code: error instanceof FirmCriteriaConflict ? 'FIRM_CRITERIA_CONFLICT' : error.code,
              message:
                'The Library change could not be saved. Refresh the exact version and check current permissions.',
            },
          },
        );
      } else if (error instanceof ReviewTableConflict || error instanceof ReviewTableError) {
        sendJson(
          response,
          error instanceof ReviewTableConflict ||
            [
              'CRITERIA_VERSION_CONFLICT',
              'CRITERIA_HISTORY_LIMIT',
              'REVISION_CONFLICT',
              'CELL_LOCKED',
              'CELL_HISTORY_LIMIT',
              'ANSWER_VERSION_CONFLICT',
            ].includes(error.code)
            ? 409
            : 422,
          {
            error: {
              code: error.code,
              message:
                'The review table change could not be saved. Refresh the exact resource and check your changes.',
            },
          },
        );
      } else if (error instanceof TaskConflict || error instanceof WorkTaskError) {
        sendJson(
          response,
          error instanceof TaskConflict || error.code === 'REVISION_CONFLICT' ? 409 : 422,
          {
            error: {
              code: error.code,
              message: 'The task could not be saved. Refresh it and check your changes.',
            },
          },
        );
      } else if (error instanceof ApplicationError) {
        sendJson(response, error.status, { error: { code: error.code, message: error.message } });
      } else if (error instanceof AuthenticationError) {
        sendJson(
          response,
          error.code === 'UNAVAILABLE' ? 503 : error.code === 'CONFIGURATION' ? 500 : 401,
          { error: { code: error.code, message: error.message } },
        );
      } else if (error instanceof TableAssistanceBatchDomainError) {
        sendJson(response, 400, {
          error: {
            code: error.code,
            message: 'Select between one and eight distinct table cells.',
          },
        });
      } else if (error instanceof TableAssistanceSaveError) {
        sendJson(response, error.code === 'RESULT_CHANGED' ? 412 : 409, {
          error: {
            code: error.code,
            message:
              'The reviewed answer could not be saved. Refresh the exact result and current cell before continuing.',
          },
        });
      } else if (error instanceof MatterConversationDomainError) {
        const limited = error.code === 'CONVERSATION_CONTEXT_LIMIT';
        const blocked =
          error.code === 'CONVERSATION_PENDING' || error.code === 'CONVERSATION_UNKNOWN';
        sendJson(response, limited ? 422 : blocked ? 409 : 503, {
          error: {
            code: limited || blocked ? error.code : 'CONVERSATION_UNAVAILABLE',
            message: limited
              ? 'This conversation has reached its context limit. Start a new conversation.'
              : blocked
                ? 'This conversation cannot continue. Refresh its exact status before requesting another answer.'
                : 'The exact conversation context is unavailable. Refresh to check current status.',
          },
        });
      } else if (error instanceof MatterConversationError) {
        sendJson(response, error.code === 'CONVERSATION_UNAVAILABLE' ? 503 : 409, {
          error: {
            code: error.code,
            message:
              error.code === 'CONVERSATION_UNAVAILABLE'
                ? 'The conversation is temporarily unavailable. Refresh to check current access.'
                : error.code === 'CONVERSATION_CONTEXT_LIMIT'
                  ? 'This conversation has reached its context limit. Start a new conversation.'
                  : 'The conversation changed or cannot continue. Refresh its exact status before requesting another answer.',
          },
        });
      } else if (
        error instanceof SourceProfileUnsupported ||
        error instanceof SourceProfileUnavailable
      ) {
        sendJson(response, error instanceof SourceProfileUnsupported ? 409 : 503, {
          error: { code: error.code, message: error.message },
        });
      } else if (error instanceof MatterRetrievalError) {
        sendJson(response, error.code === 'RETRIEVAL_UNAVAILABLE' ? 503 : 409, {
          error: {
            code: error.code,
            message:
              error.code === 'RETRIEVAL_UNAVAILABLE'
                ? 'Matter retrieval is temporarily unavailable. Refresh to check current access.'
                : error.code === 'RETRIEVAL_NOT_READY'
                  ? 'This retrieval plan cannot be sent. Inspect its coverage and create a new plan after sources are ready.'
                  : 'The retrieval operation changed. Inspect the exact saved plan before continuing.',
          },
        });
      } else if (error instanceof MatterAssistantDomainError) {
        sendJson(response, 422, {
          error: {
            code: error.code,
            message:
              'Select up to four exact document versions with at most 64 KiB of extracted text.',
          },
        });
      } else if (error instanceof MatterAssistantError || error instanceof TableAssistanceError) {
        sendJson(
          response,
          error.code === 'PROCESSING_DENIED'
            ? 403
            : error.code === 'PROCESSOR_UNAVAILABLE'
              ? 503
              : error.code === 'INPUT_LIMIT'
                ? 422
                : 409,
          {
            error: {
              code: error.code,
              message:
                'Assistance or note changes could not proceed. Refresh the exact status before continuing.',
            },
          },
        );
      } else if (error instanceof ModelReviewExecutionError) {
        sendJson(
          response,
          error.code === 'INVALID_INPUT'
            ? 400
            : error.code === 'INPUT_LIMIT'
              ? 422
              : error.code === 'PROCESSING_DENIED'
                ? 403
                : error.code === 'PROCESSOR_UNAVAILABLE'
                  ? 503
                  : 409,
          {
            error: {
              code: error.code,
              message: 'Review execution could not proceed. Refresh its status before continuing.',
            },
          },
        );
      } else if (error instanceof CandidateComparisonError) {
        sendJson(response, error.code === 'CANDIDATE_COMPARISON_CHANGED' ? 409 : 422, {
          error: {
            code: error.code,
            message:
              'Candidate comparison could not proceed. Refresh the exact candidate before continuing.',
          },
        });
      } else if (error instanceof CandidateConflict) {
        sendJson(response, 409, {
          error: {
            code: error.code,
            message:
              'Candidate preparation could not proceed. Refresh the review and exact proposal version.',
          },
        });
      } else if (error instanceof FidelityError) {
        sendJson(
          response,
          ['INVALID_FIDELITY_REVIEW', 'INVALID_FIDELITY_EXPORT', 'FIDELITY_EXPORT_LIMIT'].includes(
            error.code,
          )
            ? 422
            : 409,
          {
            error: {
              code: error.code,
              message:
                error.code === 'FIDELITY_EXPORT_LIMIT'
                  ? 'The complete comparison history exceeds the supported export size. No records were omitted or exported.'
                  : error.code === 'FIDELITY_REVIEW_LIMIT'
                    ? 'This source has reached the supported comparison history limit.'
                    : 'The comparison could not be recorded. Refresh the exact source and check the submitted review.',
            },
          },
        );
      } else if (error instanceof ReviewCapacityError) {
        sendJson(response, 409, {
          error: {
            code: error.code,
            message:
              error.code === 'REVIEW_LIMIT'
                ? 'This matter has reached its supported review capacity.'
                : 'This review has reached the supported limit. Start a separate review to continue.',
          },
        });
      } else if (error instanceof EditProposalError) {
        sendJson(
          response,
          ['PROPOSAL_VERSION_CONFLICT', 'PROPOSAL_OPERATION_CONFLICT', 'PROPOSAL_LIMIT'].includes(
            error.code,
          )
            ? 409
            : 422,
          {
            error: {
              code: error.code,
              message:
                error.code === 'PROPOSAL_LIMIT'
                  ? 'This review has reached its supported edit-proposal history limit.'
                  : 'The edit proposal could not be recorded. Refresh the exact review and check your proposal.',
            },
          },
        );
      } else if (error instanceof ReviewError) {
        sendJson(response, error.code === 'REVISION_CONFLICT' ? 409 : 422, {
          error: {
            code: error.code,
            message:
              error.code === 'REVISION_CONFLICT'
                ? 'This review changed. Refresh it before recording your decision.'
                : 'The finding does not match the exact source versions in this review.',
          },
        });
      } else if (error instanceof ContractValidationError) {
        sendJson(response, 400, {
          error: { code: 'INVALID_INPUT', message: 'Check the submitted fields and try again.' },
        });
      } else if (error instanceof EvidenceError) {
        sendJson(response, 422, {
          error: {
            code: error.code,
            message: 'The passage does not match this exact source version.',
          },
        });
      } else if (error instanceof RepositoryAccessDenied) {
        sendJson(response, 404, {
          error: { code: 'NOT_FOUND', message: 'The requested resource is unavailable.' },
        });
      } else if (error instanceof RepositoryConflict) {
        sendJson(response, 409, {
          error: {
            code: 'CONFLICT',
            message: 'This reference or immutable version already exists.',
          },
        });
      } else if (error instanceof Error && error.name === 'DocumentExtractionError') {
        sendJson(response, 422, {
          error: {
            code: 'EXTRACTION_FAILED',
            message: 'This document could not be extracted. Check its format and size.',
          },
        });
      } else {
        // No request bodies, document text, tokens, SQL parameters or provider payloads are logged.
        sendJson(response, 500, {
          error: { code: 'INTERNAL_ERROR', message: 'The operation could not be completed.' },
        });
      }
    });
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxHeadersCount = 64;

  async function handle(request: IncomingMessage, response: ServerResponse) {
    if (!request.url?.startsWith('/') || request.url.startsWith('//'))
      throw new ApplicationError('INVALID_PATH', 400, 'Invalid request path.');
    const url = new URL(request.url, options.publicOrigin);
    const method = request.method ?? 'GET';
    // These exact public operational paths disclose only a bounded process/database status.
    // They never select a trusted origin, authenticate a session or enable CORS.
    if ((request.url === '/healthz' || request.url === '/readyz') && !url.search) {
      if (method !== 'GET' && method !== 'HEAD') {
        response.setHeader('Allow', 'GET, HEAD');
        sendJson(response, 405, { status: 'method-not-allowed' });
        return;
      }
      let ready = true;
      if (request.url === '/readyz') {
        try {
          ready = (await options.readiness?.()) === true;
        } catch {
          ready = false;
        }
      }
      const body = JSON.stringify({
        status: request.url === '/healthz' ? 'alive' : ready ? 'ready' : 'not-ready',
      });
      response.writeHead(ready ? 200 : 503, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
      });
      response.end(method === 'HEAD' ? undefined : body);
      return;
    }
    const callback = method === 'GET' && url.pathname === '/api/auth/callback';
    const host = request.headers.host;
    const hosts = new Set([...options.allowedOrigins].map((origin) => new URL(origin).host));
    const origin = request.headers.origin;
    const fetchSite = request.headers['sec-fetch-site'];
    const localPreview =
      options.authenticationMode === 'local-development' && !options.secureCookies;
    // A cross-site IdP redirect retains its navigation metadata on the final public shell.
    // The shell contains no matter data; its same-origin API reads still require the session.
    const publicShellNavigation =
      options.authenticationMode === 'oidc' &&
      options.secureCookies &&
      method === 'GET' &&
      (url.pathname === '/' || url.pathname === '/index.html') &&
      host === publicUrl.host &&
      origin === undefined &&
      fetchSite === 'cross-site' &&
      request.headers['sec-fetch-mode'] === 'navigate' &&
      request.headers['sec-fetch-dest'] === 'document';
    const trusted =
      publicShellNavigation ||
      (host !== undefined &&
        (localPreview && !callback
          ? allowsLocalPreviewOrigin(
              host,
              origin,
              typeof fetchSite === 'string' ? fetchSite : undefined,
            )
          : hosts.has(host) &&
            (callback
              ? host === publicUrl.host
              : (origin === undefined || options.allowedOrigins.has(origin)) &&
                fetchSite !== 'cross-site')));
    if (!trusted)
      throw new ApplicationError('ORIGIN_DENIED', 403, 'This request origin is unavailable.');
    if (method !== 'GET' && method !== 'POST')
      throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
    if (method === 'POST' && !origin)
      throw new ApplicationError('ORIGIN_DENIED', 403, 'Use this application to submit changes.');
    if (method === 'GET' && url.pathname === '/document-preview.html') {
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'none'; connect-src 'none'; font-src 'none'; object-src 'none'; frame-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      });
      response.end('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
      return;
    }
    const { workbench, authentication, ingestions } = options;
    const token = cookie(request, sessionCookie);
    const sessions = accounts ?? authentication;
    if (method === 'GET' && url.pathname === '/api/auth/config') {
      sendJson(
        response,
        200,
        {
          mode: options.authenticationMode,
          ...(accounts ? { accounts: (await accounts.configured()) ? 'login' : 'setup' } : {}),
        },
        'auth-config',
      );
      return;
    }
    if (
      accounts &&
      method === 'POST' &&
      ['/api/auth/setup', '/api/auth/login', '/api/auth/join', '/api/auth/reset'].includes(
        url.pathname,
      )
    ) {
      const fresh = await accounts.authenticate(
        url.pathname.slice('/api/auth/'.length),
        await jsonBody(request, 4096),
        token,
      );
      response.setHeader('Set-Cookie', setCookie(sessionCookie, fresh, 28_800));
      sendJson(response, 200, { redirectTo: '/' }, 'auth-login');
      return;
    }
    if (!accounts && method === 'POST' && url.pathname === '/api/auth/login') {
      if (options.authenticationMode === 'local-development') {
        const created = await authentication.localDevelopment(token);
        response.setHeader('Set-Cookie', setCookie(sessionCookie, created.token, 28_800));
        sendJson(response, 200, { redirectTo: '/' }, 'auth-login');
      } else {
        const login = await authentication.begin();
        response.setHeader(
          'Set-Cookie',
          setCookie(correlationCookie, login.correlationToken, 300, true),
        );
        sendJson(response, 200, { redirectTo: login.authorizationUrl }, 'auth-login');
      }
      return;
    }
    if (callback) {
      try {
        const created = await authentication.callback(
          url.href,
          cookie(request, correlationCookie),
          token,
        );
        response.setHeader('Set-Cookie', [
          setCookie(sessionCookie, created.token, 28_800),
          setCookie(correlationCookie, '', 0, true),
        ]);
        response.writeHead(303, { Location: '/' });
        response.end();
      } catch (error) {
        if (!(error instanceof AuthenticationError)) throw error;
        response.setHeader('Set-Cookie', setCookie(correlationCookie, '', 0, true));
        response.writeHead(303, { Location: '/?signIn=failed' });
        response.end();
      }
      return;
    }
    if (method === 'POST' && url.pathname === '/api/auth/logout') {
      await sessions.logout(token);
      response.setHeader('Set-Cookie', clearCookies());
      sendJson(response, 200, { signedOut: true }, 'auth-logout');
      return;
    }
    if (!url.pathname.startsWith('/api/') && method === 'GET') {
      await serveStatic(url.pathname, response);
      return;
    }
    const session = await sessions.resolve(token);
    if (!session) {
      response.setHeader('Set-Cookie', clearCookies());
      throw new ApplicationError('UNAUTHENTICATED', 401, 'Sign in to continue to the workspace.');
    }
    if (method === 'GET' && url.pathname === '/api/session') {
      sendJson(
        response,
        200,
        accounts ? { ...session, account: await accounts.profile(session.principal.id) } : session,
        'session',
      );
      return;
    }
    const principalId = session.principal.id;
    if (accounts && method === 'GET' && url.pathname === '/api/team') {
      sendJson(response, 200, await accounts.team(principalId), 'firm-team');
      return;
    }
    if (
      accounts &&
      method === 'POST' &&
      (url.pathname === '/api/team/invite' || url.pathname === '/api/team/revoke')
    ) {
      sendJson(
        response,
        200,
        await accounts.invite(
          token,
          await jsonBody(request, 1024),
          url.pathname === '/api/team/revoke',
        ),
        'firm-invitation',
      );
      return;
    }
    if (method === 'GET' && url.pathname === '/api/local-workspace' && !url.search) {
      sendJson(response, 200, {
        mixed: !!options.mixedDocumentReads,
        processor: localPreview && options.localQuestion ? options.localQuestion.processor : null,
      });
      return;
    }
    if (localPreview && options.localThreads) {
      const route = /^\/api\/matters\/([^/]+)\/local-history-v2(?:\/([^/]+))?$/.exec(url.pathname);
      if (route?.[1] && UUID.test(route[1]) && !url.search) {
        const matter = route[1];
        const live = async () => (await sessions.resolve(token))?.principal.id === principalId;
        if (method === 'GET' && (!route[2] || UUID.test(route[2]))) {
          const history = await options.localThreads.read(principalId, matter, live, route[2]);
          sendJson(response, 200, history, 'local-history-v2');
          return;
        }
        if (method === 'POST' && !route[2]) {
          const input = await jsonBody(request, 12288);
          assertContract('local-turn-input-v2', input);
          const abort = new AbortController();
          response.once('close', () => abort.abort());
          const history = await options.localThreads.ask(
            principalId,
            matter,
            input,
            live,
            abort.signal,
          );
          sendJson(response, 200, history, 'local-history-v2');
          return;
        }
      }
    }
    if (localPreview && options.localQuestion) {
      const match = /^\/api\/matters\/([^/]+)\/local-question-v2$/.exec(url.pathname);
      if (method === 'POST' && match?.[1] && UUID.test(match[1]) && !url.search) {
        const input = await jsonBody(request, 8192);
        assertContract('local-question-input-v2', input);
        const abort = new AbortController();
        response.once('close', () => abort.abort());
        const answer = await options.localQuestion.ask(
          principalId,
          match[1],
          input,
          async () => (await sessions.resolve(token))?.principal.id === principalId,
          abort.signal,
        );
        sendJson(response, 200, answer, 'local-answer-v2');
        return;
      }
    }
    const sourceSearchMatch = /^\/api\/matters\/([^/]+)\/source-search$/.exec(url.pathname);
    if (sourceSearchMatch) {
      const matterId = sourceSearchMatch[1]!;
      if (!UUID.test(matterId))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (method !== 'POST')
        throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      if (url.search)
        throw new ApplicationError(
          'SOURCE_SEARCH_INVALID_QUERY',
          400,
          'Send search input in the request body.',
        );
      if (!options.sourceSearch)
        throw new ApplicationError(
          'SOURCE_SEARCH_UNAVAILABLE',
          503,
          'Content search is unavailable.',
        );
      const input = await jsonBody(request, 4096);
      assertContract('source-search-input', input);
      sendJson(
        response,
        200,
        await options.sourceSearch.search(principalId, matterId, input),
        'source-search-response',
      );
      return;
    }
    const firmCriteriaMatch =
      /^\/api\/library\/firm-criteria(?:\/([^/]+)(?:\/(versions|withdraw))?)?$/.exec(url.pathname);
    const adoptCriteriaMatch = /^\/api\/matters\/([^/]+)\/criteria-adoptions$/.exec(url.pathname);
    const adoptionOriginMatch =
      /^\/api\/matters\/([^/]+)\/criteria-sets\/([^/]+)\/library-origin$/.exec(url.pathname);
    if (firmCriteriaMatch || adoptCriteriaMatch || adoptionOriginMatch) {
      if (!options.firmCriteria)
        throw new ApplicationError('UNAVAILABLE', 503, 'The Library is unavailable.');
      if (adoptCriteriaMatch) {
        const matter = adoptCriteriaMatch[1]!;
        if (!UUID.test(matter))
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        if (method !== 'POST')
          throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
        const input = await jsonBody(request, 131_072);
        assertContract('adopt-firm-criteria-input', input);
        sendJson(
          response,
          200,
          await options.firmCriteria.adopt(principalId, matter, input),
          'firm-criteria-adoption-mutation',
        );
      } else if (adoptionOriginMatch) {
        const [, matter, set] = adoptionOriginMatch;
        if (!matter || !set || !UUID.test(matter) || !UUID.test(set))
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        if (method !== 'GET')
          throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
        sendJson(
          response,
          200,
          await options.firmCriteria.adoptionOrigin(principalId, matter, set),
          'firm-criteria-adoption-response',
        );
      } else {
        const [, id, action] = firmCriteriaMatch!;
        if (id && !UUID.test(id))
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        if (!id && method === 'GET')
          sendJson(
            response,
            200,
            await options.firmCriteria.list(principalId),
            'firm-criteria-list',
          );
        else if (id && !action && method === 'GET')
          sendJson(
            response,
            200,
            await options.firmCriteria.get(principalId, id),
            'firm-criteria-response',
          );
        else if (!id && method === 'POST') {
          const input = await jsonBody(request, 1_048_576);
          assertContract('publish-firm-criteria-input', input);
          sendJson(
            response,
            200,
            await options.firmCriteria.publish(principalId, input),
            'firm-criteria-mutation',
          );
        } else if (id && action === 'versions' && method === 'POST') {
          const input = await jsonBody(request, 1_048_576);
          assertContract('publish-firm-criteria-version-input', input);
          sendJson(
            response,
            200,
            await options.firmCriteria.publishVersion(principalId, id, input),
            'firm-criteria-mutation',
          );
        } else if (id && action === 'withdraw' && method === 'POST') {
          const input = await jsonBody(request, 131_072);
          assertContract('withdraw-firm-criteria-input', input);
          sendJson(
            response,
            200,
            await options.firmCriteria.withdraw(principalId, id, input),
            'firm-criteria-mutation',
          );
        } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      }
      return;
    }
    const libraryCriteriaMatch = /^\/api\/library\/criteria(?:\/([^/]+))?$/.exec(url.pathname);
    if (libraryCriteriaMatch) {
      const [, setId] = libraryCriteriaMatch;
      if (setId && !UUID.test(setId))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (method !== 'GET')
        throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      if (setId)
        sendJson(
          response,
          200,
          await options.reviewTables.getLibraryCriteria(principalId, setId),
          'library-criteria-response',
        );
      else
        sendJson(
          response,
          200,
          await options.reviewTables.listLibraryCriteria(principalId),
          'library-criteria-list',
        );
      return;
    }
    const criteriaMatch =
      /^\/api\/matters\/([^/]+)\/criteria-sets(?:\/([^/]+)(?:\/(versions))?)?$/.exec(url.pathname);
    if (criteriaMatch) {
      const [, matterId, setId, versions] = criteriaMatch;
      if (!matterId || !UUID.test(matterId) || (setId && !UUID.test(setId)))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!setId && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviewTables.listCriteria(principalId, matterId),
          'review-criteria-list',
        );
      else if (!setId && method === 'POST') {
        const input = await jsonBody(request, 1_048_576);
        assertContract('create-review-criteria-input', input);
        sendJson(
          response,
          200,
          await options.reviewTables.createCriteria(principalId, matterId, input),
          'review-criteria-mutation',
        );
      } else if (setId && !versions && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviewTables.getCriteria(principalId, matterId, setId),
          'review-criteria-response',
        );
      else if (setId && versions && method === 'POST') {
        const input = await jsonBody(request, 1_048_576);
        assertContract('revise-review-criteria-input', input);
        sendJson(
          response,
          200,
          await options.reviewTables.reviseCriteria(principalId, matterId, setId, input),
          'review-criteria-mutation',
        );
      } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const publishedTableMatch = /^\/api\/matters\/([^/]+)\/review-tables\/from-library$/.exec(
      url.pathname,
    );
    const tableInputMatch = /^\/api\/matters\/([^/]+)\/review-table-inputs$/.exec(url.pathname);
    if (publishedTableMatch || tableInputMatch) {
      const matterId = (publishedTableMatch ?? tableInputMatch)![1]!;
      if (!UUID.test(matterId))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (tableInputMatch && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviewTables.listInputs(principalId, matterId),
          'review-table-input-list',
        );
      else if (publishedTableMatch && method === 'POST') {
        const input = await jsonBody(request, 131_072);
        assertContract('create-published-review-table-input', input);
        sendJson(
          response,
          200,
          await options.reviewTables.createPublishedTable(principalId, matterId, input),
          'published-review-table-mutation',
        );
      } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const conversationNoteSave =
      /^\/api\/matters\/([^/]+)\/assistant\/conversations\/([^/]+)\/turns\/([^/]+)\/notes$/.exec(
        url.pathname,
      );
    const conversationNoteRead =
      /^\/api\/matters\/([^/]+)\/notes-v3(?:\/([^/]+)(?:\/(versions|sources)(?:\/([^/]+))?)?)?$/.exec(
        url.pathname,
      );
    if (conversationNoteSave || conversationNoteRead) {
      const notes = options.matterConversationNotes;
      const match = (conversationNoteSave ?? conversationNoteRead)!;
      const matter = match[1]!;
      const ids = conversationNoteSave
        ? match.slice(1)
        : [matter, match[2], match[4]].filter((value) => value !== undefined);
      if (!notes || ids.some((value) => !value || !UUID.test(value)))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (url.search)
        throw new ApplicationError(
          'INVALID_INPUT',
          400,
          'This request does not accept query parameters.',
        );
      if (conversationNoteSave && method === 'POST') {
        const input = await jsonBody(request, 65536);
        assertContract('create-matter-conversation-note-input', input);
        sendJson(
          response,
          201,
          await notes.create(principalId, matter, match[2]!, match[3]!, input),
          'matter-note-mutation-v3',
        );
      } else if (conversationNoteRead) {
        const [, , note, action, document] = conversationNoteRead;
        if (!note && method === 'GET')
          sendJson(response, 200, await notes.list(principalId, matter), 'matter-note-list-v3');
        else if (note && !action && method === 'GET')
          sendJson(
            response,
            200,
            await notes.detail(principalId, matter, note),
            'matter-note-detail-v3',
          );
        else if (note && action === 'versions' && !document && method === 'POST') {
          const input = await jsonBody(request, 65536);
          assertContract('revise-matter-note-input', input);
          sendJson(
            response,
            200,
            await notes.revise(principalId, matter, note, input),
            'matter-note-mutation-v3',
          );
        } else if (note && action === 'sources' && document && method === 'GET')
          sendJson(
            response,
            200,
            await notes.source(principalId, matter, note, document),
            'matter-note-source-response-v3',
          );
        else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const evidenceNoteMatch =
      /^\/api\/matters\/([^/]+)\/notes-v2(?:\/([^/]+)(?:\/(versions|sources)(?:\/([^/]+))?)?)?$/.exec(
        url.pathname,
      );
    if (evidenceNoteMatch) {
      const assistant = options.matterAssistant;
      const [, matter, noteId, action, documentId] = evidenceNoteMatch;
      if (!assistant || !matter || !UUID.test(matter))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (noteId === 'evidence-preflight' && !action && method === 'POST') {
        sendJson(
          response,
          200,
          await assistant.preflightNoteEvidence(principalId, matter, await jsonBody(request, 4096)),
          'matter-note-evidence-preflight',
        );
      } else {
        if ([noteId, documentId].some((id) => id !== undefined && !UUID.test(id)))
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        if (!noteId && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.listNotesV2(principalId, matter),
            'matter-note-list-v2',
          );
        else if (!noteId && method === 'POST')
          sendJson(
            response,
            201,
            await assistant.createEvidenceNote(principalId, matter, await jsonBody(request, 65536)),
            'matter-note-mutation-v2',
          );
        else if (noteId && !action && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.getNoteV2(principalId, matter, noteId),
            'matter-note-detail-v2',
          );
        else if (noteId && action === 'versions' && !documentId && method === 'POST')
          sendJson(
            response,
            200,
            await assistant.reviseNoteV2(
              principalId,
              matter,
              noteId,
              await jsonBody(request, 65536),
            ),
            'matter-note-mutation-v2',
          );
        else if (noteId && action === 'sources' && documentId && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.noteSourceV2(principalId, matter, noteId, documentId),
            'matter-assistant-source-response',
          );
        else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      }
      return;
    }
    const conversationMatch =
      /^\/api\/matters\/([^/]+)\/assistant\/conversations(?:\/([^/]+)(?:\/(plans|turns)(?:\/([^/]+)(?:\/(preflight|cancel|result|sources)(?:\/([^/]+))?)?)?)?)?$/.exec(
        url.pathname,
      );
    if (conversationMatch) {
      const [, matter, conversationId, collection, id, action, document] = conversationMatch;
      const conversations = options.matterConversations;
      if (
        !conversations ||
        !matter ||
        !UUID.test(matter) ||
        [conversationId, id, document].some((value) => value !== undefined && !UUID.test(value))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (url.search)
        throw new ApplicationError(
          'INVALID_INPUT',
          400,
          'This request does not accept query parameters.',
        );
      if (!conversationId && method === 'GET')
        sendJson(
          response,
          200,
          await conversations.list(principalId, matter),
          'matter-conversation-list',
        );
      else if (!conversationId && method === 'POST') {
        const input = await jsonBody(request, 4096);
        assertContract('create-matter-conversation-input', input);
        sendJson(
          response,
          200,
          await conversations.create(principalId, matter, input),
          'matter-conversation-response',
        );
      } else if (conversationId && !collection && method === 'GET')
        sendJson(
          response,
          200,
          await conversations.detail(principalId, matter, conversationId),
          'matter-conversation-detail',
        );
      else if (conversationId && collection === 'plans' && !id && method === 'POST') {
        const input = await jsonBody(request, 16384);
        assertContract('create-matter-conversation-plan-input', input);
        sendJson(
          response,
          200,
          await conversations.createPlan(principalId, matter, conversationId, input),
          'matter-conversation-plan-response',
        );
      } else if (conversationId && collection === 'plans' && id && !action && method === 'GET')
        sendJson(
          response,
          200,
          await conversations.plan(principalId, matter, conversationId, id),
          'matter-conversation-plan-response',
        );
      else if (
        conversationId &&
        collection === 'plans' &&
        id &&
        action === 'preflight' &&
        !document &&
        method === 'GET'
      )
        sendJson(
          response,
          200,
          await conversations.preflight(principalId, matter, conversationId, id),
          'matter-conversation-preflight',
        );
      else if (conversationId && collection === 'turns' && !id && method === 'POST') {
        const input = await jsonBody(request, 8192);
        assertContract('create-matter-conversation-turn-input', input);
        sendJson(
          response,
          202,
          await conversations.submit(principalId, matter, conversationId, input),
          'matter-conversation-turn-response',
        );
      } else if (conversationId && collection === 'turns' && id && !action && method === 'GET')
        sendJson(
          response,
          200,
          await conversations.getTurn(principalId, matter, conversationId, id),
          'matter-conversation-turn-response',
        );
      else if (
        conversationId &&
        collection === 'turns' &&
        id &&
        action === 'cancel' &&
        !document &&
        method === 'POST'
      )
        sendJson(
          response,
          200,
          await conversations.cancel(
            principalId,
            matter,
            conversationId,
            id,
            await jsonBody(request, 4096),
          ),
          'matter-conversation-turn-response',
        );
      else if (
        conversationId &&
        collection === 'turns' &&
        id &&
        action === 'result' &&
        !document &&
        method === 'GET'
      )
        sendJson(
          response,
          200,
          await conversations.result(principalId, matter, conversationId, id),
          'matter-conversation-result-response',
        );
      else if (
        conversationId &&
        collection === 'turns' &&
        id &&
        action === 'sources' &&
        document &&
        method === 'GET'
      )
        sendJson(
          response,
          200,
          await conversations.source(principalId, matter, conversationId, id, document),
          'matter-conversation-source-envelope',
        );
      else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const matterRetrievalMatch =
      /^\/api\/matters\/([^/]+)\/assistant\/retrieval\/(plans|runs)(?:\/([^/]+)(?:\/(preflight|cancel|result|sources)(?:\/([^/]+))?)?)?$/.exec(
        url.pathname,
      );
    if (matterRetrievalMatch) {
      const [, matter, collection, id, action, document] = matterRetrievalMatch,
        retrieval = options.matterRetrieval;
      if (
        !retrieval ||
        !matter ||
        !UUID.test(matter) ||
        [id, document].some((value) => value !== undefined && !UUID.test(value))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (url.search)
        throw new ApplicationError(
          'INVALID_INPUT',
          400,
          'This request does not accept query parameters.',
        );
      if (collection === 'plans' && !id && method === 'POST') {
        const input = await jsonBody(request, 16384);
        assertContract('create-matter-retrieval-plan-input', input);
        sendJson(
          response,
          200,
          await retrieval.createPlan(principalId, matter, input),
          'matter-retrieval-plan-response',
        );
      } else if (collection === 'plans' && id && !action && method === 'GET')
        sendJson(
          response,
          200,
          await retrieval.plan(principalId, matter, id),
          'matter-retrieval-plan-response',
        );
      else if (
        collection === 'plans' &&
        id &&
        action === 'preflight' &&
        !document &&
        method === 'POST'
      ) {
        const input = await jsonBody(request, 4096);
        if (
          typeof input !== 'object' ||
          input === null ||
          Array.isArray(input) ||
          Object.keys(input).length
        )
          throw new ApplicationError('INVALID_INPUT', 400, 'This request expects an empty object.');
        sendJson(
          response,
          200,
          await retrieval.preflight(principalId, matter, id),
          'matter-retrieval-preflight',
        );
      } else if (collection === 'runs' && !id && method === 'GET')
        sendJson(
          response,
          200,
          await retrieval.list(principalId, matter),
          'matter-retrieval-run-list',
        );
      else if (collection === 'runs' && !id && method === 'POST') {
        const input = await jsonBody(request, 8192);
        assertContract('create-matter-retrieval-run-input', input);
        sendJson(
          response,
          202,
          await retrieval.submit(principalId, matter, input),
          'matter-retrieval-run-response',
        );
      } else if (collection === 'runs' && id && !action && method === 'GET')
        sendJson(
          response,
          200,
          await retrieval.get(principalId, matter, id),
          'matter-retrieval-run-response',
        );
      else if (collection === 'runs' && id && action === 'cancel' && !document && method === 'POST')
        sendJson(
          response,
          200,
          await retrieval.cancel(principalId, matter, id, await jsonBody(request, 4096)),
          'matter-retrieval-run-response',
        );
      else if (collection === 'runs' && id && action === 'result' && !document && method === 'GET')
        sendJson(
          response,
          200,
          await retrieval.result(principalId, matter, id),
          'matter-retrieval-result-response',
        );
      else if (collection === 'runs' && id && action === 'sources' && document && method === 'GET')
        sendJson(
          response,
          200,
          await retrieval.source(principalId, matter, id, document),
          'matter-retrieval-source-response',
        );
      else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const matterAssistantMatch =
      /^\/api\/matters\/([^/]+)\/assistant\/(inputs|preflight|runs)(?:\/([^/]+)(?:\/(cancel|result|sources)(?:\/([^/]+))?)?)?$/.exec(
        url.pathname,
      );
    const matterNoteMatch =
      /^\/api\/matters\/([^/]+)\/notes(?:\/([^/]+)(?:\/(versions|sources)(?:\/([^/]+))?)?)?$/.exec(
        url.pathname,
      );
    if (matterAssistantMatch || matterNoteMatch) {
      const assistant = options.matterAssistant;
      const match = (matterAssistantMatch ?? matterNoteMatch)!;
      const matter = match[1]!;
      if (!assistant || !UUID.test(matter))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (matterAssistantMatch) {
        const [, , collection, runId, action, documentId] = matterAssistantMatch;
        if ([runId, documentId].some((id) => id !== undefined && !UUID.test(id)))
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        if (collection === 'inputs' && !runId && method === 'GET')
          sendJson(
            response,
            200,
            await options.reviewTables.listInputs(principalId, matter),
            'review-table-input-list',
          );
        else if (collection === 'preflight' && !runId && method === 'POST') {
          const input = await jsonBody(request, 8192);
          assertContract('matter-assistant-preflight-input', input);
          sendJson(
            response,
            200,
            await assistant.preflight(principalId, matter, input),
            'matter-assistant-preflight',
          );
        } else if (collection === 'runs' && !runId && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.list(principalId, matter),
            'matter-assistant-run-list',
          );
        else if (collection === 'runs' && !runId && method === 'POST') {
          const input = await jsonBody(request, 16384);
          assertContract('create-matter-assistant-input', input);
          sendJson(
            response,
            202,
            await assistant.submit(principalId, matter, input),
            'matter-assistant-run-response',
          );
        } else if (collection === 'runs' && runId && !action && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.get(principalId, matter, runId),
            'matter-assistant-run-response',
          );
        else if (
          collection === 'runs' &&
          runId &&
          action === 'cancel' &&
          !documentId &&
          method === 'POST'
        )
          sendJson(
            response,
            200,
            await assistant.cancel(principalId, matter, runId, await jsonBody(request, 4096)),
            'matter-assistant-run-response',
          );
        else if (
          collection === 'runs' &&
          runId &&
          action === 'result' &&
          !documentId &&
          method === 'GET'
        )
          sendJson(
            response,
            200,
            await assistant.result(principalId, matter, runId),
            'matter-assistant-result-response',
          );
        else if (
          collection === 'runs' &&
          runId &&
          action === 'sources' &&
          documentId &&
          method === 'GET'
        )
          sendJson(
            response,
            200,
            await assistant.source(principalId, matter, runId, documentId),
            'matter-assistant-source-response',
          );
        else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      } else {
        const [, , noteId, action, documentId] = matterNoteMatch!;
        if ([noteId, documentId].some((id) => id !== undefined && !UUID.test(id)))
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        if (!noteId && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.listNotes(principalId, matter),
            'matter-note-list',
          );
        else if (!noteId && method === 'POST')
          sendJson(
            response,
            201,
            await assistant.createNote(principalId, matter, await jsonBody(request, 65536)),
            'matter-note-mutation',
          );
        else if (noteId && !action && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.getNote(principalId, matter, noteId),
            'matter-note-detail',
          );
        else if (noteId && action === 'versions' && !documentId && method === 'POST')
          sendJson(
            response,
            200,
            await assistant.reviseNote(principalId, matter, noteId, await jsonBody(request, 65536)),
            'matter-note-mutation',
          );
        else if (noteId && action === 'sources' && documentId && method === 'GET')
          sendJson(
            response,
            200,
            await assistant.source(principalId, matter, noteId, documentId, true),
            'matter-assistant-source-response',
          );
        else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      }
      return;
    }
    const assistanceBatchMatch =
      /^\/api\/matters\/([^/]+)\/review-tables\/([^/]+)\/assistance-batches(?:\/([^/]+)(?:\/(cancel))?)?$/.exec(
        url.pathname,
      );
    if (assistanceBatchMatch) {
      const [, matter, table, batchId, action] = assistanceBatchMatch;
      const assistance = options.tableAssistance;
      if (
        !assistance ||
        !matter ||
        !table ||
        [matter, table, batchId].some((id) => id !== undefined && !UUID.test(id))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!batchId && method === 'GET')
        sendJson(
          response,
          200,
          await assistance.listBatches(principalId, matter, table),
          'table-assistance-batch-list',
        );
      else if (!batchId && method === 'POST') {
        const input = await jsonBody(request, 8192);
        assertContract('create-table-assistance-batch-input', input);
        sendJson(
          response,
          200,
          await assistance.submitBatch(principalId, matter, table, input),
          'table-assistance-batch-response',
        );
      } else if (batchId && !action && method === 'GET')
        sendJson(
          response,
          200,
          await assistance.getBatch(principalId, matter, table, batchId),
          'table-assistance-batch-response',
        );
      else if (batchId && action === 'cancel' && method === 'POST') {
        const input = await jsonBody(request, 4096);
        assertContract('cancel-table-assistance-batch-input', input);
        sendJson(
          response,
          200,
          await assistance.cancelBatch(principalId, matter, table, batchId, input),
          'table-assistance-batch-response',
        );
      } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const assistanceCellMatch =
      /^\/api\/matters\/([^/]+)\/review-tables\/([^/]+)\/rows\/([^/]+)\/cells\/([^/]+)\/(assistance-preflight|assistance-runs|assistance-saves)$/.exec(
        url.pathname,
      );
    const assistanceRunMatch =
      /^\/api\/matters\/([^/]+)\/review-tables\/([^/]+)\/assistance-runs\/([^/]+)(?:\/(cancel|result|save))?$/.exec(
        url.pathname,
      );
    if (assistanceCellMatch || assistanceRunMatch) {
      const assistance = options.tableAssistance;
      const ids = (assistanceCellMatch ?? assistanceRunMatch)!.slice(
        1,
        assistanceCellMatch ? 5 : 4,
      );
      if (!assistance || ids.some((id) => !id || !UUID.test(id)))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (assistanceCellMatch) {
        const [, matter, table, row, criterion, operation] = assistanceCellMatch;
        if (!matter || !table || !row || !criterion) throw new Error('Invalid route shape.');
        if (operation === 'assistance-preflight' && method === 'GET')
          sendJson(
            response,
            200,
            await assistance.preflight(principalId, matter, table, row, criterion),
            'table-assistance-preflight',
          );
        else if (operation === 'assistance-saves' && method === 'GET')
          sendJson(
            response,
            200,
            await assistance.saveHistory(principalId, matter, table, row, criterion),
            'table-assistance-save-history',
          );
        else if (operation === 'assistance-runs' && method === 'GET')
          sendJson(
            response,
            200,
            await assistance.list(principalId, matter, table, row, criterion),
            'table-assistance-run-list',
          );
        else if (operation === 'assistance-runs' && method === 'POST') {
          const input = await jsonBody(request, 4096);
          assertContract('create-table-assistance-input', input);
          sendJson(
            response,
            200,
            await assistance.submit(principalId, matter, table, row, criterion, input),
            'table-assistance-run-response',
          );
        } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      } else {
        const [, matter, table, runId, operation] = assistanceRunMatch!;
        if (!matter || !table || !runId) throw new Error('Invalid route shape.');
        if (!operation && method === 'GET')
          sendJson(
            response,
            200,
            await assistance.get(principalId, matter, table, runId),
            'table-assistance-run-response',
          );
        else if (operation === 'result' && method === 'GET')
          sendJson(
            response,
            200,
            await assistance.result(principalId, matter, table, runId),
            'table-assistance-result-response',
          );
        else if (operation === 'save' && method === 'POST') {
          const input = await jsonBody(request, 131_072);
          assertContract('save-table-assistance-input', input);
          sendJson(
            response,
            200,
            await assistance.save(principalId, matter, table, runId, input),
            'table-assistance-save-mutation',
          );
        } else if (operation === 'cancel' && method === 'POST') {
          const input = await jsonBody(request, 4096);
          assertContract('cancel-table-assistance-input', input);
          sendJson(
            response,
            200,
            await assistance.cancel(principalId, matter, table, runId, input),
            'table-assistance-run-response',
          );
        } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      }
      return;
    }
    const tableMatch =
      /^\/api\/matters\/([^/]+)\/review-tables(?:\/([^/]+)(?:\/rows\/([^/]+)\/cells\/([^/]+)\/(history|change))?)?$/.exec(
        url.pathname,
      );
    if (tableMatch) {
      const [, matterId, tableId, rowId, criterionId, operation] = tableMatch;
      if (
        !matterId ||
        !UUID.test(matterId) ||
        [tableId, rowId, criterionId].some((id) => id !== undefined && !UUID.test(id))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!tableId && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviewTables.listTables(principalId, matterId),
          'review-table-list',
        );
      else if (!tableId && method === 'POST') {
        const input = await jsonBody(request, 131_072);
        assertContract('create-review-table-input', input);
        sendJson(
          response,
          200,
          await options.reviewTables.createTable(principalId, matterId, input),
          'review-table-mutation',
        );
      } else if (tableId && !operation && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviewTables.getTable(principalId, matterId, tableId),
          'review-table-response',
        );
      else if (tableId && rowId && criterionId && operation === 'history' && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviewTables.cellHistory(
            principalId,
            matterId,
            tableId,
            rowId,
            criterionId,
          ),
          'review-table-cell-history',
        );
      else if (tableId && rowId && criterionId && operation === 'change' && method === 'POST') {
        const input = await jsonBody(request, 131_072);
        assertContract('change-review-table-cell-input', input);
        sendJson(
          response,
          200,
          await options.reviewTables.changeCell(
            principalId,
            matterId,
            tableId,
            rowId,
            criterionId,
            input,
          ),
          'review-table-mutation',
        );
      } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    if (method === 'GET' && url.pathname === '/api/tasks') {
      sendJson(response, 200, await options.tasks.list(principalId), 'work-task-list');
      return;
    }
    const taskMatch = /^\/api\/matters\/([^/]+)\/tasks(?:\/([^/]+)(?:\/(update))?)?$/.exec(
      url.pathname,
    );
    if (taskMatch) {
      const [, matterId, taskId, update] = taskMatch;
      if (!matterId || !UUID.test(matterId) || (taskId && !UUID.test(taskId)))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!taskId && method === 'GET')
        sendJson(response, 200, await options.tasks.list(principalId, matterId), 'work-task-list');
      else if (!taskId && method === 'POST') {
        const input = await jsonBody(request, 32_768);
        assertContract('create-work-task-input', input);
        sendJson(
          response,
          200,
          await options.tasks.create(principalId, matterId, input),
          'work-task-mutation',
        );
      } else if (taskId && !update && method === 'GET')
        sendJson(
          response,
          200,
          await options.tasks.get(principalId, matterId, taskId),
          'work-task-response',
        );
      else if (taskId && update && method === 'POST') {
        const input = await jsonBody(request, 32_768);
        assertContract('update-work-task-input', input);
        sendJson(
          response,
          200,
          await options.tasks.update(principalId, matterId, taskId, input),
          'work-task-mutation',
        );
      } else throw new ApplicationError('METHOD', 405, 'This method is unavailable.');
      return;
    }
    const assessmentWorkspaceMatch =
      /^\/api\/v2\/matters\/([^/]+)\/reviews\/([^/]+)\/assessment-workspace$/.exec(url.pathname);
    if (assessmentWorkspaceMatch) {
      const [, matterId, reviewId] = assessmentWorkspaceMatch;
      if (
        method !== 'GET' ||
        !matterId ||
        !reviewId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId)
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      sendJson(
        response,
        200,
        await options.assessments.workspace(principalId, matterId, reviewId),
        'assessment-workspace-response',
      );
      return;
    }
    const assessmentRequestMatch =
      /^\/api\/v2\/matters\/([^/]+)\/reviews\/([^/]+)\/runs\/([^/]+)\/request-summary$/.exec(
        url.pathname,
      );
    if (assessmentRequestMatch) {
      const [, matterId, reviewId, runId] = assessmentRequestMatch;
      if (
        method !== 'GET' ||
        !matterId ||
        !reviewId ||
        !runId ||
        ![matterId, reviewId, runId].every((id) => UUID.test(id))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      sendJson(
        response,
        200,
        await options.assessments.requestSummary(principalId, matterId, reviewId, runId),
        'assessment-run-request-response',
      );
      return;
    }
    const assessmentRunMatch =
      /^\/api\/v2\/matters\/([^/]+)\/reviews\/([^/]+)\/runs(?:\/([^/]+)(?:\/(cancel))?)?$/.exec(
        url.pathname,
      );
    if (assessmentRunMatch) {
      const [, matterId, reviewId, runId, cancel] = assessmentRunMatch;
      if (
        !matterId ||
        !reviewId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        (runId && !UUID.test(runId))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      const assessed = options.assessments;
      if (!runId && method === 'GET')
        sendJson(
          response,
          200,
          await assessed.list(principalId, matterId, reviewId),
          'assessment-run-list',
        );
      else if (!runId && method === 'POST') {
        const input = await jsonBody(request, 131_072);
        assertContract('create-assessment-run-input', input);
        const condition = request.headers['if-match'];
        if (
          condition !== undefined &&
          (typeof condition !== 'string' || !/^"[a-f0-9]{64}"$/.test(condition))
        )
          throw new ApplicationError(
            'INVALID_INPUT',
            400,
            'The processor precondition is invalid.',
          );
        sendJson(
          response,
          202,
          await assessed.submit(principalId, matterId, reviewId, input, condition?.slice(1, -1)),
          'assessment-run-response',
        );
      } else if (runId && method === 'GET' && !cancel)
        sendJson(
          response,
          200,
          await assessed.get(principalId, matterId, reviewId, runId),
          'assessment-run-response',
        );
      else if (runId && method === 'POST' && cancel)
        sendJson(
          response,
          200,
          await assessed.cancel(principalId, matterId, reviewId, runId),
          'assessment-run-response',
        );
      else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const assessmentResultMatch =
      /^\/api\/v2\/matters\/([^/]+)\/reviews\/([^/]+)\/assessments\/([^/]+)(?:\/(promotions))?$/.exec(
        url.pathname,
      );
    if (assessmentResultMatch) {
      const [, matterId, reviewId, resultId, promotions] = assessmentResultMatch;
      if (
        !matterId ||
        !reviewId ||
        !resultId ||
        ![matterId, reviewId, resultId].every((id) => UUID.test(id))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (method === 'GET' && !promotions)
        sendJson(
          response,
          200,
          await options.assessments.getResult(principalId, matterId, reviewId, resultId),
          'assessment-result-response',
        );
      else if (method === 'POST' && promotions) {
        const input = await jsonBody(request, 131_072);
        assertContract('promote-assessment-input', input);
        sendJson(
          response,
          201,
          await options.assessments.promote(principalId, matterId, reviewId, resultId, input),
          'assessment-promotion-response',
        );
      } else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const modelReviewMatch =
      /^\/api\/matters\/([^/]+)\/reviews\/([^/]+)\/runs(?:\/([^/]+)(?:\/(cancel))?)?$/.exec(
        url.pathname,
      );
    if (modelReviewMatch) {
      const [, matterId, reviewId, runId, cancel] = modelReviewMatch;
      if (
        !matterId ||
        !reviewId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        (runId && !UUID.test(runId))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      const modelReviews = options.modelReviews;
      if (!runId && method === 'GET')
        sendJson(
          response,
          200,
          await modelReviews.list(principalId, matterId, reviewId),
          'model-review-run-list',
        );
      else if (!runId && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('create-model-review-run-input', input);
        sendJson(
          response,
          202,
          await modelReviews.submit(principalId, matterId, reviewId, input),
          'model-review-run-response',
        );
      } else if (runId && method === 'GET' && !cancel)
        sendJson(
          response,
          200,
          await modelReviews.get(principalId, matterId, reviewId, runId),
          'model-review-run-response',
        );
      else if (runId && method === 'POST' && cancel)
        sendJson(
          response,
          200,
          await modelReviews.cancel(principalId, matterId, reviewId, runId),
          'model-review-run-response',
        );
      else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const candidateWorkspaceMatch =
      /^\/api\/matters\/([^/]+)\/reviews\/([^/]+)\/candidate-preparations\/workspace$/.exec(
        url.pathname,
      );
    if (candidateWorkspaceMatch) {
      const [, matterId, reviewId] = candidateWorkspaceMatch;
      if (
        !matterId ||
        !reviewId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        url.search !== ''
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (method !== 'GET')
        throw new ApplicationError('METHOD', 405, 'The request method is unavailable.');
      if (!options.candidates) {
        await options.reviews.get(principalId, matterId, reviewId);
        throw new ApplicationError(
          'CANDIDATE_UNAVAILABLE',
          503,
          'Document candidate preparation is unavailable.',
        );
      }
      sendJson(
        response,
        200,
        await options.candidates.workspace(principalId, matterId, reviewId),
        'candidate-workspace-response',
      );
      return;
    }
    const comparisonMatch =
      /^\/api\/matters\/([^/]+)\/reviews\/([^/]+)\/candidate-preparations\/([^/]+)\/(comparison|observations)$/.exec(
        url.pathname,
      );
    if (comparisonMatch) {
      const [, matterId, reviewId, runId, operation] = comparisonMatch;
      if (
        !matterId ||
        !reviewId ||
        !runId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        !UUID.test(runId) ||
        url.search !== ''
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (
        (operation === 'comparison' && method !== 'GET') ||
        (operation === 'observations' && method !== 'POST')
      )
        throw new ApplicationError('METHOD', 405, 'The request method is unavailable.');
      if (!options.candidateComparisons) {
        await options.reviews.get(principalId, matterId, reviewId);
        throw new ApplicationError(
          'CANDIDATE_COMPARISON_UNAVAILABLE',
          503,
          'Candidate comparison is unavailable.',
        );
      }
      if (operation === 'comparison')
        sendJson(
          response,
          200,
          await options.candidateComparisons.workspace(principalId, matterId, reviewId, runId),
          'candidate-comparison-workspace-response',
        );
      else {
        const input = await jsonBody(request, 32768);
        assertContract('create-candidate-observation-input', input);
        sendJson(
          response,
          200,
          await options.candidateComparisons.submit(principalId, matterId, reviewId, runId, input),
          'candidate-observation-response',
        );
      }
      return;
    }
    const candidateMatch =
      /^\/api\/matters\/([^/]+)\/reviews\/([^/]+)\/candidate-preparations(?:\/([^/]+)(?:\/(cancel|inspection))?)?$/.exec(
        url.pathname,
      );
    if (candidateMatch) {
      const [, matterId, reviewId, runId, operation] = candidateMatch;
      if (
        !matterId ||
        !reviewId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        (runId && !UUID.test(runId)) ||
        url.search !== ''
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      const candidates = options.candidates;
      if (!candidates)
        throw new ApplicationError(
          'CANDIDATE_UNAVAILABLE',
          503,
          'Document candidate preparation is unavailable.',
        );
      if (!runId && method === 'GET')
        sendJson(
          response,
          200,
          await candidates.list(principalId, matterId, reviewId),
          'candidate-run-list',
        );
      else if (!runId && method === 'POST') {
        const input = await jsonBody(request, 8192);
        assertContract('prepare-candidate-input', input);
        sendJson(
          response,
          202,
          await candidates.prepare(principalId, matterId, reviewId, input),
          'candidate-run-response',
        );
      } else if (runId && !operation && method === 'GET')
        sendJson(
          response,
          200,
          await candidates.get(principalId, matterId, reviewId, runId),
          'candidate-run-response',
        );
      else if (runId && operation === 'cancel' && method === 'POST')
        sendJson(
          response,
          200,
          await candidates.cancel(principalId, matterId, reviewId, runId),
          'candidate-run-response',
        );
      else if (runId && operation === 'inspection' && method === 'GET')
        sendJson(
          response,
          200,
          await candidates.inspect(principalId, matterId, reviewId, runId),
          'candidate-inspection-response',
        );
      else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const proposalBindingMatch =
      /^\/api\/matters\/([^/]+)\/reviews\/([^/]+)\/edit-proposals\/([^/]+)\/versions\/([1-9]\d{0,2})\/source-binding$/.exec(
        url.pathname,
      );
    if (proposalBindingMatch) {
      const [, matterId, reviewId, proposalId, version] = proposalBindingMatch;
      if (
        !matterId ||
        !reviewId ||
        !proposalId ||
        !version ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        !UUID.test(proposalId) ||
        Number(version) > 500 ||
        method !== 'GET' ||
        url.search !== ''
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!options.proposalSourceBindings)
        throw new ApplicationError(
          'SOURCE_BINDING_UNAVAILABLE',
          503,
          'Source binding inspection is unavailable.',
        );
      sendJson(
        response,
        200,
        await options.proposalSourceBindings.inspect(
          principalId,
          matterId,
          reviewId,
          proposalId,
          Number(version),
        ),
        'proposal-source-binding-response',
      );
      return;
    }
    const proposalMatch =
      /^\/api\/matters\/([^/]+)\/reviews\/([^/]+)\/edit-proposals(?:\/([^/]+)\/(versions|decisions))?$/.exec(
        url.pathname,
      );
    if (proposalMatch) {
      const [, matterId, reviewId, proposalId, operation] = proposalMatch;
      if (
        !matterId ||
        !reviewId ||
        !UUID.test(matterId) ||
        !UUID.test(reviewId) ||
        (proposalId && !UUID.test(proposalId))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!proposalId && method === 'GET')
        sendJson(
          response,
          200,
          await options.reviews.proposalWorkspace(principalId, matterId, reviewId),
          'edit-proposal-workspace-response',
        );
      else if (!proposalId && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('create-edit-proposal-input', input);
        sendJson(
          response,
          201,
          await options.reviews.createProposal(principalId, matterId, reviewId, input),
          'edit-proposal-mutation-response',
        );
      } else if (proposalId && operation === 'versions' && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('revise-edit-proposal-input', input);
        sendJson(
          response,
          201,
          await options.reviews.reviseProposal(principalId, matterId, reviewId, proposalId, input),
          'edit-proposal-mutation-response',
        );
      } else if (proposalId && operation === 'decisions' && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('record-edit-proposal-decision-input', input);
        sendJson(
          response,
          201,
          await options.reviews.decideProposal(principalId, matterId, reviewId, proposalId, input),
          'edit-proposal-mutation-response',
        );
      } else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const reviewMatch =
      /^\/api\/matters\/([^/]+)\/reviews(?:\/([^/]+)(?:\/(findings)(?:\/([^/]+)\/(decisions))?)?)?$/.exec(
        url.pathname,
      );
    if (reviewMatch) {
      const [, matterId, reviewId, findings, findingId, decisions] = reviewMatch;
      if (
        !matterId ||
        !UUID.test(matterId) ||
        (reviewId && !UUID.test(reviewId)) ||
        (findingId && !UUID.test(findingId))
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      const reviews = options.reviews;
      if (!reviewId && method === 'GET')
        sendJson(response, 200, await reviews.list(principalId, matterId), 'review-list');
      else if (!reviewId && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('create-review-input', input);
        sendJson(
          response,
          201,
          await reviews.create(principalId, matterId, input),
          'review-response',
        );
      } else if (reviewId && !findings && method === 'GET')
        sendJson(
          response,
          200,
          await reviews.get(principalId, matterId, reviewId),
          'review-response',
        );
      else if (reviewId && findings && !findingId && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('create-review-finding-input', input);
        sendJson(
          response,
          201,
          await reviews.addFinding(principalId, matterId, reviewId, input),
          'review-response',
        );
      } else if (reviewId && findingId && decisions && method === 'POST') {
        const input = await jsonBody(request);
        assertContract('record-review-decision-input', input);
        sendJson(
          response,
          201,
          await reviews.recordDecision(principalId, matterId, reviewId, findingId, input),
          'review-response',
        );
      } else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const fidelityMatch =
      /^\/api\/matters\/([^/]+)\/documents\/([^/]+)\/(fidelity|fidelity-reviews|fidelity-export)$/.exec(
        url.pathname,
      );
    if (fidelityMatch) {
      const [, matterId, documentId, operation] = fidelityMatch;
      if (!matterId || !documentId || !UUID.test(matterId) || !UUID.test(documentId))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (operation === 'fidelity' && method === 'GET')
        sendJson(
          response,
          200,
          await options.extractionFidelity.workspace(principalId, matterId, documentId),
          'fidelity-workspace',
        );
      else if (operation === 'fidelity-export' && method === 'GET')
        sendJson(
          response,
          200,
          await options.extractionFidelity.export(principalId, matterId, documentId),
          'fidelity-export',
        );
      else if (operation === 'fidelity-reviews' && method === 'POST') {
        const input = await jsonBody(request, 2_000_000);
        assertContract('create-fidelity-review-input', input);
        sendJson(
          response,
          201,
          await options.extractionFidelity.submit(principalId, matterId, documentId, input),
          'fidelity-review-response',
        );
      } else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const ingestionMatch =
      /^\/api\/matters\/([^/]+)\/ingestions(?:\/([^/]+)(?:\/(cancel))?)?$/.exec(url.pathname);
    if (ingestionMatch) {
      const [, matter, jobId, cancel] = ingestionMatch;
      if (!matter || !UUID.test(matter) || (jobId && !UUID.test(jobId)))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (!jobId && method === 'GET')
        sendJson(
          response,
          200,
          { jobs: await ingestions.list(principalId, matter, 'legacy') },
          'ingestion-list',
        );
      else if (jobId && ((method === 'GET' && !cancel) || (method === 'POST' && cancel))) {
        const job = cancel
          ? await ingestions.cancel(principalId, matter, jobId, 'legacy')
          : await ingestions.get(principalId, matter, jobId, 'legacy');
        if (!job)
          throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
        sendJson(response, 200, { job }, 'ingestion-response');
      } else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    const reviewSourceOptions = /^\/api\/matters\/([^/]+)\/review-source-options$/.exec(
      url.pathname,
    );
    if (reviewSourceOptions) {
      const matterId = reviewSourceOptions[1];
      if (method !== 'GET' || !matterId || !UUID.test(matterId))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      sendJson(
        response,
        200,
        await workbench.listReviewSourceOptions(principalId, matterId),
        'document-list',
      );
      return;
    }
    if (url.pathname === '/api/pdf-viewer-capability-v2' && method === 'GET' && !url.search) {
      response.setHeader('Cache-Control', 'no-store');
      sendJson(
        response,
        200,
        {
          schemaVersion: 2,
          profile: 'mixed-docx-txt-pdf-v1',
          origin: renderer?.origin ?? null,
        },
        'pdf-viewer-capability-v2',
      );
      return;
    }

    if (
      url.pathname === '/api/preview/pdf-text-v1' &&
      localPreview &&
      options.previewPdfText &&
      !url.search
    ) {
      const pdf = options.pdfIntakeCapability?.();
      if (!pdf || pdf.available || pdf.reason !== 'runtime-unconfigured')
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      if (method === 'GET') {
        response.writeHead(204).end();
        return;
      }
      if (request.headers['content-type'] !== 'application/pdf')
        throw new ApplicationError('CONTENT_TYPE', 415, 'Choose a PDF file.');
      const bytes = await readBody(request, 5_242_880);
      if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-')))
        throw new ApplicationError('INVALID_PDF', 422, 'Choose a PDF file.');
      const live = async () => (await sessions.resolve(token))?.principal.id === principalId;
      if (!(await live())) throw new ApplicationError('UNAUTHENTICATED', 401, 'Sign in again.');
      const text = await options.previewPdfText(bytes);
      if (!(await live())) throw new ApplicationError('UNAUTHENTICATED', 401, 'Sign in again.');
      response.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(text);
      return;
    }

    if (url.pathname === '/api/document-capabilities-v2' && options.mixedDocumentUploads) {
      if (method !== 'GET' || url.search)
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      sendJson(
        response,
        200,
        {
          schemaVersion: 2,
          profile: 'mixed-docx-txt-pdf-v1',
          legacy: { available: true, maxInputBytes: 5_242_880 },
          pdf: options.pdfIntakeCapability?.() ?? {
            available: false,
            reason: 'admission-disabled',
          },
        },
        'document-capabilities-v2',
      );
      return;
    }
    const mixedUpload =
      /^\/api\/matters\/([^/]+)\/(?:documents-v2|upload-operations-v2\/([^/]+))$/.exec(
        url.pathname,
      );
    if (mixedUpload && (method === 'POST' || mixedUpload[2])) {
      const [, matter, operation] = mixedUpload;
      const uploads = options.mixedDocumentUploads;
      if (
        !uploads ||
        !matter ||
        !UUID.test(matter) ||
        (operation ? method !== 'GET' || !UUID.test(operation) : method !== 'POST')
      ) {
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      }
      if (url.search)
        throw new ApplicationError('INVALID_INPUT', 400, 'The request parameters are invalid.');
      if (operation) {
        sendJson(
          response,
          200,
          await uploads.reconcile(principalId, matter, operation),
          'ingestion-operation-response-v2',
        );
      } else {
        const input = await jsonBody(request);
        assertContract('upload-document-input-v2', input);
        try {
          const receipt = await uploads.submit(principalId, matter, input);
          sendJson(response, 202, receipt, 'ingestion-response-v2');
        } catch (error) {
          if (error instanceof MixedDocumentUploadInputError)
            throw new ApplicationError(
              'INVALID_INPUT',
              400,
              'The document upload input is invalid.',
            );
          if (!(error instanceof DocumentUploadUnavailable)) throw error;
          sendJson(response, 503, {
            error: {
              code: 'DOCUMENT_UPLOAD_UNAVAILABLE',
              message: 'The requested document intake is unavailable.',
            },
          });
        }
      }
      return;
    }
    const mixedSearch = /^\/api\/matters\/([^/]+)\/source-search-v2$/.exec(url.pathname);
    if (mixedSearch) {
      const matter = mixedSearch[1];
      const reader = options.mixedDocumentReads;
      if (method !== 'POST' || !reader || !matter || !UUID.test(matter) || url.search)
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      const input = await jsonBody(request, 8192);
      assertContract('mixed-source-search-input-v2', input);
      try {
        sendJson(
          response,
          200,
          await reader.search(principalId, matter, input),
          'mixed-source-search-response-v2',
        );
      } catch (error) {
        if (error instanceof MixedSourceSearchQueryError)
          throw new ApplicationError('INVALID_INPUT', 400, 'Enter valid search words.');
        throw error;
      }
      return;
    }
    const pdfPageRoute =
      /^\/api\/matters\/([^/]+)\/documents-v2\/committed\/([^/]+)\/pages\/([1-9][0-9]{0,2})(?:\/(evidence)(?:\/([^/]+))?)?$/.exec(
        url.pathname,
      );
    if (pdfPageRoute) {
      const [, matter, document, page, evidence, evidenceId] = pdfPageRoute;
      const listEvidence = Boolean(evidence && !evidenceId && method === 'GET');
      const after = listEvidence ? url.searchParams.get('after') : null;
      if (after !== null && !UUID.test(after))
        throw new ApplicationError('INVALID_INPUT', 400, 'Invalid evidence cursor.');

      const reader = options.mixedDocumentReads;
      if (
        (method !== 'GET' && !(evidence && !evidenceId && method === 'POST')) ||
        (evidenceId !== undefined && !UUID.test(evidenceId)) ||
        !reader ||
        !matter ||
        !UUID.test(matter) ||
        !document ||
        !UUID.test(document) ||
        Number(page) > 128
      )
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      const extraction = url.searchParams.get('extraction');
      const map = url.searchParams.get('map');
      if (
        [...url.searchParams.keys()].length !== (after === null ? 2 : 3) ||
        !extraction ||
        !UUID.test(extraction) ||
        !map ||
        !/^[a-f0-9]{64}$/u.test(map)
      )
        throw new ApplicationError('INVALID_INPUT', 400, 'The exact page binding is required.');
      const target = {
        documentVersionId: document,
        extractionVersionId: extraction,
        pageMapSha256: map,
        page: Number(page),
      };
      if (evidenceId) {
        sendJson(
          response,
          200,
          await reader.pageEvidence(principalId, matter, target, evidenceId),
          'pdf-page-evidence-response-v2',
        );
      } else if (listEvidence) {
        sendJson(
          response,
          200,
          await reader.listPageEvidence(principalId, matter, target, after ?? undefined),
          'pdf-page-evidence-list-v2',
        );
      } else if (evidence) {
        const input = await jsonBody(request, 4096);
        assertContract('pdf-page-evidence-input-v2', input);
        try {
          sendJson(
            response,
            200,
            await reader.savePageEvidence(principalId, matter, target, input),
            'pdf-page-evidence-response-v2',
          );
        } catch (error) {
          if (error instanceof PdfPageSelectionError)
            throw new ApplicationError(
              'INVALID_INPUT',
              400,
              'The evidence range must fit within the requested PDF page.',
            );
          throw error;
        }
      } else {
        sendJson(
          response,
          200,
          await reader.page(principalId, matter, target),
          'pdf-page-response-v2',
        );
      }
      return;
    }
    const mixedRead =
      /^\/api\/matters\/([^/]+)\/(?:documents-v2(?:\/(committed|retained-intake)\/([^/]+)(\/original)?)?|ingestions-v2\/([^/]+))$/.exec(
        url.pathname,
      );
    if (mixedRead) {
      const [, matter, kind, document, original, job] = mixedRead;
      const reader = options.mixedDocumentReads;
      if (
        method !== 'GET' ||
        !reader ||
        !matter ||
        !UUID.test(matter) ||
        (document && !UUID.test(document)) ||
        (job && !UUID.test(job))
      ) {
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      }
      const list = !document && !job;
      const cursor = url.searchParams.getAll('cursor');
      if (
        [...url.searchParams.keys()].some((key) => key !== 'cursor') ||
        cursor.length > (list ? 1 : 0)
      ) {
        throw new ApplicationError('INVALID_INPUT', 400, 'The request parameters are invalid.');
      }
      if (job) {
        sendJson(
          response,
          200,
          await reader.ingestion(principalId, matter, job),
          'ingestion-job-v2',
        );
      } else if (document && (kind === 'committed' || kind === 'retained-intake')) {
        const ref = { kind, id: document } as const;
        if (original) {
          sendJson(
            response,
            200,
            await reader.original(principalId, matter, ref),
            'original-bytes-response-v2',
          );
        } else {
          sendJson(
            response,
            200,
            await reader.detail(principalId, matter, ref),
            'document-response-v2',
          );
        }
      } else {
        try {
          sendJson(
            response,
            200,
            await reader.list(principalId, matter, cursor[0]),
            'document-list-v2',
          );
        } catch (error) {
          if (error instanceof SourceInventoryCursorError) {
            throw new ApplicationError(
              'INVALID_INPUT',
              400,
              'The source inventory cursor is invalid.',
            );
          }
          throw error;
        }
      }
      return;
    }
    const homeMatch = /^\/api\/matters\/([^/]+)\/home$/.exec(url.pathname);
    if (homeMatch) {
      const matterId = homeMatch[1];
      if (method !== 'GET' || !matterId || !UUID.test(matterId))
        throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      sendJson(response, 200, await workbench.matterHome(principalId, matterId), 'matter-home');
      return;
    }
    if (url.pathname === '/api/matters') {
      if (method === 'GET')
        sendJson(response, 200, await workbench.listMatters(principalId), 'matter-list');
      else {
        const input = await jsonBody(request);
        assertContract('create-matter-input', input);
        sendJson(
          response,
          201,
          await workbench.createMatter(principalId, input),
          'matter-response',
        );
      }
      return;
    }
    const match =
      /^\/api\/matters\/([^/]+)\/documents(?:\/([^/]+)(?:\/(original|evidence)(?:\/([^/]+))?)?)?$/.exec(
        url.pathname,
      );
    const [, matterId, documentId, operation, spanId] = match ?? [];
    if (
      !matterId ||
      !UUID.test(matterId) ||
      (documentId && !UUID.test(documentId)) ||
      (spanId && !UUID.test(spanId))
    ) {
      throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
    }
    if (!documentId) {
      if (method === 'GET')
        sendJson(
          response,
          200,
          await workbench.listDocuments(principalId, matterId),
          'document-list',
        );
      else {
        const input = await jsonBody(request);
        assertContract('upload-document-input', input);
        const bytes = Buffer.from(input.contentBase64, 'base64');
        if (bytes.length === 0 || bytes.length > 5_242_880)
          throw new ApplicationError(
            'DOCUMENT_SIZE',
            413,
            'Upload a nonempty document of at most 5 MiB.',
          );
        if (bytes.toString('base64') !== input.contentBase64)
          throw new ApplicationError('BASE64', 400, 'Invalid document encoding.');
        sendJson(
          response,
          202,
          { job: await ingestions.submit(principalId, matterId, { ...input, bytes }) },
          'ingestion-response',
        );
      }
      return;
    }
    if (!operation && method === 'GET') {
      sendJson(
        response,
        200,
        await workbench.document(principalId, matterId, documentId),
        'document-response',
      );
      return;
    }
    if (operation === 'original' && !spanId && method === 'GET') {
      const original = await workbench.original(principalId, matterId, documentId);
      response.writeHead(200, {
        'Content-Type': original.mediaType,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(original.filename)}`,
      });
      response.end(original.bytes);
      return;
    }
    if (operation === 'evidence') {
      if (method === 'GET' && spanId)
        sendJson(
          response,
          200,
          await workbench.evidence(principalId, matterId, documentId, spanId),
          'evidence-response',
        );
      else if (method === 'GET')
        sendJson(
          response,
          200,
          await workbench.listEvidence(principalId, matterId, documentId),
          'evidence-list',
        );
      else if (!spanId) {
        const input = await jsonBody(request);
        assertContract('create-evidence-input', input);
        sendJson(
          response,
          201,
          await workbench.createEvidence(principalId, matterId, documentId, input),
          'evidence-response',
        );
      } else throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
      return;
    }
    throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
  }

  async function serveStatic(pathname: string, response: ServerResponse) {
    if (!options.webRoot)
      throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      throw new ApplicationError('INVALID_PATH', 400, 'Invalid request path.');
    }
    if (decoded.includes('\0') || decoded.split('/').some((part) => part.startsWith('.')))
      throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
    const root = resolve(options.webRoot);
    const path = resolve(root, `.${decoded === '/' ? '/index.html' : decoded}`);
    if (relative(root, path).startsWith('..'))
      throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
    const info = await stat(path).catch(() => null);
    if (!info?.isFile() || !contentTypes[extname(path)])
      throw new ApplicationError('NOT_FOUND', 404, 'The requested resource is unavailable.');
    response.writeHead(200, { 'Content-Type': contentTypes[extname(path)] });
    response.end(await readFile(path));
  }
  return server;
}
