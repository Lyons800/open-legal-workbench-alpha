/** Immutable staged inputs and mutable scheduling metadata. Run state lives in execution_runs. */
export const ingestionMigration = `
ALTER TABLE workbench.execution_runs ADD CONSTRAINT execution_run_identity
  UNIQUE (id, firm_id, matter_id, subject_id);
CREATE TABLE workbench.ingestion_jobs (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  document_version_id uuid NOT NULL UNIQUE,
  extraction_version_id uuid NOT NULL UNIQUE,
  filename text NOT NULL CHECK (length(btrim(filename)) BETWEEN 1 AND 255),
  media_type text NOT NULL CHECK (media_type IN ('text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
  original_bytes bytea NOT NULL CHECK (octet_length(original_bytes) BETWEEN 1 AND 5242880),
  content_sha256 text NOT NULL CHECK (content_sha256 = encode(sha256(original_bytes), 'hex')),
  input_sha256 text NOT NULL CHECK (input_sha256 ~ '^[a-f0-9]{64}$'),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts = 3),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  error_code text CHECK (error_code IN ('INVALID_DOCUMENT', 'EXTRACTION_UNAVAILABLE', 'EXTRACTION_TIMEOUT', 'ATTEMPTS_EXHAUSTED', 'ACCESS_REVOKED', 'INTERNAL_ERROR')),
  FOREIGN KEY (id, firm_id, matter_id, subject_id)
    REFERENCES workbench.execution_runs(id, firm_id, matter_id, subject_id),
  FOREIGN KEY (matter_id, firm_id) REFERENCES workbench.matters(id, firm_id),
  FOREIGN KEY (subject_id, firm_id) REFERENCES workbench.principals(id, firm_id)
);
CREATE INDEX ingestion_available ON workbench.ingestion_jobs(available_at, created_at, id);
CREATE FUNCTION workbench.reject_ingestion_input_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Immutable ingestion input cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF ROW(NEW.id, NEW.firm_id, NEW.matter_id, NEW.subject_id, NEW.document_version_id,
      NEW.extraction_version_id, NEW.filename, NEW.media_type, NEW.original_bytes,
      NEW.content_sha256, NEW.input_sha256, NEW.max_attempts, NEW.created_at)
    IS DISTINCT FROM
    ROW(OLD.id, OLD.firm_id, OLD.matter_id, OLD.subject_id, OLD.document_version_id,
      OLD.extraction_version_id, OLD.filename, OLD.media_type, OLD.original_bytes,
      OLD.content_sha256, OLD.input_sha256, OLD.max_attempts, OLD.created_at) THEN
    RAISE EXCEPTION 'Immutable ingestion input cannot be changed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER immutable_ingestion_input BEFORE UPDATE OR DELETE ON workbench.ingestion_jobs
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_ingestion_input_change();
`;
