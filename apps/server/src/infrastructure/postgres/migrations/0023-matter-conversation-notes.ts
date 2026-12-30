import { matterAssistantMigration } from './0018-matter-assistant.js';
import { matterNoteEvidenceMigration } from './0020-matter-note-evidence.js';

/** Extend only the owned note guards; historical migration SQL and v1/v2 wire meanings stay fixed. */
const journal = matterAssistantMigration
  .slice(
    matterAssistantMigration.indexOf('CREATE FUNCTION workbench.validate_matter_note_journal()'),
    matterAssistantMigration.indexOf('CREATE CONSTRAINT TRIGGER exact_matter_notes_journal'),
  )
  .replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
  .replace(
    "OR (v.metadata->'origin'<>'null'::jsonb AND NOT EXISTS",
    "OR ((v.metadata->>'schemaVersion')::integer<>3 AND v.metadata->'origin'<>'null'::jsonb AND NOT EXISTS",
  );
const evidence = matterNoteEvidenceMigration
  .slice(
    matterNoteEvidenceMigration.indexOf(
      'CREATE FUNCTION workbench.validate_matter_note_evidence()',
    ),
    matterNoteEvidenceMigration.indexOf('CREATE CONSTRAINT TRIGGER exact_matter_notes_evidence'),
  )
  .replace('CREATE FUNCTION', 'CREATE OR REPLACE FUNCTION')
  .replace("IN ('1'::jsonb,'2'::jsonb)", "IN ('1'::jsonb,'2'::jsonb,'3'::jsonb)")
  .replace(
    "(first_version->>'schemaVersion')::integer=1 AND",
    "(first_version->>'schemaVersion')::integer IN (1,3) AND",
  );

