/** Explicit immutable intake identity; no HTTP admission or worker capability is enabled here. */
export const pdfIntakeProfileMigration = `
ALTER TABLE workbench.ingestion_jobs
  ADD COLUMN intake_profile text NOT NULL DEFAULT 'docx-txt-intake-v1',
  ADD COLUMN pdf_page_map_id uuid UNIQUE,
  ADD COLUMN pdf_configuration_sha256 text REFERENCES workbench.pdf_parser_configurations(sha256),
  ADD COLUMN pdf_error_code text;
ALTER TABLE workbench.ingestion_jobs DROP CONSTRAINT ingestion_jobs_media_type_check;
ALTER TABLE workbench.ingestion_jobs ADD CONSTRAINT ingestion_jobs_intake_profile_check CHECK (
  (intake_profile = 'docx-txt-intake-v1'
    AND media_type IN ('text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    AND pdf_page_map_id IS NULL AND pdf_configuration_sha256 IS NULL AND pdf_error_code IS NULL)
  OR
  (intake_profile = 'native-pdf-intake-v1' AND media_type = 'application/pdf'
    AND pdf_page_map_id IS NOT NULL AND pdf_configuration_sha256 IS NOT NULL)
);
ALTER TABLE workbench.ingestion_jobs ADD CONSTRAINT ingestion_jobs_pdf_error_code_check CHECK (
  pdf_error_code IS NULL OR pdf_error_code IN (
    'PDF_INVALID_INPUT', 'PDF_INPUT_TOO_LARGE', 'PDF_INVALID_DOCUMENT', 'PDF_PAGE_LIMIT',
    'PDF_TEXT_LIMIT', 'PDF_ENCRYPTED', 'PDF_UNSUPPORTED_FORM_OR_XFA', 'PDF_UNAPPLIED_REDACTION',
    'PDF_JAVASCRIPT_NOT_SUPPORTED', 'PDF_UNSUPPORTED_STRUCTURE', 'PDF_OPTIONAL_FEATURE_UNAVAILABLE',
    'PDF_UNSUPPORTED_UNICODE', 'PDF_UNSUPPORTED_CONTROL', 'PDF_RESOURCE_LIMIT',
    'PDF_PARSER_UNAVAILABLE', 'PDF_RUNTIME_UNAVAILABLE', 'PDF_TIMEOUT', 'PDF_OUTPUT_LIMIT',
    'PDF_CLEANUP_UNCONFIRMED', 'PDF_INVALID_RESPONSE'
  )
);
CREATE OR REPLACE FUNCTION workbench.reject_ingestion_input_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Immutable ingestion input cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF ROW(NEW.id, NEW.firm_id, NEW.matter_id, NEW.subject_id, NEW.document_version_id,
      NEW.extraction_version_id, NEW.filename, NEW.media_type, NEW.original_bytes,
      NEW.content_sha256, NEW.input_sha256, NEW.max_attempts, NEW.created_at,
      NEW.intake_profile, NEW.pdf_page_map_id, NEW.pdf_configuration_sha256)
    IS DISTINCT FROM
    ROW(OLD.id, OLD.firm_id, OLD.matter_id, OLD.subject_id, OLD.document_version_id,
      OLD.extraction_version_id, OLD.filename, OLD.media_type, OLD.original_bytes,
      OLD.content_sha256, OLD.input_sha256, OLD.max_attempts, OLD.created_at,
      OLD.intake_profile, OLD.pdf_page_map_id, OLD.pdf_configuration_sha256) THEN
    RAISE EXCEPTION 'Immutable ingestion input cannot be changed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;
`;
