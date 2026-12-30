/** SQL is compiled with the adapter, so a built server needs no source-tree file lookup. */
export const workspaceMigration = `
CREATE TABLE workbench.firms (
  id uuid PRIMARY KEY,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE workbench.principals (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES workbench.firms(id),
  display_name text NOT NULL CHECK (length(btrim(display_name)) > 0),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (id, firm_id)
);
CREATE TABLE workbench.matters (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES workbench.firms(id),
  reference text NOT NULL CHECK (length(btrim(reference)) > 0),
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  jurisdiction text NOT NULL CHECK (jurisdiction IN ('england-wales', 'scotland', 'northern-ireland', 'ireland')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, firm_id),
  UNIQUE (firm_id, reference)
);
CREATE TABLE workbench.matter_memberships (
  matter_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (matter_id, principal_id),
  FOREIGN KEY (matter_id, firm_id) REFERENCES workbench.matters(id, firm_id),
  FOREIGN KEY (principal_id, firm_id) REFERENCES workbench.principals(id, firm_id)
);
CREATE TABLE workbench.document_versions (
  id uuid PRIMARY KEY,
  matter_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  created_by uuid NOT NULL,
  initial_extraction_version_id uuid NOT NULL,
  filename text NOT NULL CHECK (length(btrim(filename)) > 0),
  metadata jsonb NOT NULL,
  warnings jsonb NOT NULL CHECK (jsonb_typeof(warnings) = 'array'),
  original_bytes bytea NOT NULL CHECK (octet_length(original_bytes) <= 5242880),
  stored_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (id, matter_id, firm_id),
  FOREIGN KEY (matter_id, firm_id) REFERENCES workbench.matters(id, firm_id),
  FOREIGN KEY (created_by, firm_id) REFERENCES workbench.principals(id, firm_id),
  CHECK ((metadata->>'id')::uuid = id),
  CHECK ((metadata->>'matterId')::uuid = matter_id),
  CHECK ((metadata->>'byteLength')::bigint = octet_length(original_bytes)),
  CHECK (metadata->>'contentSha256' = encode(sha256(original_bytes), 'hex'))
);
CREATE TABLE workbench.extraction_versions (
  id uuid PRIMARY KEY,
  document_version_id uuid NOT NULL REFERENCES workbench.document_versions(id),
  metadata jsonb NOT NULL,
  UNIQUE (id, document_version_id),
  CHECK ((metadata->>'id')::uuid = id),
  CHECK ((metadata->>'documentVersionId')::uuid = document_version_id),
  CHECK (metadata->>'textSha256' = encode(sha256(convert_to(metadata->>'normalizedText', 'UTF8')), 'hex'))
);
ALTER TABLE workbench.document_versions ADD CONSTRAINT initial_extraction_binding
  FOREIGN KEY (initial_extraction_version_id, id)
  REFERENCES workbench.extraction_versions(id, document_version_id)
  DEFERRABLE INITIALLY DEFERRED;
CREATE TABLE workbench.document_access (
  document_version_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (document_version_id, principal_id),
  FOREIGN KEY (document_version_id, matter_id, firm_id)
    REFERENCES workbench.document_versions(id, matter_id, firm_id),
  FOREIGN KEY (principal_id, firm_id) REFERENCES workbench.principals(id, firm_id),
  FOREIGN KEY (matter_id, principal_id)
    REFERENCES workbench.matter_memberships(matter_id, principal_id)
);
CREATE TABLE workbench.evidence_spans (
  id uuid PRIMARY KEY,
  document_version_id uuid NOT NULL REFERENCES workbench.document_versions(id),
  extraction_version_id uuid NOT NULL REFERENCES workbench.extraction_versions(id),
  metadata jsonb NOT NULL,
  CHECK ((metadata->>'id')::uuid = id),
  CHECK ((metadata->>'documentVersionId')::uuid = document_version_id),
  CHECK ((metadata->>'extractionVersionId')::uuid = extraction_version_id),
  FOREIGN KEY (extraction_version_id, document_version_id)
    REFERENCES workbench.extraction_versions(id, document_version_id)
);
CREATE TABLE workbench.execution_runs (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  subject_id uuid NOT NULL,
  revision bigint NOT NULL CHECK (revision >= 0 AND revision <= 9007199254740991),
  snapshot jsonb NOT NULL,
  FOREIGN KEY (matter_id, firm_id) REFERENCES workbench.matters(id, firm_id),
  FOREIGN KEY (subject_id, firm_id) REFERENCES workbench.principals(id, firm_id),
  CHECK ((snapshot->>'id')::uuid = id),
  CHECK ((snapshot->>'firmId')::uuid = firm_id),
  CHECK ((snapshot->>'matterId')::uuid = matter_id),
  CHECK ((snapshot->>'subjectId')::uuid = subject_id),
  CHECK ((snapshot->>'revision')::bigint = revision)
);
CREATE TABLE workbench.outbox (
  id uuid PRIMARY KEY,
  event_type text NOT NULL CHECK (length(event_type) > 0),
  aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX matter_memberships_principal ON workbench.matter_memberships(principal_id, matter_id) WHERE active;
CREATE INDEX document_access_principal ON workbench.document_access(principal_id, document_version_id) WHERE active;
CREATE INDEX document_versions_matter ON workbench.document_versions(matter_id, stored_at, id);

-- Row locking requires UPDATE privileges in PostgreSQL. These helpers permit only the
-- lock operation; the application role need not receive authority to mutate ACLs.
CREATE FUNCTION workbench.lock_active_principal(actor uuid) RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.firm_id FROM workbench.principals p
  JOIN workbench.firms f ON f.id = p.firm_id AND f.active
  WHERE p.id = actor AND p.active FOR SHARE OF p, f
$$;
CREATE FUNCTION workbench.lock_authorized_matter(actor uuid, target uuid) RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT m.firm_id FROM workbench.matters m
  JOIN workbench.firms f ON f.id = m.firm_id AND f.active
  JOIN workbench.principals p ON p.firm_id = f.id AND p.id = actor AND p.active
  JOIN workbench.matter_memberships mm ON mm.matter_id = m.id
    AND mm.principal_id = p.id AND mm.firm_id = f.id AND mm.active
  WHERE m.id = target FOR SHARE OF m, f, p, mm
$$;
CREATE FUNCTION workbench.lock_authorized_document(actor uuid, target_matter uuid, target_document uuid) RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT d.firm_id FROM workbench.document_versions d
  JOIN workbench.matters m ON m.id = d.matter_id AND m.firm_id = d.firm_id
  JOIN workbench.firms f ON f.id = m.firm_id AND f.active
  JOIN workbench.principals p ON p.firm_id = f.id AND p.id = actor AND p.active
  JOIN workbench.matter_memberships mm ON mm.matter_id = m.id
    AND mm.principal_id = p.id AND mm.firm_id = f.id AND mm.active
  JOIN workbench.document_access da ON da.document_version_id = d.id
    AND da.matter_id = m.id AND da.principal_id = p.id AND da.firm_id = f.id AND da.active
  WHERE m.id = target_matter AND d.id = target_document FOR SHARE OF m, f, p, mm, da
$$;
REVOKE ALL ON FUNCTION workbench.lock_active_principal(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION workbench.lock_authorized_matter(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION workbench.lock_authorized_document(uuid, uuid, uuid) FROM PUBLIC;

CREATE FUNCTION workbench.reject_immutable_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable version cannot be updated or deleted' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER immutable_document BEFORE UPDATE OR DELETE ON workbench.document_versions
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_extraction BEFORE UPDATE OR DELETE ON workbench.extraction_versions
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_evidence BEFORE UPDATE OR DELETE ON workbench.evidence_spans
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
`;