export const matterConversationNoteMigration = `
CREATE TABLE workbench.matter_note_conversation_origins (
 note_id uuid PRIMARY KEY REFERENCES workbench.matter_notes(id),
 conversation_id uuid NOT NULL REFERENCES workbench.matter_conversations(id),
 turn_id uuid NOT NULL, saved_head_turn_id uuid NOT NULL,
 saved_revision integer NOT NULL CHECK(saved_revision BETWEEN 1 AND 8),
 result_id uuid NOT NULL REFERENCES workbench.matter_assistant_results(id),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 FOREIGN KEY(turn_id,conversation_id) REFERENCES workbench.matter_conversation_turns(id,conversation_id),
 FOREIGN KEY(saved_head_turn_id,conversation_id) REFERENCES workbench.matter_conversation_turns(id,conversation_id),
 CHECK((metadata->>'conversationId')::uuid IS NOT DISTINCT FROM conversation_id),
 CHECK((metadata->>'turnId')::uuid IS NOT DISTINCT FROM turn_id),
 CHECK((metadata->>'savedHeadTurnId')::uuid IS NOT DISTINCT FROM saved_head_turn_id),
 CHECK((metadata->>'savedRevision')::integer IS NOT DISTINCT FROM saved_revision),
 CHECK((metadata->>'resultId')::uuid IS NOT DISTINCT FROM result_id)
);
CREATE FUNCTION workbench.require_current_note_conversation_cut() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('matter-conversation-thread:'||NEW.conversation_id::text,0));
 IF NOT EXISTS(SELECT 1 FROM workbench.matter_conversations c WHERE c.id=NEW.conversation_id AND c.revision=NEW.saved_revision AND c.head_turn_id=NEW.saved_head_turn_id)
 THEN RAISE EXCEPTION 'Stale conversation note publication' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER current_note_conversation_cut BEFORE INSERT ON workbench.matter_note_conversation_origins FOR EACH ROW EXECUTE FUNCTION workbench.require_current_note_conversation_cut();
CREATE TRIGGER immutable_matter_note_conversation_origins BEFORE UPDATE OR DELETE ON workbench.matter_note_conversation_origins FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
${journal}
${evidence}
CREATE OR REPLACE FUNCTION workbench.refuse_retrieved_note_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.metadata->>'schemaVersion')::integer=3 THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM workbench.matter_assistant_runs r WHERE r.id=(NEW.metadata->'origin'->>'runId')::uuid
 AND r.manifest ? 'retrieval')
 THEN RAISE EXCEPTION 'Retrieved note adoption requires a separate source-union contract' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM workbench.matter_assistant_runs r WHERE r.id=(NEW.metadata->'origin'->>'runId')::uuid
 AND (r.manifest ? 'conversation' OR (r.manifest->>'schemaVersion')::integer=3))
 THEN RAISE EXCEPTION 'Extended assistant note adoption requires a separate source-union contract' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION workbench.validate_matter_note_conversation_origin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; n workbench.matter_notes; first_version jsonb; linked workbench.matter_note_conversation_origins; actual jsonb; dependencies jsonb;
BEGIN
 IF TG_TABLE_NAME='matter_notes' THEN target=NEW.id; ELSE target=NEW.note_id; END IF;
 SELECT * INTO n FROM workbench.matter_notes WHERE id=target;
 SELECT metadata INTO first_version FROM workbench.matter_note_versions WHERE note_id=target AND version=1;
 SELECT * INTO linked FROM workbench.matter_note_conversation_origins WHERE note_id=target;
 IF (first_version->>'schemaVersion')::integer<>3 THEN
  IF linked.note_id IS NOT NULL THEN RAISE EXCEPTION 'Unexpected conversation note origin' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 SELECT r.metadata INTO actual FROM workbench.matter_assistant_results r
 JOIN workbench.matter_assistant_runs run ON run.id=r.run_id
 JOIN workbench.execution_runs execution ON execution.id=run.id
 JOIN workbench.matter_conversation_turns t ON t.run_id=run.id
 JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id
 JOIN workbench.matter_conversations c ON c.id=t.conversation_id
 JOIN workbench.matter_conversation_turns head ON head.id=linked.saved_head_turn_id AND head.conversation_id=c.id
 WHERE r.id=linked.result_id AND t.id=linked.turn_id AND c.id=linked.conversation_id
 AND c.matter_id=n.matter_id AND c.firm_id=n.firm_id AND c.subject_id=n.created_by
 AND run.subject_id=n.created_by AND run.matter_id=n.matter_id AND run.firm_id=n.firm_id
 AND head.number=linked.saved_revision AND t.number<=linked.saved_revision
 AND (linked.metadata->>'turnNumber')::integer=t.number AND (linked.metadata->>'runId')::uuid=run.id
 AND linked.metadata->>'kind'='conversation-answer'
 AND linked.metadata->>'planSha256'=p.plan_sha256
 AND linked.metadata->>'manifestSha256'=run.manifest_sha256
 AND run.manifest->'conversation'->'plan'=p.metadata
 AND run.manifest->'sources'=r.metadata->'sources'
 AND p.metadata->'contextSources'=r.metadata->'sources'
 AND execution.snapshot->>'status'='completed';
 SELECT jsonb_agg(binding ORDER BY binding->>'documentVersionId') INTO dependencies FROM (
  SELECT DISTINCT binding FROM workbench.matter_conversation_turns t
  JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id,
  LATERAL jsonb_array_elements(p.metadata->'dependencies') binding
  WHERE t.conversation_id=linked.conversation_id AND t.number<=linked.saved_revision
 ) source_union;
 IF linked.note_id IS NULL OR first_version->'origin' IS DISTINCT FROM linked.metadata
 OR actual IS NULL OR actual->>'outcome' IS DISTINCT FROM 'answered'
 OR actual->>'schemaVersion' IS DISTINCT FROM '1'
 OR actual->>'contentSha256' IS DISTINCT FROM linked.metadata->>'resultContentSha256'
 OR actual->'contextSha256' IS DISTINCT FROM linked.metadata->'contextSha256'
 OR actual->'sources' IS DISTINCT FROM linked.metadata->'contextSources'
 OR actual->'spans' IS DISTINCT FROM linked.metadata->'spans'
 OR actual->'question' IS DISTINCT FROM linked.metadata->'question'
 OR actual->'answer' IS DISTINCT FROM linked.metadata->'answer'
 OR actual->'explanation' IS DISTINCT FROM linked.metadata->'explanation'
 OR actual->'limitations' IS DISTINCT FROM linked.metadata->'limitations'
 OR actual->'warnings' IS DISTINCT FROM linked.metadata->'warnings'
 OR actual->'processor' IS DISTINCT FROM linked.metadata->'processor'
 OR first_version->'sources' IS DISTINCT FROM dependencies
 OR (jsonb_array_length(first_version->'sources') BETWEEN 1 AND 500) IS NOT TRUE
 OR EXISTS(SELECT 1 FROM workbench.matter_note_versions v WHERE v.note_id=target AND v.metadata->>'schemaVersion' IS DISTINCT FROM '3')
 THEN RAISE EXCEPTION 'Incomplete immutable conversation note origin' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
${['matter_notes', 'matter_note_versions', 'matter_note_conversation_origins'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_conversation_origin AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_matter_note_conversation_origin();`).join('\n')}
`;
