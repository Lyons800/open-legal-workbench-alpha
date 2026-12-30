import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { createRequire } from 'node:module';
import { browserCohorts, runBrowserCohorts } from './browser-cohorts.mjs';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { createBrowserAssessmentFixture } from './browser-assessment-fixture.mjs';
import { createBrowserCandidateFixture } from './browser-candidate-fixture.mjs';

const project = resolve(import.meta.dirname, '..');
const processes = new WeakMap();

function signal(record, name) {
  const state = processes.get(record);
  if (!state) throw new Error('Refusing an unowned browser test process.');
  if (!state.groupId || state.stopped) return;
  try {
    process.kill(-state.groupId, name);
  } catch (error) {
    if (error.code !== 'ESRCH')
      throw new Error('An owned browser process could not be signalled.', { cause: error });
  }
}

async function groupAlive(state) {
  if (!state.groupId || state.stopped) return false;
  try {
    process.kill(-state.groupId, 0);
  } catch (error) {
    if (error.code === 'ESRCH') return false;
    throw new Error('An owned browser process group could not be inspected.', { cause: error });
  }
  if (process.platform === 'linux') {
    if (state.leaderExited) {
      // Node reaped the original leader before its exit event. A new leader at that PID is unowned.
      const replacement = await readFile(`/proc/${state.groupId}/stat`, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return null;
        throw new Error('An owned browser process leader could not be inspected.', {
          cause: error,
        });
      });
      if (replacement !== null) return false;
    }
    // A killed orphan can remain a zombie under a container's PID 1. It cannot execute or hold resources.
    const entries = await readdir('/proc');
    const members = await Promise.all(
      entries
        .filter((entry) => /^[0-9]+$/.test(entry))
        .map(async (entry) => {
          const stat = await readFile(`/proc/${entry}/stat`, 'utf8').catch(() => '');
          const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
          return Number(fields[2]) === state.groupId ? fields[0] : undefined;
        }),
    );
    const states = members.filter(Boolean);
    if (states.length && states.every((value) => value === 'Z' || value === 'X')) return false;
  }
  return true;
}

/** A private capability captures the detached group at spawn; callers cannot substitute a PID. */
export function spawnOwnedProcess(
  command,
  args,
  { env, cwd = project, stdio = ['ignore', 'pipe', 'pipe'] } = {},
) {
  const child = spawn(command, args, { cwd, env, stdio, detached: true, shell: false });
  const state = { groupId: child.pid, stopped: false, leaderExited: false, stop: undefined };
  const exited = new Promise((accept, reject) => {
    child.once('error', () => reject(new Error('An owned browser test process could not start.')));
    child.once('exit', (code, exitSignal) => {
      state.leaderExited = true;
      accept({ code, signal: exitSignal });
    });
  });
  // The main controller may still be starting a sibling before it awaits this process.
  void exited.catch(() => undefined);
  const record = Object.freeze({ child, exited });
  processes.set(record, state);
  return record;
}

export async function stopOwnedProcess(record, { graceMs = 1500, killMs = 1500 } = {}) {
  const state = processes.get(record);
  if (!state) throw new Error('Refusing an unowned browser test process.');
  if (
    ![graceMs, killMs].every(
      (value) => Number.isSafeInteger(value) && value >= 0 && value <= 30_000,
    )
  )
    throw new Error('Invalid browser process shutdown deadline.');
  if (state.stop) return state.stop;
  state.stop = (async () => {
    if (!state.groupId) {
      await record.exited.catch(() => undefined);
      state.stopped = true;
      return;
    }
    if (!(await groupAlive(state))) {
      state.stopped = true;
      return;
    }
    signal(record, 'SIGTERM');
    const wait = async (timeout) => {
      const deadline = Date.now() + timeout;
      while (await groupAlive(state)) {
        if (Date.now() >= deadline) return false;
        await delay(20);
      }
      return true;
    };
    if (!(await wait(graceMs))) {
      signal(record, 'SIGKILL');
      if (!(await wait(killMs)))
        throw new Error('An owned browser test process group did not stop.');
    }
    state.stopped = true;
    await record.exited.catch(() => undefined);
  })();
  return state.stop;
}

