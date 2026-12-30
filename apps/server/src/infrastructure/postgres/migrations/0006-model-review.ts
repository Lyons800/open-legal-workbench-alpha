/** Durable model dispatch journal. B retains unvalidated receipts; it never publishes assessments. */
export const modelReviewMigration = `
CREATE TABLE workbench.model_review_runs (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  review_id uuid NOT NULL,
  profile_id text COLLATE "C" NOT NULL,
  configuration_sha256 text COLLATE "C" NOT NULL CHECK (configuration_sha256 ~ '^[a-f0-9]{64}$'),
  enqueue_key uuid NOT NULL,
  arguments_sha256 text NOT NULL CHECK (arguments_sha256 ~ '^[a-f0-9]{64}$'),
  manifest_sha256 text NOT NULL CHECK (manifest_sha256 ~ '^[a-f0-9]{64}$'),
  manifest jsonb NOT NULL CHECK (jsonb_typeof(manifest)='object'),
  limits jsonb NOT NULL CHECK (jsonb_typeof(limits)='object'),
  active boolean NOT NULL DEFAULT true,
  error_code text CHECK (error_code IN ('PROCESSING_DENIED','PROCESSOR_UNAVAILABLE','BUDGET_UNAVAILABLE','DISPATCH_OUTCOME_UNKNOWN','RESPONSE_INVALID','RESPONSE_LIMIT','ATTEMPTS_EXHAUSTED','ACCESS_REVOKED','INTERNAL_ERROR')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(firm_id,subject_id,enqueue_key),
  UNIQUE(id,manifest_sha256),
  UNIQUE(id,firm_id,profile_id),
  FOREIGN KEY(id,firm_id,matter_id,subject_id) REFERENCES workbench.execution_runs(id,firm_id,matter_id,subject_id),
  FOREIGN KEY(review_id,matter_id,firm_id) REFERENCES workbench.review_cases(id,matter_id,firm_id),
  CHECK ((manifest->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((manifest->>'firmId')::uuid IS NOT DISTINCT FROM firm_id),
  CHECK ((manifest->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
  CHECK ((manifest->>'principalId')::uuid IS NOT DISTINCT FROM subject_id),
  CHECK ((manifest->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK (manifest->>'manifestSha256' IS NOT DISTINCT FROM manifest_sha256),
  CHECK (manifest->'processor'->>'profileId' IS NOT DISTINCT FROM profile_id),
  CHECK (manifest->'processor'->>'configurationSha256' IS NOT DISTINCT FROM configuration_sha256)
);
CREATE UNIQUE INDEX one_active_model_review_case ON workbench.model_review_runs(review_id) WHERE active;
CREATE INDEX model_review_run_history ON workbench.model_review_runs(subject_id,review_id,created_at,id);
CREATE TABLE workbench.model_invocations (
  id uuid PRIMARY KEY,
  run_id uuid NOT NULL UNIQUE,
  firm_id uuid NOT NULL,
  profile_id text COLLATE "C" NOT NULL,
  manifest_sha256 text NOT NULL,
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(id,firm_id,profile_id),
  FOREIGN KEY(run_id,manifest_sha256) REFERENCES workbench.model_review_runs(id,manifest_sha256),
  FOREIGN KEY(run_id,firm_id,profile_id) REFERENCES workbench.model_review_runs(id,firm_id,profile_id),
  CHECK ((snapshot->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((snapshot->>'runId')::uuid IS NOT DISTINCT FROM run_id),
  CHECK (snapshot->>'manifestSha256' IS NOT DISTINCT FROM manifest_sha256),
  CHECK (snapshot->>'requestSha256' IS NOT DISTINCT FROM request_sha256),
  CHECK (snapshot->>'state' IN ('not-dispatched','dispatching','response-recorded','unknown')),
  CHECK ((NOT snapshot ? 'providerRequestId' AND NOT snapshot ? 'usage') OR snapshot->>'state'='unknown')
);
CREATE TABLE workbench.model_review_budget_guards (
  firm_id uuid NOT NULL REFERENCES workbench.firms(id),
  profile_id text COLLATE "C" NOT NULL,
  currency text NOT NULL CHECK (currency IN ('EUR','GBP','USD')),
  PRIMARY KEY(firm_id,profile_id)
);
-- No settlement/release is implemented in B. Every inserted hold remains outstanding, including
-- unknown, received and cancelled-after-dispatch work, until confirmed accounting is implemented.
CREATE TABLE workbench.model_review_budget_reservations (
  invocation_id uuid PRIMARY KEY,
  firm_id uuid NOT NULL,
  profile_id text COLLATE "C" NOT NULL,
  currency text NOT NULL CHECK (currency IN ('EUR','GBP','USD')),
  amount_micros bigint NOT NULL CHECK (amount_micros BETWEEN 1 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY(invocation_id,firm_id,profile_id) REFERENCES workbench.model_invocations(id,firm_id,profile_id),
  FOREIGN KEY(firm_id,profile_id) REFERENCES workbench.model_review_budget_guards(firm_id,profile_id)
);
CREATE TABLE workbench.model_invocation_receipts (
  invocation_id uuid PRIMARY KEY REFERENCES workbench.model_invocations(id),
  id uuid NOT NULL UNIQUE,
  response_bytes bytea NOT NULL CHECK (octet_length(response_bytes) BETWEEN 1 AND 262144),
  response_sha256 text NOT NULL CHECK (response_sha256=encode(sha256(response_bytes),'hex')),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK (metadata->>'responseSha256' IS NOT DISTINCT FROM response_sha256),
  CHECK ((metadata->>'byteLength')::integer IS NOT DISTINCT FROM octet_length(response_bytes))
);
CREATE FUNCTION workbench.protect_model_review_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['active','error_code','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['active','error_code','updated_at']) THEN
    RAISE EXCEPTION 'Immutable model review manifest' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_model_review_manifest BEFORE UPDATE OR DELETE ON workbench.model_review_runs
  FOR EACH ROW EXECUTE FUNCTION workbench.protect_model_review_run();
CREATE FUNCTION workbench.protect_model_invocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['snapshot','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['snapshot','updated_at'])
    OR (NEW.snapshot-ARRAY['state','receipt','providerRequestId','usage']) IS DISTINCT FROM (OLD.snapshot-ARRAY['state','receipt','providerRequestId','usage'])
    OR ((NEW.snapshot->'providerRequestId' IS DISTINCT FROM OLD.snapshot->'providerRequestId'
        OR NEW.snapshot->'usage' IS DISTINCT FROM OLD.snapshot->'usage')
      AND NOT (OLD.snapshot->>'state'='dispatching' AND NEW.snapshot->>'state'='unknown'
        AND NOT OLD.snapshot ? 'providerRequestId' AND NOT OLD.snapshot ? 'usage'))
    OR NOT (NEW.snapshot=OLD.snapshot OR (OLD.snapshot->>'state'='not-dispatched' AND NEW.snapshot->>'state'='dispatching')
      OR (OLD.snapshot->>'state'='dispatching' AND NEW.snapshot->>'state' IN ('response-recorded','unknown'))) THEN
    RAISE EXCEPTION 'Invalid model invocation transition' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protected_model_invocation BEFORE UPDATE OR DELETE ON workbench.model_invocations
  FOR EACH ROW EXECUTE FUNCTION workbench.protect_model_invocation();
CREATE FUNCTION workbench.protect_model_budget_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR NEW.firm_id IS DISTINCT FROM OLD.firm_id OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
    OR (NEW.currency IS DISTINCT FROM OLD.currency AND EXISTS (SELECT 1 FROM workbench.model_review_budget_reservations b WHERE b.firm_id=OLD.firm_id AND b.profile_id=OLD.profile_id)) THEN
    RAISE EXCEPTION 'Outstanding model budget currency cannot change' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protected_model_budget_guard BEFORE UPDATE OR DELETE ON workbench.model_review_budget_guards
  FOR EACH ROW EXECUTE FUNCTION workbench.protect_model_budget_guard();
CREATE TRIGGER immutable_model_budget_hold BEFORE UPDATE OR DELETE ON workbench.model_review_budget_reservations
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_model_response BEFORE UPDATE OR DELETE ON workbench.model_invocation_receipts
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE FUNCTION workbench.check_model_review_state() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; live boolean; status text; input_hash text; manifest_hash text;
BEGIN
  target := NEW.id;
  SELECT j.active,r.snapshot->>'status',r.snapshot->>'inputSha256',j.manifest_sha256
    INTO live,status,input_hash,manifest_hash FROM workbench.model_review_runs j JOIN workbench.execution_runs r ON r.id=j.id WHERE j.id=target;
  IF FOUND AND (live IS DISTINCT FROM (status IN ('queued','running')) OR input_hash IS DISTINCT FROM manifest_hash) THEN
    RAISE EXCEPTION 'Model review state mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER model_run_state AFTER INSERT OR UPDATE ON workbench.model_review_runs
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_model_review_state();
CREATE CONSTRAINT TRIGGER model_execution_state AFTER INSERT OR UPDATE ON workbench.execution_runs
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_model_review_state();
CREATE FUNCTION workbench.check_model_invocation_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; state text; journal_receipt jsonb; stored_receipt jsonb; held boolean;
BEGIN
  IF TG_TABLE_NAME='model_invocations' THEN target:=NEW.id; ELSE target:=NEW.invocation_id; END IF;
  SELECT i.snapshot->>'state',i.snapshot->'receipt',r.metadata,
    EXISTS (SELECT 1 FROM workbench.model_review_budget_reservations b JOIN workbench.model_review_budget_guards g
      ON g.firm_id=b.firm_id AND g.profile_id=b.profile_id AND g.currency=b.currency WHERE b.invocation_id=i.id)
    INTO state,journal_receipt,stored_receipt,held FROM workbench.model_invocations i
    LEFT JOIN workbench.model_invocation_receipts r ON r.invocation_id=i.id WHERE i.id=target;
  IF (state='response-recorded' AND (stored_receipt IS NULL OR journal_receipt IS DISTINCT FROM stored_receipt))
    OR (state<>'response-recorded' AND (stored_receipt IS NOT NULL OR journal_receipt IS NOT NULL))
    OR (held IS DISTINCT FROM (state<>'not-dispatched')) THEN
    RAISE EXCEPTION 'Model invocation receipt or reservation mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER model_invocation_receipt AFTER INSERT OR UPDATE ON workbench.model_invocations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_model_invocation_receipt();
CREATE CONSTRAINT TRIGGER model_receipt_journal AFTER INSERT ON workbench.model_invocation_receipts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_model_invocation_receipt();
CREATE CONSTRAINT TRIGGER model_reservation_journal AFTER INSERT ON workbench.model_review_budget_reservations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_model_invocation_receipt();
`;
