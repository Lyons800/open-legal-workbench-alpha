/** Owned synthetic persistence proof. Never shipped or imported by production. No network inference. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const fixtureConfiguration = {
  schemaVersion: 1,
  profiles: [
    {
      id: 'synthetic-packaged-cell',
      protocol: 'openai-responses-v1',
      processingMode: 'customer-controlled-cloud',
      endpoint: 'https://processor.example.invalid/v1/responses',
      model: 'synthetic-packaged-model-v1',
      credentialEnvironmentVariable: 'LEGAL_MODEL_SYNTHETIC_PACKAGED_KEY',
      accountBinding: 'owned-packaged-fixture',
      processingLocation: 'owned-synthetic-location',
      dataPolicyReference: 'owned-synthetic-persistence-only',
      storeResponses: false,
      limits: {
        maxInputBytes: 131072,
        maxOutputTokens: 4096,
        maxResponseBytes: 262144,
        requestTimeoutMs: 30000,
      },
      reviewBudget: {
        currency: 'EUR',
        reservationMicros: 100000,
        maxOutstandingMicros: 400000,
        maxConcurrentInvocations: 2,
      },
    },
  ],
};
export async function packagedCellProfile(directory = root, id = 'synthetic-packaged-cell') {
  const { parseProcessingConfiguration } = await import(
    pathToFileURL(join(directory, 'apps/server/dist/processing-configuration.js')).href
  );
  const profile = parseProcessingConfiguration({
    ...fixtureConfiguration,
    profiles: fixtureConfiguration.profiles.map((profile) => ({ ...profile, id })),
  })[0];
  assert.ok(profile);
  return profile;
}

/** The owned fixture pins its expected policy revision before adding a distinct processing profile.
 * These explicit fixture grants are not administrator acceptance. No production role gains a secret. */
export function packagedCellPolicySql(profile, subject, firmId, baseRevision = 0) {
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u;
  for (const value of [firmId, subject.actorId, subject.matterId, subject.rowDocumentVersionId])
    assert.match(value, uuid);
  assert.ok(['synthetic-packaged-cell', 'synthetic-packaged-batch'].includes(profile.id));
  assert.ok(Number.isSafeInteger(baseRevision) && baseRevision >= 0 && baseRevision <= 100);
  assert.match(profile.configurationSha256, /^[a-f0-9]{64}$/u);
  const f = `'${firmId}'`,
    p = `'${profile.id}'`,
    h = `'${profile.configurationSha256}'`;
  const identifiers = JSON.stringify({
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    active: true,
  });
  return `BEGIN;
    DO $$ BEGIN IF COALESCE((SELECT revision FROM workbench.processing_policy_revisions WHERE firm_id=${f}),0) <> ${baseRevision} THEN RAISE EXCEPTION 'Owned policy fixture revision changed'; END IF; END $$;
    INSERT INTO workbench.processing_policy_revisions(firm_id,revision) VALUES(${f},${baseRevision + 3}) ON CONFLICT(firm_id) DO UPDATE SET revision=EXCLUDED.revision;
    INSERT INTO workbench.processing_profile_approvals VALUES(${f},${p},${h},true);
    INSERT INTO workbench.matter_processing_grants VALUES(${f},'${subject.matterId}','${subject.actorId}',${p},${h},true);
    INSERT INTO workbench.source_processing_grants VALUES(${f},'${subject.matterId}','${subject.rowDocumentVersionId}',${p},${h},true);
    INSERT INTO workbench.processing_admin_audit(id,firm_id,policy_revision,operator_label,operation,identifiers) VALUES
    ('${randomUUID()}',${f},${baseRevision + 1},'Owned synthetic packaged fixture','profile.active-set','${identifiers}'::jsonb),
    ('${randomUUID()}',${f},${baseRevision + 2},'Owned synthetic packaged fixture','matter.active-set','${JSON.stringify({ ...JSON.parse(identifiers), matterId: subject.matterId, principalId: subject.actorId })}'::jsonb),
    ('${randomUUID()}',${f},${baseRevision + 3},'Owned synthetic packaged fixture','source.active-set','${JSON.stringify({ ...JSON.parse(identifiers), matterId: subject.matterId, documentVersionId: subject.rowDocumentVersionId })}'::jsonb);
    COMMIT;`;
}

