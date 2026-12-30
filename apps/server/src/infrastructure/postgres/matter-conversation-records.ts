import type { PoolClient } from 'pg';
import {
  assertContract,
  type MatterConversationPlan,
  type MatterConversationTurn,
  type MatterConversationResult,
  type MatterConversationContextTurn,
  type ReviewInputDocument,
} from '@open-legal-workbench/contracts';
import type { ConfiguredProcessor } from '../../processing-configuration.js';
import {
  assertMatterConversationPlan,
  resolveMatterConversationPassages,
  sameMatterAssistantValue,
  type MatterAssistantManifest,
  type MatterConversationPassageMaterial,
} from '../../modules/matter-assistant/index.js';
import { joined, rowColumns, type MatterAssistantRow } from './matter-assistant-records.js';
import { authorizeRetrievalDependencies } from './matter-retrieval-records.js';
import { sha256 } from './review-table-records.js';
import { authorizedHumanNoteSources } from './matter-assistant-records.js';

export interface ConversationRow {
  id: string;
  firm_id: string;
  matter_id: string;
  subject_id: string;
  title: string;
  revision: number;
  head_turn_id: string | null;
  created_at: Date;
  updated_at: Date;
}
export function conversationDependencies(plans: readonly MatterConversationPlan[]) {
  const refs = new Map<string, ReviewInputDocument>();
  for (const plan of plans) {
    assertMatterConversationPlan(plan, sha256);
    for (const ref of plan.dependencies) {
      const previous = refs.get(ref.documentVersionId);
      if (previous && !sameMatterAssistantValue(previous, ref))
        throw new Error('Inconsistent immutable conversation source.');
      refs.set(ref.documentVersionId, ref);
    }
  }
  return [...refs.values()].sort((a, b) => a.documentVersionId.localeCompare(b.documentVersionId));
}

/** Ordered immutable attempt journal. Callers hold creator/matter and complete source authority. */
export async function conversationHistory(c: PoolClient, conversation: string) {
  const rows = await c.query<{
    turn: MatterConversationTurn;
    id: string;
    matter_id: string;
    subject_id: string;
    profile_id: string;
    configuration_sha256: string;
    manifest_sha256: string;
    question: string;
    sources: ReviewInputDocument[];
    phase: MatterAssistantRow['phase'];
    error_code: MatterAssistantRow['error_code'];
    created_at: Date;
    updated_at: Date;
    run: MatterAssistantRow['run'];
    retrieval: MatterConversationPlan['retrieval'];
    result: MatterConversationResult | null;
  }>(
    `SELECT t.metadata AS turn,j.id,j.matter_id,j.subject_id,j.profile_id,j.configuration_sha256,j.manifest_sha256,
      j.manifest->>'question' AS question,j.manifest->'sources' AS sources,j.phase,j.error_code,j.created_at,j.updated_at,e.snapshot AS run,
      p.metadata->'retrieval' AS retrieval,r.metadata AS result
     FROM workbench.matter_conversation_turns t
     JOIN workbench.matter_assistant_runs j ON j.id=t.run_id
     JOIN workbench.execution_runs e ON e.id=j.id
     JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id
     LEFT JOIN workbench.matter_assistant_results r ON r.run_id=j.id
     WHERE t.conversation_id=$1 ORDER BY t.number`,
    [conversation],
  );
  return rows.rows.map((row) => {
    assertContract('matter-conversation-turn', row.turn);
    const run = {
      id: row.id,
      matterId: row.matter_id,
      requestedBy: row.subject_id,
      profileId: row.profile_id,
      configurationSha256: row.configuration_sha256,
      question: row.question,
      sources: row.sources,
      manifestSha256: row.manifest_sha256,
      status: row.run.status,
      phase: row.phase,
      attempt: row.run.attempt,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      ...(row.error_code ? { errorCode: row.error_code } : {}),
    };
    assertContract('matter-conversation-run-status', run);
    if (row.result) assertContract('matter-conversation-result', row.result);
    return { turn: row.turn, run, retrieval: row.retrieval, result: row.result };
  });
}

/** The saved wrapper may never substitute a different ancestor interpretation or retrieval plan. */
export async function exactConversationPlanRecords(c: PoolClient, plan: MatterConversationPlan) {
  assertMatterConversationPlan(plan, sha256);
  const saved = await c.query<{ metadata: MatterConversationPlan }>(
    'SELECT metadata FROM workbench.matter_conversation_plans WHERE id=$1 AND conversation_id=$2',
    [plan.id, plan.conversationId],
  );
  if (!saved.rows[0] || !sameMatterAssistantValue(saved.rows[0].metadata, plan)) return false;
  const current = await conversationHistory(c, plan.conversationId);
  for (const [index, expected] of plan.history.entries()) {
    const actual = current[index];
    if (!actual) return false;
    const withoutDisposition = ({
      contextDisposition: ignored,
      ...rest
    }: MatterConversationContextTurn) => {
      void ignored;
      return rest;
    };
    if (!sameMatterAssistantValue(actual, withoutDisposition(expected))) return false;
  }
  return true;
}

/** Complete immutable source union is metadata-only; full bodies are resolved one source at a time. */
export async function authorizeConversationManifest(
  c: PoolClient,
  actor: string,
  matter: string,
  manifest: MatterAssistantManifest,
  profile?: ConfiguredProcessor,
  materialize = true,
) {
  const plan = manifest.conversation?.plan;
  if (!plan || plan.matterId !== matter || plan.requestedBy !== actor) return null;
  const owner = await c.query<ConversationRow>(
    'SELECT * FROM workbench.matter_conversations WHERE id=$1 AND matter_id=$2 AND subject_id=$3',
    [plan.conversationId, matter, actor],
  );
  if (!owner.rows[0] || !(await exactConversationPlanRecords(c, plan))) return null;
  const access = await authorizeRetrievalDependencies(
    c,
    actor,
    matter,
    plan.dependencies,
    profile,
    'legacy',
  );
  if (!access || access.firmId !== owner.rows[0].firm_id) return null;
  if (!materialize) return { ...access, sources: [] };
  const materials: MatterConversationPassageMaterial[] = [];
  for (const ref of plan.contextSources) {
    const source = await authorizedHumanNoteSources(c, actor, matter, [ref]);
    if (!source || source.sources.length !== 1) return null;
    materials.push(...resolveMatterConversationPassages(manifest, source.sources[0]!, sha256));
  }
  // The pure context builder orders materials against the exact complete descriptor sequence.
  return { ...access, sources: [], conversationMaterials: materials };
}

export async function conversationRun(c: PoolClient, id: string, lock = false) {
  const result = await c.query<MatterAssistantRow>(
    `SELECT ${rowColumns} ${joined} WHERE j.id=$1 AND j.manifest ? 'conversation'${lock ? ' FOR UPDATE OF j,e' : ''}`,
    [id],
  );
  return result.rows[0] ?? null;
}
