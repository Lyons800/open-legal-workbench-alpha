import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createServer as createTlsServer } from 'node:https';
import { createServer as createNetServer } from 'node:net';
import { isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { verifyRelease } from '../ops/self-host/verify-release.mjs';
import { spawnOwnedProcess, stopOwnedProcess } from './browser-tests.mjs';
import { runReleaseBrowserWorkflow } from './self-host-browser-workflow.mjs';
import {
  seedFirmCriteriaRecovery,
  verifyFirmCriteriaRecovery,
} from './self-host-firm-criteria.mjs';
import {
  packagedCellProfile,
  grantPackagedCellPolicy,
  packagedCellSubject,
  packagedCellReceipt,
  packagedCellRuntime,
} from './self-host-table-assistance.mjs';

const project = resolve(import.meta.dirname, '..');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const refuse = () => new Error('Self-host smoke configuration refused.');

export function smokeArguments(args) {
  if (
    args.length !== 2 ||
    args[0] !== '--bundle' ||
    !isAbsolute(args[1]) ||
    resolve(args[1]) !== args[1]
  )
    throw refuse();
  return { directory: args[1] };
}

/** Public entry owns a fresh cluster; inherited connection strings never select its target. */
export async function runIsolatedSelfHostSmoke({ directory }) {
  await verifyRelease({ directory });
  const driver = `
    const { runSelfHostSmoke } = await import(${JSON.stringify(import.meta.url)});
    try {
      console.log(JSON.stringify(await runSelfHostSmoke(${JSON.stringify({ directory })})));
    } catch (error) {
      const message = error instanceof Error && /^Self-host smoke failed during [a-zA-Z -]+\\.$/u.test(error.message)
        ? error.message : 'Self-host smoke refused or unavailable.';
      console.error(message);
      process.exitCode = 1;
    }
  `;
  const child = spawn(
    process.execPath,
    [
      join(project, 'scripts/isolated-postgres.mjs'),
      '--',
      process.execPath,
      '--input-type=module',
      '-e',
      driver,
    ],
    {
      cwd: project,
      stdio: 'inherit',
      shell: false,
      env: { ...process.env, LEGAL_TEST_DATABASE_URL: '', LEGAL_TEST_POSTGRES_DATA_DIRECTORY: '' },
    },
  );
  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    return await new Promise((accept, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => accept(code ?? (signal === 'SIGINT' ? 130 : 143)));
    });
  } finally {
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
  }
}

