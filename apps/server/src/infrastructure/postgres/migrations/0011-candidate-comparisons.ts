/** Comparisons are retained only with a human observation; reads never write derived snapshots. */
export const candidateComparisonMigration = `
CREATE TABLE workbench.candidate_comparisons (
 comparison_sha256 text PRIMARY KEY CHECK(comparison_sha256 ~ '^[a-f0-9]{64}$'),
 run_id uuid NOT NULL UNIQUE REFERENCES workbench.candidate_preparations(id),
 candidate_id uuid NOT NULL REFERENCES workbench.candidate_artifacts(id),
 matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 review_id uuid NOT NULL REFERENCES workbench.review_cases(id),
 proposal_version_id uuid NOT NULL REFERENCES workbench.edit_proposal_versions(id),
 final_sha256 text NOT NULL CHECK(final_sha256 ~ '^[a-f0-9]{64}$'),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(comparison_sha256,run_id,candidate_id,review_id,matter_id,firm_id),
 FOREIGN KEY(run_id,candidate_id) REFERENCES workbench.candidate_produced(run_id,candidate_id),
 FOREIGN KEY(review_id,matter_id,firm_id) REFERENCES workbench.review_cases(id,matter_id,firm_id),
 FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 CHECK(metadata->>'approval' IS NOT DISTINCT FROM 'unapproved'),
 CHECK(metadata->>'scope' IS NOT DISTINCT FROM 'normalized-text-only'),
 CHECK(metadata->'binding'->>'comparisonSha256' IS NOT DISTINCT FROM comparison_sha256),
 CHECK((metadata->'binding'->>'runId')::uuid IS NOT DISTINCT FROM run_id),
 CHECK((metadata->'binding'->>'candidateId')::uuid IS NOT DISTINCT FROM candidate_id),
 CHECK((metadata->'binding'->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((metadata->'binding'->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
 CHECK((metadata->'binding'->>'proposalVersionId')::uuid IS NOT DISTINCT FROM proposal_version_id),
 CHECK(metadata->'binding'->>'finalSha256' IS NOT DISTINCT FROM final_sha256)
);
CREATE TABLE workbench.candidate_observations (
 id uuid PRIMARY KEY, run_id uuid NOT NULL, candidate_id uuid NOT NULL,
 matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 review_id uuid NOT NULL REFERENCES workbench.review_cases(id),
 comparison_sha256 text NOT NULL, created_by uuid NOT NULL,
 created_at timestamptz NOT NULL, operation_id uuid NOT NULL,
 submission_sha256 text NOT NULL CHECK(submission_sha256 ~ '^[a-f0-9]{64}$'),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(review_id,created_by,operation_id),
 FOREIGN KEY(comparison_sha256,run_id,candidate_id,review_id,matter_id,firm_id) REFERENCES workbench.candidate_comparisons(comparison_sha256,run_id,candidate_id,review_id,matter_id,firm_id),
 FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 FOREIGN KEY(created_by,firm_id) REFERENCES workbench.principals(id,firm_id),
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK((metadata->>'operationId')::uuid IS NOT DISTINCT FROM operation_id),
 CHECK((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by),
 CHECK((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
 CHECK(metadata->>'submissionSha256' IS NOT DISTINCT FROM submission_sha256),
 CHECK(metadata->>'approval' IS NOT DISTINCT FROM 'unapproved'),
 CHECK(metadata->>'scope' IS NOT DISTINCT FROM 'normalized-text-only'),
 CHECK(metadata->'binding'->>'comparisonSha256' IS NOT DISTINCT FROM comparison_sha256),
 CHECK((metadata->'binding'->>'runId')::uuid IS NOT DISTINCT FROM run_id),
 CHECK((metadata->'binding'->>'candidateId')::uuid IS NOT DISTINCT FROM candidate_id),
 CHECK((metadata->'binding'->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((metadata->'binding'->>'reviewId')::uuid IS NOT DISTINCT FROM review_id)
);
CREATE INDEX candidate_observation_history ON workbench.candidate_observations(run_id,created_at,id);
CREATE TRIGGER immutable_candidate_comparison BEFORE UPDATE OR DELETE ON workbench.candidate_comparisons FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_candidate_observation BEFORE UPDATE OR DELETE ON workbench.candidate_observations FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
`;
