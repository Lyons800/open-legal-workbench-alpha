/** Immutable retrieval plans, exact retrieved-run bindings and explicit note-origin guards. */
export const matterRetrievalMigration = `
CREATE TABLE workbench.matter_retrieval_plans (
 id uuid PRIMARY KEY, firm_id uuid NOT NULL, matter_id uuid NOT NULL, subject_id uuid NOT NULL REFERENCES workbench.principals(id),
 operation_id uuid NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 plan_sha256 text NOT NULL CHECK(plan_sha256 ~ '^[a-f0-9]{64}$'), metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(subject_id,operation_id), UNIQUE(id,plan_sha256),
 FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id), CHECK((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((metadata->>'requestedBy')::uuid IS NOT DISTINCT FROM subject_id), CHECK(metadata->>'planSha256' IS NOT DISTINCT FROM plan_sha256)
);
CREATE TRIGGER immutable_matter_retrieval_plans BEFORE UPDATE OR DELETE ON workbench.matter_retrieval_plans FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE FUNCTION workbench.validate_retrieved_matter_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.manifest ? 'retrieval' AND (
   (NEW.manifest->>'schemaVersion')::integer IS DISTINCT FROM 2
   OR NOT EXISTS(SELECT 1 FROM workbench.matter_retrieval_plans p WHERE p.id=(NEW.manifest->'retrieval'->>'id')::uuid
     AND p.firm_id=NEW.firm_id AND p.matter_id=NEW.matter_id AND p.subject_id=NEW.subject_id
     AND p.metadata=NEW.manifest->'retrieval' AND p.metadata->>'outcome'='ready')
 ) THEN RAISE EXCEPTION 'Invalid retrieved matter subject' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER exact_retrieved_matter_subject BEFORE INSERT ON workbench.matter_assistant_runs FOR EACH ROW EXECUTE FUNCTION workbench.validate_retrieved_matter_run();
CREATE FUNCTION workbench.refuse_retrieved_note_origin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM workbench.matter_assistant_runs r WHERE r.id=(NEW.metadata->'origin'->>'runId')::uuid AND r.manifest ? 'retrieval')
 THEN RAISE EXCEPTION 'Retrieved note adoption requires a separate source-union contract' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER refuse_retrieved_note_origin BEFORE INSERT ON workbench.matter_note_versions FOR EACH ROW EXECUTE FUNCTION workbench.refuse_retrieved_note_origin();
`;
