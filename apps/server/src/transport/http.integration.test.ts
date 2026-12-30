import { MixedDocumentUploads } from '../application/mixed-document-uploads.js';
import { DocumentUploadOperationRepository } from '../infrastructure/postgres/document-upload-repository.js';
import { MixedDocumentReadRepository } from '../infrastructure/postgres/mixed-document-read-repository.js';
import { SourceSearch } from '../application/source-search.js';
import { SourceSearchRepository } from '../infrastructure/postgres/source-search-repository.js';
import {
  PdfIngestionRepository,
  stagePdfIngestionInTransaction,
} from '../infrastructure/postgres/pdf-ingestion-repository.js';
import { ownPdfIntakeRuntime } from '../application/pdf-ingestion-policy.js';
import { authoredPdfIngestion } from '../test-support/pdf-ingestion.js';
import { ReviewTables } from '../application/review-tables.js';
import { ReviewTableRepository } from '../infrastructure/postgres/review-table-repository.js';
import { Tasks } from '../application/tasks.js';
import { TaskRepository } from '../infrastructure/postgres/task-repository.js';
import { ExtractionFidelity } from '../application/extraction-fidelity.js';
import { ExtractionFidelityRepository } from '../infrastructure/postgres/extraction-fidelity-repository.js';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { createServer as createSocketServer } from 'node:net';
import { test } from 'node:test';
import { Reviews } from '../application/reviews.js';
import { ModelReviews } from '../application/model-reviews.js';
import { Assessments } from '../application/assessments.js';
import { AssessmentRepository } from '../infrastructure/postgres/assessment-repository.js';
import {
  planAssessmentDispatch,
  decodeAssessmentResponse,
} from '../infrastructure/models/responses.js';
import { ModelReviewRepository } from '../infrastructure/postgres/model-review-repository.js';
import { ReviewRepository } from '../infrastructure/postgres/review-repository.js';
import { fileURLToPath } from 'node:url';
import { deflateRawSync } from 'node:zlib';
import pg from 'pg';
import {
  parseContract,
  type DocumentDetail,
  type SourceSpan,
} from '@open-legal-workbench/contracts';
import { Workbench } from '../application/workbench.js';
import { DOCX_MEDIA_TYPE, extractDocument } from '../infrastructure/documents/extractor.js';
import { migrate, WorkbenchRepository } from '../infrastructure/postgres/index.js';
import { transaction } from '../infrastructure/postgres/repository.js';
import { createHttpServer } from './http.js';
import { Authentication } from '../infrastructure/identity/index.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { IngestionRepository } from '../infrastructure/postgres/ingestion-repository.js';
import { IngestionWorker } from '../application/ingestion-worker.js';
import { prepareApplicationRole } from '../infrastructure/postgres/application-role.js';
import { startTestOidcIssuer } from '../infrastructure/identity/testing/oidc-issuer.js';

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const originalText = '\ufeffÉire: e\u0301 ≠ é 😀\r\nNotice requires 30 days.\rDone.';
const normalizedText = originalText.replaceAll('\r\n', '\n').replaceAll('\r', '\n');
const quote = 'e\u0301 ≠ é 😀';

// A tiny owned ZIP fixture lets the HTTP test send malicious XML through the real parser.
function unsafeDocx(): Buffer {
  const filename = Buffer.from('word/document.xml');
  const bytes = Buffer.from('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///never-read">]><x>&e;</x>');
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit += 1)
      checksum = (checksum >>> 1) ^ (checksum & 1 ? 0xedb88320 : 0);
  }
  checksum = (checksum ^ 0xffffffff) >>> 0;
  const compressed = deflateRawSync(bytes);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(compressed.length, 18);
  local.writeUInt32LE(bytes.length, 22);
  local.writeUInt16LE(filename.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(checksum, 16);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(bytes.length, 24);
  central.writeUInt16LE(filename.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + filename.length, 12);
  end.writeUInt32LE(local.length + filename.length + compressed.length, 16);
  return Buffer.concat([local, filename, compressed, central, filename, end]);
}

async function availablePort(): Promise<number> {
  const reservation = createSocketServer();
  reservation.listen(0, '127.0.0.1');
  await once(reservation, 'listening');
  const reserved = reservation.address();
  assert.ok(reserved && typeof reserved !== 'string');
  const port = reserved.port;
  await new Promise<void>((accept, reject) =>
    reservation.close((error) => (error ? reject(error) : accept())),
  );
  return port;
}

// A real HTTP request preserves the explicitly supplied Host, unlike fetch's header handling.
async function hostRequest(
  origin: string,
  path: string,
  headers: Record<string, string>,
  method: 'GET' | 'POST' | 'HEAD' = 'GET',
  bodyFormat: 'json' | 'text' = 'json',
): Promise<{ status: number; headers: IncomingHttpHeaders; body: unknown }> {
  return new Promise((accept, reject) => {
    const request = httpRequest(`${origin}${path}`, { method, headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        try {
          accept({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body:
              bodyFormat === 'json'
                ? (JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown)
                : Buffer.concat(chunks).toString('utf8'),
          });
        } catch {
          reject(new Error('HTTP test response was not valid JSON'));
        }
      });
    });
    request.setTimeout(10_000, () => request.destroy(new Error('HTTP test timed out')));
    request.on('error', reject);
    request.end();
  });
}

