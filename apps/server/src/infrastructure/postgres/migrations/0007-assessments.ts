/** Versioned assessment workflow. Existing dispatch-only rows remain version one permanently. */
export const assessmentMigration = `
ALTER TABLE workbench.model_review_runs ADD COLUMN workflow_version smallint NOT NULL DEFAULT 1 CHECK (workflow_version IN (1,2));
ALTER TABLE workbench.model_review_runs ADD COLUMN validation_fence bigint CHECK (validation_fence BETWEEN 1 AND 9007199254740991);
ALTER TABLE workbench.model_review_runs DROP CONSTRAINT model_review_runs_error_code_check;
ALTER TABLE workbench.model_review_runs ADD CONSTRAINT model_review_safe_error CHECK (error_code IN ('PROCESSING_DENIED','PROCESSOR_UNAVAILABLE','BUDGET_UNAVAILABLE','DISPATCH_OUTCOME_UNKNOWN','RESPONSE_INVALID','RESPONSE_LIMIT','ATTEMPTS_EXHAUSTED','ACCESS_REVOKED','INTERNAL_ERROR','PROVIDER_REFUSAL','RESPONSE_INCOMPLETE','PROVIDER_ERROR','INVALID_ASSESSMENT','INVALID_EVIDENCE','VALIDATION_FAILED'));
ALTER TABLE workbench.model_review_runs ADD CONSTRAINT assessment_run_scope UNIQUE(id,review_id,matter_id,firm_id);
ALTER TABLE workbench.model_invocations ADD CONSTRAINT assessment_invocation_run UNIQUE(id,run_id);
ALTER TABLE workbench.model_invocation_receipts ADD CONSTRAINT assessment_receipt_invocation UNIQUE(id,invocation_id,response_sha256);
CREATE TABLE workbench.assessment_contexts (
  run_id uuid PRIMARY KEY REFERENCES workbench.model_review_runs(id),
  context_sha256 text NOT NULL CHECK (context_sha256 ~ '^[a-f0-9]{64}$'),
  manifest_sha256 text NOT NULL,
  request_sha256 text NOT NULL CHECK (request_sha256 ~ '^[a-f0-9]{64}$'),
  adapter_version text NOT NULL CHECK (length(btrim(adapter_version)) BETWEEN 1 AND 128),
  requested_model text NOT NULL CHECK (length(btrim(requested_model)) BETWEEN 1 AND 256),
  context jsonb NOT NULL CHECK (jsonb_typeof(context)='object'),
  UNIQUE(run_id,context_sha256),
  FOREIGN KEY(run_id,manifest_sha256) REFERENCES workbench.model_review_runs(id,manifest_sha256),
  CHECK (context->>'contextSha256' IS NOT DISTINCT FROM context_sha256),
  CHECK (context->>'baseManifestSha256' IS NOT DISTINCT FROM manifest_sha256)
);
CREATE TABLE workbench.assessment_results (
  id uuid PRIMARY KEY,
  run_id uuid NOT NULL UNIQUE,
  invocation_id uuid NOT NULL UNIQUE,
  response_receipt_id uuid NOT NULL UNIQUE,
  response_sha256 text NOT NULL CHECK (response_sha256 ~ '^[a-f0-9]{64}$'),
  context_sha256 text NOT NULL,
  manifest_sha256 text NOT NULL,
  firm_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  review_id uuid NOT NULL,
  input_set_sha256 text NOT NULL CHECK (input_set_sha256 ~ '^[a-f0-9]{64}$'),
  content_sha256 text NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'),
  created_at timestamptz NOT NULL,
  UNIQUE(id,review_id),
  UNIQUE(run_id,id),
  FOREIGN KEY(invocation_id,run_id) REFERENCES workbench.model_invocations(id,run_id),
  FOREIGN KEY(response_receipt_id,invocation_id,response_sha256) REFERENCES workbench.model_invocation_receipts(id,invocation_id,response_sha256),
  FOREIGN KEY(run_id,review_id,matter_id,firm_id) REFERENCES workbench.model_review_runs(id,review_id,matter_id,firm_id),
  FOREIGN KEY(run_id,context_sha256) REFERENCES workbench.assessment_contexts(run_id,context_sha256),
  FOREIGN KEY(run_id,manifest_sha256) REFERENCES workbench.model_review_runs(id,manifest_sha256),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id),
  CHECK ((metadata->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK ((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
  CHECK ((metadata->>'invocationId')::uuid IS NOT DISTINCT FROM invocation_id),
  CHECK (metadata->>'manifestSha256' IS NOT DISTINCT FROM manifest_sha256),
  CHECK (metadata->>'contextSha256' IS NOT DISTINCT FROM context_sha256),
  CHECK (metadata->>'responseSha256' IS NOT DISTINCT FROM response_sha256),
  CHECK (metadata->>'contentSha256' IS NOT DISTINCT FROM content_sha256),
  CHECK ((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at)
);
CREATE TABLE workbench.assessment_result_spans (
  result_id uuid NOT NULL REFERENCES workbench.assessment_results(id),
  span_id uuid NOT NULL REFERENCES workbench.evidence_spans(id),
  PRIMARY KEY(result_id,span_id)
);
CREATE TABLE workbench.assessment_publications (
  run_id uuid PRIMARY KEY REFERENCES workbench.model_review_runs(id),
  result_id uuid NOT NULL UNIQUE,
  idempotency_key text NOT NULL,
  arguments_sha256 text NOT NULL CHECK (arguments_sha256 ~ '^[a-f0-9]{64}$'),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'),
  FOREIGN KEY(run_id,result_id) REFERENCES workbench.assessment_results(run_id,id),
  CHECK (metadata->>'idempotencyKey' IS NOT DISTINCT FROM idempotency_key),
  CHECK (metadata->>'argumentsSha256' IS NOT DISTINCT FROM arguments_sha256),
  CHECK ((metadata->>'artifactVersionId')::uuid IS NOT DISTINCT FROM result_id)
);
CREATE TABLE workbench.assessment_promotions (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES workbench.firms(id),
  review_id uuid NOT NULL,
  result_id uuid NOT NULL,
  criterion_id text COLLATE "C" NOT NULL CHECK (length(criterion_id)<=64 AND criterion_id ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  finding_id uuid NOT NULL UNIQUE,
  principal_id uuid NOT NULL,
  operation_key uuid NOT NULL,
  arguments_sha256 text NOT NULL CHECK (arguments_sha256 ~ '^[a-f0-9]{64}$'),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata)='object'),
  UNIQUE(result_id,criterion_id),
  UNIQUE(firm_id,principal_id,operation_key),
  FOREIGN KEY(result_id,review_id) REFERENCES workbench.assessment_results(id,review_id),
  FOREIGN KEY(finding_id,review_id) REFERENCES workbench.review_findings(id,review_id),
  FOREIGN KEY(principal_id,firm_id) REFERENCES workbench.principals(id,firm_id),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'resultId')::uuid IS NOT DISTINCT FROM result_id),
  CHECK (metadata->>'criterionId' IS NOT DISTINCT FROM criterion_id),
  CHECK ((metadata->>'findingId')::uuid IS NOT DISTINCT FROM finding_id),
  CHECK ((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM principal_id)
);
CREATE TRIGGER immutable_assessment_context BEFORE UPDATE OR DELETE ON workbench.assessment_contexts FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_assessment_result BEFORE UPDATE OR DELETE ON workbench.assessment_results FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_assessment_span_link BEFORE UPDATE OR DELETE ON workbench.assessment_result_spans FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_assessment_publication BEFORE UPDATE OR DELETE ON workbench.assessment_publications FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_assessment_promotion BEFORE UPDATE OR DELETE ON workbench.assessment_promotions FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE OR REPLACE FUNCTION workbench.protect_model_review_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['active','error_code','updated_at','validation_fence']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['active','error_code','updated_at','validation_fence']) THEN
    RAISE EXCEPTION 'Immutable model review manifest' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
ALTER TABLE workbench.model_invocations ADD CONSTRAINT unknown_http_metadata CHECK (NOT (snapshot ? 'httpStatus') OR snapshot->>'state'='unknown');
CREATE OR REPLACE FUNCTION workbench.protect_model_invocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['snapshot','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['snapshot','updated_at'])
    OR (NEW.snapshot-ARRAY['state','receipt','providerRequestId','usage','httpStatus']) IS DISTINCT FROM (OLD.snapshot-ARRAY['state','receipt','providerRequestId','usage','httpStatus'])
    OR ((NEW.snapshot->'providerRequestId' IS DISTINCT FROM OLD.snapshot->'providerRequestId'
        OR NEW.snapshot->'usage' IS DISTINCT FROM OLD.snapshot->'usage' OR NEW.snapshot->'httpStatus' IS DISTINCT FROM OLD.snapshot->'httpStatus')
      AND NOT (OLD.snapshot->>'state'='dispatching' AND NEW.snapshot->>'state'='unknown'
        AND NOT (OLD.snapshot ? 'providerRequestId') AND NOT (OLD.snapshot ? 'usage') AND NOT (OLD.snapshot ? 'httpStatus')))
    OR NOT (NEW.snapshot=OLD.snapshot OR (OLD.snapshot->>'state'='not-dispatched' AND NEW.snapshot->>'state'='dispatching')
      OR (OLD.snapshot->>'state'='dispatching' AND NEW.snapshot->>'state' IN ('response-recorded','unknown'))) THEN
    RAISE EXCEPTION 'Invalid model invocation transition' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE FUNCTION workbench.check_assessment_publication() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; version integer; status text; publication uuid; committed uuid;
BEGIN
  IF TG_TABLE_NAME='execution_runs' OR TG_TABLE_NAME='model_review_runs' THEN target:=NEW.id; ELSE target:=NEW.run_id; END IF;
  SELECT j.workflow_version,r.snapshot->>'status',p.result_id,(r.snapshot->'commit'->>'artifactVersionId')::uuid
    INTO version,status,publication,committed FROM workbench.model_review_runs j JOIN workbench.execution_runs r ON r.id=j.id
    LEFT JOIN workbench.assessment_publications p ON p.run_id=j.id WHERE j.id=target;
  IF NOT FOUND THEN RETURN NEW; END IF;
  IF version=2 AND ((status='completed' AND (publication IS NULL OR publication IS DISTINCT FROM committed))
    OR (status<>'completed' AND publication IS NOT NULL)) THEN
    RAISE EXCEPTION 'Assessment publication state mismatch' USING ERRCODE='23514';
  END IF;
  IF (version=2) IS DISTINCT FROM EXISTS (SELECT 1 FROM workbench.assessment_contexts c WHERE c.run_id=target) THEN
    RAISE EXCEPTION 'Assessment context workflow mismatch' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM workbench.assessment_results a WHERE a.run_id=target) AND publication IS NULL THEN
    RAISE EXCEPTION 'Assessment result requires its atomic publication' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER assessment_execution_publication AFTER INSERT OR UPDATE ON workbench.execution_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_assessment_publication();
CREATE CONSTRAINT TRIGGER assessment_run_publication AFTER INSERT OR UPDATE ON workbench.model_review_runs DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_assessment_publication();
CREATE CONSTRAINT TRIGGER assessment_atomic_publication AFTER INSERT ON workbench.assessment_publications DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_assessment_publication();
CREATE CONSTRAINT TRIGGER assessment_context_workflow AFTER INSERT ON workbench.assessment_contexts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_assessment_publication();
CREATE CONSTRAINT TRIGGER assessment_result_publication AFTER INSERT ON workbench.assessment_results DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_assessment_publication();
`;
