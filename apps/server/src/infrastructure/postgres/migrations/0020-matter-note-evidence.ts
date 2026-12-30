/** Add human-selected immutable citations without changing any historical note/version metadata. */
export const matterNoteEvidenceMigration = `
CREATE TABLE workbench.matter_note_evidence (
 note_id uuid NOT NULL REFERENCES workbench.matter_notes(id),
 span_id uuid NOT NULL REFERENCES workbench.evidence_spans(id),
 PRIMARY KEY(note_id,span_id)
);
CREATE INDEX matter_note_evidence_span ON workbench.matter_note_evidence(span_id);
CREATE TRIGGER immutable_matter_note_evidence BEFORE UPDATE OR DELETE ON workbench.matter_note_evidence FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE FUNCTION workbench.validate_matter_note_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; first_version jsonb; selected jsonb; amount bigint;
BEGIN
 IF TG_TABLE_NAME='matter_notes' THEN target=NEW.id; ELSE target=NEW.note_id; END IF;
 SELECT metadata INTO first_version FROM workbench.matter_note_versions WHERE note_id=target AND version=1;
 SELECT count(*),jsonb_agg(s.metadata ORDER BY s.id) INTO amount,selected FROM workbench.matter_note_evidence linked JOIN workbench.evidence_spans s ON s.id=linked.span_id WHERE linked.note_id=target;
 IF first_version IS NULL OR ((first_version->'schemaVersion' IN ('1'::jsonb,'2'::jsonb)) IS NOT TRUE)
 OR ((first_version->>'schemaVersion')::integer=1 AND (amount<>0 OR first_version ? 'evidence'))
 OR ((first_version->>'schemaVersion')::integer=2 AND (
 amount NOT BETWEEN 1 AND 16
 OR (SELECT COALESCE(sum(octet_length(convert_to(s.metadata->>'quote','UTF8'))),0) FROM workbench.matter_note_evidence linked JOIN workbench.evidence_spans s ON s.id=linked.span_id WHERE linked.note_id=target)>65536 OR first_version->'origin' IS DISTINCT FROM 'null'::jsonb
 OR (jsonb_typeof(first_version->'sources')='array' AND jsonb_array_length(first_version->'sources') BETWEEN 1 AND 4) IS NOT TRUE
 OR first_version->'evidence' IS DISTINCT FROM selected
 OR EXISTS(SELECT 1 FROM workbench.matter_note_evidence linked JOIN workbench.evidence_spans s ON s.id=linked.span_id WHERE linked.note_id=target AND NOT EXISTS(
  SELECT 1 FROM workbench.matter_note_sources source WHERE source.note_id=target AND source.document_version_id=s.document_version_id AND source.extraction_version_id=s.extraction_version_id
   AND source.metadata->>'documentContentSha256'=s.metadata->>'documentContentSha256' AND source.metadata->>'extractionTextSha256'=s.metadata->>'extractionTextSha256'))))
 OR EXISTS(SELECT 1 FROM workbench.matter_note_versions v WHERE v.note_id=target AND (
  v.metadata->'schemaVersion' IS DISTINCT FROM first_version->'schemaVersion'
  OR v.metadata->'evidence' IS DISTINCT FROM first_version->'evidence'))
 THEN RAISE EXCEPTION 'Incomplete immutable human note evidence' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
${['matter_notes', 'matter_note_versions', 'matter_note_evidence'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_evidence AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_matter_note_evidence();`).join('\n')}
`;