async function start(pool: pg.Pool, principalId: string, initialCookie = '') {
  const port = await availablePort();
  const origin = `http://127.0.0.1:${port}`;
  const allowedOrigins = new Set<string>();
  allowedOrigins.add(origin);
  const ingestions = new IngestionRepository(pool);
  const worker = new IngestionWorker({
    store: ingestions,
    extract: extractDocument,
    workerId: 'http-test-worker',
  });
  const server = createHttpServer({
    mixedDocumentReads: new MixedDocumentReadRepository(pool),
    mixedDocumentUploads: new MixedDocumentUploads(
      new DocumentUploadOperationRepository(pool),
      new MixedDocumentReadRepository(pool),
    ),
    sourceSearch: new SourceSearch({ store: new SourceSearchRepository(pool) }),
    reviewTables: new ReviewTables({ store: new ReviewTableRepository(pool) }),
    tasks: new Tasks({ store: new TaskRepository(pool) }),
    workbench: new Workbench({
      store: new WorkbenchRepository(pool),
      newId: randomUUID,
      now: () => new Date(),
      sha256,
    }),
    authentication: new Authentication({
      repository: new IdentityRepository(pool),
      localDevelopmentPrincipalId: principalId,
    }),
    ingestions,
    extractionFidelity: new ExtractionFidelity({ store: new ExtractionFidelityRepository(pool) }),
    reviews: new Reviews({ store: new ReviewRepository(pool) }),
    modelReviews: new ModelReviews({
      store: new ModelReviewRepository(pool),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    authenticationMode: 'local-development',
    assessments: new Assessments({
      store: new AssessmentRepository(pool, {
        planDispatch: planAssessmentDispatch,
        decodeReceipt: decodeAssessmentResponse,
      }),
      profiles: [],
      availableDispatchers: new Set(),
    }),
    publicOrigin: origin,
    secureCookies: false,
    allowedOrigins,
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  let cookie = initialCookie;
  async function request(
    path: string,
    options: {
      method?: 'GET' | 'POST';
      body?: unknown;
      authenticated?: boolean;
      origin?: string | null;
      headers?: Record<string, string>;
    } = {},
  ) {
    const headers = new Headers(options.headers);
    if (options.authenticated !== false && cookie) headers.set('Cookie', cookie);
    if (options.origin !== null) headers.set('Origin', options.origin ?? origin);
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    return fetch(`${origin}${path}`, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers,
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      signal: AbortSignal.timeout(10_000),
    });
  }
  async function login() {
    const response = await request('/api/auth/login', { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal(parseContract('auth-login', await response.json()).redirectTo, '/');
    const setCookie = response.headers.get('set-cookie');
    assert.ok(setCookie !== null, 'Session must set a cookie');
    // Boolean assertions keep the session secret out of failure diagnostics.
    assert.ok(setCookie.includes('; HttpOnly'), 'Session cookie must be HttpOnly');
    assert.ok(setCookie.includes('; SameSite=Strict'), 'Session cookie must be SameSite Strict');
    assert.ok(setCookie.includes('; Path=/;'), 'Session cookie must be scoped to the application');
    cookie = setCookie.split(';')[0] ?? '';
    assert.ok(cookie.length > 32, 'Session cookie must contain an unpredictable value');
    const session = parseContract('session', await (await request('/api/session')).json());
    assert.equal(session.principal.id, principalId);
    assert.equal(session.mode, 'local-development');
  }
  async function completeUpload(response: Response): Promise<DocumentDetail> {
    assert.equal(response.status, 202);
    const { job } = parseContract('ingestion-response', await response.json());
    assert.equal(job.status, 'queued');
    assert.ok(await worker.tick());
    const status = parseContract(
      'ingestion-response',
      await (await request(`/api/matters/${job.matterId}/ingestions/${job.id}`)).json(),
    ).job;
    assert.equal(status.status, 'succeeded');
    assert.ok(status.documentId);
    return parseContract(
      'document-response',
      await (await request(`/api/matters/${job.matterId}/documents/${status.documentId}`)).json(),
    ).document;
  }
  async function failedUpload(response: Response): Promise<void> {
    assert.equal(response.status, 202);
    const { job } = parseContract('ingestion-response', await response.json());
    assert.ok(await worker.tick());
    const status = parseContract(
      'ingestion-response',
      await (await request(`/api/matters/${job.matterId}/ingestions/${job.id}`)).json(),
    ).job;
    assert.equal(status.status, 'failed');
    assert.equal(status.errorCode, 'INVALID_DOCUMENT');
    assert.equal(status.documentId, undefined);
  }
  async function error(response: Response, status: number, expectedCode?: string) {
    assert.equal(response.status, status);
    const text = await response.text();
    const token = cookie.slice(cookie.indexOf('=') + 1);
    assert.ok(!token || !text.includes(token), 'Error must not disclose the session token');
    assert.ok(!text.includes(normalizedText), 'Error must not disclose document text');
    assert.ok(
      !/workbench\.|SELECT\s|INSERT\s|postgresql:|Traceback|at\s+file:\/\//i.test(text),
      'Error must not disclose SQL, connection details or stack traces',
    );
    const value: unknown = JSON.parse(text);
    assert.ok(value && typeof value === 'object' && 'error' in value);
    const detail: unknown = value.error;
    assert.ok(detail && typeof detail === 'object' && 'code' in detail && 'message' in detail);
    if (expectedCode !== undefined) assert.equal(detail.code, expectedCode);
  }
  async function close() {
    await new Promise<void>((resolve, reject) => {
      server.close((failure) => (failure ? reject(failure) : resolve()));
      server.closeAllConnections();
    });
  }
  return {
    origin,
    request,
    login,
    error,
    close,
    completeUpload,
    failedUpload,
    sessionCookie: () => cookie,
  };
}

test('HTTP workspace uses real PostgreSQL and Python with authorized immutable evidence', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(
    connectionString,
    'Run through scripts/isolated-postgres.mjs; no default DB is allowed',
  );
  const admin = new pg.Pool({ connectionString });
  const databaseName = `legal_http_test_${randomUUID().replaceAll('-', '')}`;
  const databaseUrl = new URL(connectionString);
  assert.ok(
    ['127.0.0.1', 'localhost', '[::1]'].includes(databaseUrl.hostname),
    'HTTP integration tests require a loopback test database',
  );
  databaseUrl.pathname = `/${databaseName}`;
  let pool: pg.Pool | undefined;
  let applicationPool: pg.Pool | undefined;
  const applicationUrl = new URL(databaseUrl);
  applicationUrl.username = 'legal_workbench_app';
  let api: Awaited<ReturnType<typeof start>> | undefined;
  let databaseCreated = false;
  const principal = {
    id: randomUUID(),
    firmId: randomUUID(),
    displayName: 'Synthetic HTTP Solicitor',
  };
  let matterId = '';
  let textDocument: DocumentDetail | undefined;
  let wordDocument: DocumentDetail | undefined;
  let savedSpan: SourceSpan | undefined;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    pool = new pg.Pool({ connectionString: databaseUrl.toString(), max: 6 });
    await migrate(pool);
    await new WorkbenchRepository(pool).bootstrapDevelopmentIdentity(principal);
    await prepareApplicationRole(pool);
    applicationPool = new pg.Pool({ connectionString: applicationUrl.toString(), max: 8 });
    api = await start(applicationPool, principal.id);

    await t.test(
      'session is required, HttpOnly Strict, and all changes require a trusted origin',
      async () => {
        await api!.error(
          await api!.request('/api/matters', { authenticated: false }),
          401,
          'UNAUTHENTICATED',
        );
        await api!.login();
        const input = { reference: 'CSRF', title: 'Denied change', jurisdiction: 'ireland' };
        await api!.error(
          await api!.request('/api/matters', { body: input, origin: null }),
          403,
          'ORIGIN_DENIED',
        );
        await api!.error(
          await api!.request('/api/matters', { body: input, origin: 'https://evil.invalid' }),
          403,
          'ORIGIN_DENIED',
        );
        await api!.error(
          await api!.request('/api/matters', { headers: { 'Sec-Fetch-Site': 'cross-site' } }),
          403,
          'ORIGIN_DENIED',
        );
        const status = await new Promise<number | undefined>((resolve, reject) => {
          const request = httpRequest(
            `${api!.origin}/api/session`,
            {
              headers: { Host: 'rebound.invalid' },
            },
            (response) => {
              response.resume();
              response.on('end', () => resolve(response.statusCode));
            },
          );
          request.on('error', reject);
          request.end();
        });
        assert.equal(status, 403);
        const list = await api!.request('/api/matters');
        assert.deepEqual(parseContract('matter-list', await list.json()).matters, []);
        assert.equal(list.headers.get('cache-control'), 'no-store');
        assert.equal(list.headers.get('x-content-type-options'), 'nosniff');
      },
    );

    await t.test(
      'local previews support preserved and rewritten loopback Host without opening cross-port CSRF',
      async () => {
        const previewHost = 'localhost:50732';
        const previewOrigin = `http://${previewHost}`;
        const upstreamHost = new URL(api!.origin).host;
        for (const host of [previewHost, upstreamHost]) {
          const headers = {
            Host: host,
            Origin: previewOrigin,
            'Sec-Fetch-Site': 'same-origin',
          };
          const login = await hostRequest(api!.origin, '/api/auth/login', headers, 'POST');
          assert.equal(login.status, 200, `Local preview login with Host ${host}`);
          assert.equal(parseContract('auth-login', login.body).redirectTo, '/');
          const cookie = login.headers['set-cookie']?.[0]?.split(';')[0];
          assert.ok(cookie && cookie.length > 32, 'Preview login must issue an opaque session');
          const session = await hostRequest(api!.origin, '/api/session', {
            ...headers,
            Cookie: cookie,
          });
          assert.equal(session.status, 200);
          assert.equal(parseContract('session', session.body).principal.id, principal.id);
          const logout = await hostRequest(
            api!.origin,
            '/api/auth/logout',
            { ...headers, Cookie: cookie },
            'POST',
          );
          assert.equal(logout.status, 200);
          assert.equal(
            (
              await hostRequest(api!.origin, '/api/session', {
                ...headers,
                Cookie: cookie,
              })
            ).status,
            401,
            'Preview logout must revoke the durable session',
          );
        }
        for (const host of ['127.0.0.1:50733', '[::1]:50734']) {
          const config = await hostRequest(api!.origin, '/api/auth/config', {
            Host: host,
            Origin: `http://${host}`,
          });
          assert.equal(config.status, 200, 'Exact literal loopback origin needs no Fetch Metadata');
        }
        const denied: { name: string; headers: Record<string, string> }[] = [
          {
            name: 'missing Origin despite same-origin Fetch Metadata',
            headers: { Host: previewHost, 'Sec-Fetch-Site': 'same-origin' },
          },
          ...['same-site', 'none', ''].map((fetchSite) => ({
            name: `different loopback port with ${fetchSite || 'missing'} Fetch Metadata`,
            headers: {
              Host: upstreamHost,
              Origin: previewOrigin,
              ...(fetchSite ? { 'Sec-Fetch-Site': fetchSite } : {}),
            },
          })),
          {
            name: 'cross-site request even with exact loopback Origin',
            headers: {
              Host: previewHost,
              Origin: previewOrigin,
              'Sec-Fetch-Site': 'cross-site',
            },
          },
          {
            name: 'non-loopback Host despite same-origin Fetch Metadata',
            headers: {
              Host: 'rebound.invalid:50732',
              Origin: previewOrigin,
              'Sec-Fetch-Site': 'same-origin',
            },
          },
          {
            name: 'non-loopback Origin despite same-origin Fetch Metadata',
            headers: {
              Host: upstreamHost,
              Origin: 'https://evil.invalid',
              'Sec-Fetch-Site': 'same-origin',
            },
          },
          {
            name: 'forwarded headers cannot authorize an actual untrusted Host',
            headers: {
              Host: 'rebound.invalid:50732',
              Origin: previewOrigin,
              'Sec-Fetch-Site': 'same-origin',
              'X-Forwarded-Host': previewHost,
              'X-Forwarded-Proto': 'http',
              Forwarded: `host=${previewHost};proto=http`,
            },
          },
          {
            name: 'forwarded headers cannot authorize an actual untrusted Origin',
            headers: {
              Host: upstreamHost,
              Origin: 'https://evil.invalid',
              'Sec-Fetch-Site': 'same-origin',
              'X-Forwarded-Host': previewHost,
              'X-Forwarded-Origin': previewOrigin,
            },
          },
        ];
        for (const scenario of denied) {
          const response = await hostRequest(
            api!.origin,
            '/api/auth/login',
            scenario.headers,
            'POST',
          );
          assert.equal(response.status, 403, scenario.name);
          assert.equal(response.headers['set-cookie'], undefined, scenario.name);
        }
      },
    );

    await t.test(
      'matter input rejects unsupported jurisdictions and unknown fields, then creates a valid matter',
      async () => {
        const input = {
          reference: 'SYN-HTTP',
          title: 'Synthetic HTTP matter',
          jurisdiction: 'ireland',
        };
        await api!.error(
          await api!.request('/api/matters', {
            body: { ...input, jurisdiction: 'united-kingdom' },
          }),
          400,
          'INVALID_INPUT',
        );
        await api!.error(
          await api!.request('/api/matters', { body: { ...input, principalId: randomUUID() } }),
          400,
          'INVALID_INPUT',
        );
        const response = await api!.request('/api/matters', { body: input });
        assert.equal(response.status, 201);
        const result = parseContract('matter-response', await response.json());
        matterId = result.matter.id;
        assert.equal(result.matter.jurisdiction, 'ireland');
        await api!.error(await api!.request('/api/matters', { body: input }), 409, 'CONFLICT');
        const list = await api!.request('/api/matters');
        assert.equal(parseContract('matter-list', await list.json()).matters.length, 1);
      },
    );

    await t.test(
      'matter home distinguishes an empty authorized workspace from unavailable resources',
      async () => {
        const path = `/api/matters/${matterId}/home`;
        await api!.error(
          await api!.request(path, { authenticated: false }),
          401,
          'UNAUTHENTICATED',
        );
        for (const unavailable of [randomUUID(), 'not-an-id'])
          await api!.error(
            await api!.request(`/api/matters/${unavailable}/home`),
            404,
            'NOT_FOUND',
          );
        await api!.error(await api!.request(path, { method: 'POST', body: {} }), 404, 'NOT_FOUND');
        const response = await api!.request(path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        const home = parseContract('matter-home', await response.json());
        assert.equal(home.matter.id, matterId);
        assert.equal(home.scope, 'current-principal-authorized-rows');
        assert.equal(home.limit, 5);
        assert.ok(Number.isFinite(Date.parse(home.observedAt)));
        for (const resources of [home.files, home.reviews, home.ingestions])
          assert.deepEqual(resources, { total: 0, items: [] });
      },
    );

    await t.test(
      'plaintext extraction preserves exact Unicode with independent original and text hashes',
      async () => {
        const original = Buffer.from(originalText);
        const response = await api!.request(`/api/matters/${matterId}/documents`, {
          body: {
            filename: 'owned-unicode.txt',
            mediaType: 'text/plain',
            contentBase64: original.toString('base64'),
          },
        });
        textDocument = await api!.completeUpload(response);
        assert.equal(textDocument.extractionVersion.normalizedText, normalizedText);
        assert.equal(textDocument.documentVersion.contentSha256, sha256(original));
        assert.equal(
          textDocument.extractionVersion.textSha256,
          sha256(Buffer.from(normalizedText)),
        );
        assert.notEqual(textDocument.documentVersion.id, textDocument.extractionVersion.id);
        assert.equal(
          textDocument.extractionVersion.extractorId,
          'open-legal-workbench-stdlib-text',
        );
        const download = await api!.request(
          `/api/matters/${matterId}/documents/${textDocument.id}/original`,
        );
        assert.equal(download.status, 200);
        assert.ok(download.headers.get('content-disposition')?.startsWith('attachment;'));
        const downloaded = Buffer.from(await download.arrayBuffer());
        assert.deepEqual(downloaded, original);
        assert.equal(sha256(downloaded), textDocument.documentVersion.contentSha256);
      },
    );

    await t.test(
      'a generated real DOCX passes HTTP, Python and database and carries text-only warnings',
      async () => {
        const script = fileURLToPath(
          new URL('../../../../scripts/create-synthetic-docx.py', import.meta.url),
        );
        const original = execFileSync('/usr/bin/python3', ['-I', '-B', script], {
          cwd: '/',
          env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8' },
          maxBuffer: 64 * 1024,
        });
        const response = await api!.request(`/api/matters/${matterId}/documents`, {
          body: {
            filename: 'owned-example.docx',
            mediaType: DOCX_MEDIA_TYPE,
            contentBase64: original.toString('base64'),
          },
        });
        wordDocument = await api!.completeUpload(response);
        assert.ok(
          wordDocument.extractionVersion.normalizedText.includes(
            'Éire Example Ltd requires 30 days’ notice. 😀',
          ),
        );
        assert.ok(
          wordDocument.warnings.includes('TEXT_ONLY_EXTRACTION_NO_LAYOUT_OR_PAGE_COORDINATES'),
        );
        assert.equal(wordDocument.documentVersion.contentSha256, sha256(original));
        const listing = await api!.request(`/api/matters/${matterId}/documents`);
        const documents = parseContract('document-list', await listing.json()).documents;
        assert.equal(documents.length, 2);
        assert.ok(documents.every((document) => !('extractionVersion' in document)));
      },
    );

    await t.test(
      'content search uses private bounded bodies and exact ordinary evidence capture',
      async () => {
        const created = await api!.request('/api/matters', {
          body: {
            reference: 'SEARCH-HTTP',
            title: 'Owned private search HTTP',
            jurisdiction: 'ireland',
          },
        });
        assert.equal(created.status, 201);
        const matterId = parseContract('matter-response', await created.json()).matter.id;
        const textDocument = await api!.completeUpload(
          await api!.request(`/api/matters/${matterId}/documents`, {
            body: {
              filename: 'owned-search-http.txt',
              mediaType: 'text/plain',
              contentBase64: Buffer.from(originalText).toString('base64'),
            },
          }),
        );
        const path = `/api/matters/${matterId}/source-search`;
        await api!.error(
          await api!.request(path, { body: { query: 'notice' }, authenticated: false }),
          401,
          'UNAUTHENTICATED',
        );
        await api!.error(
          await api!.request(path, {
            body: { query: 'notice' },
            origin: 'https://untrusted.invalid',
          }),
          403,
          'ORIGIN_DENIED',
        );
        await api!.error(await api!.request(path), 405, 'METHOD');
        await api!.error(
          await api!.request(`${path}?query=notice`, { body: { query: 'notice' } }),
          400,
          'SOURCE_SEARCH_INVALID_QUERY',
        );
        await api!.error(
          await api!.request(path, { body: { query: 'notice', principalId: randomUUID() } }),
          400,
          'INVALID_INPUT',
        );
        await api!.error(
          await api!.request(path, { body: { query: '!!!' } }),
          400,
          'SOURCE_SEARCH_INVALID_QUERY',
        );
        await api!.error(
          await api!.request(path, { body: { query: 'x'.repeat(5000) } }),
          413,
          'BODY_LIMIT',
        );
        await api!.error(
          await api!.request(`/api/matters/${randomUUID()}/source-search`, {
            body: { query: 'notice' },
          }),
          404,
          'NOT_FOUND',
        );
        const store = new SourceSearchRepository(applicationPool!);
        const initialResponse = await api!.request(path, { body: { query: 'notice' } });
        assert.equal(initialResponse.headers.get('cache-control'), 'no-store');
        const initial = parseContract('source-search-response', await initialResponse.json());
        assert.equal(initial.coverage.pending, 1);
        while (await store.rebuildNext()) {
          /* complete only this isolated corpus */
        }
        const response = await api!.request(path, { body: { query: 'notice' } });
        assert.equal(response.status, 200);
        const found = parseContract('source-search-response', await response.json());
        assert.equal(found.coverage.ready, 1);
        const hit = found.items.find((item) => item.documentVersionId === textDocument.id);
        assert.ok(hit);
        assert.equal(hit.extractionVersionId, textDocument.extractionVersion.id);
        assert.equal(hit.extractionTextSha256, textDocument.extractionVersion.textSha256);
        assert.equal(hit.quote, normalizedText);
        const saved = await api!.request(
          `/api/matters/${matterId}/documents/${hit.documentVersionId}/evidence`,
          { body: { startByte: hit.startByte, endByte: hit.endByte } },
        );
        assert.equal(saved.status, 201);
        const span = parseContract('evidence-response', await saved.json()).evidence;
        assert.equal(span.quote, hit.quote);
        assert.equal(span.quoteSha256, hit.quoteSha256);
        assert.equal(span.extractionVersionId, hit.extractionVersionId);
        const reopened = await api!.request(
          `/api/matters/${matterId}/documents/${hit.documentVersionId}/evidence/${span.id}`,
        );
        assert.equal(reopened.status, 200);
        assert.deepEqual(parseContract('evidence-response', await reopened.json()).evidence, span);
      },
    );

    await t.test(
      'v2 upload replay reconciles one durable job and refuses unavailable PDF runtime',
      async () => {
        const created = await api!.request('/api/matters', {
          body: {
            reference: 'UPLOAD-V2-HTTP',
            title: 'Owned upload recovery HTTP',
            jurisdiction: 'ireland',
          },
        });
        assert.equal(created.status, 201);
        const { matter } = parseContract('matter-response', await created.json());
        const base = `/api/matters/${matter.id}`;
        const operationId = randomUUID();
        const recovery = `${base}/upload-operations-v2/${operationId}`;
        const absent = await api!.request(recovery);
        assert.equal(absent.status, 200);
        assert.equal(
          parseContract('ingestion-operation-response-v2', await absent.json()).outcome.kind,
          'not-staged',
        );
        const upload = {
          schemaVersion: 2,
          profile: 'mixed-docx-txt-pdf-v1',
          operationId,
          intakeProfile: 'docx-txt-intake-v1',
          mediaType: 'text/plain',
          filename: 'owned-recovery.txt',
          contentBase64: Buffer.from('Owned notice.').toString('base64'),
        };
        const first = await api!.request(`${base}/documents-v2`, { body: upload });
        assert.equal(first.status, 202);
        const staged = parseContract('ingestion-response-v2', await first.json());
        assert.equal(staged.replay, false);
        const uppercaseBase = `/api/matters/${matter.id.toUpperCase()}`;
        const again = await api!.request(`${uppercaseBase}/documents-v2`, { body: upload });
        assert.equal(again.status, 202);
        const replay = parseContract('ingestion-response-v2', await again.json());
        assert.equal(replay.replay, true);
        assert.equal(replay.job.id, staged.job.id);
        const recovered = await api!.request(
          `${uppercaseBase}/upload-operations-v2/${operationId.toUpperCase()}`,
        );
        assert.equal(recovered.status, 200);
        const { outcome } = parseContract(
          'ingestion-operation-response-v2',
          await recovered.json(),
        );
        assert.ok(outcome.kind === 'staged');
        assert.equal(outcome.job.id, staged.job.id);
        const collision = await api!.request(`${base}/documents-v2`, {
          body: { ...upload, filename: 'changed.txt' },
        });
        assert.equal(collision.status, 409);
        const pdfId = randomUUID();
        const denied = await api!.request(`${base}/documents-v2`, {
          body: {
            ...upload,
            operationId: pdfId,
            intakeProfile: 'native-pdf-intake-v1',
            mediaType: 'application/pdf',
            filename: 'owned.pdf',
            configurationSha256: 'a'.repeat(64),
          },
        });
        await api!.error(denied, 503, 'DOCUMENT_UPLOAD_UNAVAILABLE');
        const unavailable = await api!.request(`${base}/upload-operations-v2/${pdfId}`);
        assert.equal(unavailable.status, 200);
        assert.equal(
          parseContract('ingestion-operation-response-v2', await unavailable.json()).outcome.kind,
          'not-staged',
        );
        const cancelled = await api!.request(`${base}/ingestions/${staged.job.id}/cancel`, {
          body: {},
        });
        assert.equal(cancelled.ok, true);
      },
    );

    await t.test(
      'legacy collection and direct reads refuse only authorized out-of-profile sources',
      async () => {
        const created = await api!.request('/api/matters', {
          body: {
            reference: 'SEARCH-PROFILE-HTTP',
            title: 'Owned source profile HTTP',
            jurisdiction: 'ireland',
          },
        });
        assert.equal(created.status, 201);
        const { matter } = parseContract('matter-response', await created.json());
        const base = `/api/matters/${matter.id}`;
        const path = `${base}/source-search`;
        const before = await api!.request(path, { body: { query: 'notice' } });
        assert.equal(before.status, 200);
        assert.equal(
          parseContract('source-search-response', await before.json()).coverage.total,
          0,
        );
        const legacy = await api!.completeUpload(
          await api!.request(`${base}/documents`, {
            body: {
              filename: 'owned-profile-legacy.txt',
              mediaType: 'text/plain',
              contentBase64: Buffer.from(originalText).toString('base64'),
            },
          }),
        );
        const pdf = authoredPdfIngestion();
        await transaction(applicationPool!, (client) =>
          stagePdfIngestionInTransaction(client, principal.id, matter.id, pdf.staging),
        );
        const job = `${base}/ingestions/${pdf.staging.id}`;
        const docsV2 = `${base}/documents-v2`;
        const intakeV2 = `${docsV2}/retained-intake/${pdf.staging.id}`;
        const sourceV2 = `${docsV2}/committed/${pdf.staging.documentVersionId}`;
        const jobV2 = `${base}/ingestions-v2/${pdf.staging.id}`;
        const pendingV2 = await api!.request(intakeV2);
        assert.equal(pendingV2.status, 200);
        assert.equal(pendingV2.headers.get('cache-control'), 'no-store');
        assert.equal(
          parseContract('document-response-v2', await pendingV2.json()).document.kind,
          'retained-intake',
        );
        const pendingJob = await api!.request(jobV2);
        assert.equal(pendingJob.status, 200);
        assert.equal(parseContract('ingestion-job-v2', await pendingJob.json()).status, 'queued');
        await api!.error(await api!.request(`${docsV2}?cursor=!invalid`), 400, 'INVALID_INPUT');
        await api!.error(await api!.request(`${docsV2}?cursor=a&cursor=b`), 400, 'INVALID_INPUT');
        await api!.error(await api!.request(`${intakeV2}?cursor=a`), 400, 'INVALID_INPUT');
        const source = `${base}/documents/${pdf.staging.documentVersionId}`;
        const refusal = async (response: Response) => {
          assert.equal(response.status, 409);
          assert.equal(response.headers.get('cache-control'), 'no-store');
          assert.deepEqual(await response.json(), {
            error: {
              code: 'SOURCE_PROFILE_UNSUPPORTED',
              message:
                'This matter has sources outside this collection profile. Use the mixed-source view.',
            },
          });
        };

        await refusal(await api!.request(path, { body: { query: 'notice' } }));
        for (const route of [`${base}/documents`, `${base}/home`, `${base}/ingestions`, job])
          await refusal(await api!.request(route));
        await refusal(await api!.request(`${job}/cancel`, { body: {} }));
        const pending = await pool!.query<{ state: string }>(
          "SELECT snapshot->>'status' AS state FROM workbench.execution_runs WHERE id=$1",
          [pdf.staging.id],
        );
        assert.equal(pending.rows[0]?.state, 'queued');
        const setMembership = (active: boolean) =>
          pool!.query(
            'UPDATE workbench.matter_memberships SET active=$1 WHERE matter_id=$2 AND principal_id=$3',
            [active, matter.id, principal.id],
          );
        await setMembership(false);
        try {
          await api!.error(await api!.request(`${job}/cancel`, { body: {} }), 404, 'NOT_FOUND');
          const untouched = await pool!.query<{ state: string; cancelled: boolean }>(
            `SELECT snapshot->>'status' AS state,EXISTS(
              SELECT 1 FROM workbench.outbox WHERE aggregate_id=$1 AND event_type='ingestion.cancelled'
            ) AS cancelled FROM workbench.execution_runs WHERE id=$1`,
            [pdf.staging.id],
          );
          assert.deepEqual(untouched.rows, [{ state: 'queued', cancelled: false }]);
        } finally {
          await setMembership(true);
        }
        await api!.error(await api!.request(source), 404, 'NOT_FOUND');
        assert.equal((await api!.request(`${base}/documents/${legacy.id}`)).status, 200);
        const held = await pool!.connect();
        try {
          await held.query('BEGIN');
          await held.query('SELECT id FROM workbench.execution_runs WHERE id=$1 FOR UPDATE', [
            pdf.staging.id,
          ]);
          await api!.error(await api!.request(`${base}/home`), 503, 'SOURCE_PROFILE_UNAVAILABLE');
        } finally {
          await held.query('ROLLBACK');
          held.release();
        }

        const runtime = ownPdfIntakeRuntime({
          configurationSha256: pdf.result.configurationSha256,
          isAvailable: () => true,
          withdraw: () => {},
          quarantine: () => {},
          extract: () => Promise.reject(new Error('Authored HTTP storage-state fixture')),
        });
        const intake = new PdfIngestionRepository(applicationPool!, runtime);
        const lease = await intake.claim('owned-profile-http', 20_000);
        assert.equal(lease?.jobId, pdf.staging.id);
        assert.ok(lease);
        await intake.complete(lease, {
          intakeProfile: 'native-pdf-intake-v1',
          extraction: pdf.result,
        });
        const exactV2 = await api!.request(sourceV2);
        assert.equal(exactV2.status, 200);
        const detail = parseContract('document-response-v2', await exactV2.json()).document;
        assert.ok(detail.kind === 'committed');
        assert.ok(detail.representation.state === 'pdf-page-text');
        const { pageMap, extractionVersion } = detail.representation;
        const query = extractionVersion.normalizedText.match(/\p{L}{3,}/u)?.[0];
        assert.ok(query);
        const queryV2 = { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1', query };
        const searchV2 = await api!.request(`${base}/source-search-v2`, { body: queryV2 });
        assert.equal(searchV2.status, 200);
        const pdfHit = parseContract(
          'mixed-source-search-response-v2',
          await searchV2.json(),
        ).items.find((hit) => hit.documentVersionId === pdf.staging.documentVersionId);
        assert.ok(pdfHit?.location.kind === 'pdf-page');
        assert.equal(pdfHit.location.pageMapSha256, pageMap.sha256);
        const hitPage = pageMap.pages[pdfHit.location.page - 1];
        assert.ok(
          hitPage && pdfHit.startByte >= hitPage.startByte && pdfHit.endByte <= hitPage.endByte,
        );
        const laterSearch = await api!.request(`${base}/source-search-v2`, {
          body: { ...queryV2, query: 'clause' },
        });
        assert.equal(laterSearch.status, 200);
        const laterHit = parseContract(
          'mixed-source-search-response-v2',
          await laterSearch.json(),
        ).items.find((hit) => hit.documentVersionId === pdf.staging.documentVersionId);
        assert.ok(
          laterHit?.location.kind === 'pdf-page' &&
            laterHit.location.page > 1 &&
            laterHit.startByte > 0,
        );
        const pageTarget = `${sourceV2}/pages/1?extraction=${extractionVersion.id}&map=${pageMap.sha256}`;
        const page = await api!.request(pageTarget);
        assert.equal(page.status, 200);
        assert.equal(page.headers.get('cache-control'), 'no-store');
        const exact = parseContract('pdf-page-response-v2', await page.json());
        assert.equal(exact.pageMapSha256, pageMap.sha256);
        assert.equal(exact.original.documentVersion.id, pdf.staging.documentVersionId);
        assert.deepEqual(exact.page, pageMap.pages[0]);
        assert.equal(
          exact.canonicalText,
          Buffer.from(extractionVersion.normalizedText)
            .subarray(exact.page.startByte, exact.page.endByte)
            .toString('utf8'),
        );
        await api!.error(
          await api!.request(pageTarget.replace(pageMap.sha256, '0'.repeat(64))),
          409,
          'CONFLICT',
        );
        await api!.error(
          await api!.request(pageTarget + '&map=' + pageMap.sha256),
          400,
          'INVALID_INPUT',
        );
        const evidenceUrl = `${sourceV2}/pages/1/evidence?extraction=${extractionVersion.id}&map=${pageMap.sha256}`;
        const operationId = randomUUID();
        const selection = {
          schemaVersion: 2,
          profile: 'mixed-docx-txt-pdf-v1',
          operationId,
          startByte: exact.page.startByte,
          endByte: exact.page.endByte,
        };
        const saves = await Promise.all([
          api!.request(evidenceUrl, { body: selection }),
          api!.request(evidenceUrl, { body: selection }),
        ]);
        for (const response of saves) assert.equal(response.status, 200);
        const [firstEvidence, repeatEvidence] = await Promise.all(
          saves.map(async (response) =>
            parseContract('pdf-page-evidence-response-v2', await response.json()),
          ),
        );
        assert.ok(firstEvidence);
        assert.deepEqual(firstEvidence, repeatEvidence);
        assert.notEqual(firstEvidence.span.id, operationId);
        assert.equal(firstEvidence.span.quote, exact.canonicalText);
        assert.equal(firstEvidence.pageMapSha256, exact.pageMapSha256);
        const savedUrl = `${sourceV2}/pages/1/evidence/${firstEvidence.span.id}?extraction=${extractionVersion.id}&map=${pageMap.sha256}`;
        await api!.error(
          await api!.request(
            `${sourceV2}/pages/1/evidence/${operationId}?extraction=${extractionVersion.id}&map=${pageMap.sha256}`,
          ),
          404,
          'NOT_FOUND',
        );
        const secondSave = await api!.request(evidenceUrl, {
          body: { ...selection, operationId: firstEvidence.span.id },
        });
        assert.equal(secondSave.status, 200);
        const secondEvidence = parseContract(
          'pdf-page-evidence-response-v2',
          await secondSave.json(),
        );
        assert.notEqual(secondEvidence.span.id, firstEvidence.span.id);
        const savedIds = [firstEvidence.span.id, secondEvidence.span.id];
        for (let index = 0; index < 19; index += 1) {
          const receipt = await api!.request(evidenceUrl, {
            body: { ...selection, operationId: randomUUID() },
          });
          assert.equal(receipt.status, 200);
          savedIds.push(
            parseContract('pdf-page-evidence-response-v2', await receipt.json()).span.id,
          );
        }
        const listedEvidence = await api!.request(evidenceUrl);
        assert.equal(listedEvidence.status, 200);
        const pageEvidence = parseContract(
          'pdf-page-evidence-list-v2',
          await listedEvidence.json(),
        );
        assert.equal(pageEvidence.items.length, 20);
        assert.equal(pageEvidence.next, pageEvidence.items.at(-1)?.id);
        const afterEvidence = await api!.request(`${evidenceUrl}&after=${pageEvidence.next}`);
        assert.equal(afterEvidence.status, 200);
        const lastEvidence = parseContract('pdf-page-evidence-list-v2', await afterEvidence.json());
        assert.equal(lastEvidence.items.length, 1);
        assert.equal(lastEvidence.next, null);
        assert.deepEqual(
          [...pageEvidence.items, ...lastEvidence.items].map((item) => item.id),
          savedIds.sort(),
        );
        await api!.error(await api!.request(`${evidenceUrl}&after=invalid`), 400, 'INVALID_INPUT');
        await api!.error(
          await api!.request(`${evidenceUrl}&after=${operationId}&after=${operationId}`),
          400,
          'INVALID_INPUT',
        );
        const restoredEvidence = await api!.request(savedUrl);
        assert.equal(restoredEvidence.status, 200);
        assert.deepEqual(
          parseContract('pdf-page-evidence-response-v2', await restoredEvidence.json()),
          firstEvidence,
        );
        await api!.error(
          await api!.request(evidenceUrl, {
            body: { ...selection, endByte: selection.endByte + 1 },
          }),
          400,
          'INVALID_INPUT',
        );
        const originalV2 = await api!.request(`${sourceV2}/original`);
        assert.equal(originalV2.status, 200);
        assert.deepEqual(
          Buffer.from(
            parseContract('original-bytes-response-v2', await originalV2.json()).contentBase64,
            'base64',
          ),
          pdf.originalBytes,
        );
        const completedJob = await api!.request(jobV2);
        assert.equal(completedJob.status, 200);
        assert.equal(
          parseContract('ingestion-job-v2', await completedJob.json()).status,
          'succeeded',
        );
        const routes = [
          source,
          `${source}/original`,
          `${source}/evidence`,
          `${source}/evidence/${randomUUID()}`,
        ];
        for (const route of [...routes, `${base}/home`, `${base}/documents`, job])
          await refusal(await api!.request(route));
        await refusal(
          await api!.request(`${source}/evidence`, { body: { startByte: 0, endByte: 1 } }),
        );
        const exactLegacy = await api!.request(`${base}/documents/${legacy.id}/original`);
        assert.equal(exactLegacy.status, 200);
        assert.deepEqual(Buffer.from(await exactLegacy.arrayBuffer()), Buffer.from(originalText));
        const raw = new WorkbenchRepository(applicationPool!);
        assert.deepEqual(
          Buffer.from(
            (await raw.getOriginalBytes(principal.id, matter.id, pdf.staging.documentVersionId))!,
          ),
          pdf.originalBytes,
        );

        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
          [pdf.staging.documentVersionId, principal.id],
        );
        for (const route of [
          sourceV2,
          `${sourceV2}/original`,
          intakeV2,
          `${intakeV2}/original`,
          jobV2,
        ])
          await api!.error(await api!.request(route), 404, 'NOT_FOUND');
        const visible = await api!.request(docsV2);
        assert.equal(visible.status, 200);
        const mixed = parseContract('document-list-v2', await visible.json());
        assert.equal(mixed.documents.length, 1);
        const only = mixed.documents[0];
        assert.ok(only?.kind === 'committed');
        assert.equal(only.original.documentVersion.id, legacy.id);
        await api!.error(await api!.request(pageTarget), 404, 'NOT_FOUND');
        await api!.error(await api!.request(savedUrl), 404, 'NOT_FOUND');
        await api!.error(await api!.request(evidenceUrl), 404, 'NOT_FOUND');
        await api!.error(
          await api!.request(evidenceUrl, { body: { ...selection, operationId: randomUUID() } }),
          404,
          'NOT_FOUND',
        );
        const deniedSearch = await api!.request(`${base}/source-search-v2`, { body: queryV2 });
        assert.equal(deniedSearch.status, 200);
        const publicScope = parseContract(
          'mixed-source-search-response-v2',
          await deniedSearch.json(),
        );
        assert.equal(publicScope.coverage.total, 1);
        assert.ok(
          publicScope.items.every((hit) => hit.documentVersionId !== pdf.staging.documentVersionId),
        );
        for (const route of [...routes, job])
          await api!.error(await api!.request(route), 404, 'NOT_FOUND');
        const home = parseContract(
          'matter-home',
          await (await api!.request(`${base}/home`)).json(),
        );
        assert.equal(home.files.total, 1);
        assert.equal(home.ingestions.total, 1);
        assert.deepEqual(
          home.files.items.map((file) => file.id),
          [legacy.id],
        );
        const list = parseContract(
          'document-list',
          await (await api!.request(`${base}/documents`)).json(),
        );
        assert.deepEqual(
          list.documents.map((file) => file.id),
          [legacy.id],
        );
        const jobs = parseContract(
          'ingestion-list',
          await (await api!.request(`${base}/ingestions`)).json(),
        );
        assert.deepEqual(
          jobs.jobs.map((item) => item.documentId),
          [legacy.id],
        );
      },
    );

    await t.test(
      'mixed Search reports unsupported words in coverage without hiding other originals',
      async () => {
        const created = await api!.request('/api/matters', {
          body: {
            reference: 'PDF-SEARCH-COVERAGE',
            title: 'Owned mixed search coverage',
            jurisdiction: 'ireland',
          },
        });
        assert.equal(created.status, 201);
        const { matter } = parseContract('matter-response', await created.json());
        const base = `/api/matters/${matter.id}`;
        const store = async (filename: string, text: string) =>
          api!.completeUpload(
            await api!.request(`${base}/documents`, {
              body: {
                filename,
                mediaType: 'text/plain',
                contentBase64: Buffer.from(text).toString('base64'),
              },
            }),
          );
        const normal = await store('owned-searchable.txt', 'A notice with searchable text.');
        await store('owned-long-token.txt', 'x'.repeat(1_100));
        const result = await api!.request(`${base}/source-search-v2`, {
          body: { schemaVersion: 2, profile: 'mixed-docx-txt-pdf-v1', query: 'notice' },
        });
        assert.equal(result.status, 200);
        const parsed = parseContract('mixed-source-search-response-v2', await result.json());
        assert.deepEqual(parsed.coverage, { total: 2, searchable: 1, unavailable: 1 });
        assert.deepEqual(
          parsed.items.map((hit) => hit.documentVersionId),
          [normal.id],
        );
      },
    );

    await t.test(
      'matter home bounds actual authorized resources and preserves complete source-lineage restrictions',
      async () => {
        const created = await api!.request('/api/matters', {
          body: {
            reference: 'SYN-HOME',
            title: 'Owned matter home fixture',
            jurisdiction: 'ireland',
          },
        });
        assert.equal(created.status, 201);
        const homeMatter = parseContract('matter-response', await created.json()).matter;
        const path = `/api/matters/${homeMatter.id}/home`;
        const files: DocumentDetail[] = [];
        const reviewIds: string[] = [];
        for (let index = 0; index < 7; index += 1) {
          files.push(
            await api!.completeUpload(
              await api!.request(`/api/matters/${homeMatter.id}/documents`, {
                body: {
                  filename: `home-${String(index)}.txt`,
                  mediaType: 'text/plain',
                  contentBase64: Buffer.from(
                    `Owned home fixture ${String(index)}: Éire 😀.`,
                  ).toString('base64'),
                },
              }),
            ),
          );
          const reviewed = await api!.request(`/api/matters/${homeMatter.id}/reviews`, {
            body: {
              title: `Home review ${String(index)}`,
              // Every case depends on both the first and latest source: retaining ownership or
              // one readable cited input must never preserve the case after the other is revoked.
              documentIds: [...new Set([files[0]!.id, files[index]!.id])],
            },
          });
          assert.equal(reviewed.status, 201);
          reviewIds.push(parseContract('review-response', await reviewed.json()).review.review.id);
        }
        const read = async () => {
          const response = await api!.request(path);
          assert.equal(response.status, 200);
          return parseContract('matter-home', await response.json());
        };
        const initial = await read();
        assert.deepEqual(
          initial.files.items.map((file) => file.id),
          files
            .slice(-5)
            .reverse()
            .map((file) => file.id),
        );
        assert.deepEqual(
          initial.reviews.items.map((review) => review.id),
          reviewIds.slice(-5).reverse(),
        );
        assert.equal(initial.files.total, 7);
        assert.equal(initial.reviews.total, 7);
        assert.equal(initial.ingestions.total, 7);
        assert.equal(initial.ingestions.items.length, 5);
        assert.ok(initial.ingestions.items.every((job) => job.status === 'succeeded'));
        assert.ok(initial.files.items.every((file) => !('extractionVersion' in file)));
        assert.ok(initial.reviews.items.every((review) => review.matterId === homeMatter.id));

        // Another current matter member sees its readable source, but no other subject's jobs,
        // inaccessible source counts, or reviews depending on additional inputs.
        const colleague = randomUUID();
        await pool!.query(
          'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
          [colleague, principal.firmId, 'Owned home colleague'],
        );
        await pool!.query(
          'INSERT INTO workbench.matter_memberships(matter_id,principal_id,firm_id) VALUES($1,$2,$3)',
          [homeMatter.id, colleague, principal.firmId],
        );
        await pool!.query(
          'INSERT INTO workbench.document_access(document_version_id,matter_id,principal_id,firm_id) VALUES($1,$2,$3,$4)',
          [files[6]!.id, homeMatter.id, colleague, principal.firmId],
        );
        const colleagueApi = await start(applicationPool!, colleague);
        try {
          await colleagueApi.login();
          const response = await colleagueApi.request(path);
          assert.equal(response.status, 200);
          const home = parseContract('matter-home', await response.json());
          assert.equal(home.files.total, 1);
          assert.deepEqual(
            home.files.items.map((file) => file.id),
            [files[6]!.id],
          );
          assert.deepEqual(home.reviews, { total: 0, items: [] });
          assert.deepEqual(home.ingestions, { total: 0, items: [] });
          await pool!.query(
            'UPDATE workbench.matter_memberships SET active=false WHERE matter_id=$1 AND principal_id=$2',
            [homeMatter.id, colleague],
          );
          await colleagueApi.error(await colleagueApi.request(path), 404, 'NOT_FOUND');
        } finally {
          await colleagueApi.close();
        }

        // Source revocation filters both the count and bounded list, including all authored cases
        // and the completed ingestion receipt that would otherwise reveal the original filename.
        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
          [files[0]!.id, principal.id],
        );
        const restricted = await read();
        assert.equal(restricted.files.total, 6);
        assert.equal(restricted.ingestions.total, 6);
        assert.deepEqual(restricted.reviews, { total: 0, items: [] });
        assert.ok(!restricted.files.items.some((file) => file.id === files[0]!.id));
        assert.ok(!restricted.ingestions.items.some((job) => job.documentId === files[0]!.id));
        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE matter_id=$1 AND principal_id=$2',
          [homeMatter.id, principal.id],
        );
        const unreadable = await read();
        for (const resources of [unreadable.files, unreadable.reviews, unreadable.ingestions])
          assert.deepEqual(resources, { total: 0, items: [] });

        // Pending/failed work is subject-owned staged input, not an inaccessible completed source.
        const queuedResponse = await api!.request(`/api/matters/${homeMatter.id}/documents`, {
          body: {
            filename: 'pending-home.txt',
            mediaType: 'text/plain',
            contentBase64: Buffer.from('Owned pending home input.').toString('base64'),
          },
        });
        const queued = parseContract('ingestion-response', await queuedResponse.json()).job;
        assert.deepEqual(
          (await read()).ingestions.items.map((job) => job.status),
          ['queued'],
        );
        await api!.request(`/api/matters/${homeMatter.id}/ingestions/${queued.id}/cancel`, {
          method: 'POST',
          body: {},
        });
        assert.deepEqual(
          (await read()).ingestions.items.map((job) => job.status),
          ['cancelled'],
        );
        await api!.failedUpload(
          await api!.request(`/api/matters/${homeMatter.id}/documents`, {
            body: {
              filename: 'failed-home.txt',
              mediaType: 'text/plain',
              contentBase64: Buffer.from([0xff]).toString('base64'),
            },
          }),
        );
        const staged = await read();
        assert.equal(staged.ingestions.total, 2);
        assert.deepEqual(
          staged.ingestions.items.map((job) => job.status),
          ['failed', 'cancelled'],
        );
        assert.equal(staged.ingestions.items[0]?.errorCode, 'INVALID_DOCUMENT');

        const foreignFirm = randomUUID();
        const foreign = randomUUID();
        await pool!.query('INSERT INTO workbench.firms(id) VALUES($1)', [foreignFirm]);
        await pool!.query(
          'INSERT INTO workbench.principals(id,firm_id,display_name) VALUES($1,$2,$3)',
          [foreign, foreignFirm, 'Owned foreign home principal'],
        );
        const foreignApi = await start(applicationPool!, foreign);
        try {
          await foreignApi.login();
          await foreignApi.error(await foreignApi.request(path), 404, 'NOT_FOUND');
        } finally {
          await foreignApi.close();
        }
      },
    );

    await t.test(
      'matter home preserves review input integrity checks without inspecting inaccessible cases',
      async () => {
        const response = await api!.request('/api/matters', {
          body: {
            reference: 'SYN-HOME-INTEGRITY',
            title: 'Owned home integrity fixture',
            jurisdiction: 'ireland',
          },
        });
        const matter = parseContract('matter-response', await response.json()).matter;
        const source = await api!.completeUpload(
          await api!.request(`/api/matters/${matter.id}/documents`, {
            body: {
              filename: 'owned-home-integrity.txt',
              mediaType: 'text/plain',
              contentBase64: Buffer.from('Owned integrity source: Éire 😀.').toString('base64'),
            },
          }),
        );
        const reviewed = await api!.request(`/api/matters/${matter.id}/reviews`, {
          body: {
            title: 'Owned valid integrity review',
            documentIds: [source.id],
            playbookText: 'Owned integrity playbook that must not appear in an error.',
          },
        });
        const valid = parseContract('review-response', await reviewed.json()).review.review;
        // These schema-valid values satisfy the database's metadata/row/lineage constraints.
        // The canonical digest is deliberately inconsistent; both read surfaces must reject it.
        const invalid = {
          ...valid,
          id: randomUUID(),
          title: 'Owned invalid canonical digest review',
          inputSetSha256: '0'.repeat(64),
        };
        const client = await pool!.connect();
        try {
          await client.query('BEGIN');
          await client.query(
            `INSERT INTO workbench.review_cases(id,matter_id,firm_id,created_by,
              input_set_sha256,created_at,revision,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
            [
              invalid.id,
              matter.id,
              principal.firmId,
              principal.id,
              invalid.inputSetSha256,
              invalid.createdAt,
              invalid.revision,
              JSON.stringify(invalid),
            ],
          );
          await client.query(
            `INSERT INTO workbench.review_inputs(review_id,matter_id,firm_id,document_version_id,
              extraction_version_id,document_content_sha256,extraction_text_sha256)
              SELECT $1,matter_id,firm_id,document_version_id,extraction_version_id,
                document_content_sha256,extraction_text_sha256 FROM workbench.review_inputs
                WHERE review_id=$2`,
            [invalid.id, valid.id],
          );
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }
        for (const path of [
          `/api/matters/${matter.id}/reviews`,
          `/api/matters/${matter.id}/home`,
        ]) {
          const denied = await api!.request(path);
          const text = await denied.clone().text();
          await api!.error(denied, 422, 'INVALID_INPUT_SET');
          assert.ok(!text.includes(invalid.title));
          assert.ok(!text.includes(valid.playbookText!));
        }
        await pool!.query(
          'UPDATE workbench.document_access SET active=false WHERE document_version_id=$1 AND principal_id=$2',
          [source.id, principal.id],
        );
        const hidden = await api!.request(`/api/matters/${matter.id}/home`);
        assert.equal(hidden.status, 200);
        const home = parseContract('matter-home', await hidden.json());
        assert.deepEqual(home.reviews, { total: 0, items: [] });
        assert.deepEqual(home.files, { total: 0, items: [] });
        assert.deepEqual(home.ingestions, { total: 0, items: [] });
      },
    );

    await t.test(
      'evidence is created, listed and resolved with half-open UTF-8 anchors',
      async () => {
        assert.ok(textDocument);
        const startByte = Buffer.byteLength(normalizedText.slice(0, normalizedText.indexOf(quote)));
        const path = `/api/matters/${matterId}/documents/${textDocument.id}/evidence`;
        const input = { startByte, endByte: startByte + Buffer.byteLength(quote) };
        const response = await api!.request(path, { body: input });
        assert.equal(response.status, 201);
        savedSpan = parseContract('evidence-response', await response.json()).evidence;
        assert.equal(savedSpan.quote, quote);
        assert.equal(savedSpan.startByte, input.startByte);
        assert.equal(savedSpan.endByte, input.endByte);
        assert.equal(savedSpan.documentVersionId, textDocument.id);
        assert.equal(savedSpan.extractionVersionId, textDocument.extractionVersion.id);
        const resolved = await api!.request(`${path}/${savedSpan.id}`);
        assert.equal(resolved.status, 200);
        assert.deepEqual(
          parseContract('evidence-response', await resolved.json()).evidence,
          savedSpan,
        );
        const listing = await api!.request(path);
        assert.deepEqual(parseContract('evidence-list', await listing.json()).spans, [savedSpan]);
        await api!.error(
          await api!.request(path, { body: { ...input, startByte: startByte + 2 } }),
          422,
        );
        const other = await api!.request('/api/matters', {
          body: {
            reference: 'SYN-OTHER',
            title: 'Other synthetic matter',
            jurisdiction: 'england-wales',
          },
        });
        const otherMatter = parseContract('matter-response', await other.json()).matter;
        await api!.error(
          await api!.request(`/api/matters/${otherMatter.id}/documents/${textDocument.id}`),
          404,
          'NOT_FOUND',
        );
      },
    );

    await t.test(
      'corrupt, malicious, invalid UTF-8 and oversized extracted text never persist',
      async () => {
        const baseline = await pool!.query<{ count: string }>(
          'SELECT count(*) FROM workbench.document_versions',
        );
        for (const bytes of [Buffer.from('SYNTHETIC PRIVATE MARKER, not a ZIP'), unsafeDocx()]) {
          await api!.failedUpload(
            await api!.request(`/api/matters/${matterId}/documents`, {
              body: {
                filename: 'rejected.docx',
                mediaType: DOCX_MEDIA_TYPE,
                contentBase64: bytes.toString('base64'),
              },
            }),
          );
        }
        for (const bytes of [Buffer.from([0xff]), Buffer.alloc(2 * 1024 * 1024 + 1, 97)]) {
          await api!.failedUpload(
            await api!.request(`/api/matters/${matterId}/documents`, {
              body: {
                filename: 'rejected.txt',
                mediaType: 'text/plain',
                contentBase64: bytes.toString('base64'),
              },
            }),
          );
        }
        await api!.error(
          await api!.request(`/api/matters/${matterId}/documents`, {
            body: {
              filename: 'bad-base64.txt',
              mediaType: 'text/plain',
              contentBase64: 'YQ=!',
            },
          }),
          400,
        );
        const after = await pool!.query<{ count: string }>(
          'SELECT count(*) FROM workbench.document_versions',
        );
        assert.equal(after.rows[0]?.count, baseline.rows[0]?.count);
        const outbox = await pool!.query<{ count: string }>(
          "SELECT count(*) FROM workbench.outbox WHERE event_type = 'document.stored'",
        );
        assert.equal(outbox.rows[0]?.count, baseline.rows[0]?.count);
      },
    );

    await t.test(
      'restarting HTTP and its application preserves immutable versions, spans and durable sessions',
      async () => {
        assert.ok(textDocument && wordDocument && savedSpan);
        const homeBefore = parseContract(
          'matter-home',
          await (await api!.request(`/api/matters/${matterId}/home`)).json(),
        );
        const priorCookie = api!.sessionCookie();
        await api!.close();
        api = undefined;
        await applicationPool!.end();
        await pool!.end();
        pool = new pg.Pool({ connectionString: databaseUrl.toString(), max: 6 });
        applicationPool = new pg.Pool({ connectionString: applicationUrl.toString(), max: 8 });
        api = await start(applicationPool, principal.id, priorCookie);
        await api.error(
          await api.request('/api/matters', { authenticated: false }),
          401,
          'UNAUTHENTICATED',
        );
        const persistedSessionResponse = await api.request('/api/matters', {
          authenticated: false,
          headers: { Cookie: priorCookie },
        });
        assert.equal(persistedSessionResponse.status, 200);
        await api.login();
        for (const document of [textDocument, wordDocument]) {
          const response: Response = await api.request(
            `/api/matters/${matterId}/documents/${document.id}`,
          );
          assert.equal(response.status, 200);
          assert.deepEqual(
            parseContract('document-response', await response.json()).document,
            document,
          );
        }
        const resolved = await api.request(
          `/api/matters/${matterId}/documents/${textDocument.id}/evidence/${savedSpan.id}`,
        );
        assert.deepEqual(
          parseContract('evidence-response', await resolved.json()).evidence,
          savedSpan,
        );
        const homeAfter = parseContract(
          'matter-home',
          await (await api.request(`/api/matters/${matterId}/home`)).json(),
        );
        assert.deepEqual({ ...homeAfter, observedAt: homeBefore.observedAt }, homeBefore);
        assert.ok(Date.parse(homeAfter.observedAt) >= Date.parse(homeBefore.observedAt));
      },
    );

    await t.test(
      'unexpected database errors return a generic response without internal details',
      async () => {
        // Only this suite's generated database changes; the API sees a real PostgreSQL failure.
        await pool!.query('ALTER TABLE workbench.matters RENAME TO http_unavailable_fixture');
        try {
          await api!.error(await api!.request('/api/matters'), 500, 'INTERNAL_ERROR');
        } finally {
          await pool!.query('ALTER TABLE workbench.http_unavailable_fixture RENAME TO matters');
        }
      },
    );

    await t.test(
      'live source revocation hides content, originals, evidence and document metadata on every route',
      async () => {
        assert.ok(textDocument && wordDocument && savedSpan);
        await pool!.query(
          'UPDATE workbench.document_access SET active = false WHERE document_version_id = $1 AND principal_id = $2',
          [textDocument.id, principal.id],
        );
        const root = `/api/matters/${matterId}/documents/${textDocument.id}`;
        for (const path of [
          root,
          `${root}/original`,
          `${root}/evidence`,
          `${root}/evidence/${savedSpan.id}`,
        ])
          await api!.error(await api!.request(path), 404, 'NOT_FOUND');
        await api!.error(
          await api!.request(`${root}/evidence`, { body: { startByte: 0, endByte: 3 } }),
          404,
          'NOT_FOUND',
        );
        const listing = await api!.request(`/api/matters/${matterId}/documents`);
        assert.deepEqual(
          parseContract('document-list', await listing.json()).documents.map(
            (document) => document.id,
          ),
          [wordDocument.id],
        );
        const retained = await pool!.query(
          'SELECT 1 FROM workbench.document_versions WHERE id = $1',
          [textDocument.id],
        );
        assert.equal(retained.rowCount, 1);
        await pool!.query('UPDATE workbench.principals SET active = false WHERE id = $1', [
          principal.id,
        ]);
        await api!.error(await api!.request('/api/matters'), 401, 'UNAUTHENTICATED');
        await api!.error(
          await api!.request(`/api/matters/${matterId}/home`),
          401,
          'UNAUTHENTICATED',
        );
        await api!.error(await api!.request('/api/session'), 401, 'UNAUTHENTICATED');
      },
    );
    await t.test(
      'OIDC HTTP login retains secure cookies and admits only exact public shell navigations',
      async () => {
        const issuer = await startTestOidcIssuer();
        const port = await availablePort();
        const publicOrigin = `https://127.0.0.1:${port}`;
        const localOrigin = `http://127.0.0.1:${port}`;
        const webRoot = await mkdtemp(join(tmpdir(), 'legal-http-public-shell-'));
        const shell = '<!doctype html><html><title>Owned public workspace shell</title></html>';
        await writeFile(join(webRoot, 'index.html'), shell, { mode: 0o600 });
        const externalPrincipal = {
          id: randomUUID(),
          firmId: principal.firmId,
          displayName: 'Synthetic OIDC HTTP solicitor',
        };
        const operator = new IdentityRepository(pool!);
        await operator.provisionPrincipal(externalPrincipal, 'owned-http-test-operator');
        await operator.linkExternalIdentity(
          {
            issuer: issuer.issuer,
            subject: 'synthetic-solicitor',
            principalId: externalPrincipal.id,
            firmId: externalPrincipal.firmId,
          },
          'owned-http-test-operator',
        );
        const server = createHttpServer({
          reviewTables: new ReviewTables({ store: new ReviewTableRepository(applicationPool!) }),
          tasks: new Tasks({ store: new TaskRepository(applicationPool!) }),
          workbench: new Workbench({
            store: new WorkbenchRepository(applicationPool!),
            newId: randomUUID,
            now: () => new Date(),
            sha256,
          }),
          authentication: new Authentication({
            repository: new IdentityRepository(applicationPool!),
            oidc: {
              issuer: issuer.issuer,
              clientId: issuer.clientId,
              clientSecret: issuer.clientSecret,
              redirectUri: `${publicOrigin}/api/auth/callback`,
              allowInsecureLoopbackForTests: true,
            },
          }),
          ingestions: new IngestionRepository(applicationPool!),
          extractionFidelity: new ExtractionFidelity({
            store: new ExtractionFidelityRepository(applicationPool!),
          }),
          reviews: new Reviews({ store: new ReviewRepository(applicationPool!) }),
          modelReviews: new ModelReviews({
            store: new ModelReviewRepository(applicationPool!),
            profiles: [],
            availableDispatchers: new Set(),
          }),
          authenticationMode: 'oidc',
          assessments: new Assessments({
            store: new AssessmentRepository(applicationPool!, {
              planDispatch: planAssessmentDispatch,
              decodeReceipt: decodeAssessmentResponse,
            }),
            profiles: [],
            availableDispatchers: new Set(),
          }),
          webRoot,
          publicOrigin,
          secureCookies: true,
          allowedOrigins: new Set([publicOrigin]),
        });
        server.listen(port, '127.0.0.1');
        await once(server, 'listening');
        const request = (
          path: string,
          method = 'GET',
          cookie = '',
          origin: string | null = publicOrigin,
          crossSite = false,
        ) =>
          fetch(`${localOrigin}${path}`, {
            method,
            redirect: 'manual',
            headers: {
              ...(origin ? { Origin: origin } : {}),
              ...(cookie ? { Cookie: cookie } : {}),
              ...(crossSite ? { 'Sec-Fetch-Site': 'cross-site' } : {}),
            },
          });
        try {
          const navigation = {
            Host: new URL(publicOrigin).host,
            'Sec-Fetch-Site': 'cross-site',
            'Sec-Fetch-Mode': 'navigate',
            'Sec-Fetch-Dest': 'document',
          };
          for (const path of [
            '/',
            '/index.html',
            '/?signIn=failed',
            '/?matter=synthetic-matter&view=reviews',
          ]) {
            const response = await hostRequest(localOrigin, path, navigation, 'GET', 'text');
            assert.equal(
              response.status,
              200,
              'Only the public shell is admitted for top-level cross-site navigation',
            );
            assert.equal(response.body, shell);
            assert.equal(response.headers['content-type'], 'text/html; charset=utf-8');
            assert.equal(response.headers['cache-control'], 'no-store');
            assert.ok(
              response.headers['content-security-policy']?.includes("frame-ancestors 'none'"),
            );
            assert.equal(
              response.headers['set-cookie'],
              undefined,
              'A public shell read must not create or refresh a session',
            );
          }
          const deniedNavigations: {
            path: string;
            headers: Record<string, string>;
            method?: 'GET' | 'POST' | 'HEAD';
          }[] = [
            ...[
              '/api/session',
              '/api/auth/config',
              '/api/matters',
              '/document-preview.html',
              '/assets/app.js',
              '/other',
              '/index.html/',
              '/%69ndex.html',
            ].map((path) => ({ path, headers: navigation })),
            { path: '/', headers: { ...navigation, Host: 'foreign.invalid' } },
            { path: '/', headers: { ...navigation, Origin: publicOrigin } },
            { path: '/', headers: { ...navigation, Origin: 'https://foreign.invalid' } },
            { path: '/', headers: { ...navigation, 'Sec-Fetch-Mode': 'cors' } },
            { path: '/', headers: { ...navigation, 'Sec-Fetch-Mode': '' } },
            { path: '/', headers: { ...navigation, 'Sec-Fetch-Dest': 'iframe' } },
            { path: '/', headers: { ...navigation, 'Sec-Fetch-Dest': '' } },
            { path: '/', headers: navigation, method: 'POST' },
            { path: '/', headers: navigation, method: 'HEAD' },
          ];
          for (const input of deniedNavigations) {
            const response = await hostRequest(
              localOrigin,
              input.path,
              input.headers,
              input.method ?? 'GET',
              'text',
            );
            assert.equal(
              response.status,
              403,
              'Cross-site navigation metadata must not expand API, preview, host, origin, method or document authority',
            );
            assert.equal(response.headers['set-cookie'], undefined);
            if (input.method !== 'HEAD')
              assert.equal(
                (JSON.parse(response.body as string) as { error: { code: string } }).error.code,
                'ORIGIN_DENIED',
              );
          }
          const localNavigation = await hostRequest(
            api!.origin,
            '/',
            { ...navigation, Host: new URL(api!.origin).host },
            'GET',
            'text',
          );
          assert.equal(
            localNavigation.status,
            403,
            'The OIDC public-shell exception must not apply to local development',
          );
          assert.equal(localNavigation.headers['set-cookie'], undefined);
          assert.equal((await request('/api/session')).status, 401);
          assert.equal((await request('/api/auth/login', 'POST', '', null)).status, 403);
          assert.equal((await request('/api/auth/login', 'POST', '', issuer.issuer)).status, 403);
          for (const headers of [
            {
              Host: 'localhost:50732',
              Origin: publicOrigin,
              'Sec-Fetch-Site': 'same-origin',
            },
            {
              Host: new URL(publicOrigin).host,
              Origin: 'http://localhost:50732',
              'Sec-Fetch-Site': 'same-origin',
            },
          ]) {
            const response = await hostRequest(localOrigin, '/api/auth/login', headers, 'POST');
            assert.equal(response.status, 403, 'OIDC must retain the exact configured origin');
            assert.equal(response.headers['set-cookie'], undefined);
          }
          const login = await request('/api/auth/login', 'POST');
          assert.equal(login.status, 200);
          const redirect = parseContract('auth-login', await login.json()).redirectTo;
          const correlation = login.headers.get('set-cookie');
          assert.ok(correlation);
          for (const attribute of [
            '__Host-legal_login=',
            'Path=/',
            'HttpOnly',
            'Secure',
            'SameSite=Lax',
            'Max-Age=300',
          ])
            assert.ok(correlation.includes(attribute), `Correlation cookie requires ${attribute}`);
          const callbackUrl = new URL(await issuer.authorize(redirect));
          const callbackPath = `${callbackUrl.pathname}${callbackUrl.search}`;
          const rejected = await request(callbackPath, 'GET', '', issuer.issuer, true);
          assert.equal(rejected.status, 303);
          assert.equal(rejected.headers.get('location'), '/?signIn=failed');
          // The failed, uncorrelated callback must not consume the genuine browser's transaction.
          const accepted = await request(
            callbackPath,
            'GET',
            correlation.split(';')[0],
            issuer.issuer,
            true,
          );
          assert.equal(accepted.status, 303);
          assert.equal(accepted.headers.get('location'), '/');
          const cookies = accepted.headers.getSetCookie();
          const sessionCookie = cookies.find((value) => value.startsWith('__Host-legal_session='));
          assert.ok(sessionCookie);
          for (const attribute of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Strict'])
            assert.ok(sessionCookie.includes(attribute), `Session cookie requires ${attribute}`);
          assert.ok(
            cookies.some(
              (value) => value.startsWith('__Host-legal_login=') && value.includes('Max-Age=0'),
            ),
          );
          const rawCookie = sessionCookie.split(';')[0]!;
          const sessionResponse = await request('/api/session', 'GET', rawCookie);
          assert.equal(sessionResponse.status, 200);
          const session = parseContract('session', await sessionResponse.json());
          assert.equal(session.principal.id, externalPrincipal.id);
          assert.equal(session.mode, 'oidc');
          assert.equal(
            (await request('/api/matters', 'GET', rawCookie, issuer.issuer, true)).status,
            403,
          );
          const replay = await request(
            callbackPath,
            'GET',
            correlation.split(';')[0],
            issuer.issuer,
            true,
          );
          assert.equal(replay.headers.get('location'), '/?signIn=failed');
          assert.equal((await request('/api/auth/logout', 'POST', rawCookie, null)).status, 403);
          const logout = await request('/api/auth/logout', 'POST', rawCookie);
          assert.equal(logout.status, 200);
          assert.equal((await request('/api/session', 'GET', rawCookie)).status, 401);
        } finally {
          await new Promise<void>((accept, reject) => {
            server.close((error) => (error ? reject(error) : accept()));
            server.closeAllConnections();
          });
          await issuer.close();
          await rm(webRoot, { recursive: true, force: true });
        }
      },
    );
  } finally {
    try {
      await api?.close();
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName,
        created: databaseCreated,
        pools: [applicationPool, pool],
      });
    }
  }
});
