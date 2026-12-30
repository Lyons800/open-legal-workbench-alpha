/** Synthetic recovery driver: shipped owners only, no inference or installed fixture code. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packagedMatterReceipt } from './self-host-matter-assistant.mjs';

export function packagedRetrievalReceipt(prepared, profile) {
  const receipt = packagedMatterReceipt(prepared, profile);
  const envelope = JSON.parse(receipt.bytes.toString('utf8'));
  const output = JSON.parse(envelope.output[0].content[0].text);
  output.answer.explanation =
    'Only the frozen selected literal excerpts were supplied; the quotation locates a passage inside that bounded context.';
  envelope.output[0].content[0].text = JSON.stringify(output);
  return { ...receipt, bytes: Buffer.from(JSON.stringify(envelope)) };
}

export async function packagedRetrievalRuntime(directory, pool, profile) {
  const [service, plans, runs, search, adapter] = await Promise.all([
    import(pathToFileURL(join(directory, 'apps/server/dist/application/matter-retrieval.js')).href),
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/matter-retrieval-repository.js'),
      ).href
    ),
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/matter-assistant-repository.js'),
      ).href
    ),
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/source-search-repository.js'),
      ).href
    ),
    import(
      pathToFileURL(join(directory, 'apps/server/dist/infrastructure/models/matter-assistant.js'))
        .href
    ),
  ]);
  const store = new runs.MatterAssistantRepository(pool, {
    planDispatch: adapter.planMatterAssistantDispatch,
    decodeReceipt: adapter.decodeMatterAssistantResponse,
  });
  return {
    service: new service.MatterRetrieval({
      plans: new plans.MatterRetrievalRepository(pool),
      runs: store,
      profiles: [profile],
      availableDispatchers: new Set([profile.id]),
    }),
    store,
    search: new search.SourceSearchRepository(pool),
    decodeReceipt: adapter.decodeMatterAssistantResponse,
  };
}

/** Runs through container stdin; secret paths are resolved only inside the owned API container. */
export async function packagedRetrievalContainerProgram({ subject, profile, proof }) {
  const { exerciseMatterRetrieval, verifyMatterRetrieval } =
    await import('../apps/server/dist/test-support/matter-retrieval-recovery.js');
  const { configurationSha256, ...descriptor } = profile;
  assert.match(configurationSha256, /^[a-f0-9]{64}$/);
  return `import assert from 'node:assert/strict';
 import {createHash,randomUUID} from 'node:crypto';
 const exerciseMatterRetrieval=${exerciseMatterRetrieval.toString()};
 const verifyMatterRetrieval=${verifyMatterRetrieval.toString()};
 const packagedMatterReceipt=${packagedMatterReceipt.toString()};
 const packagedRetrievalReceipt=${packagedRetrievalReceipt.toString()};
 const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
 const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
 const {parseProcessingConfiguration}=await import('/opt/workbench/apps/server/dist/processing-configuration.js');
 const {MatterRetrieval}=await import('/opt/workbench/apps/server/dist/application/matter-retrieval.js');
 const {MatterRetrievalRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/matter-retrieval-repository.js');
 const {MatterAssistantRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/matter-assistant-repository.js');
 const {SourceSearchRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/source-search-repository.js');
 const adapter=await import('/opt/workbench/apps/server/dist/infrastructure/models/matter-assistant.js');
 const profile=parseProcessingConfiguration({schemaVersion:1,profiles:[${JSON.stringify(descriptor)}]})[0];
 assert.deepEqual(profile,${JSON.stringify(profile)});
 const environment=await resolveCompositionSecrets(process.env,'api');
 const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
 try{
  const store=new MatterAssistantRepository(pool,{planDispatch:adapter.planMatterAssistantDispatch,decodeReceipt:adapter.decodeMatterAssistantResponse});
  const service=new MatterRetrieval({plans:new MatterRetrievalRepository(pool),runs:store,profiles:[profile],availableDispatchers:new Set([profile.id])});
  const search=new SourceSearchRepository(pool);
  const subject=${JSON.stringify(subject)},proof=${JSON.stringify(proof ?? null)};
  const value=proof??await exerciseMatterRetrieval({...subject,service,store,search,profile,decodeReceipt:adapter.decodeMatterAssistantResponse,receipt:packagedRetrievalReceipt});
  await verifyMatterRetrieval(service,store,value);
  console.log(JSON.stringify(proof?{status:'passed'}:value));
 }finally{await pool.end();}`;
}
