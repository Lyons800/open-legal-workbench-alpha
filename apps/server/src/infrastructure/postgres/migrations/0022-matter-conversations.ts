/** Creator-private linear conversations; existing execution and budget journals remain authoritative. */
export const matterConversationMigration = `
CREATE TABLE workbench.matter_conversations (
 id uuid PRIMARY KEY, firm_id uuid NOT NULL, matter_id uuid NOT NULL,
 subject_id uuid NOT NULL REFERENCES workbench.principals(id), title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 200),
 revision integer NOT NULL DEFAULT 0 CHECK(revision BETWEEN 0 AND 8), head_turn_id uuid,
 created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(id,matter_id,firm_id), FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 CHECK((revision=0)=(head_turn_id IS NULL))
);
CREATE INDEX matter_conversation_listing ON workbench.matter_conversations(subject_id,matter_id,updated_at DESC,id DESC);
CREATE TABLE workbench.matter_conversation_plans (
 id uuid PRIMARY KEY REFERENCES workbench.matter_retrieval_plans(id), conversation_id uuid NOT NULL,
 firm_id uuid NOT NULL, matter_id uuid NOT NULL, subject_id uuid NOT NULL REFERENCES workbench.principals(id),
 operation_id uuid NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 plan_sha256 text NOT NULL CHECK(plan_sha256 ~ '^[a-f0-9]{64}$'), metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(subject_id,operation_id), UNIQUE(id,plan_sha256),
 FOREIGN KEY(conversation_id,matter_id,firm_id) REFERENCES workbench.matter_conversations(id,matter_id,firm_id),
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id), CHECK((metadata->>'conversationId')::uuid IS NOT DISTINCT FROM conversation_id),
 CHECK((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id), CHECK((metadata->>'requestedBy')::uuid IS NOT DISTINCT FROM subject_id),
 CHECK(metadata->>'planSha256' IS NOT DISTINCT FROM plan_sha256),
 CHECK((metadata->'retrieval'->>'id')::uuid IS NOT DISTINCT FROM id)
);
CREATE TABLE workbench.matter_conversation_turns (
 id uuid PRIMARY KEY, conversation_id uuid NOT NULL REFERENCES workbench.matter_conversations(id),
 number integer NOT NULL CHECK(number BETWEEN 1 AND 8), run_id uuid NOT NULL UNIQUE,
 plan_id uuid NOT NULL, plan_sha256 text NOT NULL, metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(conversation_id,number), UNIQUE(id,conversation_id),
 FOREIGN KEY(run_id) REFERENCES workbench.matter_assistant_runs(id) DEFERRABLE INITIALLY DEFERRED,
 FOREIGN KEY(plan_id,plan_sha256) REFERENCES workbench.matter_conversation_plans(id,plan_sha256),
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id), CHECK((metadata->>'conversationId')::uuid IS NOT DISTINCT FROM conversation_id),
 CHECK((metadata->>'number')::integer IS NOT DISTINCT FROM number), CHECK((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id),
 CHECK((metadata->>'planId')::uuid IS NOT DISTINCT FROM plan_id), CHECK(metadata->>'planSha256' IS NOT DISTINCT FROM plan_sha256)
);
ALTER TABLE workbench.matter_conversations ADD CONSTRAINT exact_conversation_head
 FOREIGN KEY(head_turn_id,id) REFERENCES workbench.matter_conversation_turns(id,conversation_id) DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE workbench.matter_conversation_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 conversation_id uuid NOT NULL REFERENCES workbench.matter_conversations(id),
 kind text NOT NULL CHECK(kind IN ('create','append')), turn_id uuid REFERENCES workbench.matter_conversation_turns(id),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'), PRIMARY KEY(actor_id,operation_id),
 CHECK((kind='create')=(turn_id IS NULL))
);
${['matter_conversation_plans', 'matter_conversation_turns', 'matter_conversation_operations'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
CREATE FUNCTION workbench.protect_matter_conversation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['revision','head_turn_id','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['revision','head_turn_id','updated_at'])
 OR NEW.revision<>OLD.revision+1 OR NEW.head_turn_id IS NOT DISTINCT FROM OLD.head_turn_id
 THEN RAISE EXCEPTION 'Immutable conversation identity' USING ERRCODE='55000'; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER protected_matter_conversation BEFORE UPDATE OR DELETE ON workbench.matter_conversations FOR EACH ROW EXECUTE FUNCTION workbench.protect_matter_conversation();
CREATE FUNCTION workbench.validate_matter_conversation_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; conversation workbench.matter_conversations;
BEGIN
 IF TG_TABLE_NAME='matter_conversations' THEN target=NEW.id; ELSE target=NEW.conversation_id; END IF;
 SELECT * INTO conversation FROM workbench.matter_conversations WHERE id=target;
 IF (SELECT count(*) FROM workbench.matter_conversation_turns t WHERE t.conversation_id=target)<>conversation.revision
 OR (conversation.revision>0 AND NOT EXISTS(SELECT 1 FROM workbench.matter_conversation_turns t WHERE t.id=conversation.head_turn_id AND t.conversation_id=target AND t.number=conversation.revision))
 OR NOT EXISTS(SELECT 1 FROM workbench.matter_conversation_operations o WHERE o.conversation_id=target AND o.actor_id=conversation.subject_id AND o.kind='create')
 OR EXISTS(SELECT 1 FROM workbench.matter_conversation_turns t
 JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id
 JOIN workbench.matter_assistant_runs r ON r.id=t.run_id
 WHERE t.conversation_id=target AND (
 p.conversation_id<>target OR p.subject_id<>conversation.subject_id OR p.matter_id<>conversation.matter_id OR p.firm_id<>conversation.firm_id
 OR r.subject_id<>conversation.subject_id OR r.matter_id<>conversation.matter_id OR r.firm_id<>conversation.firm_id
 OR (r.manifest->>'schemaVersion')::integer IS DISTINCT FROM 3
 OR (r.manifest->'conversation'->>'turnId')::uuid IS DISTINCT FROM t.id
 OR (r.manifest->'conversation'->>'turnNumber')::integer IS DISTINCT FROM t.number
 OR r.manifest->'conversation'->'plan' IS DISTINCT FROM p.metadata
 OR (p.metadata->>'expectedRevision')::integer IS DISTINCT FROM t.number-1
 OR (p.metadata->>'expectedHeadTurnId')::uuid IS DISTINCT FROM (SELECT prior.id FROM workbench.matter_conversation_turns prior WHERE prior.conversation_id=target AND prior.number=t.number-1)
 OR (t.metadata->>'createdBy')::uuid IS DISTINCT FROM conversation.subject_id
 OR NOT EXISTS(SELECT 1 FROM workbench.matter_conversation_operations o WHERE o.conversation_id=target AND o.turn_id=t.id AND o.actor_id=conversation.subject_id AND o.kind='append')
 ))
 THEN RAISE EXCEPTION 'Incomplete conversation journal' USING ERRCODE='23514'; END IF; RETURN NULL;
END; $$;
${['matter_conversations', 'matter_conversation_turns', 'matter_conversation_operations'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_journal AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_matter_conversation_journal();`).join('\n')}
CREATE FUNCTION workbench.validate_conversation_plan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM workbench.matter_retrieval_plans p JOIN workbench.matter_conversations c ON c.id=NEW.conversation_id
 WHERE p.id=NEW.id AND p.metadata=NEW.metadata->'retrieval' AND p.subject_id=NEW.subject_id AND c.subject_id=NEW.subject_id
 AND p.firm_id=NEW.firm_id AND p.matter_id=NEW.matter_id)
 THEN RAISE EXCEPTION 'Invalid conversation plan' USING ERRCODE='23514'; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER exact_conversation_plan BEFORE INSERT ON workbench.matter_conversation_plans FOR EACH ROW EXECUTE FUNCTION workbench.validate_conversation_plan();
