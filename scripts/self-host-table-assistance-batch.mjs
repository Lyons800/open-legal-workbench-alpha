/** Owned synthetic batch persistence driver. Never shipped; no network inference. */
import { packagedCellReceipt } from './self-host-table-assistance.mjs';

/** stdin-only fixture calls actual shipped implementations under the ordinary application role. */
export async function packagedBatchContainerProgram({
  actorId,
  table,
  profile,
  otherProfiles,
  protectedRunIds,
  proof,
}) {
  const {
    createTableAssistanceBatchProofTable,
    exerciseTableAssistanceBatch,
    verifyTableAssistanceBatch,
    verifyTableAssistanceBatchRecords,
    withProtectedTableAssistanceRuns,
  } = await import('../apps/server/dist/test-support/table-assistance-batch.js');
  return `import assert from 'node:assert/strict';
    import { randomUUID } from 'node:crypto';
    const createTableAssistanceBatchProofTable=${createTableAssistanceBatchProofTable.toString()};
    const exerciseTableAssistanceBatch=${exerciseTableAssistanceBatch.toString()};
    const verifyTableAssistanceBatch=${verifyTableAssistanceBatch.toString()};
    const verifyTableAssistanceBatchRecords=${verifyTableAssistanceBatchRecords.toString()};
    const withProtectedTableAssistanceRuns=${withProtectedTableAssistanceRuns.toString()};
    const packagedCellReceipt=${packagedCellReceipt.toString()};
    const {default:pg}=await import('/opt/workbench/apps/server/node_modules/pg/lib/index.js');
    const {resolveCompositionSecrets}=await import('/opt/workbench/apps/server/dist/infrastructure/configuration/secrets.js');
    const {TableAssistanceRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/table-assistance-repository.js');
    const {ReviewTableRepository}=await import('/opt/workbench/apps/server/dist/infrastructure/postgres/review-table-repository.js');
    const adapter=await import('/opt/workbench/apps/server/dist/infrastructure/models/table-assistance.js');
    const environment=await resolveCompositionSecrets(process.env,'api');
    const pool=new pg.Pool({connectionString:environment.LEGAL_DATABASE_URL,max:2});
    try {
      const store=new TableAssistanceRepository(pool,{planDispatch:adapter.planTableAssistanceDispatch,decodeReceipt:adapter.decodeTableAssistanceResponse});
      const tables=new ReviewTableRepository(pool);
      const profile=${JSON.stringify(profile)};
      const proof=${JSON.stringify(proof ?? null)};
      if(proof){await verifyTableAssistanceBatch(store,proof);await verifyTableAssistanceBatchRecords(pool,proof);const current=await tables.getTable(proof.actorId,proof.matterId,proof.tableId);assert.ok(current);assert.ok(current.cells.every(cell=>cell.revision===0&&cell.answer.state==='unanswered'));console.log(JSON.stringify({status:'passed'}));}
      else {
        const actorId=${JSON.stringify(actorId)};
        const originalTable=${JSON.stringify(table)};
        const table=await createTableAssistanceBatchProofTable(tables,actorId,originalTable);
        const batch=await withProtectedTableAssistanceRuns(pool,${JSON.stringify(protectedRunIds ?? [])},()=>exerciseTableAssistanceBatch({store,profile,otherProfiles:${JSON.stringify(otherProfiles ?? [])},actorId,table,receipt:(prepared)=>packagedCellReceipt(prepared,profile),decodeReceipt:adapter.decodeTableAssistanceResponse}));
        for(const id of ${JSON.stringify(protectedRunIds ?? [])}) assert.equal((await store.get(actorId,originalTable.table.matterId,originalTable.table.id,id))?.status,'queued');
        await verifyTableAssistanceBatchRecords(pool,batch);
        const current=await tables.getTable(batch.actorId,batch.matterId,batch.tableId);
        assert.ok(current);assert.ok(current.cells.every(cell=>cell.revision===0&&cell.answer.state==='unanswered'));
        console.log(JSON.stringify(batch));
      }
    } finally {await pool.end();}`;
}
