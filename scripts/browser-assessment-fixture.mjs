import {
  installBrowserTableAssistanceFixture,
  respondBrowserTableAssistance,
} from './browser-table-assistance-fixture.mjs';
import {
  installBrowserMatterAssistantFixture,
  respondBrowserMatterAssistant,
} from './browser-matter-assistant-fixture.mjs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TextDecoder } from 'node:util';

const invalid = () => new Error('The owned assessment protocol fixture rejected its request.');

/** Test-only protocol peer. All control rows live outside the product schema in a fresh owned DB. */
export async function createBrowserAssessmentFixture({ pool, runtimeId, principalId, firmId }) {
  if (!/^[a-f0-9]{32}$/.test(runtimeId)) throw invalid();
  const identity = await pool.query(
    'SELECT 1 FROM workbench.principals WHERE id=$1 AND firm_id=$2 AND active AND current_database()=$3',
    [principalId, firmId, `legal_browser_${runtimeId}`],
  );
  if (identity.rowCount !== 1) throw invalid();
  const directory = await mkdtemp(join(tmpdir(), 'legal-browser-assessment-'));
  let server;
  let stopping = false;
  const pending = new Set();
  let rejectFailure;
  const failed = new Promise((_, reject) => {
    rejectFailure = reject;
  });
  void failed.catch(() => undefined);
  const close = async ({ removePrivateState = true } = {}) => {
    stopping = true;
    if (server?.listening) {
      await new Promise((accept, reject) => {
        const timer = setTimeout(
          () => reject(new Error('The owned TLS fixture did not close.')),
          3000,
        );
        server.close((error) => {
          clearTimeout(timer);
          if (error) reject(new Error('The owned TLS fixture did not close.'));
          else accept();
        });
        server.closeAllConnections();
      });
    }
    await Promise.all([...pending]);
    if (removePrivateState) await rm(directory, { recursive: true });
  };
  try {
    await chmod(directory, 0o700);
    const keyPath = join(directory, 'owned.key');
    const certificatePath = join(directory, 'owned.crt');
    const generated = spawnSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        keyPath,
        '-out',
        certificatePath,
        '-days',
        '2',
        '-subj',
        '/CN=localhost',
        '-addext',
        'subjectAltName=DNS:localhost,IP:127.0.0.1',
      ],
      { stdio: 'ignore', timeout: 10000 },
    );
    if (generated.status !== 0)
      throw new Error('The owned TLS certificate could not be generated.');
    await chmod(keyPath, 0o600);
    await pool.query(`
      CREATE SCHEMA browser_fixture;
      REVOKE ALL ON SCHEMA browser_fixture FROM PUBLIC, legal_workbench_app;
      CREATE TABLE browser_fixture.runtime (id text PRIMARY KEY, profile jsonb NOT NULL);
      CREATE TABLE browser_fixture.response_plans (
        review_id uuid PRIMARY KEY, matter_id uuid NOT NULL,
        mode text NOT NULL CHECK (mode IN ('valid','foreign','refusal','http-error')),
        held boolean NOT NULL
      );
      CREATE TABLE browser_fixture.requests (
        run_id uuid PRIMARY KEY, review_id uuid NOT NULL, matter_id uuid NOT NULL,
        request_count integer NOT NULL CHECK (request_count > 0),
        mode text NOT NULL CHECK (mode IN ('valid','foreign','refusal','http-error')),
        released boolean NOT NULL, observed_at timestamptz NOT NULL DEFAULT clock_timestamp()
      );
      REVOKE ALL ON ALL TABLES IN SCHEMA browser_fixture FROM PUBLIC, legal_workbench_app;
    `);
    await installBrowserTableAssistanceFixture(pool);
    await installBrowserMatterAssistantFixture(pool);
    const credential = 'owned-browser-synthetic-token';
    server = createServer(
      { key: await readFile(keyPath), cert: await readFile(certificatePath) },
      (request, response) => {
        const operation = (async () => {
          if (
            request.url !== '/v1/responses' ||
            request.method !== 'POST' ||
            request.headers.authorization !== `Bearer ${credential}`
          )
            throw invalid();
          const parts = [];
          let length = 0;
          for await (const part of request) {
            const bytes = Buffer.from(part);
            length += bytes.length;
            if (length > 262144) throw invalid();
            parts.push(bytes);
          }
          const bytes = Buffer.concat(parts);
          const body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
          if (
            body.store !== false ||
            body.stream !== false ||
            body.background !== false ||
            !Array.isArray(body.tools) ||
            body.tools.length !== 0 ||
            typeof body.input?.[0]?.content?.[0]?.text !== 'string'
          )
            throw invalid();
          const owned = JSON.parse(body.input[0].content[0].text);
          if (!/^[a-f0-9]{64}$/.test(owned.manifestSha256)) throw invalid();
          if (owned.workflow === 'matter-assistant') {
            await respondBrowserMatterAssistant({
              pool,
              firmId,
              principalId,
              owned,
              bytes,
              body,
              request,
              response,
              stopped: () => stopping,
            });
            return;
          }
          if (owned.workflow === 'table-cell-assistance') {
            await respondBrowserTableAssistance({
              pool,
              firmId,
              principalId,
              owned,
              bytes,
              body,
              request,
              response,
              stopped: () => stopping,
            });
            return;
          }
          const rows = await pool.query(
            `SELECT r.id,r.review_id,r.matter_id,r.manifest,c.context
             FROM workbench.model_review_runs r
             JOIN workbench.assessment_contexts c ON c.run_id=r.id
             JOIN workbench.model_invocations i ON i.run_id=r.id
             WHERE r.manifest_sha256=$1 AND r.firm_id=$2 AND r.subject_id=$3
             AND r.workflow_version=2 AND c.request_sha256=$4
             AND i.snapshot->>'state'='dispatching'`,
            [
              owned.manifestSha256,
              firmId,
              principalId,
              createHash('sha256').update(bytes).digest('hex'),
            ],
          );
          if (rows.rowCount !== 1) throw invalid();
          const run = rows.rows[0];
          if (owned.context.contextSha256 !== run.context.contextSha256) throw invalid();
          const plan = await pool.query(
            'DELETE FROM browser_fixture.response_plans WHERE review_id=$1 AND matter_id=$2 RETURNING mode,held',
            [run.review_id, run.matter_id],
          );
          const observed = await pool.query(
            `INSERT INTO browser_fixture.requests(run_id,review_id,matter_id,request_count,mode,released)
             VALUES($1,$2,$3,1,$4,$5)
             ON CONFLICT(run_id) DO UPDATE SET request_count=browser_fixture.requests.request_count+1
             RETURNING mode,released`,
            [
              run.id,
              run.review_id,
              run.matter_id,
              plan.rows[0]?.mode ?? 'valid',
              !(plan.rows[0]?.held ?? false),
            ],
          );
          const mode = observed.rows[0].mode;
          const until = Date.now() + 55000;
          while (!stopping && !response.destroyed) {
            const state = await pool.query(
              'SELECT released FROM browser_fixture.requests WHERE run_id=$1',
              [run.id],
            );
            if (state.rows[0]?.released === true) break;
            if (Date.now() >= until)
              throw new Error('The owned assessment response latch timed out.');
            await delay(20);
          }
          if (stopping || response.destroyed) return;
          const contract = run.manifest.inputs.find((item) => item.role === 'contract');
          const segment = owned.context.segments.find(
            (item) => item.documentVersionId === contract?.documentVersionId,
          );
          if (!segment?.text) throw invalid();
          const answer = {
            schemaVersion: 1,
            assessments: owned.criteria.map((criterion, index) =>
              index === 1
                ? {
                    criterionId: criterion.id,
                    outcome: 'unassessed',
                    explanation:
                      'The synthetic processor has no supported conclusion for this criterion.',
                    limitations: ['Synthetic unassessed criterion; human review required.'],
                    citations: [],
                    suggestion: null,
                  }
                : {
                    criterionId: criterion.id,
                    outcome: 'evidenced-issue',
                    explanation: 'Owned synthetic assessment for browser engineering verification.',
                    limitations: ['Synthetic response; no legal-quality claim.'],
                    citations: [
                      {
                        segmentId: mode === 'foreign' ? `seg-${'0'.repeat(64)}` : segment.id,
                        quote: segment.text,
                      },
                    ],
                    suggestion: {
                      title: 'Owned synthetic suggestion',
                      details: 'Inspect this synthetic clause before recording your finding.',
                    },
                  },
            ),
          };
          response.writeHead(mode === 'http-error' ? 429 : 200, {
            'Content-Type': 'application/json',
            'x-request-id': `browser-owned-${run.id}`,
          });
          if (mode === 'http-error') {
            response.end(
              '{"error":{"type":"synthetic_limit","message":"owned private diagnostic"}}',
            );
            return;
          }
          response.end(
            JSON.stringify({
              object: 'response',
              id: `resp_browser_${run.id}`,
              model: body.model,
              status: 'completed',
              error: null,
              incomplete_details: null,
              output: [
                {
                  type: 'message',
                  role: 'assistant',
                  status: 'completed',
                  content: [
                    mode === 'refusal'
                      ? { type: 'refusal', refusal: 'Owned synthetic refusal' }
                      : { type: 'output_text', text: JSON.stringify(answer), annotations: [] },
                  ],
                },
              ],
              usage: { input_tokens: 20, output_tokens: 4, total_tokens: 24 },
            }),
          );
        })().catch(() => {
          if (!stopping) rejectFailure(new Error('The owned assessment protocol fixture failed.'));
          response.destroy();
        });
        pending.add(operation);
        void operation.finally(() => pending.delete(operation));
      },
    );
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== '127.0.0.1') throw invalid();
    const { parseProcessingConfiguration } =
      await import('../apps/server/dist/processing-configuration.js');
    const descriptor = {
      id: 'browser-synthetic-review',
      protocol: 'openai-responses-v1',
      processingMode: 'customer-controlled-cloud',
      endpoint: `https://127.0.0.1:${address.port}/v1/responses`,
      model: 'browser-synthetic-model-v1',
      credentialEnvironmentVariable: 'LEGAL_MODEL_BROWSER_SYNTHETIC_KEY',
      accountBinding: 'owned-browser-fixture-account',
      processingLocation: 'Owned loopback TLS fixture',
      dataPolicyReference: 'Synthetic engineering verification only',
      storeResponses: false,
      limits: {
        maxInputBytes: 131072,
        maxOutputTokens: 4096,
        maxResponseBytes: 262144,
        requestTimeoutMs: 60000,
      },
      reviewBudget: {
        currency: 'EUR',
        reservationMicros: 100000,
        maxOutstandingMicros: 1000000000,
        maxConcurrentInvocations: 2,
      },
    };
    const catalog = { schemaVersion: 1, profiles: [descriptor] };
    const profile = parseProcessingConfiguration(catalog)[0];
    await pool.query('INSERT INTO browser_fixture.runtime(id,profile) VALUES($1,$2::jsonb)', [
      runtimeId,
      JSON.stringify(profile),
    ]);
    const catalogFile = join(directory, 'processors.json');
    await writeFile(catalogFile, JSON.stringify(catalog), { mode: 0o600 });
    return Object.freeze({ profile, credential, catalogFile, certificatePath, failed, close });
  } catch {
    await close();
    throw new Error('The owned assessment fixture could not start.');
  }
}
