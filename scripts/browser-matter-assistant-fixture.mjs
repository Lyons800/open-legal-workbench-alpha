/** Owned loopback protocol peer for matter-assistant engineering tests. Never shipped. */
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const invalid = () =>
  new Error('The owned matter-assistant protocol fixture rejected its request.');
export async function installBrowserMatterAssistantFixture(pool) {
  await pool.query(`
    CREATE TABLE browser_fixture.assistant_response_plans (
      matter_id uuid PRIMARY KEY,
      mode text NOT NULL CHECK(mode IN ('valid','foreign','refusal','http-error','unassessed')),
      held boolean NOT NULL
    );
    CREATE TABLE browser_fixture.assistant_requests (
      run_id uuid PRIMARY KEY, matter_id uuid NOT NULL,
      request_count integer NOT NULL CHECK(request_count>0),
      mode text NOT NULL CHECK(mode IN ('valid','foreign','refusal','http-error','unassessed')),
      released boolean NOT NULL
    );
    REVOKE ALL ON browser_fixture.assistant_response_plans,browser_fixture.assistant_requests
      FROM PUBLIC,legal_workbench_app;
  `);
}

export async function respondBrowserMatterAssistant({
  pool,
  firmId,
  principalId,
  owned,
  bytes,
  body,
  request,
  response,
  stopped,
}) {
  const rows = await pool.query(
    `SELECT r.id,r.matter_id,r.manifest,r.context_sha256,r.phase
     FROM workbench.matter_assistant_runs r
     JOIN workbench.matter_assistant_dispatches d ON d.run_id=r.id
     WHERE r.manifest_sha256=$1 AND r.firm_id=$2 AND r.subject_id=$3
       AND r.prepared_sha256=$4 AND d.request_sha256=$4 AND d.invocation_id=$5`,
    [
      owned.manifestSha256,
      firmId,
      principalId,
      createHash('sha256').update(bytes).digest('hex'),
      request.headers['x-client-request-id'],
    ],
  );
  if (rows.rowCount !== 1) throw invalid();
  const run = rows.rows[0];
  if (owned.contextSha256 !== run.context_sha256 || owned.question !== run.manifest.question)
    throw invalid();
  const plan = await pool.query(
    'DELETE FROM browser_fixture.assistant_response_plans WHERE matter_id=$1 RETURNING mode,held',
    [run.matter_id],
  );
  const observed = await pool.query(
    `INSERT INTO browser_fixture.assistant_requests(run_id,matter_id,request_count,mode,released)
     VALUES($1,$2,1,$3,$4)
     ON CONFLICT(run_id) DO UPDATE SET request_count=browser_fixture.assistant_requests.request_count+1
     RETURNING mode,released`,
    [run.id, run.matter_id, plan.rows[0]?.mode ?? 'valid', !(plan.rows[0]?.held ?? false)],
  );
  // Journal every actual attempt before rejecting redispatch; a count assertion must expose it.
  if (run.phase !== 'dispatching') throw invalid();
  const until = Date.now() + 55_000;
  while (!stopped() && !response.destroyed) {
    const state = await pool.query(
      'SELECT released FROM browser_fixture.assistant_requests WHERE run_id=$1',
      [run.id],
    );
    if (state.rows[0]?.released === true) break;
    if (Date.now() >= until)
      throw new Error('The owned matter-assistant response latch timed out.');
    await delay(20);
  }
  if (stopped() || response.destroyed) return;
  const segments = owned.context?.segments;
  const segment = Array.isArray(segments)
    ? (segments.find((item) => item.text?.includes('SYNTHETIC BROWSER FIXTURE')) ?? segments[0])
    : undefined;
  if (!segment?.text || !segment.id) throw invalid();
  const mode = observed.rows[0].mode;
  const common = {
    schemaVersion: 1,
    explanation: 'Owned synthetic answer for engineering verification.',
    limitations: ['Synthetic response; citation location does not establish legal support.'],
  };
  const answer =
    mode === 'unassessed'
      ? { ...common, outcome: 'unassessed', reason: 'not-found', answer: null, citations: [] }
      : {
          ...common,
          outcome: 'answered',
          answer: 'Owned suggested matter answer. A human must inspect the exact source.',
          citations: [
            {
              segmentId: mode === 'foreign' ? `seg-${'0'.repeat(64)}` : segment.id,
              quote: segment.text,
            },
          ],
        };
  response.writeHead(mode === 'http-error' ? 429 : 200, {
    'Content-Type': 'application/json',
    'x-request-id': `browser-owned-matter-${run.id}`,
  });
  if (mode === 'http-error') {
    response.end('{"error":{"type":"synthetic_limit","message":"owned private diagnostic"}}');
    return;
  }
  response.end(
    JSON.stringify({
      object: 'response',
      id: `resp_browser_matter_${run.id}`,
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
              : { type: 'output_text', text: JSON.stringify({ answer }), annotations: [] },
          ],
        },
      ],
      usage: { input_tokens: 20, output_tokens: 4, total_tokens: 24 },
    }),
  );
}
