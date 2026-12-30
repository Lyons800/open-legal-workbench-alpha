/** Version-bound human review records; input, finding and decision content is immutable. */
export const reviewMigration = `
CREATE TABLE workbench.review_cases (
  id uuid PRIMARY KEY,
  matter_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  created_by uuid NOT NULL,
  input_set_sha256 text NOT NULL CHECK (input_set_sha256 ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL,
  revision bigint NOT NULL CHECK (revision BETWEEN 0 AND 9007199254740991),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE(id, matter_id, firm_id),
  UNIQUE(id, input_set_sha256),
  FOREIGN KEY(matter_id, firm_id) REFERENCES workbench.matters(id, firm_id),
  FOREIGN KEY(created_by, firm_id) REFERENCES workbench.principals(id, firm_id),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
  CHECK ((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by),
  CHECK ((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
  CHECK ((metadata->>'revision')::bigint IS NOT DISTINCT FROM revision),
  CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM input_set_sha256)
);
CREATE TABLE workbench.review_inputs (
  review_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  document_version_id uuid NOT NULL,
  extraction_version_id uuid NOT NULL,
  document_content_sha256 text NOT NULL CHECK (document_content_sha256 ~ '^[a-f0-9]{64}$'),
  extraction_text_sha256 text NOT NULL CHECK (extraction_text_sha256 ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY(review_id, document_version_id),
  UNIQUE(review_id, extraction_version_id),
  FOREIGN KEY(review_id, matter_id, firm_id) REFERENCES workbench.review_cases(id, matter_id, firm_id),
  FOREIGN KEY(document_version_id, matter_id, firm_id) REFERENCES workbench.document_versions(id, matter_id, firm_id),
  FOREIGN KEY(extraction_version_id, document_version_id) REFERENCES workbench.extraction_versions(id, document_version_id)
);
CREATE TABLE workbench.review_findings (
  id uuid PRIMARY KEY,
  review_id uuid NOT NULL,
  input_set_sha256 text NOT NULL,
  review_revision bigint NOT NULL CHECK (review_revision BETWEEN 1 AND 9007199254740991),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE(id, review_id),
  UNIQUE(review_id, review_revision),
  FOREIGN KEY(review_id, input_set_sha256) REFERENCES workbench.review_cases(id, input_set_sha256),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM input_set_sha256)
);
CREATE TABLE workbench.review_decisions (
  id uuid PRIMARY KEY,
  review_id uuid NOT NULL,
  finding_id uuid NOT NULL,
  input_set_sha256 text NOT NULL,
  review_revision bigint NOT NULL CHECK (review_revision BETWEEN 1 AND 9007199254740991),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  UNIQUE(review_id, review_revision),
  FOREIGN KEY(review_id, input_set_sha256) REFERENCES workbench.review_cases(id, input_set_sha256),
  FOREIGN KEY(finding_id, review_id) REFERENCES workbench.review_findings(id, review_id),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'reviewId')::uuid IS NOT DISTINCT FROM review_id),
  CHECK ((metadata->>'findingId')::uuid IS NOT DISTINCT FROM finding_id),
  CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM input_set_sha256),
  CHECK ((metadata->>'reviewRevision')::bigint IS NOT DISTINCT FROM review_revision)
);
CREATE INDEX review_cases_matter ON workbench.review_cases(matter_id, created_at, id);
CREATE INDEX review_findings_order ON workbench.review_findings(review_id, review_revision);
CREATE INDEX review_decisions_order ON workbench.review_decisions(review_id, review_revision);
CREATE FUNCTION workbench.reject_review_case_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Immutable review case cannot be deleted' USING ERRCODE='55000';
  END IF;
  IF ROW(NEW.id,NEW.matter_id,NEW.firm_id,NEW.created_by,NEW.input_set_sha256,NEW.created_at)
      IS DISTINCT FROM ROW(OLD.id,OLD.matter_id,OLD.firm_id,OLD.created_by,OLD.input_set_sha256,OLD.created_at)
    OR (NEW.metadata - 'revision') IS DISTINCT FROM (OLD.metadata - 'revision')
    OR NEW.revision <> OLD.revision + 1 THEN
    RAISE EXCEPTION 'Immutable review inputs or invalid review revision' USING ERRCODE='55000';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER protected_review_case BEFORE UPDATE OR DELETE ON workbench.review_cases
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_review_case_change();
CREATE TRIGGER immutable_review_input BEFORE UPDATE OR DELETE ON workbench.review_inputs
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_review_finding BEFORE UPDATE OR DELETE ON workbench.review_findings
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_review_decision BEFORE UPDATE OR DELETE ON workbench.review_decisions
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();

-- A committed case must have a complete, nonempty immutable lineage. Later input INSERTs cannot widen it.
CREATE FUNCTION workbench.check_review_input_set() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; snapshot jsonb; input_count integer;
BEGIN
  IF TG_TABLE_NAME='review_cases' THEN target := NEW.id; ELSE target := NEW.review_id; END IF;
  SELECT metadata INTO snapshot FROM workbench.review_cases WHERE id=target;
  SELECT count(*) INTO input_count FROM workbench.review_inputs WHERE review_id=target;
  IF input_count NOT BETWEEN 1 AND 8 OR jsonb_typeof(snapshot->'inputDocuments') IS DISTINCT FROM 'array'
    OR jsonb_array_length(snapshot->'inputDocuments') <> input_count THEN
    RAISE EXCEPTION 'Incomplete review input set' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT 1 FROM workbench.review_inputs i WHERE i.review_id=target AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(snapshot->'inputDocuments') b
      WHERE (b->>'documentVersionId')::uuid=i.document_version_id
        AND (b->>'extractionVersionId')::uuid=i.extraction_version_id
        AND b->>'documentContentSha256'=i.document_content_sha256
        AND b->>'extractionTextSha256'=i.extraction_text_sha256)) THEN
    RAISE EXCEPTION 'Review input binding mismatch' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE CONSTRAINT TRIGGER complete_review_case AFTER INSERT OR UPDATE ON workbench.review_cases
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_review_input_set();
CREATE CONSTRAINT TRIGGER complete_review_inputs AFTER INSERT ON workbench.review_inputs
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.check_review_input_set();
`;
