/** Immutable request/produced/artifact records with fenced execution in the existing run kernel. */
export const candidateMigration = `
CREATE TABLE workbench.candidate_preparations (
 id uuid PRIMARY KEY REFERENCES workbench.execution_runs(id),
 firm_id uuid NOT NULL, matter_id uuid NOT NULL, review_id uuid NOT NULL REFERENCES workbench.review_cases(id),
 proposal_id uuid NOT NULL REFERENCES workbench.edit_proposals(id), principal_id uuid NOT NULL REFERENCES workbench.principals(id),
 operation_id uuid NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[a-f0-9]{64}$'), manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'),
 error_code text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(review_id,principal_id,operation_id),
 CHECK((manifest->>'principalId')::uuid IS NOT DISTINCT FROM principal_id),
 CHECK((manifest->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((manifest->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
 CHECK((manifest->'request'->>'proposalId')::uuid IS NOT DISTINCT FROM proposal_id),
 CHECK((manifest->'request'->>'operationId')::uuid IS NOT DISTINCT FROM operation_id),
 FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 FOREIGN KEY(principal_id,firm_id) REFERENCES workbench.principals(id,firm_id)
);
CREATE TABLE workbench.candidate_produced (
 run_id uuid PRIMARY KEY REFERENCES workbench.candidate_preparations(id), candidate_id uuid NOT NULL UNIQUE,
 raw_bytes bytea NOT NULL CHECK(octet_length(raw_bytes) BETWEEN 1 AND 524288),
 final_bytes bytea NOT NULL CHECK(octet_length(final_bytes) BETWEEN 1 AND 524288),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(run_id,candidate_id),
 CHECK((metadata->>'candidateId')::uuid IS NOT DISTINCT FROM candidate_id),
 CHECK((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id),
 CHECK(metadata->>'approval' IS NOT DISTINCT FROM 'unapproved')
);
CREATE TABLE workbench.candidate_artifacts (
 id uuid PRIMARY KEY, run_id uuid NOT NULL UNIQUE,
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 FOREIGN KEY(run_id,id) REFERENCES workbench.candidate_produced(run_id,candidate_id),
 CHECK((metadata->>'candidateId')::uuid IS NOT DISTINCT FROM id),
 CHECK((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id),
 CHECK(metadata->>'approval' IS NOT DISTINCT FROM 'unapproved')
);
CREATE FUNCTION workbench.check_candidate_preparation_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-'error_code'-'updated_at') IS DISTINCT FROM (to_jsonb(OLD)-'error_code'-'updated_at') THEN
  RAISE EXCEPTION 'Immutable candidate preparation' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_candidate_preparation BEFORE UPDATE OR DELETE ON workbench.candidate_preparations FOR EACH ROW EXECUTE FUNCTION workbench.check_candidate_preparation_update();
CREATE INDEX candidate_preparations_case ON workbench.candidate_preparations(review_id,created_at,id);
CREATE TRIGGER immutable_candidate_produced BEFORE UPDATE OR DELETE ON workbench.candidate_produced FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_candidate_artifact BEFORE UPDATE OR DELETE ON workbench.candidate_artifacts FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
`;
