/** Synthetic recovery driver using shipped note owners. No inference and no fixture code shipped. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function packagedConversationNoteRuntime(directory, pool) {
  const [{ MatterConversationNotes }, { MatterConversationNotesRepository }] = await Promise.all([
    import(
      pathToFileURL(join(directory, 'apps/server/dist/application/matter-conversation-notes.js'))
        .href
    ),
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/matter-conversation-notes.js'),
      ).href
    ),
  ]);
  return new MatterConversationNotes({ store: new MatterConversationNotesRepository(pool) });
}
export async function packagedConversationNoteExercise(service, conversation) {
  const { exerciseMatterConversationNote } =
    await import('../apps/server/dist/test-support/matter-conversation-note-recovery.js');
  return exerciseMatterConversationNote(service, conversation);
}
export async function packagedConversationNoteVerify(service, proof) {
  const { verifyMatterConversationNote } =
    await import('../apps/server/dist/test-support/matter-conversation-note-recovery.js');
  return verifyMatterConversationNote(service, proof);
}
/** Stdin only. All database credentials resolve privately inside the owned application container. */
export async function packagedConversationNoteContainerProgram({ conversation, proof }) {
  assert.ok(conversation || proof);
  const { exerciseMatterConversationNote, verifyMatterConversationNote } =
    await import('../apps/server/dist/test-support/matter-conversation-note-recovery.js');
  return `import assert from 'node:assert/strict';
  import {createHash,randomUUID} from 'node:crypto';
  const exerciseMatterConversationNote=${exerciseMatterConversationNote.toString()};
  const verifyMatterConversationNote=${verifyMatterConversationNote.toString()};
  const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
  const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
  const {MatterConversationNotes}=await import('/opt/workbench/apps/server/dist/application/matter-conversation-notes.js');
  const {MatterConversationNotesRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/matter-conversation-notes.js');
  const environment=await resolveCompositionSecrets(process.env,'api');
  const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
  try{
    const service=new MatterConversationNotes({store:new MatterConversationNotesRepository(pool)});
    const proof=${JSON.stringify(proof ?? null)};
    const value=proof??await exerciseMatterConversationNote(service,${JSON.stringify(conversation ?? null)});
    await verifyMatterConversationNote(service,value);
    console.log(JSON.stringify(proof?{status:'passed'}:value));
  }finally{await pool.end();}`;
}
