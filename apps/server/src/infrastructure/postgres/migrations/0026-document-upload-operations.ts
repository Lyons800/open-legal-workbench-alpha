/** Exact actor/matter-scoped upload retry identity. No public route or PDF admission follows. */
export const documentUploadOperationMigration = `
ALTER TABLE workbench.ingestion_jobs ADD CONSTRAINT ingestion_job_operation_scope
  UNIQUE (id, firm_id, matter_id, subject_id);
CREATE TABLE workbench.document_upload_operations (
  firm_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  ingestion_job_id uuid NOT NULL UNIQUE,
  profile text NOT NULL CHECK (profile = 'mixed-document-upload-v2'),
  arguments_sha256 text NOT NULL CHECK (arguments_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (firm_id, subject_id, matter_id, operation_id),
  FOREIGN KEY (ingestion_job_id, firm_id, matter_id, subject_id)
    REFERENCES workbench.ingestion_jobs(id, firm_id, matter_id, subject_id)
);
CREATE FUNCTION workbench.reject_document_upload_operation_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable document upload operation cannot be changed' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER immutable_document_upload_operation
  BEFORE UPDATE OR DELETE ON workbench.document_upload_operations
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_document_upload_operation_change();
`;