/** Native proof can use the actual shipped privileged policy owner directly. */
export async function grantPackagedCellPolicy(directory, owner, profile, subject, firmId) {
  const { ProcessingRepository } = await import(
    pathToFileURL(
      join(directory, 'apps/server/dist/infrastructure/postgres/processing-repository.js'),
    ).href
  );
  const permissions = new ProcessingRepository(owner);
  const revision = await permissions.getRevision(firmId);
  const common = {
    firmId,
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    active: true,
  };
  const operator = 'Owned synthetic packaged fixture';
  await permissions.setProfile({ ...common, expectedRevision: revision }, operator);
  await permissions.setMatter(
    {
      ...common,
      matterId: subject.matterId,
      principalId: subject.actorId,
      expectedRevision: revision + 1,
    },
    operator,
  );
  await permissions.setSource(
    {
      ...common,
      matterId: subject.matterId,
      documentVersionId: subject.rowDocumentVersionId,
      expectedRevision: revision + 2,
    },
    operator,
  );
}

export function packagedCellSubject(principalId, table) {
  const cell = table.cells.find((value) => !value.locked && value.answer.state === 'unanswered');
  assert.ok(cell);
  assert.equal(
    table.criteriaVersion.criteria.find((criterion) => criterion.id === cell.criterionId)
      ?.answerType,
    'boolean',
  );
  return {
    actorId: principalId,
    matterId: table.table.matterId,
    tableId: table.table.id,
    rowDocumentVersionId: cell.rowDocumentVersionId,
    criterionId: cell.criterionId,
    expectedCellRevision: cell.revision,
  };
}

/** Literal owned envelope, created from the exact prepared context. It never leaves this process. */
export function packagedCellReceipt(prepared, profile) {
  const wire = JSON.parse(prepared.body);
  const request = JSON.parse(wire.input[0].content[0].text);
  const segment = request.source.segments[0];
  assert.ok(segment && segment.text.trim());
  const answer = {
    schemaVersion: 1,
    outcome: 'suggested',
    value: { type: 'boolean', boolean: true },
    explanation: 'Owned synthetic response tests persistence and citation location only.',
    limitations: ['No inference or legal-quality acceptance.'],
    citations: [{ segmentId: segment.id, quote: segment.text }],
  };
  return {
    bytes: Buffer.from(
      JSON.stringify({
        object: 'response',
        id: 'owned-packaged-table-response',
        model: profile.model,
        status: 'completed',
        error: null,
        incomplete_details: null,
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: JSON.stringify({ answer }), annotations: [] }],
          },
        ],
        usage: { input_tokens: 10, output_tokens: 20, total_tokens: 30 },
      }),
    ),
    httpStatus: 200,
    providerRequestId: 'owned-packaged-table-request',
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}

/** Inject only shipped production implementations; the exercise stays outside the inventory. */
export async function packagedCellRuntime(directory, pool) {
  const [
    { TableAssistanceRepository },
    adapter,
    { WorkbenchRepository },
    { ReviewTableRepository },
  ] = await Promise.all([
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/table-assistance-repository.js'),
      ).href
    ),
    import(
      pathToFileURL(join(directory, 'apps/server/dist/infrastructure/models/table-assistance.js'))
        .href
    ),
    import(
      pathToFileURL(join(directory, 'apps/server/dist/infrastructure/postgres/repository.js')).href
    ),
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/review-table-repository.js'),
      ).href
    ),
  ]);
  return {
    tables: new ReviewTableRepository(pool),
    workbench: new WorkbenchRepository(pool),
    store: new TableAssistanceRepository(pool, {
      planDispatch: adapter.planTableAssistanceDispatch,
      decodeReceipt: adapter.decodeTableAssistanceResponse,
    }),
    decodeReceipt: adapter.decodeTableAssistanceResponse,
  };
}

