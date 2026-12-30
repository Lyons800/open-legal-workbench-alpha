/** Owned loopback protocol peer for table-cell engineering tests. Never shipped. */
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

const invalid = () => new Error('The owned cell-assistance protocol fixture rejected its request.');
export async function installBrowserTableAssistanceFixture(pool) {
  await pool.query(`
    CREATE TABLE browser_fixture.cell_response_plans (
      table_id uuid NOT NULL, matter_id uuid NOT NULL, row_id uuid NOT NULL, criterion_id uuid NOT NULL,
      mode text NOT NULL CHECK(mode IN ('valid','foreign','refusal','http-error','unassessed')),
      held boolean NOT NULL, PRIMARY KEY(table_id,row_id,criterion_id)
    );
    CREATE TABLE browser_fixture.cell_requests (
      run_id uuid PRIMARY KEY, table_id uuid NOT NULL, matter_id uuid NOT NULL,
      request_count integer NOT NULL CHECK(request_count>0),
      mode text NOT NULL CHECK(mode IN ('valid','foreign','refusal','http-error','unassessed')),
      released boolean NOT NULL
    );
    REVOKE ALL ON browser_fixture.cell_response_plans,browser_fixture.cell_requests FROM PUBLIC,legal_workbench_app;
  `);
}

export async function respondBrowserTableAssistance({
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
    `SELECT r.id,r.table_id,r.matter_id,r.document_version_id,r.criterion_id,r.manifest,r.context_sha256,r.phase
     FROM workbench.table_assistance_runs r JOIN workbench.table_assistance_dispatches d ON d.run_id=r.id
     WHERE r.manifest_sha256=$1 AND r.firm_id=$2 AND r.subject_id=$3 AND r.prepared_sha256=$4
       AND d.request_sha256=$4 AND d.invocation_id=$5`,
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
  if (
    owned.contextSha256 !== run.context_sha256 ||
    owned.source?.input?.documentVersionId !== run.document_version_id ||
    owned.criterion?.id !== run.criterion_id
  )
    throw invalid();
  const plan = await pool.query(
    'DELETE FROM browser_fixture.cell_response_plans WHERE table_id=$1 AND matter_id=$2 AND row_id=$3 AND criterion_id=$4 RETURNING mode,held',
    [run.table_id, run.matter_id, run.document_version_id, run.criterion_id],
  );
  const observed = await pool.query(
    `INSERT INTO browser_fixture.cell_requests(run_id,table_id,matter_id,request_count,mode,released)
     VALUES($1,$2,$3,1,$4,$5) ON CONFLICT(run_id) DO UPDATE SET request_count=browser_fixture.cell_requests.request_count+1 RETURNING mode,released`,
    [
      run.id,
      run.table_id,
      run.matter_id,
      plan.rows[0]?.mode ?? 'valid',
      !(plan.rows[0]?.held ?? false),
    ],
  );
  const mode = observed.rows[0].mode;
  // Journal even a forbidden second attempt so a once-only assertion cannot hide redispatch.
  if (run.phase !== 'dispatching') throw invalid();
  const until = Date.now() + 55000;
  while (!stopped() && !response.destroyed) {
    const state = await pool.query(
      'SELECT released FROM browser_fixture.cell_requests WHERE run_id=$1',
      [run.id],
    );
    if (state.rows[0]?.released === true) break;
    if (Date.now() >= until) throw new Error('The owned cell-assistance response latch timed out.');
    await delay(20);
  }
  if (stopped() || response.destroyed) return;
  const segment = owned.source.segments[0];
  if (!segment?.text) throw invalid();
  const criterion = owned.criterion;
  const value =
    criterion.answerType === 'boolean'
      ? { type: 'boolean', boolean: false }
      : criterion.answerType === 'date'
        ? { type: 'date', date: '2027-01-15' }
        : criterion.answerType === 'choice'
          ? { type: 'choice', choice: criterion.choices[0] }
          : { type: 'text', text: 'Owned suggested wording.' };
  const common = {
    schemaVersion: 1,
    explanation: 'Owned synthetic cell suggestion for engineering verification.',
    limitations: ['Synthetic response; citation location does not establish legal support.'],
  };
  const answer =
    mode === 'unassessed'
      ? { ...common, outcome: 'unassessed', reason: 'not-found', value: null, citations: [] }
      : {
          ...common,
          outcome: 'suggested',
          value,
          citations: [
            {
              segmentId: mode === 'foreign' ? `seg-${'0'.repeat(64)}` : segment.id,
              quote: segment.text,
            },
          ],
        };
  response.writeHead(mode === 'http-error' ? 429 : 200, {
    'Content-Type': 'application/json',
    'x-request-id': `browser-owned-cell-${run.id}`,
  });
  if (mode === 'http-error') {
    response.end('{"error":{"type":"synthetic_limit","message":"owned private diagnostic"}}');
    return;
  }
  response.end(
    JSON.stringify({
      object: 'response',
      id: `resp_browser_cell_${run.id}`,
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