async function listen(server) {
  await new Promise((accept, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', accept);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw refuse();
  return address.port;
}

async function freePort() {
  const server = createNetServer();
  const port = await listen(server);
  await new Promise((accept, reject) =>
    server.close((error) => (error ? reject(error) : accept())),
  );
  return port;
}

async function closeServer(server) {
  if (!server) return;
  await new Promise((accept, reject) => {
    server.close((error) => (error ? reject(error) : accept()));
    server.closeAllConnections();
  });
}

async function probe(port, path = '/readyz', status = 'ready') {
  return new Promise((accept, reject) => {
    const request = httpRequest(
      { hostname: '127.0.0.1', port, path, timeout: 1000 },
      (response) => {
        let body = '';
        response.on('data', (chunk) => {
          body += String(chunk);
          if (body.length > 4096) request.destroy(refuse());
        });
        response.once('end', () =>
          accept(response.statusCode === 200 && body === JSON.stringify({ status })),
        );
      },
    );
    request.once('timeout', () => request.destroy(refuse()));
    request.once('error', reject);
    request.end();
  });
}

async function bounded(promise, milliseconds) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error('Owned smoke operation exceeded its deadline.')),
          milliseconds,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Test controller only. Refuses the bundle before opening its controller-owned database. */
export async function runSelfHostSmoke({ directory }) {
  const manifest = await verifyRelease({ directory });
  for (const location of Object.values(manifest.entrypoints))
    assert.ok(manifest.files.some((file) => file.path === location && file.type === 'file'));
  const bundleManifestSha256 = hash(await readFile(join(directory, 'release-manifest.json')));
  const [
    { Pool },
    { expect },
    { assertIsolatedTestAdmin, cleanupTestDatabase },
    { startTestOidcIssuer },
  ] = await Promise.all([
    import('pg'),
    import('@playwright/test'),
    import('../apps/server/dist/test-support/postgres.js'),
    import('../apps/server/dist/infrastructure/identity/testing/oidc-issuer.js'),
  ]);
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  if (!connectionString) throw refuse();
  const admin = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 3000 });
  const databaseName = `legal_release_smoke_${randomUUID().replaceAll('-', '')}`;
  const children = new Set();
  let created = false,
    owner,
    application,
    privateDirectory,
    issuer,
    proxy,
    browser,
    context,
    api,
    worker;
  let interrupted = false;
  let stage = 'cluster ownership';
  let result;
  let failure;
  let interrupting;
  const signal = () => {
    interrupted = true;
    interrupting = Promise.allSettled([
      ...(context ? [context.close()] : []),
      ...[...children].map((record) => stopOwnedProcess(record)),
    ]);
  };
  process.on('SIGINT', signal);
  process.on('SIGTERM', signal);
  const check = () => {
    if (interrupted) throw new Error('Owned smoke interrupted.');
  };
  const cleanEnvironment = {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    LANG: 'C.UTF-8',
    LC_ALL: 'C.UTF-8',
  };
  const spawnBundle = (command, environment, args = []) => {
    check();
    const record = spawnOwnedProcess(
      process.execPath,
      [join(directory, 'ops/self-host/run.mjs'), command, ...args],
      {
        cwd: directory,
        env: { ...cleanEnvironment, ...environment },
      },
    );
    children.add(record);
    const output = { stdout: '', stderr: '' };
    for (const stream of ['stdout', 'stderr'])
      record.child[stream].on('data', (chunk) => {
        output[stream] += String(chunk);
        if (output[stream].length > 65_536) record.child.kill('SIGTERM');
      });
    return { record, output };
  };
  const finiteCommand = async (command, environment, args = []) => {
    const operation = spawnBundle(command, environment, args);
    const outcome = await bounded(operation.record.exited, 30_000);
    assert.equal(outcome.code, 0, 'The explicit bundle operator command must succeed.');
    assert.equal(operation.output.stderr, '', 'The owned bundle command must emit no diagnostics.');
    return operation.output.stdout;
  };
  const privateFile = async (name, contents) => {
    const path = join(privateDirectory, name);
    await writeFile(path, contents, { mode: 0o600, flag: 'wx' });
    return path;
  };
  try {
    await assertIsolatedTestAdmin(admin);
    check();
    stage = 'private test inputs';
    await mkdir(join(project, '.artifacts'), { recursive: true, mode: 0o700 });
    privateDirectory = await mkdtemp(join(project, '.artifacts/self-host-smoke-'));
    const keyPath = join(privateDirectory, 'owned-tls.key');
    const certificatePath = join(privateDirectory, 'owned-tls.crt');
    await promisify(execFile)(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-days',
        '1',
        '-keyout',
        keyPath,
        '-out',
        certificatePath,
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1,DNS:localhost',
      ],
      { timeout: 10_000, maxBuffer: 16_384 },
    );
    const tls = { key: await readFile(keyPath), cert: await readFile(certificatePath) };
    // Different cookie sites exercise a real external-IdP redirect without DNS/hosts mutation.
    issuer = await startTestOidcIssuer({ tls, advertisedHostname: 'localhost' });
    assert.equal(new URL(issuer.issuer).protocol, 'https:');
    const apiPort = await freePort();
    let publicOrigin;
    let callbackRootPending = false;
    let callbackRootObserved = false;
    const crossSiteFlow = { callback: false, shell: false, strictSessionFetch: false };
    proxy = createTlsServer(tls, (request, response) => {
      const path = new URL(request.url ?? '/', publicOrigin).pathname;
      const strictSession = (request.headers.cookie ?? '').includes('__Host-legal_session=');
      if (path === '/api/auth/callback' && request.headers['sec-fetch-site'] === 'cross-site') {
        crossSiteFlow.callback = true;
        callbackRootPending = true;
      }
      if (path === '/' && callbackRootPending && !callbackRootObserved) {
        callbackRootObserved = true;
        callbackRootPending = false;
        crossSiteFlow.shell =
          request.headers['sec-fetch-site'] === 'cross-site' &&
          request.headers['sec-fetch-mode'] === 'navigate' &&
          request.headers['sec-fetch-dest'] === 'document' &&
          request.headers.origin === undefined;
        console.log(
          JSON.stringify({
            checkpoint: 'cross-site-return-navigation',
            crossSite: request.headers['sec-fetch-site'] === 'cross-site',
            navigate: request.headers['sec-fetch-mode'] === 'navigate',
            document: request.headers['sec-fetch-dest'] === 'document',
            noOrigin: request.headers.origin === undefined,
            strictSessionCookie: strictSession,
          }),
        );
      }
      if (
        path === '/api/session' &&
        request.headers['sec-fetch-site'] === 'same-origin' &&
        strictSession
      )
        crossSiteFlow.strictSessionFetch = true;
      const upstream = httpRequest(
        {
          hostname: '127.0.0.1',
          port: apiPort,
          path: request.url,
          method: request.method,
          headers: { ...request.headers, host: new URL(publicOrigin).host },
        },
        (incoming) => {
          response.writeHead(incoming.statusCode ?? 502, incoming.headers);
          incoming.pipe(response);
        },
      );
      upstream.once('error', () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      request.once('aborted', () => upstream.destroy());
      request.pipe(upstream);
    });
    publicOrigin = `https://127.0.0.1:${await listen(proxy)}`;
    stage = 'database creation and explicit bundle migration';
    await admin.query(`CREATE DATABASE ${databaseName}`);
    created = true;
    const ownerAddress = new URL(connectionString);
    ownerAddress.pathname = `/${databaseName}`;
    owner = new Pool({ connectionString: ownerAddress.toString(), max: 1 });
    const adminFile = await privateFile('operator-database', ownerAddress.toString());
    const operatorEnvironment = { LEGAL_ADMIN_DATABASE_URL_FILE: adminFile };
    await finiteCommand('migrate', operatorEnvironment);
    const applicationAddress = new URL(ownerAddress);
    applicationAddress.username = 'legal_workbench_app';
    application = new Pool({ connectionString: applicationAddress.toString(), max: 2 });
    const apiDatabaseFile = await privateFile('api-database', applicationAddress.toString());
    const workerDatabaseFile = await privateFile('worker-database', applicationAddress.toString());
    const oidcSecretFile = await privateFile('api-oidc-secret', issuer.clientSecret);
    assert.notEqual(apiDatabaseFile, workerDatabaseFile);
    const principalId = randomUUID(),
      firmId = randomUUID();
    const provision = await privateFile(
      'operator-provision.json',
      JSON.stringify({
        operator: 'owned-release-smoke',
        principalId,
        firmId,
        displayName: 'Synthetic release solicitor',
        createFirm: true,
      }),
    );
    const link = await privateFile(
      'operator-link.json',
      JSON.stringify({
        operator: 'owned-release-smoke',
        issuer: issuer.issuer,
        subject: 'synthetic-solicitor',
        principalId,
        firmId,
      }),
    );
    await finiteCommand('identity', operatorEnvironment, ['provision', provision]);
    await finiteCommand('identity', operatorEnvironment, ['link', link]);
    const publisherStatus = await privateFile(
      'operator-publisher-status.json',
      JSON.stringify({ operator: 'owned-release-smoke', firmId, principalId }),
    );
    assert.deepEqual(
      JSON.parse(
        await finiteCommand('identity', operatorEnvironment, [
          'library-publisher-status',
          publisherStatus,
        ]),
      ),
      { revision: 0, active: false },
    );
    const publisherGrant = await privateFile(
      'operator-publisher-grant.json',
      JSON.stringify({
        operator: 'owned-release-smoke',
        firmId,
        principalId,
        active: true,
        expectedRevision: 0,
      }),
    );
    await finiteCommand('identity', operatorEnvironment, ['library-publisher', publisherGrant]);
    assert.deepEqual(
      JSON.parse(
        await finiteCommand('identity', operatorEnvironment, [
          'library-publisher-status',
          publisherStatus,
        ]),
      ),
      { revision: 1, active: true },
    );
    stage = 'shipped parser isolation verification';
    const parserStatus = JSON.parse(await finiteCommand('parserVerify', {}));
    assert.deepEqual(parserStatus, { profile: 'linux-bubblewrap-v1', status: 'available' });
    stage = 'shipped database preflight and artifact schema binding';
    const preflight = JSON.parse(
      await finiteCommand('preflight', { LEGAL_DATABASE_URL_FILE: apiDatabaseFile }),
    );
    assert.equal(preflight.status, 'compatible');
    assert.equal(preflight.expectedSchemaVersion, manifest.migrationManifest.length);
    const apiEnvironment = {
      LEGAL_DATABASE_URL_FILE: apiDatabaseFile,
      LEGAL_PUBLIC_ORIGIN: publicOrigin,
      LEGAL_OIDC_ISSUER: issuer.issuer,
      LEGAL_OIDC_CLIENT_ID: issuer.clientId,
      LEGAL_OIDC_CLIENT_SECRET_FILE: oidcSecretFile,
      LEGAL_BIND_HOST: '127.0.0.1',
      LEGAL_PORT: String(apiPort),
      NODE_EXTRA_CA_CERTS: certificatePath,
    };
    const workerEnvironment = {
      LEGAL_DATABASE_URL_FILE: workerDatabaseFile,
      LEGAL_WORKER_MODE: '1',
      LEGAL_INGESTION_POLL_MS: '50',
    };
    assert.equal(
      Object.keys(workerEnvironment).some((key) => /OIDC|ADMIN|MODEL/u.test(key)),
      false,
    );
    const startRuntime = async () => {
      api = spawnBundle('api', apiEnvironment);
      worker = spawnBundle('ingestion', workerEnvironment);
      const startupDeadline = Date.now() + 25_000;
      for (;;) {
        check();
        if (api.record.child.exitCode !== null || worker.record.child.exitCode !== null)
          throw new Error('Owned runtime exited.');
        if (Date.now() >= startupDeadline)
          throw new Error('Owned runtime startup exceeded its deadline.');
        if (await probe(apiPort).catch(() => false)) break;
        await delay(100);
      }
      await expect
        .poll(() => worker.output.stdout.includes('Document extraction worker started.'), {
          timeout: 15_000,
        })
        .toBe(true);
      assert.equal(await probe(apiPort, '/healthz', 'alive'), true);
    };
    stage = 'actual bundle runtime startup';
    await startRuntime();
    let governedHistory, assistanceHistory, batchHistory;
    const profile = await packagedCellProfile(directory);
    const batchProfile = await packagedCellProfile(directory, 'synthetic-packaged-batch');
    const assistanceRuntime = await packagedCellRuntime(directory, application);
    const { exerciseTableAssistance, verifyTableAssistance } =
      await import('../apps/server/dist/test-support/table-assistance.js');
    const {
      createTableAssistanceBatchProofTable,
      exerciseTableAssistanceBatch,
      verifyTableAssistanceBatch,
      verifyTableAssistanceBatchRecords,
      withProtectedTableAssistanceRuns,
    } = await import('../apps/server/dist/test-support/table-assistance-batch.js');
    const browserResult = await runReleaseBrowserWorkflow({
      publicOrigin,
      issuerOrigin: issuer.issuer,
      principalId,
      tokenRequestCount: issuer.tokenRequestCount,
      restartRuntime: async ({ matterId, documentId }) => {
        governedHistory = await seedFirmCriteriaRecovery({
          context,
          publicOrigin,
          matterId,
          documentId,
        });
        stage = 'exact bound table assistance receipt and citation persistence';
        const subject = packagedCellSubject(principalId, governedHistory.table);
        await grantPackagedCellPolicy(directory, owner, profile, subject, firmId);
        assistanceHistory = await exerciseTableAssistance({
          ...assistanceRuntime,
          profile,
          subject,
          receipt: (prepared) => packagedCellReceipt(prepared, profile),
        });
        stage = 'exact bounded batch partial completion cancellation and unknown persistence';
        const batchTable = await createTableAssistanceBatchProofTable(
          assistanceRuntime.tables,
          principalId,
          governedHistory.table,
        );
        governedHistory.workflow.counts.criteria++;
        governedHistory.workflow.counts.tables++;
        await grantPackagedCellPolicy(
          directory,
          owner,
          batchProfile,
          packagedCellSubject(principalId, batchTable),
          firmId,
        );
        batchHistory = await withProtectedTableAssistanceRuns(
          application,
          [assistanceHistory.queuedRunId],
          () =>
            exerciseTableAssistanceBatch({
              otherProfiles: [profile],
              ...assistanceRuntime,
              profile: batchProfile,
              actorId: principalId,
              table: batchTable,
              receipt: (prepared) => packagedCellReceipt(prepared, batchProfile),
            }),
        );
        await verifyTableAssistance(assistanceRuntime.store, assistanceHistory);
        await Promise.all([stopOwnedProcess(api.record), stopOwnedProcess(worker.record)]);
        await startRuntime();
      },
      onResources: (resources) => {
        browser = resources.browser;
        if (resources.context) context = resources.context;
      },
      onStage: (value) => {
        stage = value;
      },
      check,
      launchOptions: { args: ['--host-resolver-rules=MAP localhost 127.0.0.1'] },
    });
    stage = 'retained exact firm publication and adoption after native restart';
    await verifyFirmCriteriaRecovery({ context, publicOrigin, expected: governedHistory });
    await verifyTableAssistance(assistanceRuntime.store, assistanceHistory);
    await verifyTableAssistanceBatch(assistanceRuntime.store, batchHistory);
    await verifyTableAssistanceBatchRecords(application, batchHistory);
    const batchTable = await assistanceRuntime.tables.getTable(
      principalId,
      batchHistory.matterId,
      batchHistory.tableId,
    );
    assert.ok(batchTable);
    assert.ok(
      batchTable.cells.every((cell) => cell.revision === 0 && cell.answer.state === 'unanswered'),
    );
    stage = 'cross-site browser observations';
    console.log(
      JSON.stringify({
        checkpoint: 'cross-site-browser-observations',
        callback: crossSiteFlow.callback,
        shell: crossSiteFlow.shell,
        strictSessionFetch: crossSiteFlow.strictSessionFetch,
      }),
    );
    assert.deepEqual(crossSiteFlow, { callback: true, shell: true, strictSessionFetch: true });
    stage = 'API diagnostic verification';
    assert.equal(api.output.stderr, '');
    stage = 'ingestion diagnostic verification';
    assert.equal(worker.output.stderr, '');
    check();
    result = {
      schemaVersion: 1,
      status: 'passed',
      profile: manifest.profile,
      bundleManifestSha256,
      sourceFixtureSha256: browserResult.sourceFixtureSha256,
      verifiedSchemaVersion: preflight.expectedSchemaVersion,
      checks: [
        'built-csp',
        'liveness-and-database-readiness',
        'https-oidc-pkce',
        'cross-site-redirect-and-strict-session',
        'private-service-inputs',
        'isolated-docx-ingestion',
        'exact-evidence',
        'retained-original-byte-hashes',
        'review-bound-task',
        'version-bound-table-human-answer',
        'same-database-process-restart',
        'persisted-session-and-history',
        'explicit-publisher-policy-and-cas-status',
        'atomic-published-criteria-table-and-two-matter-adoption',
        'version-withdrawal-and-retained-adoption-after-restart',
        'table-assistance-cancel-queued-unknown-receipt-validated-citations-after-restart',
        'selected-cell-batch-partial-progress-cancellation-unknown-and-command-replay-after-restart',
      ],
      limitations: [
        'Synthetic loopback identity and TLS; no approved firm IdP or clean-host proof.',
        'Table-assistance receipt is an owned synthetic fixture processed by shipped implementations; no model dispatch, Word acceptance or production data.',
      ],
    };
  } catch (error) {
    failure = new Error(`Self-host smoke failed during ${stage}.`, { cause: error });
  } finally {
    process.removeListener('SIGINT', signal);
    process.removeListener('SIGTERM', signal);
    await interrupting;
    let clean = true;
    const cleanup = async (operation) => {
      try {
        await operation();
      } catch {
        clean = false;
      }
    };
    await cleanup(async () => {
      if (context) await context.close();
    });
    await cleanup(async () => {
      if (browser) await browser.close();
    });
    for (const record of children) await cleanup(() => stopOwnedProcess(record));
    await cleanup(() => closeServer(proxy));
    await cleanup(async () => {
      if (issuer) await issuer.close();
    });
    if (clean)
      await cleanup(() =>
        cleanupTestDatabase({ admin, databaseName, created, pools: [application, owner] }),
      );
    else
      await cleanup(async () => {
        if (application) await application.end();
        if (owner) await owner.end();
        await admin.end();
      });
    if (clean && privateDirectory)
      await cleanup(() => rm(privateDirectory, { recursive: true, force: true }));
    if (!clean)
      failure = new Error(
        'Owned self-host smoke cleanup did not complete; private resources retained.',
        { cause: failure },
      );
  }
  if (failure) throw failure;
  return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await runIsolatedSelfHostSmoke(smokeArguments(process.argv.slice(2)));
  } catch (error) {
    console.error(
      error instanceof Error && /^Self-host smoke failed during [a-zA-Z -]+\.$/u.test(error.message)
        ? error.message
        : 'Self-host smoke refused or unavailable.',
    );
    process.exitCode = 1;
  }
}
