/** Owned storage/metadata proof through shipped owners; no parser, upload or model admission. */
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

export async function packagedPdfPageEvidenceRuntime(directory, pool) {
  const [{ WorkbenchRepository }, { PdfPageEvidenceRepository }, evidence] = await Promise.all([
    import(
      pathToFileURL(join(directory, 'apps/server/dist/infrastructure/postgres/repository.js')).href
    ),
    import(
      pathToFileURL(
        join(directory, 'apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js'),
      ).href
    ),
    import(pathToFileURL(join(directory, 'apps/server/dist/modules/evidence/index.js')).href),
  ]);
  return {
    sources: new WorkbenchRepository(pool),
    pdf: new PdfPageEvidenceRepository(pool),
    evidence,
    outbox: async (id) =>
      (
        await pool.query(
          'SELECT id,event_type,aggregate_id,payload FROM workbench.outbox WHERE aggregate_id=$1 ORDER BY id',
          [id],
        )
      ).rows,
  };
}
export async function packagedPdfRecoveryConfiguration(reader = 'current') {
  const [{ canonicalPdfParserConfiguration }, { syntheticPdfParserConfiguration }] =
    await Promise.all([
      import('../apps/server/dist/modules/evidence/index.js'),
      import('../apps/server/dist/test-support/pdf-parser-configuration.js'),
    ]);
  return canonicalPdfParserConfiguration(syntheticPdfParserConfiguration(reader), (bytes) =>
    createHash('sha256').update(bytes).digest('hex'),
  ).canonicalJson;
}
export async function packagedPdfPageEvidenceContainerProgram({
  subject,
  legacy,
  proof,
  expectedAccess = true,
  mappedOnly = false,
}) {
  const {
    createLegacyPdfRecovery,
    exercisePdfPageEvidenceRecovery,
    verifyPdfPageEvidenceRecovery,
  } = await import('../apps/server/dist/test-support/pdf-page-evidence-recovery.js');
  if (!legacy && !proof && (!mappedOnly || !subject?.matterId)) {
    return `import {createHash,randomUUID} from 'node:crypto';
${mappedOnly ? '' : `const createLegacyPdfRecovery=${createLegacyPdfRecovery.toString()};`}
const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
const {WorkbenchRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/repository.js');
const environment=await resolveCompositionSecrets(process.env,'api');
const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
try{
 const sources=new WorkbenchRepository(pool),subject=${JSON.stringify(subject)};
 const matter=await sources.createMatter(subject.actorId,{id:randomUUID(),reference:randomUUID(),title:'Owned PDF recovery metadata',jurisdiction:'ireland'});
 const isolated={...subject,matterId:matter.id};
 console.log(JSON.stringify({subject:isolated,legacy:${mappedOnly ? 'null' : 'await createLegacyPdfRecovery(sources,isolated)'}}));
}finally{await pool.end();}`;
  }
  // The Compose controller seeds every mapped fixture using a historical schema 24–26 image.
  const configuration = proof ? null : await packagedPdfRecoveryConfiguration('historical');
  return `import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
const exercisePdfPageEvidenceRecovery=${exercisePdfPageEvidenceRecovery.toString()};
const verifyPdfPageEvidenceRecovery=${verifyPdfPageEvidenceRecovery.toString()};
const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
const {WorkbenchRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/repository.js');
const {PdfPageEvidenceRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/pdf-page-evidence-repository.js');
const evidence=await import('/opt/workbench/apps/server/dist/modules/evidence/index.js');
const environment=await resolveCompositionSecrets(process.env,'api');
const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
try{
 const subject=${JSON.stringify(subject ?? null)},legacy=${JSON.stringify(legacy ?? null)},proof=${JSON.stringify(proof ?? null)};
 const runtime={sources:new WorkbenchRepository(pool),pdf:new PdfPageEvidenceRepository(pool),evidence,
  outbox:async(id)=>(await pool.query('SELECT id,event_type,aggregate_id,payload FROM workbench.outbox WHERE aggregate_id=$1 ORDER BY id',[id])).rows};
 const value=proof??await exercisePdfPageEvidenceRecovery(runtime,subject,legacy,${JSON.stringify(configuration)});
 await verifyPdfPageEvidenceRecovery(runtime,value,${JSON.stringify(expectedAccess)});
 console.log(JSON.stringify(proof?{status:'passed'}:value));
}finally{await pool.end();}`;
}
