/** Manual work is separate from execution, with immutable ownership and optional review lineage. */
export const taskMigration = `
CREATE TABLE workbench.work_tasks (
  id uuid PRIMARY KEY,
  matter_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  owner_id uuid NOT NULL,
  created_by uuid NOT NULL,
  review_id uuid,
  input_set_sha256 text,
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE(id,owner_id),
  FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
  FOREIGN KEY(owner_id,firm_id) REFERENCES workbench.principals(id,firm_id),
  FOREIGN KEY(review_id,matter_id,firm_id) REFERENCES workbench.review_cases(id,matter_id,firm_id),
  FOREIGN KEY(review_id,input_set_sha256) REFERENCES workbench.review_cases(id,input_set_sha256),
  CHECK (owner_id=created_by),
  CHECK ((review_id IS NULL AND input_set_sha256 IS NULL) OR
    (review_id IS NOT NULL AND input_set_sha256 IS NOT NULL AND input_set_sha256 ~ '^[a-f0-9]{64}$')),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
  CHECK ((metadata->>'ownerId')::uuid IS NOT DISTINCT FROM owner_id),
  CHECK ((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by),
  CHECK ((metadata->>'revision')::bigint IS NOT DISTINCT FROM revision),
  CHECK ((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
  CHECK ((metadata->>'updatedAt')::timestamptz IS NOT DISTINCT FROM updated_at),
  CHECK ((review_id IS NULL AND metadata->'subject' IS NOT DISTINCT FROM '{"kind":"matter"}'::jsonb) OR
    (review_id IS NOT NULL AND metadata->'subject' IS NOT DISTINCT FROM jsonb_build_object(
      'kind','review','reviewId',review_id,'inputSetSha256',input_set_sha256)))
);
CREATE TABLE workbench.work_task_events (
  task_id uuid NOT NULL REFERENCES workbench.work_tasks(id),
  revision bigint NOT NULL CHECK (revision BETWEEN 1 AND 9007199254740991),
  owner_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('create','update')),
  metadata jsonb NOT NULL,
  PRIMARY KEY(task_id,revision),
  UNIQUE(task_id,revision,owner_id,operation_id),
  FOREIGN KEY(task_id,owner_id) REFERENCES workbench.work_tasks(id,owner_id),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM task_id),
  CHECK ((metadata->>'revision')::bigint IS NOT DISTINCT FROM revision),
  CHECK ((metadata->>'ownerId')::uuid IS NOT DISTINCT FROM owner_id)
);
CREATE TABLE workbench.work_task_operations (
  owner_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  task_id uuid NOT NULL,
  applied_revision bigint NOT NULL,
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(owner_id,operation_id),
  FOREIGN KEY(task_id,applied_revision,owner_id,operation_id)
    REFERENCES workbench.work_task_events(task_id,revision,owner_id,operation_id)
);
CREATE INDEX work_tasks_owner ON workbench.work_tasks(owner_id,updated_at DESC,id);
CREATE INDEX work_tasks_matter_owner ON workbench.work_tasks(matter_id,owner_id,updated_at DESC,id);
CREATE FUNCTION workbench.protect_work_task() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Task history cannot be deleted' USING ERRCODE='55000';
  END IF;
  IF ROW(NEW.id,NEW.matter_id,NEW.firm_id,NEW.owner_id,NEW.created_by,NEW.review_id,NEW.input_set_sha256,NEW.created_at)
    IS DISTINCT FROM ROW(OLD.id,OLD.matter_id,OLD.firm_id,OLD.owner_id,OLD.created_by,OLD.review_id,OLD.input_set_sha256,OLD.created_at)
    OR NEW.revision<>OLD.revision+1 THEN
    RAISE EXCEPTION 'Immutable task context or invalid revision' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protected_work_task BEFORE UPDATE OR DELETE ON workbench.work_tasks
  FOR EACH ROW EXECUTE FUNCTION workbench.protect_work_task();
CREATE TRIGGER immutable_work_task_event BEFORE UPDATE OR DELETE ON workbench.work_task_events
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_work_task_operation BEFORE UPDATE OR DELETE ON workbench.work_task_operations
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
`;
