import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import type { MatterAssistantPlanner } from '../../application/matter-assistantports.js';
import { createRun } from '../../modules/execution/domain.js';
import { databaseNow } from './execution-repository.js';
import { joined, rowColumns, type MatterAssistantRow } from './matter-assistant-records.js';

/**
 * Shared atomic journal insertion. The owning command must first hold current source/policy
 * authority and serialize its immutable command receipt; this function does not grant access.
 */
export async function insertMatterAssistantRun(
  c: PoolClient,
  input: {
    readonly actor: string;
    readonly matter: string;
    readonly operationId: string;
    readonly requestSha256: string;
    readonly profile: ConfiguredProcessor;
    readonly prepared: ReturnType<MatterAssistantPlanner>;
  },
): Promise<MatterAssistantRow> {
  const { actor, matter, operationId, requestSha256, profile, prepared } = input;
  const now = new Date(await databaseNow(c)).toISOString();
  const run = createRun({
    id: prepared.manifest.id,
    firmId: prepared.manifest.firmId,
    matterId: matter,
    subjectId: actor,
    inputSha256: prepared.manifest.manifestSha256,
  });
  await c.query(
    'INSERT INTO workbench.execution_runs(id,firm_id,matter_id,subject_id,revision,snapshot) VALUES($1,$2,$3,$4,0,$5::jsonb)',
    [run.id, run.firmId, matter, actor, JSON.stringify(run)],
  );
  await c.query(
    'INSERT INTO workbench.matter_assistant_runs(id,firm_id,matter_id,subject_id,profile_id,configuration_sha256,operation_id,request_sha256,manifest_sha256,manifest,limits,prepared_body,prepared_sha256,context_sha256,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$15)',
    [
      run.id,
      run.firmId,
      matter,
      actor,
      profile.id,
      profile.configurationSha256,
      operationId,
      requestSha256,
      prepared.manifest.manifestSha256,
      JSON.stringify(prepared.manifest),
      JSON.stringify(profile.limits),
      prepared.body,
      prepared.requestSha256,
      prepared.contextSha256,
      now,
    ],
  );
  await c.query(
    "INSERT INTO workbench.matter_assistant_operations(actor_id,operation_id,run_id,kind,request_sha256) VALUES($1,$2,$3,'enqueue',$4)",
    [actor, operationId, run.id, requestSha256],
  );
  await c.query(
    'INSERT INTO workbench.outbox(id,event_type,aggregate_id,payload) VALUES($1,$2,$3,$4::jsonb)',
    [
      randomUUID(),
      'matter-assistant-enqueued',
      run.id,
      JSON.stringify({ runId: run.id, principalId: actor, matterId: matter, operationId }),
    ],
  );
  const result = await c.query<MatterAssistantRow>(`SELECT ${rowColumns} ${joined} WHERE j.id=$1`, [
    run.id,
  ]);
  return result.rows[0]!;
}
