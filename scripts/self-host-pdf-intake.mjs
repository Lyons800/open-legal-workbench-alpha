/** Test-only recovery driver: imports shipped owners, never substitutes current sources. */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function packagedLegacyIntakeRuntime(directory, pool) {
  const [repository, extraction, execution] = await Promise.all([
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/ingestion-repository.js'),
      ).href
    ),
    import(
      pathToFileURL(join(directory, 'apps/server/dist/infrastructure/documents/extractor.js')).href
    ),
    import(pathToFileURL(join(directory, 'apps/server/dist/modules/execution/domain.js')).href),
  ]);
  return {
    queue: new repository.IngestionRepository(pool),
    extract: extraction.createDocumentExtractor('linux-bubblewrap-v1'),
    isConflict: (error) => error instanceof execution.RunConflict,
  };
}

export async function packagedPdfIntakeRuntime(directory, pool) {
  const [legacy, input, execution] = await Promise.all([
    packagedLegacyIntakeRuntime(directory, pool),
    import(
      pathToFileURL(join(directory, 'apps/server/dist/application/pdf-ingestion-input.js')).href
    ),
    import(pathToFileURL(join(directory, 'apps/server/dist/modules/execution/domain.js')).href),
  ]);
  return {
    ...legacy,
    inputIdentity: input.pdfIngestionInputIdentity,
    createRun: execution.createRun,
  };
}

/** Owned synthetic recovery only: execute real image owners with its constrained application role. */
export async function packagedPdfIntakeContainerProgram({
  operation,
  subject,
  proof,
  configurationSha256,
  expectedAccess = true,
}) {
  if (!['legacy-stage', 'legacy-verify', 'pdf-stage', 'pdf-verify'].includes(operation))
    throw new TypeError('Unsupported owned PDF intake proof operation');
  const {
    exerciseLegacyIntakeRecovery,
    verifyLegacyIntakeRecovery,
    stageRetainedPdfIntakeRecovery,
    verifyRetainedPdfIntakeRecovery,
    retainedState,
  } = await import('../apps/server/dist/test-support/pdf-intake-recovery.js');
  return `import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
const exerciseLegacyIntakeRecovery=${exerciseLegacyIntakeRecovery.toString()};
const verifyLegacyIntakeRecovery=${verifyLegacyIntakeRecovery.toString()};
const retainedState=${retainedState.toString()};
const stageRetainedPdfIntakeRecovery=${stageRetainedPdfIntakeRecovery.toString()};
const verifyRetainedPdfIntakeRecovery=${verifyRetainedPdfIntakeRecovery.toString()};
const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
const {IngestionRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/ingestion-repository.js');
const {createDocumentExtractor}=await import('/opt/workbench/apps/server/dist/infrastructure/documents/extractor.js');
const execution=await import('/opt/workbench/apps/server/dist/modules/execution/domain.js');
const environment=await resolveCompositionSecrets(process.env,'api');
const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
try{
 const operation=${JSON.stringify(operation)},subject=${JSON.stringify(subject ?? null)},proof=${JSON.stringify(proof ?? null)};
 const runtime={queue:new IngestionRepository(pool),extract:createDocumentExtractor('linux-container-bubblewrap-v1'),isConflict:(error)=>error instanceof execution.RunConflict};
 let value;
 if(operation==='legacy-stage'){
   value=await exerciseLegacyIntakeRecovery(runtime,pool,subject);
   await verifyLegacyIntakeRecovery(runtime,value);
 }else if(operation==='legacy-verify'){
   await verifyLegacyIntakeRecovery(runtime,proof,${JSON.stringify(expectedAccess)});
   assert.equal(await runtime.queue.get(subject.noGrantActorId,proof.matterId,proof.completed.id),null);
   value={status:'passed'};
 }else{
   const {pdfIngestionInputIdentity}=await import('/opt/workbench/apps/server/dist/application/pdf-ingestion-input.js');
   Object.assign(runtime,{inputIdentity:pdfIngestionInputIdentity,createRun:execution.createRun});
   value=operation==='pdf-stage'?await stageRetainedPdfIntakeRecovery(runtime,pool,subject,${JSON.stringify(configurationSha256 ?? null)}):proof;
   await verifyRetainedPdfIntakeRecovery(pool,value);
   if(operation==='pdf-verify')value={status:'passed'};
 }
 console.log(JSON.stringify(value));
}finally{await pool.end();}`;
}
