/** Additive PDF evidence storage; no route, parser capability or upload admission. */
export const pdfPageEvidenceMigration = `
CREATE TABLE workbench.pdf_parser_configurations (
  sha256 text PRIMARY KEY CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  canonical_bytes bytea NOT NULL CHECK (octet_length(canonical_bytes) BETWEEN 1 AND 2097152),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  CHECK (sha256 = encode(sha256(canonical_bytes), 'hex')),
  CHECK (convert_from(canonical_bytes, 'UTF8')::jsonb = metadata),
  CHECK (metadata->>'schemaVersion' IS NOT DISTINCT FROM '1'),
  CHECK (metadata->>'kind' IS NOT DISTINCT FROM 'pdf-parser-runtime-configuration'),
  CHECK (metadata->>'profileId' IS NOT DISTINCT FROM 'pypdf-6.21.4-strict-plain-structure-v2'),
  CHECK (metadata->>'extractorId' IS NOT DISTINCT FROM 'open-legal-workbench-pypdf-native-text'),
  CHECK (metadata->>'extractorVersion' IS NOT DISTINCT FROM '6.21.4'),
  CHECK (metadata->>'representationProfile' IS NOT DISTINCT FROM 'pdf-exact-page-text-lf-v1')
);
CREATE TRIGGER immutable_pdf_parser_configuration BEFORE UPDATE OR DELETE ON workbench.pdf_parser_configurations
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();

CREATE TABLE workbench.pdf_page_maps (
  id uuid PRIMARY KEY,
  document_version_id uuid NOT NULL,
  extraction_version_id uuid NOT NULL UNIQUE,
  matter_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  configuration_sha256 text NOT NULL REFERENCES workbench.pdf_parser_configurations(sha256),
  map_sha256 text NOT NULL CHECK (map_sha256 ~ '^[a-f0-9]{64}$'),
  canonical_bytes bytea NOT NULL CHECK (octet_length(canonical_bytes) BETWEEN 1 AND 1048576),
  metadata jsonb NOT NULL CHECK (jsonb_typeof(metadata) = 'object'),
  FOREIGN KEY (document_version_id, matter_id, firm_id)
    REFERENCES workbench.document_versions(id, matter_id, firm_id),
  FOREIGN KEY (extraction_version_id, document_version_id)
    REFERENCES workbench.extraction_versions(id, document_version_id),
  CHECK (map_sha256 = encode(sha256(canonical_bytes), 'hex')),
  CHECK ((convert_from(canonical_bytes, 'UTF8')::jsonb || jsonb_build_object('sha256', map_sha256)) = metadata),
  CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
  CHECK ((metadata->>'documentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
  CHECK ((metadata->>'extractionVersionId')::uuid IS NOT DISTINCT FROM extraction_version_id),
  CHECK (metadata->>'configurationSha256' IS NOT DISTINCT FROM configuration_sha256),
  CHECK (metadata->>'sha256' IS NOT DISTINCT FROM map_sha256),
  CHECK (metadata->>'representationProfile' IS NOT DISTINCT FROM 'pdf-exact-page-text-lf-v1'),
  CHECK (metadata->>'offsetUnit' IS NOT DISTINCT FROM 'utf8-byte'),
  CHECK (metadata->>'schemaVersion' IS NOT DISTINCT FROM '1'),
  CHECK (jsonb_typeof(metadata->'pages') IS NOT DISTINCT FROM 'array'),
  CHECK (jsonb_array_length(metadata->'pages') BETWEEN 1 AND 128),
  CHECK ((metadata->>'pageCount')::integer IS NOT DISTINCT FROM jsonb_array_length(metadata->'pages'))
);
CREATE TRIGGER immutable_pdf_page_map BEFORE UPDATE OR DELETE ON workbench.pdf_page_maps
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();

CREATE FUNCTION workbench.validate_pdf_page_map_binding() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  d jsonb;
  e jsonb;
  c jsonb;
  bytes bytea;
  p jsonb;
  ordinal integer := 0;
  expected_start integer := 0;
  page_start integer;
  page_end integer;
  page_bytes bytea;
BEGIN
  SELECT metadata INTO STRICT d FROM workbench.document_versions WHERE id = NEW.document_version_id;
  SELECT metadata INTO STRICT e FROM workbench.extraction_versions WHERE id = NEW.extraction_version_id;
  SELECT metadata INTO STRICT c FROM workbench.pdf_parser_configurations WHERE sha256 = NEW.configuration_sha256;
  IF d->>'mediaType' IS DISTINCT FROM 'application/pdf'
    OR NEW.metadata->>'documentContentSha256' IS DISTINCT FROM d->>'contentSha256'
    OR NEW.metadata->>'extractionTextSha256' IS DISTINCT FROM e->>'textSha256'
    OR NEW.metadata->>'extractorId' IS DISTINCT FROM e->>'extractorId'
    OR NEW.metadata->>'extractorVersion' IS DISTINCT FROM e->>'extractorVersion'
    OR NEW.configuration_sha256 IS DISTINCT FROM e->>'configurationSha256'
    OR NEW.metadata->>'extractorId' IS DISTINCT FROM c->>'extractorId'
    OR NEW.metadata->>'extractorVersion' IS DISTINCT FROM c->>'extractorVersion'
    OR NEW.metadata->>'representationProfile' IS DISTINCT FROM c->>'representationProfile'
    OR e->>'documentContentSha256' IS DISTINCT FROM d->>'contentSha256'
  THEN
    RAISE EXCEPTION 'PDF evidence identity mismatch' USING ERRCODE = '23514';
  END IF;
  bytes := convert_to(e->>'normalizedText', 'UTF8');
  IF bytes IS NULL OR octet_length(bytes) > 2097152 THEN
    RAISE EXCEPTION 'PDF canonical text exceeds profile' USING ERRCODE = '23514';
  END IF;
  FOR p IN SELECT value FROM jsonb_array_elements(NEW.metadata->'pages') LOOP
    ordinal := ordinal + 1;
    page_start := (p->>'startByte')::integer;
    page_end := (p->>'endByte')::integer;
    IF (p->>'page')::integer IS DISTINCT FROM ordinal
      OR page_start IS DISTINCT FROM expected_start
      OR page_end IS NULL OR page_end < page_start OR page_end > octet_length(bytes)
      OR p->>'state' IS NULL OR p->>'state' NOT IN ('text-present', 'no-extractable-text')
    THEN
      RAISE EXCEPTION 'PDF page range mismatch' USING ERRCODE = '23514';
    END IF;
    page_bytes := substring(bytes FROM page_start + 1 FOR page_end - page_start);
    -- Reject split multibyte code points independently of the application validator.
    PERFORM convert_from(page_bytes, 'UTF8');
    IF p->>'textSha256' IS DISTINCT FROM encode(sha256(page_bytes), 'hex') THEN
      RAISE EXCEPTION 'PDF page text hash mismatch' USING ERRCODE = '23514';
    END IF;
    IF ordinal < jsonb_array_length(NEW.metadata->'pages') THEN
      IF substring(bytes FROM page_end + 1 FOR 1) IS DISTINCT FROM decode('0a', 'hex') THEN
        RAISE EXCEPTION 'PDF page separator mismatch' USING ERRCODE = '23514';
      END IF;
      expected_start := page_end + 1;
    ELSIF page_end IS DISTINCT FROM octet_length(bytes) THEN
      RAISE EXCEPTION 'PDF page final boundary mismatch' USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION workbench.validate_pdf_page_map_binding() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER valid_pdf_page_map AFTER INSERT ON workbench.pdf_page_maps
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_pdf_page_map_binding();

-- Only new extraction inserts enroll. Existing arbitrary historical PDF rows are preserved unmapped.
CREATE FUNCTION workbench.require_pdf_extraction_page_map() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM workbench.document_versions d
    WHERE d.id = NEW.document_version_id AND d.metadata->>'mediaType' = 'application/pdf'
  ) AND NOT EXISTS (
    SELECT 1 FROM workbench.pdf_page_maps m
    WHERE m.extraction_version_id = NEW.id AND m.document_version_id = NEW.document_version_id
  ) THEN
    RAISE EXCEPTION 'New PDF extraction requires an immutable page map' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION workbench.require_pdf_extraction_page_map() FROM PUBLIC;
CREATE CONSTRAINT TRIGGER required_pdf_page_map AFTER INSERT ON workbench.extraction_versions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.require_pdf_extraction_page_map();
`;
