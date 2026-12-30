/** Owned synthetic recovery driver: actual shipped owners, no network inference or shipped fixtures. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { packagedCellProfile } from './self-host-table-assistance.mjs';
import { packagedMatterReceipt } from './self-host-matter-assistant.mjs';

export const packagedConversationProfile = (directory) =>
  packagedCellProfile(directory, 'synthetic-packaged-conversation');
export function packagedConversationReceipt(prepared, profile) {
  const receipt = packagedMatterReceipt(prepared, profile);
  const envelope = JSON.parse(receipt.bytes.toString('utf8'));
  const output = JSON.parse(envelope.output[0].content[0].text);
  output.answer.explanation =
    'The exact retained and current literal excerpts were supplied with explicitly labelled conversation context.';
  envelope.output[0].content[0].text = JSON.stringify(output);
  return { ...receipt, bytes: Buffer.from(JSON.stringify(envelope)) };
}
export async function packagedConversationRuntime(directory, pool, profile) {
  const [service, repository, runs, adapter] = await Promise.all([
    import(
      pathToFileURL(join(directory, 'apps/server/dist/application/matter-conversations.js')).href
    ),
    import(
      pathToFileURL(
        join(
          directory,
          'apps/server/dist/infrastructure/postgres/matter-conversation-repository.js',
        ),
      ).href
    ),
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
    service: new service.MatterConversations({
      store: new repository.MatterConversationRepository(pool, {
        planDispatch: adapter.planMatterAssistantDispatch,
      }),
      profiles: [profile],
      availableDispatchers: new Set([profile.id]),
    }),
    store: new runs.MatterAssistantRepository(pool, {
      planDispatch: adapter.planMatterAssistantDispatch,
      decodeReceipt: adapter.decodeMatterAssistantResponse,
    }),
    decodeReceipt: adapter.decodeMatterAssistantResponse,
  };
}
export async function packagedConversationExercise(options) {
  const { exerciseMatterConversation } =
    await import('../apps/server/dist/test-support/matter-conversation-recovery.js');
  return exerciseMatterConversation({ ...options, receipt: packagedConversationReceipt });
}
export async function packagedConversationVerify(service, store, proof) {
  const { verifyMatterConversation } =
    await import('../apps/server/dist/test-support/matter-conversation-recovery.js');
  return verifyMatterConversation(service, store, proof);
}
/** Stdin only. Secret paths resolve inside the owned container; no credential value is returned. */
export async function packagedConversationContainerProgram({ subject, profile, proof }) {
  const { exerciseMatterConversation, verifyMatterConversation } =
    await import('../apps/server/dist/test-support/matter-conversation-recovery.js');
  const { configurationSha256, ...descriptor } = profile;
  assert.match(configurationSha256, /^[a-f0-9]{64}$/);
  return `import assert from 'node:assert/strict';
 import {createHash,randomUUID} from 'node:crypto';
 const exerciseMatterConversation=${exerciseMatterConversation.toString()};
 const verifyMatterConversation=${verifyMatterConversation.toString()};
 const packagedMatterReceipt=${packagedMatterReceipt.toString()};
 const packagedConversationReceipt=${packagedConversationReceipt.toString()};
 const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
 const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
 const {parseProcessingConfiguration}=await import('/opt/workbench/apps/server/dist/processing-configuration.js');
 const {MatterConversations}=await import('/opt/workbench/apps/server/dist/application/matter-conversations.js');
 const {MatterConversationRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/matter-conversation-repository.js');
 const {MatterAssistantRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/matter-assistant-repository.js');
 const adapter=await import('/opt/workbench/apps/server/dist/infrastructure/models/matter-assistant.js');
 const profile=parseProcessingConfiguration({schemaVersion:1,profiles:[${JSON.stringify(descriptor)}]})[0];
 assert.deepEqual(profile,${JSON.stringify(profile)});
 const environment=await resolveCompositionSecrets(process.env,'api');
 const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
 try{
  const store=new MatterAssistantRepository(pool,{planDispatch:adapter.planMatterAssistantDispatch,decodeReceipt:adapter.decodeMatterAssistantResponse});
  const service=new MatterConversations({store:new MatterConversationRepository(pool,{planDispatch:adapter.planMatterAssistantDispatch}),profiles:[profile],availableDispatchers:new Set([profile.id])});
  const subject=${JSON.stringify(subject)},proof=${JSON.stringify(proof ?? null)};
  const value=proof??await exerciseMatterConversation({...subject,service,store,profile,decodeReceipt:adapter.decodeMatterAssistantResponse,receipt:packagedConversationReceipt});
  await verifyMatterConversation(service,store,value);
  console.log(JSON.stringify(proof?{status:'passed'}:value));
 }finally{await pool.end();}`;
}
