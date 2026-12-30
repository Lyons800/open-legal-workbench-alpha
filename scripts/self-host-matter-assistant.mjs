/** Synthetic recovery driver. Imports shipped owners; never sends inference or ships fixture code. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packagedCellProfile } from './self-host-table-assistance.mjs';
const root = resolve(import.meta.dirname, '..');
export const packagedMatterProfile = (directory = root) =>
  packagedCellProfile(directory, 'synthetic-packaged-matter');
export function packagedMatterReceipt(prepared, profile) {
  const wire = JSON.parse(prepared.body),
    owned = JSON.parse(wire.input[0].content[0].text);
  const segment = owned.context.segments.find((s) => s.text.trim());
  assert.ok(segment);
  const answer = {
    schemaVersion: 1,
    outcome: 'answered',
    answer: 'Owned synthetic answer; inspect the original passage before using it.',
    explanation:
      'The complete selected extraction versions were supplied; the quotation locates literal source text.',
    limitations: ['No model inference or legal-quality acceptance.'],
    citations: [{ segmentId: segment.id, quote: segment.text }],
  };
  return {
    bytes: Buffer.from(
      JSON.stringify({
        object: 'response',
        id: 'owned-packaged-matter-response',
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
    providerRequestId: 'owned-packaged-matter-request',
    usage: { inputTokens: 10, outputTokens: 20 },
  };
}
export async function packagedMatterRuntime(directory, pool) {
  const [{ MatterAssistantRepository }, adapter] = await Promise.all([
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/matter-assistant-repository.js'),
      ).href
    ),
    import(
      pathToFileURL(join(directory, 'apps/server/dist/infrastructure/models/matter-assistant.js'))
        .href
    ),
  ]);
  return {
    store: new MatterAssistantRepository(pool, {
      planDispatch: adapter.planMatterAssistantDispatch,
      decodeReceipt: adapter.decodeMatterAssistantResponse,
    }),
    decodeReceipt: adapter.decodeMatterAssistantResponse,
  };
}
export async function grantPackagedMatterPolicy(directory, owner, profile, subject, firmId) {
  const { ProcessingRepository } = await import(
    pathToFileURL(
      join(directory, 'apps/server/dist/infrastructure/postgres/processing-repository.js'),
    ).href
  );
  const operator = new ProcessingRepository(owner),
    label = 'Owned synthetic packaged matter fixture';
  const common = {
    firmId,
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    active: true,
  };
  let expectedRevision = await operator.getRevision(firmId);
  ({ revision: expectedRevision } = await operator.setProfile(
    { ...common, expectedRevision },
    label,
  ));
  ({ revision: expectedRevision } = await operator.setMatter(
    { ...common, matterId: subject.matterId, principalId: subject.actorId, expectedRevision },
    label,
  ));
  for (const documentVersionId of [
    ...new Set(subject.sources.map((s) => s.documentVersionId)),
  ].sort())
    ({ revision: expectedRevision } = await operator.setSource(
      { ...common, matterId: subject.matterId, documentVersionId, expectedRevision },
      label,
    ));
}
/** Only fixed synthetic profile and UUIDs can enter this stdin-only privileged fixture SQL. */
export function packagedMatterPolicySql(profile, subject, firmId, baseRevision = 0) {
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  for (const value of [
    firmId,
    subject.actorId,
    subject.matterId,
    ...subject.sources.map((s) => s.documentVersionId),
  ])
    assert.match(value, uuid);
  assert.ok(['synthetic-packaged-matter', 'synthetic-packaged-conversation'].includes(profile.id));
  assert.match(profile.configurationSha256, /^[a-f0-9]{64}$/);
  assert.ok(subject.sources.length >= 1 && subject.sources.length <= 4);
  assert.ok(Number.isSafeInteger(baseRevision) && baseRevision >= 0 && baseRevision <= 100);
  const documents = [...new Set(subject.sources.map((s) => s.documentVersionId))].sort();
  assert.equal(documents.length, subject.sources.length);
  const f = `'${firmId}'`,
    p = `'${profile.id}'`,
    h = `'${profile.configurationSha256}'`;
  const identity = {
    profileId: profile.id,
    configurationSha256: profile.configurationSha256,
    active: true,
  };
  const audit = (revision, operation, identifiers) =>
    `('${randomUUID()}',${f},${revision},'Owned synthetic packaged matter fixture','${operation}','${JSON.stringify(identifiers)}'::jsonb)`;
  return `BEGIN;
 DO $$ BEGIN IF COALESCE((SELECT revision FROM workbench.processing_policy_revisions WHERE firm_id=${f}),0) <> ${baseRevision} THEN RAISE EXCEPTION 'Owned matter policy fixture revision changed'; END IF; END $$;
 INSERT INTO workbench.processing_policy_revisions(firm_id,revision) VALUES(${f},${baseRevision + 2 + documents.length}) ON CONFLICT(firm_id) DO UPDATE SET revision=EXCLUDED.revision;
 INSERT INTO workbench.processing_profile_approvals VALUES(${f},${p},${h},true);
 INSERT INTO workbench.matter_processing_grants VALUES(${f},'${subject.matterId}','${subject.actorId}',${p},${h},true);
 INSERT INTO workbench.source_processing_grants VALUES ${documents.map((id) => `(${f},'${subject.matterId}','${id}',${p},${h},true)`).join(',')};
 INSERT INTO workbench.processing_admin_audit(id,firm_id,policy_revision,operator_label,operation,identifiers) VALUES ${[
   audit(baseRevision + 1, 'profile.active-set', identity),
   audit(baseRevision + 2, 'matter.active-set', {
     ...identity,
     matterId: subject.matterId,
     principalId: subject.actorId,
   }),
   ...documents.map((id, index) =>
     audit(baseRevision + 3 + index, 'source.active-set', {
       ...identity,
       matterId: subject.matterId,
       documentVersionId: id,
     }),
   ),
 ].join(',')};
 COMMIT;`;
}
/** Generated program runs through container stdin with the actual image modules and secret resolver. */
export async function packagedMatterContainerProgram({ subject, profile, proof }) {
  const { exerciseMatterAssistant, verifyMatterAssistant } =
    await import('../apps/server/dist/test-support/matter-assistant-recovery.js');
  const { configurationSha256, ...descriptor } = profile;
  assert.match(configurationSha256, /^[a-f0-9]{64}$/);
  return `import assert from 'node:assert/strict';
 import {createHash,randomUUID} from 'node:crypto';
 const exerciseMatterAssistant=${exerciseMatterAssistant.toString()};
 const verifyMatterAssistant=${verifyMatterAssistant.toString()};
 const packagedMatterReceipt=${packagedMatterReceipt.toString()};
 const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
 const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
 const {parseProcessingConfiguration}=await import('/opt/workbench/apps/server/dist/processing-configuration.js');
 const {MatterAssistantRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/matter-assistant-repository.js');
 const adapter=await import('/opt/workbench/apps/server/dist/infrastructure/models/matter-assistant.js');
 const profile=parseProcessingConfiguration({schemaVersion:1,profiles:[${JSON.stringify(descriptor)}]})[0];
 assert.deepEqual(profile,${JSON.stringify(profile)});
 const environment=await resolveCompositionSecrets(process.env,'api');
 const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
 try{
  const store=new MatterAssistantRepository(pool,{planDispatch:adapter.planMatterAssistantDispatch,decodeReceipt:adapter.decodeMatterAssistantResponse});
  const subject=${JSON.stringify(subject)},proof=${JSON.stringify(proof ?? null)};
  const value=proof??await exerciseMatterAssistant({...subject,store,profile,decodeReceipt:adapter.decodeMatterAssistantResponse,receipt:packagedMatterReceipt});
  await verifyMatterAssistant(store,value);
  const unknown=await pool.query('SELECT b.currency,b.amount_micros::text AS amount,u.metadata FROM workbench.matter_assistant_budget_holds b JOIN workbench.matter_assistant_dispatches d ON d.invocation_id=b.invocation_id JOIN workbench.matter_assistant_uncertainties u ON u.run_id=d.run_id WHERE d.run_id=$1',[value.unknownRunId]);
  assert.equal(unknown.rowCount,1);
  assert.equal(unknown.rows[0].currency,profile.reviewBudget.currency);
  assert.equal(unknown.rows[0].amount,String(profile.reviewBudget.reservationMicros));
  assert.equal(unknown.rows[0].metadata.providerRequestId,'owned-packaged-matter-unknown');
  const receipt=await pool.query('SELECT 1 FROM workbench.matter_assistant_receipts WHERE run_id=$1',[value.completedRunId]);
  assert.equal(receipt.rowCount,1);
  console.log(JSON.stringify(proof?{status:'passed'}:value));
 }finally{await pool.end();}`;
}