/** stdin-only test driver: no added image files, mounted fixture code, runtime flags or credential. */
export async function packagedCellContainerProgram({ subject, profile, proof, save = false }) {
  const {
    exerciseTableAssistance,
    verifyTableAssistance,
    exerciseTableAssistanceSave,
    verifyTableAssistanceSave,
  } = await import('../apps/server/dist/test-support/table-assistance.js');
  return `import assert from 'node:assert/strict';
    import { randomUUID } from 'node:crypto';
    const exerciseTableAssistance = ${exerciseTableAssistance.toString()};
    const verifyTableAssistance = ${verifyTableAssistance.toString()};
    const exerciseTableAssistanceSave = ${exerciseTableAssistanceSave.toString()};
    const verifyTableAssistanceSave = ${verifyTableAssistanceSave.toString()};
    const packagedCellReceipt = ${packagedCellReceipt.toString()};
    const { default: pg } = await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
    const { resolveCompositionSecrets } = await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
    const { parseProcessingConfiguration } = await import('/opt/workbench/apps/server/dist/processing-configuration.js');
    const { TableAssistanceRepository } = await import('/opt/workbench/apps/server/dist/infrastructure/postgres/table-assistance-repository.js');
    const adapter = await import('/opt/workbench/apps/server/dist/infrastructure/models/table-assistance.js');
    const {WorkbenchRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/repository.js');
    const profile = parseProcessingConfiguration(${JSON.stringify(fixtureConfiguration)})[0];
    assert.deepEqual(profile, ${JSON.stringify(profile)});
    const environment = await resolveCompositionSecrets(process.env, 'api');
    const pool = new pg.Pool({ connectionString: environment.LEGAL_DATABASE_URL, max: 2 });
    try {
      const store = new TableAssistanceRepository(pool, { planDispatch: adapter.planTableAssistanceDispatch, decodeReceipt: adapter.decodeTableAssistanceResponse });
      const subject = ${JSON.stringify(subject)};
      const proof = ${JSON.stringify(proof ?? null)};
      const verifyStoredBindings = async (saved) => {
        // Public operations first reauthorize the complete table; only bounded fixture metadata
        // and hashes are selected below. No response body or source text is returned or printed.
        await verifyTableAssistance(store, saved);
        const uncertainty = await pool.query('SELECT metadata FROM workbench.table_assistance_uncertainties WHERE run_id=$1', [saved.unknownRunId]);
        assert.equal(uncertainty.rowCount, 1);
        assert.deepEqual(uncertainty.rows[0].metadata, { httpStatus: 502, providerRequestId: 'owned-artifact-uncertain-trace', usage: { inputTokens: 9, outputTokens: 2 } });
        const hold = await pool.query('SELECT d.profile_id,b.currency,b.amount_micros::text AS amount_micros,g.currency AS guard_currency FROM workbench.table_assistance_dispatches d JOIN workbench.table_assistance_budget_holds b ON b.invocation_id=d.invocation_id AND b.firm_id=d.firm_id AND b.profile_id=d.profile_id JOIN workbench.model_review_budget_guards g ON g.firm_id=b.firm_id AND g.profile_id=b.profile_id WHERE d.run_id=$1', [saved.unknownRunId]);
        assert.equal(hold.rowCount, 1);
        assert.deepEqual(hold.rows[0], { profile_id: profile.id, currency: profile.reviewBudget.currency, amount_micros: String(profile.reviewBudget.reservationMicros), guard_currency: profile.reviewBudget.currency });
        const result = await store.getResult(saved.subject.actorId,saved.subject.matterId,saved.subject.tableId,saved.completedRunId);
        assert.ok(result);
        const receipt = await pool.query("SELECT r.response_sha256,encode(sha256(r.response_bytes),'hex') AS actual_sha256,v.response_sha256 AS result_response_sha256,v.metadata->>'responseSha256' AS metadata_response_sha256,v.metadata->>'contentSha256' AS result_sha256,v.id AS result_id FROM workbench.table_assistance_receipts r JOIN workbench.table_assistance_results v ON v.run_id=r.run_id WHERE r.run_id=$1", [saved.completedRunId]);
        assert.equal(receipt.rowCount, 1);
        assert.match(receipt.rows[0].actual_sha256,/^[a-f0-9]{64}$/);
        assert.equal(receipt.rows[0].actual_sha256, result.responseSha256);
        assert.equal(receipt.rows[0].response_sha256, result.responseSha256);
        assert.equal(receipt.rows[0].result_response_sha256, result.responseSha256);
        assert.equal(receipt.rows[0].metadata_response_sha256, result.responseSha256);
        assert.equal(receipt.rows[0].result_sha256, saved.resultSha256);
        assert.equal(receipt.rows[0].result_id, saved.resultId);
      };
      const verifySaved = async (saved) => {
        await verifyTableAssistanceSave(store,saved);
        const s=saved.assistance.subject;
        const workbench=new WorkbenchRepository(pool);
        for(const span of saved.provenance.spans) assert.deepEqual(await workbench.getEvidence(s.actorId,s.matterId,s.rowDocumentVersionId,span.id),span);
        await verifyStoredBindings(saved.assistance);
      };
      if (${JSON.stringify(save)}) { const saved=await exerciseTableAssistanceSave(store,proof); await verifySaved(saved); console.log(JSON.stringify(saved)); }
      else if (proof?.assistance) {await verifySaved(proof); console.log(JSON.stringify({status:'passed'}));}
      else if (proof) { await verifyStoredBindings(proof); console.log(JSON.stringify({ status: 'passed' })); }
      else { const result = await exerciseTableAssistance({ store, profile, subject, receipt: (prepared) => packagedCellReceipt(prepared, profile), decodeReceipt: adapter.decodeTableAssistanceResponse }); await verifyStoredBindings(result); console.log(JSON.stringify(result)); }
    } finally { await pool.end(); }`;
}
