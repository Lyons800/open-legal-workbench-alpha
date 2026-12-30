/** Scoped human observations are append-only and never change the retained source or extraction. */
export const extractionFidelityMigration = `
CREATE TABLE workbench.extraction_fidelity_reviews (
  id uuid PRIMARY KEY,
  matter_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  document_version_id uuid NOT NULL,
  extraction_version_id uuid NOT NULL,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL,
  request_id uuid NOT NULL,
  submission_sha256 text NOT NULL CHECK (submission_sha256 ~ '^[a-f0-9]{64}$'),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE(document_version_id,created_by,request_id),
  FOREIGN KEY(document_version_id,matter_id,firm_id) REFERENCES workbench.document_versions(id,matter_id,firm_id),
  FOREIGN KEY(extraction_version_id,document_version_id) REFERENCES workbench.extraction_versions(id,document_version_id),
  FOREIGN KEY(created_by,firm_id) REFERENCES workbench.principals(id,firm_id),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
  CHECK ((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by),
  CHECK ((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
  CHECK ((metadata->>'requestId')::uuid IS NOT DISTINCT FROM request_id),
  CHECK (metadata->>'submissionSha256' IS NOT DISTINCT FROM submission_sha256),
  CHECK ((metadata->'binding'->>'documentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
  CHECK ((metadata->'binding'->>'extractionVersionId')::uuid IS NOT DISTINCT FROM extraction_version_id)
);
CREATE INDEX extraction_fidelity_history ON workbench.extraction_fidelity_reviews(document_version_id,created_at,id);
CREATE TRIGGER immutable_extraction_fidelity_review BEFORE UPDATE OR DELETE ON workbench.extraction_fidelity_reviews
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
`;