function localEnvironment() {
  const env = {
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
  };
  for (const key of ['HOME', 'XDG_CACHE_HOME', 'TMPDIR', 'CI', 'TERM', 'FORCE_COLOR'])
    if (process.env[key] !== undefined) env[key] = process.env[key];
  if (process.env.LEGAL_BROWSER_PDF_PROOF === '1') {
    for (const name of [
      'LEGAL_PDF_RUNTIME_DIRECTORY',
      'LEGAL_PDF_RUNTIME_CONFIGURATION_SHA256',
      'LEGAL_PDF_RUNTIME_ISOLATION_PROFILE',
      'LEGAL_PDF_RUNTIME_BOOTSTRAP_PATH',
    ]) {
      const value = process.env[name];
      if (value) env[name] = value;
    }
  }
  return env;
}

async function deadline(promise, ms, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function listen(server, port = 0) {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('A browser test listener did not bind loopback.');
  return `http://127.0.0.1:${address.port}`;
}

async function closeHttp(server) {
  if (!server?.listening) return;
  await deadline(
    new Promise((accept, reject) => {
      server.close((error) =>
        error ? reject(new Error('A browser test HTTP listener did not close.')) : accept(),
      );
      server.closeAllConnections();
    }),
    3000,
    'A browser test HTTP listener did not stop.',
  );
}

function hostRewritingProxy(target) {
  const upstream = new URL(target);
  const server = createServer((request, response) => {
    if (!request.url?.startsWith('/') || request.url.startsWith('//')) {
      response.writeHead(400).end();
      return;
    }
    const forwarded = httpRequest(
      {
        hostname: upstream.hostname,
        port: upstream.port,
        path: request.url,
        method: request.method,
        headers: { ...request.headers, host: upstream.host },
        agent: false,
      },
      (result) => {
        response.writeHead(result.statusCode ?? 502, result.headers);
        result.pipe(response);
        result.on('error', () => response.destroy());
      },
    );
    forwarded.on('error', () => {
      if (!response.headersSent) response.writeHead(502).end();
      else response.destroy();
    });
    request.on('error', () => forwarded.destroy());
    response.on('close', () => forwarded.destroy());
    request.pipe(forwarded);
  });
  server.on('upgrade', (_request, socket) => socket.destroy());
  return server;
}

async function waitForWorker(record, caption = 'Document extraction worker started.') {
  let output = '';
  const ready = new Promise((accept) => {
    record.child.stdout.on('data', (chunk) => {
      output = (output + chunk.toString()).slice(-256);
      if (output.includes(caption)) accept();
    });
  });
  record.child.stderr.resume();
  await deadline(
    Promise.race([
      ready,
      record.exited.then(() => {
        throw new Error('An owned browser test worker stopped during startup.');
      }),
    ]),
    10_000,
    'An owned browser test worker did not become ready.',
  );
}

/** Shared controller lifecycle; injected launchers in tests use this same signal and cleanup path. */
export async function runOwnedBrowserController({
  resources,
  start,
  run,
  cleanupDatabase,
  onFailure = () => {},
}) {
  let interrupted;
  let stopping = false;
  let exitCode = 1;
  let abort;
  const interruptedRun = new Promise((accept) => {
    abort = accept;
  });
  const interrupt = (name) => {
    interrupted ??= name;
    abort();
    for (const record of [resources.cli, resources.worker, resources.assessmentWorker])
      // Shared finally awaits the same cached shutdown and reports any failure.
      if (record) void stopOwnedProcess(record).catch(() => undefined);
  };
  const onInterrupt = () => interrupt('SIGINT');
  const onTerminate = () => interrupt('SIGTERM');
  process.on('SIGINT', onInterrupt);
  process.on('SIGTERM', onTerminate);
  const check = () => {
    if (interrupted || stopping) throw new Error('Browser test startup was cancelled.');
  };
  try {
    await start(check);
    check();
    exitCode = await Promise.race([
      run(() => stopping),
      interruptedRun.then(() => {
        throw new Error('Browser tests were interrupted.');
      }),
    ]);
    if (!Number.isSafeInteger(exitCode) || exitCode < 0 || exitCode > 255) exitCode = 1;
  } catch {
    onFailure(Boolean(interrupted));
  } finally {
    stopping = true;
    const errors = [];
    const cleanup = async (operation) => {
      try {
        await operation();
        return true;
      } catch {
        errors.push('An owned browser test resource did not close.');
        return false;
      }
    };
    if (resources.cli) await cleanup(() => stopOwnedProcess(resources.cli));
    if (resources.browser) {
      await cleanup(async () => {
        try {
          await deadline(resources.browser.close(), 3000, 'The browser did not close.');
        } catch {
          await deadline(resources.browser.kill(), 3000, 'The browser could not be killed.');
        }
      });
    }
    if (resources.worker) await cleanup(() => stopOwnedProcess(resources.worker));
    const assessmentWorkerStopped =
      !resources.assessmentWorker ||
      (await cleanup(() => stopOwnedProcess(resources.assessmentWorker)));
    await cleanup(() => closeHttp(resources.proxy));
    if (resources.vite)
      await cleanup(() => deadline(resources.vite.close(), 3000, 'Vite did not close.'));
    await cleanup(() => closeHttp(resources.api));
    await cleanup(() => resources.originalPdf?.close());
    if (resources.assessmentFixture)
      await cleanup(() =>
        deadline(
          resources.assessmentFixture.close({ removePrivateState: assessmentWorkerStopped }),
          15000,
          'The assessment fixture did not stop.',
        ),
      );
    if (resources.candidateFixture)
      await cleanup(() =>
        deadline(resources.candidateFixture.close(), 5000, 'The candidate fixture did not stop.'),
      );
    await cleanup(() => cleanupDatabase({ removeDatabase: errors.length === 0 }));
    process.removeListener('SIGINT', onInterrupt);
    process.removeListener('SIGTERM', onTerminate);
    if (errors.length) {
      onFailure(Boolean(interrupted));
      exitCode = 1;
    }
  }
  return interrupted === 'SIGINT' ? 130 : interrupted === 'SIGTERM' ? 143 : exitCode;
}

/** Package scripts may place their separator after the controller-owned fixture flag. */
export function parseBrowserArguments(input) {
  let args = [...input];
  if (args[0] === '--') args = args.slice(1);
  const assessmentFixture = args.includes('--assessment-fixture');
  const candidateFixture = args.includes('--candidate-fixture');
  if (
    args.filter((arg) => ['--assessment-fixture', '--candidate-fixture'].includes(arg)).length > 1
  )
    throw new Error('Select only one owned browser fixture profile.');
  args = args.filter((arg) => !['--assessment-fixture', '--candidate-fixture'].includes(arg));
  if (args[0] === '--') args = args.slice(1);
  if (args.some((arg) => /^(?:-c|--(?:config|ui|debug|headed)(?:=|$))/.test(arg)))
    throw new Error('Browser tests use the committed headless configuration.');
  return { args, assessmentFixture, candidateFixture };
}

// A Docker preview run exercises its own parser, never the isolated release profile.
// Only these synthetic scenarios may use it, even when passed a Playwright filter.
export function browserParserProfile({ args, assessmentFixture, candidateFixture }, env) {
  if (env.LEGAL_BROWSER_PREVIEW_PROOF === undefined) return 'linux-bubblewrap-v1';
  const files = new Set([
    'tests/browser/sample-matter.spec.ts',
    'tests/browser/preview-provider.spec.ts',
    'tests/browser/preview-pdf-text.spec.ts',
  ]);
  if (
    env.LEGAL_BROWSER_PREVIEW_PROOF !== '1' ||
    assessmentFixture ||
    candidateFixture ||
    env.LEGAL_BROWSER_PDF_PROOF !== undefined ||
    env.LEGAL_BROWSER_ORIGINAL_PDF_PROOF !== undefined ||
    !args.some((arg) => files.has(arg)) ||
    args.some(
      (arg) =>
        !files.has(arg) && !['--project=built-chromium', '--project=vite-chromium'].includes(arg),
    )
  )
    throw new Error('Select only explicit preview browser tests without other fixtures.');
  return 'development-subprocess-v1';
}

export async function runBrowserTests(input = process.argv.slice(2)) {
  const cohorts = browserCohorts(parseBrowserArguments(input));
  return runBrowserCohorts(cohorts, runBrowserCohort);
}

async function runBrowserCohort(input) {
  if (process.platform !== 'linux')
    throw new Error('The isolated browser backend profile requires Linux.');
  const parsed = parseBrowserArguments(input);
  const { args, assessmentFixture, candidateFixture } = parsed;
  const parser = browserParserProfile(parsed, process.env);
  const preview = parser === 'development-subprocess-v1';
  const [
    { Pool },
    { chromium },
    { createServer: createViteServer },
    { assertIsolatedTestAdmin, cleanupTestDatabase },
    { migrate, WorkbenchRepository },
    { prepareApplicationRole },
    { createHttpServer },
    { Workbench },
    { Authentication },
    { IdentityRepository },
    { IngestionRepository },
    { Reviews },
    { ProposalSourceBindings },
    { createProposalDocumentInspector },
    { ReviewRepository },
    { Tasks },
    { TaskRepository },
    { ReviewTables },
    { ReviewTableRepository },
    { FirmCriteria },
    { FirmCriteriaRepository },
    { TableAssistance },
    { TableAssistanceRepository },
    { planTableAssistanceDispatch, decodeTableAssistanceResponse },
    { SourceSearch },
    { SourceSearchRepository },
    { MatterAssistant },
    { MatterAssistantRepository },
    { MatterConversationNotes },
    { MatterConversationNotesRepository },
    { MatterConversations },
    { MatterConversationRepository },
    { MatterRetrieval },
    { MatterRetrievalRepository },
    { planMatterAssistantDispatch, decodeMatterAssistantResponse },
    { ModelReviews },
    { ModelReviewRepository },
    { Assessments },
    { AssessmentRepository },
    { ExtractionFidelity },
    { ExtractionFidelityRepository },
    { planAssessmentDispatch, decodeAssessmentResponse },
    { DocumentCandidates },
    { CandidateRepository },
    { CandidateComparisons },
    { CandidateComparisonRepository },
    { createCandidateComparisonExtractor },
  ] = await Promise.all([
    import('pg'),
    import('@playwright/test'),
    import('vite'),
    import('../apps/server/dist/test-support/postgres.js'),
    import('../apps/server/dist/infrastructure/postgres/index.js'),
    import('../apps/server/dist/infrastructure/postgres/application-role.js'),
    import('../apps/server/dist/transport/http.js'),
    import('../apps/server/dist/application/workbench.js'),
    import('../apps/server/dist/infrastructure/identity/index.js'),
    import('../apps/server/dist/infrastructure/postgres/identity-repository.js'),
    import('../apps/server/dist/infrastructure/postgres/ingestion-repository.js'),
    import('../apps/server/dist/application/reviews.js'),
    import('../apps/server/dist/application/proposal-bindings.js'),
    import('../apps/server/dist/infrastructure/documents/proposal-binding.js'),
    import('../apps/server/dist/infrastructure/postgres/review-repository.js'),
    import('../apps/server/dist/application/tasks.js'),
    import('../apps/server/dist/infrastructure/postgres/task-repository.js'),
    import('../apps/server/dist/application/review-tables.js'),
    import('../apps/server/dist/infrastructure/postgres/review-table-repository.js'),
    import('../apps/server/dist/application/firm-criteria.js'),
    import('../apps/server/dist/infrastructure/postgres/firm-criteria-repository.js'),
    import('../apps/server/dist/application/table-assistance.js'),
    import('../apps/server/dist/infrastructure/postgres/table-assistance-repository.js'),
    import('../apps/server/dist/infrastructure/models/table-assistance.js'),
    import('../apps/server/dist/application/source-search.js'),
    import('../apps/server/dist/infrastructure/postgres/source-search-repository.js'),
    import('../apps/server/dist/application/matter-assistant.js'),
    import('../apps/server/dist/infrastructure/postgres/matter-assistant-repository.js'),
    import('../apps/server/dist/application/matter-conversation-notes.js'),
    import('../apps/server/dist/infrastructure/postgres/matter-conversation-notes.js'),
    import('../apps/server/dist/application/matter-conversations.js'),
    import('../apps/server/dist/infrastructure/postgres/matter-conversation-repository.js'),
    import('../apps/server/dist/application/matter-retrieval.js'),
    import('../apps/server/dist/infrastructure/postgres/matter-retrieval-repository.js'),
    import('../apps/server/dist/infrastructure/models/matter-assistant.js'),
    import('../apps/server/dist/application/model-reviews.js'),
    import('../apps/server/dist/infrastructure/postgres/model-review-repository.js'),
    import('../apps/server/dist/application/assessments.js'),
    import('../apps/server/dist/infrastructure/postgres/assessment-repository.js'),
    import('../apps/server/dist/application/extraction-fidelity.js'),
    import('../apps/server/dist/infrastructure/postgres/extraction-fidelity-repository.js'),
    import('../apps/server/dist/infrastructure/models/responses.js'),
    import('../apps/server/dist/application/candidates.js'),
    import('../apps/server/dist/infrastructure/postgres/candidate-repository.js'),
    import('../apps/server/dist/application/candidate-comparisons.js'),
    import('../apps/server/dist/infrastructure/postgres/candidate-comparison-repository.js'),
    import('../apps/server/dist/infrastructure/documents/candidate-comparison.js'),
  ]);
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  if (!connectionString) throw new Error('Browser tests require the isolated PostgreSQL runner.');
  const admin = new Pool({ connectionString });
  const runtimeId = randomUUID().replaceAll('-', '');
  const databaseName = `legal_browser_${runtimeId}`;
  const resources = {};
  let owner, application, api, vite, proxy, browser, worker, cli, assessmentWorker, protocolFixture;
  let candidateProtocolFixture;
  let created = false;
  let stage = 'cluster verification';
  return runOwnedBrowserController({
    resources,
    onFailure: (interrupted) =>
      console.error(
        interrupted
          ? 'Browser regression run interrupted.'
          : `Browser regression runtime failed during ${stage}.`,
      ),
    start: async (check) => {
      const spawn = (command, argv, env) => {
        check();
        return spawnOwnedProcess(command, argv, { env });
      };
      await assertIsolatedTestAdmin(admin);
      check();
      stage = 'database initialization';
      await admin.query(`CREATE DATABASE ${databaseName}`);
      created = true;
      const ownerAddress = new URL(connectionString);
      ownerAddress.pathname = `/${databaseName}`;
      owner = new Pool({
        connectionString: ownerAddress.toString(),
        max: 4,
        connectionTimeoutMillis: 3000,
        statement_timeout: 10000,
        query_timeout: 10000,
      });
      await migrate(owner);
      await new WorkbenchRepository(owner).bootstrapDevelopmentIdentity({
        id: '00000000-0000-4000-8000-000000000002',
        firmId: '00000000-0000-4000-8000-000000000001',
        displayName: 'Synthetic browser solicitor',
      });
      await prepareApplicationRole(owner);
      check();
      const appAddress = new URL(ownerAddress);
      appAddress.username = 'legal_workbench_app';
      if (preview) {
        // Development ingestion requires the private socket of the verified test cluster.
        appAddress.hostname = 'localhost';
        appAddress.searchParams.set(
          'host',
          resolve(process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY, '../socket'),
        );
      }
      application = new Pool({
        connectionString: appAddress.toString(),
        max: 8,
        connectionTimeoutMillis: 3000,
        statement_timeout: 10000,
      });
      if (assessmentFixture) {
        stage = 'synthetic TLS fixture startup';
        protocolFixture = resources.assessmentFixture = await createBrowserAssessmentFixture({
          pool: owner,
          runtimeId,
          principalId: '00000000-0000-4000-8000-000000000002',
          firmId: '00000000-0000-4000-8000-000000000001',
        });
        check();
      }
      const profiles = protocolFixture ? [protocolFixture.profile] : [];
      if (candidateFixture) {
        stage = 'synthetic candidate workflow startup';
        candidateProtocolFixture = resources.candidateFixture = await createBrowserCandidateFixture(
          {
            pool: owner,
            application,
            runtimeId,
            principalId: '00000000-0000-4000-8000-000000000002',
            firmId: '00000000-0000-4000-8000-000000000001',
          },
        );
        check();
      }
      const allowedOrigins = new Set(['http://127.0.0.1']);
      stage = 'API startup';
      // This local-only composition binds port 0. Set the actual origin before the first request.
      // The constructor's captured OIDC callback URL is intentionally outside this local-profile suite.
      const options = {
        workbench: new Workbench({
          store: new WorkbenchRepository(application),
          newId: randomUUID,
          now: () => new Date(),
          sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
        }),
        authentication: new Authentication({
          repository: new IdentityRepository(application),
          localDevelopmentPrincipalId: '00000000-0000-4000-8000-000000000002',
        }),
        ingestions: new IngestionRepository(application),
        reviews: new Reviews({ store: new ReviewRepository(application) }),
        tasks: new Tasks({ store: new TaskRepository(application) }),
        reviewTables: new ReviewTables({ store: new ReviewTableRepository(application) }),
        firmCriteria: new FirmCriteria({ store: new FirmCriteriaRepository(application) }),
        candidateComparisons: new CandidateComparisons({
          store: new CandidateComparisonRepository(application),
          extract: createCandidateComparisonExtractor(parser),
          sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
        }),
        candidates: new DocumentCandidates({
          store: new CandidateRepository(application),
          ...(candidateProtocolFixture ? { profile: candidateProtocolFixture.profile } : {}),
        }),
        proposalSourceBindings: new ProposalSourceBindings({
          store: new ReviewRepository(application),
          inspect: createProposalDocumentInspector(parser),
          sha256: (bytes) => createHash('sha256').update(bytes).digest('hex'),
        }),
        extractionFidelity: new ExtractionFidelity({
          store: new ExtractionFidelityRepository(application),
        }),
        tableAssistance: new TableAssistance({
          store: new TableAssistanceRepository(application, {
            planDispatch: planTableAssistanceDispatch,
            decodeReceipt: decodeTableAssistanceResponse,
          }),
          profiles,
          availableDispatchers: new Set(profiles.map((profile) => profile.id)),
        }),
        sourceSearch: new SourceSearch({ store: new SourceSearchRepository(application) }),
        matterConversationNotes: new MatterConversationNotes({
          store: new MatterConversationNotesRepository(application),
        }),
        matterConversations: new MatterConversations({
          store: new MatterConversationRepository(application, {
            planDispatch: planMatterAssistantDispatch,
            decodeReceipt: decodeMatterAssistantResponse,
          }),
          profiles,
          availableDispatchers: new Set(profiles.map((profile) => profile.id)),
        }),
        matterRetrieval: new MatterRetrieval({
          plans: new MatterRetrievalRepository(application),
          runs: new MatterAssistantRepository(application, {
            planDispatch: planMatterAssistantDispatch,
            decodeReceipt: decodeMatterAssistantResponse,
          }),
          profiles,
          availableDispatchers: new Set(profiles.map((profile) => profile.id)),
        }),
        matterAssistant: new MatterAssistant({
          store: new MatterAssistantRepository(application, {
            planDispatch: planMatterAssistantDispatch,
            decodeReceipt: decodeMatterAssistantResponse,
          }),
          profiles,
          availableDispatchers: new Set(profiles.map((profile) => profile.id)),
        }),
        modelReviews: new ModelReviews({
          store: new ModelReviewRepository(application),
          profiles: [],
          availableDispatchers: new Set(),
        }),
        assessments: new Assessments({
          store: new AssessmentRepository(application, {
            planDispatch: planAssessmentDispatch,
            decodeReceipt: decodeAssessmentResponse,
          }),
          profiles,
          availableDispatchers: new Set(profiles.map((profile) => profile.id)),
        }),
        authenticationMode: 'local-development',
        secureCookies: false,
        publicOrigin: 'http://127.0.0.1',
        allowedOrigins,
        webRoot: join(project, 'apps/web/dist'),
      };
      if (process.env.LEGAL_BROWSER_PDF_PROOF === '1') {
        const [
          { readConfiguredPdfIntake },
          { MixedDocumentReadRepository },
          { DocumentUploadOperationRepository },
          { MixedDocumentUploads },
        ] = await Promise.all([
          import('../apps/server/dist/infrastructure/documents/configured-pdf-intake.js'),
          import('../apps/server/dist/infrastructure/postgres/mixed-document-read-repository.js'),
          import('../apps/server/dist/infrastructure/postgres/document-upload-repository.js'),
          import('../apps/server/dist/application/mixed-document-uploads.js'),
        ]);
        const configured = await readConfiguredPdfIntake(process.env);
        if (!configured.capability().available)
          throw new Error('Browser PDF proof requires a verified local runtime.');
        const reader = new MixedDocumentReadRepository(application);
        options.mixedDocumentReads = reader;
        const { LocalQuestion } = await import('../apps/server/dist/application/local-question.js');
        const { LocalThreads } = await import('../apps/server/dist/application/local-threads.js');
        const { prepareLocalJournal, LocalThreadRepository } =
          await import('../apps/server/dist/infrastructure/postgres/local-thread-repository.js');
        await prepareLocalJournal(owner);
        // Only inference is synthetic. The API selects and validates real extracts,
        // persists through the constrained role, and serves them again after reload.
        options.localQuestion = new LocalQuestion(reader, (_question, passages) => {
          const rows = passages.map((p) => JSON.parse(p));
          return Promise.resolve(
            [rows.findIndex((r) => r.page === 2), rows.findIndex((r) => r.page === null)]
              .filter((i) => i >= 0)
              .map((i) => ({ source: i + 1 })),
          );
        });
        options.localThreads = new LocalThreads(
          new LocalThreadRepository(reader),
          options.localQuestion,
        );
        options.pdfIntakeCapability = configured.capability;
        options.mixedDocumentUploads = new MixedDocumentUploads(
          new DocumentUploadOperationRepository(application, () => configured.intake),
          reader,
        );
      }
      let reservedPort = 0;
      if (process.env.LEGAL_BROWSER_ORIGINAL_PDF_PROOF === '1') {
        if (process.env.LEGAL_BROWSER_PDF_PROOF !== '1')
          throw new Error('Original PDF proof requires configured PDF intake');
        const { startOriginalPdfRenderer } =
          await import('../experiments/pdf-page-renderer/serve-original.mjs');
        const reservation = createServer();
        options.publicOrigin = await listen(reservation);
        reservedPort = Number(new URL(options.publicOrigin).port);
        allowedOrigins.add(options.publicOrigin);
        try {
          resources.originalPdf = await startOriginalPdfRenderer({
            parentOrigin: options.publicOrigin,
            stage: resolve('.artifacts/pdf-renderer-proof/public'),
            port: 0,
          });
        } finally {
          await closeHttp(reservation);
        }
        options.pdfRendererOrigin = resources.originalPdf.origin;
      }
      api = resources.api = createHttpServer(options);
      const builtOrigin = await listen(api, reservedPort);
      options.publicOrigin = builtOrigin;
      allowedOrigins.clear();
      allowedOrigins.add(builtOrigin);
      check();
      stage = 'worker startup';
      worker = resources.worker = spawn(
        process.execPath,
        [join(project, 'apps/server/dist/worker.js')],
        {
          ...localEnvironment(),
          LEGAL_DATABASE_URL: appAddress.toString(),
          ...(preview ? { LEGAL_DEVELOPMENT_MODE: '1' } : { LEGAL_WORKER_MODE: '1' }),
          LEGAL_PARSER_PROFILE: parser,
          LEGAL_INGESTION_POLL_MS: '50',
        },
      );
      await waitForWorker(worker);
      check();
      if (protocolFixture) {
        stage = 'assessment worker startup';
        assessmentWorker = resources.assessmentWorker = spawn(
          process.execPath,
          [join(project, 'apps/server/dist/model-worker.js')],
          {
            ...localEnvironment(),
            LEGAL_DATABASE_URL: appAddress.toString(),
            LEGAL_ASSESSMENT_WORKER_MODE: '1',
            LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED: '1',
            LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED: '1',
            LEGAL_ASSESSMENT_POLL_MS: '50',
            LEGAL_PROCESSOR_CONFIG_FILE: protocolFixture.catalogFile,
            [protocolFixture.profile.credentialEnvironmentVariable]: protocolFixture.credential,
            NODE_EXTRA_CA_CERTS: protocolFixture.certificatePath,
          },
        );
        await waitForWorker(assessmentWorker, 'Assessment worker started.');
        check();
      }
      stage = 'Vite startup';
      vite = resources.vite = await createViteServer({
        root: join(project, 'apps/web'),
        configFile: join(project, 'apps/web/vite.config.ts'),
        envFile: false,
        mode: 'browser-test',
        server: {
          host: '127.0.0.1',
          port: 0,
          strictPort: true,
          proxy: { '/api': { target: builtOrigin, changeOrigin: false } },
        },
        clearScreen: false,
        logLevel: 'silent',
      });
      await vite.listen();
      const viteAddress = vite.httpServer.address();
      if (!viteAddress || typeof viteAddress === 'string')
        throw new Error('The owned Vite listener did not bind loopback.');
      const viteOrigin = `http://127.0.0.1:${viteAddress.port}`;
      allowedOrigins.add(viteOrigin);
      check();
      stage = 'forwarding proxy startup';
      proxy = resources.proxy = hostRewritingProxy(builtOrigin);
      const proxyOrigin = new URL(await listen(proxy));
      const forwardedOrigin = `http://localhost:${proxyOrigin.port}`;
      allowedOrigins.add(forwardedOrigin);
      check();
      stage = 'Chromium startup';
      browser = resources.browser = await chromium.launchServer({
        headless: true,
        host: '127.0.0.1',
        port: 0,
        timeout: 15000,
        env: localEnvironment(),
      });
      check();
      stage = 'Playwright startup';
      const cliPath = createRequire(import.meta.url).resolve('@playwright/test/cli');
      cli = resources.cli = spawn(
        process.execPath,
        [cliPath, 'test', '--config', join(project, 'playwright.config.ts'), ...args],
        {
          ...localEnvironment(),
          LEGAL_TEST_DATABASE_URL: connectionString,
          LEGAL_TEST_POSTGRES_DATA_DIRECTORY: process.env.LEGAL_TEST_POSTGRES_DATA_DIRECTORY,
          ...(assessmentFixture ? { LEGAL_BROWSER_ASSESSMENT_FIXTURE: '1' } : {}),
          ...(candidateFixture ? { LEGAL_BROWSER_CANDIDATE_FIXTURE: '1' } : {}),
          ...(process.env.LEGAL_BROWSER_FIDELITY_CAPTURE === '1'
            ? { LEGAL_BROWSER_FIDELITY_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_PLATFORM_CAPTURE === '1'
            ? { LEGAL_BROWSER_PLATFORM_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_TASK_CAPTURE === '1'
            ? { LEGAL_BROWSER_TASK_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_TABLE_CAPTURE === '1'
            ? { LEGAL_BROWSER_TABLE_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_LIBRARY_CAPTURE === '1'
            ? { LEGAL_BROWSER_LIBRARY_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_WORKFLOW_CAPTURE === '1'
            ? { LEGAL_BROWSER_WORKFLOW_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_PROPOSAL_CAPTURE === '1'
            ? { LEGAL_BROWSER_PROPOSAL_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_SOURCE_BINDING_CAPTURE === '1'
            ? { LEGAL_BROWSER_SOURCE_BINDING_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_SOURCE_SEARCH_CAPTURE === '1'
            ? { LEGAL_BROWSER_SOURCE_SEARCH_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_EVIDENCE_NOTES_CAPTURE === '1'
            ? { LEGAL_BROWSER_EVIDENCE_NOTES_CAPTURE: '1' }
            : {}),
          ...(process.env.LEGAL_BROWSER_PDF_PROOF === '1' ? { LEGAL_BROWSER_PDF_PROOF: '1' } : {}),
          ...(resources.originalPdf
            ? { LEGAL_BROWSER_ORIGINAL_PDF_ORIGIN: resources.originalPdf.origin }
            : {}),
          LEGAL_BROWSER_RUNTIME_ID: runtimeId,
          LEGAL_BROWSER_DATABASE_NAME: databaseName,
          LEGAL_BROWSER_WS_ENDPOINT: browser.wsEndpoint(),
          LEGAL_BROWSER_BUILT_ORIGIN: builtOrigin,
          LEGAL_BROWSER_VITE_ORIGIN: viteOrigin,
          LEGAL_BROWSER_FORWARDED_ORIGIN: forwardedOrigin,
        },
      );
      cli.child.stdout.pipe(process.stdout);
      cli.child.stderr.pipe(process.stderr);
    },
    run: async (isStopping) => {
      stage = 'browser scenarios';
      const outcome = await deadline(
        Promise.race([
          cli.exited,
          ...(protocolFixture ? [protocolFixture.failed] : []),
          ...(candidateProtocolFixture ? [candidateProtocolFixture.failed] : []),
          ...(assessmentWorker
            ? [
                assessmentWorker.exited.then(() => {
                  throw new Error('The browser test assessment worker stopped unexpectedly.');
                }),
              ]
            : []),
          worker.exited.then(() => {
            throw new Error('The browser test extraction worker stopped unexpectedly.');
          }),
          new Promise((_, reject) =>
            browser.once('close', () => {
              if (!isStopping()) reject(new Error('The owned browser stopped unexpectedly.'));
            }),
          ),
        ]),
        // The manual cohort includes the complete platform and table workflows.
        (assessmentFixture || candidateFixture ? 10 : 13) * 60_000,
        'The browser regression run exceeded its deadline.',
      );
      return outcome.code ?? 1;
    },
    cleanupDatabase: ({ removeDatabase }) =>
      cleanupTestDatabase({
        admin,
        databaseName,
        created: created && removeDatabase,
        pools: [application, owner],
      }),
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await runBrowserTests();
  } catch {
    console.error('The browser test controller could not start.');
    process.exitCode = 1;
  }
}