CREATE OR REPLACE FUNCTION workbench.validate_retrieved_matter_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.manifest ? 'retrieval' AND (
   (NEW.manifest->>'schemaVersion')::integer IS DISTINCT FROM 2
   OR EXISTS(SELECT 1 FROM workbench.matter_conversation_plans c WHERE c.id=(NEW.manifest->'retrieval'->>'id')::uuid)
   OR NOT EXISTS(SELECT 1 FROM workbench.matter_retrieval_plans p WHERE p.id=(NEW.manifest->'retrieval'->>'id')::uuid
     AND p.firm_id=NEW.firm_id AND p.matter_id=NEW.matter_id AND p.subject_id=NEW.subject_id
     AND p.metadata=NEW.manifest->'retrieval' AND p.metadata->>'outcome'='ready')
 ) THEN RAISE EXCEPTION 'Invalid retrieved matter subject' USING ERRCODE='23514'; END IF;
 IF ((NEW.manifest->>'schemaVersion')::integer=3 OR NEW.manifest ? 'conversation') AND (
   (NEW.manifest->>'schemaVersion')::integer IS DISTINCT FROM 3 OR NEW.manifest ? 'retrieval'
   OR NOT EXISTS(SELECT 1 FROM workbench.matter_conversation_plans p WHERE p.id=(NEW.manifest->'conversation'->'plan'->>'id')::uuid
     AND p.metadata=NEW.manifest->'conversation'->'plan' AND p.firm_id=NEW.firm_id AND p.matter_id=NEW.matter_id
     AND p.subject_id=NEW.subject_id AND p.metadata->>'outcome'='ready')
 ) THEN RAISE EXCEPTION 'Invalid conversation subject' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION workbench.refuse_retrieved_note_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM workbench.matter_assistant_runs r WHERE r.id=(NEW.metadata->'origin'->>'runId')::uuid
 AND r.manifest ? 'retrieval')
 THEN RAISE EXCEPTION 'Retrieved note adoption requires a separate source-union contract' USING ERRCODE='23514'; END IF;
 IF EXISTS(SELECT 1 FROM workbench.matter_assistant_runs r WHERE r.id=(NEW.metadata->'origin'->>'runId')::uuid
 AND (r.manifest ? 'conversation' OR (r.manifest->>'schemaVersion')::integer=3))
 THEN RAISE EXCEPTION 'Extended assistant note adoption requires a separate source-union contract' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION workbench.validate_conversation_run_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (NEW.manifest->>'schemaVersion')::integer=3 AND NOT EXISTS(
  SELECT 1 FROM workbench.matter_conversation_turns t
  JOIN workbench.matter_conversation_plans p ON p.id=t.plan_id
  WHERE t.run_id=NEW.id AND t.id=(NEW.manifest->'conversation'->>'turnId')::uuid
  AND t.number=(NEW.manifest->'conversation'->>'turnNumber')::integer
  AND p.metadata=NEW.manifest->'conversation'->'plan'
 ) THEN RAISE EXCEPTION 'Unlinked conversation execution' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER exact_conversation_run_link AFTER INSERT ON workbench.matter_assistant_runs
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_conversation_run_link();
`;
