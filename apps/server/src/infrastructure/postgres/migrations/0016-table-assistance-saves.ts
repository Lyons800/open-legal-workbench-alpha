/** Explicit human answers retain exact machine-result and complete table restriction lineage. */
export const tableAssistanceSaveMigration = `
CREATE TABLE workbench.table_assistance_saves (
 id uuid PRIMARY KEY, result_id uuid NOT NULL UNIQUE REFERENCES workbench.table_assistance_results(id),
 run_id uuid NOT NULL UNIQUE REFERENCES workbench.table_assistance_runs(id),
 table_id uuid NOT NULL, matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 document_version_id uuid NOT NULL, criterion_id uuid NOT NULL,
 source_cell_revision integer NOT NULL CHECK(source_cell_revision BETWEEN 0 AND 99),
 applied_cell_revision integer NOT NULL CHECK(applied_cell_revision=source_cell_revision+1),
 answer_version integer NOT NULL CHECK(answer_version BETWEEN 1 AND 100),
 actor_id uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL,
 result_sha256 text NOT NULL CHECK(result_sha256 ~ '^[a-f0-9]{64}$'),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(actor_id,operation_id),
 FOREIGN KEY(table_id,matter_id,firm_id) REFERENCES workbench.review_tables(id,matter_id,firm_id),
 FOREIGN KEY(actor_id,firm_id) REFERENCES workbench.principals(id,firm_id),
 FOREIGN KEY(table_id,document_version_id,criterion_id,applied_cell_revision,actor_id,operation_id)
   REFERENCES workbench.review_table_cell_events(table_id,document_version_id,criterion_id,revision,actor_id,operation_id) DEFERRABLE INITIALLY DEFERRED,
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK((metadata->>'resultId')::uuid IS NOT DISTINCT FROM result_id),
 CHECK((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id),
 CHECK((metadata->>'tableId')::uuid IS NOT DISTINCT FROM table_id),
 CHECK((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((metadata->>'rowDocumentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
 CHECK((metadata->>'criterionId')::uuid IS NOT DISTINCT FROM criterion_id),
 CHECK((metadata->>'sourceCellRevision')::integer IS NOT DISTINCT FROM source_cell_revision),
 CHECK((metadata->>'appliedCellRevision')::integer IS NOT DISTINCT FROM applied_cell_revision),
 CHECK((metadata->>'answerVersion')::integer IS NOT DISTINCT FROM answer_version),
 CHECK((metadata->>'savedBy')::uuid IS NOT DISTINCT FROM actor_id),
 CHECK((metadata->>'operationId')::uuid IS NOT DISTINCT FROM operation_id),
 CHECK((metadata->>'savedAt')::timestamptz IS NOT DISTINCT FROM created_at),
 CHECK(metadata->>'resultContentSha256' IS NOT DISTINCT FROM result_sha256)
);
CREATE TABLE workbench.table_assistance_saved_spans (
 span_id uuid PRIMARY KEY REFERENCES workbench.evidence_spans(id),
 save_id uuid NOT NULL REFERENCES workbench.table_assistance_saves(id)
);
CREATE INDEX table_assistance_saves_cell ON workbench.table_assistance_saves(table_id,document_version_id,criterion_id,applied_cell_revision);
CREATE FUNCTION workbench.validate_table_assistance_save() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; saved workbench.table_assistance_saves%ROWTYPE; result jsonb; cell jsonb; span_ids jsonb;
BEGIN
 IF TG_TABLE_NAME='table_assistance_saves' THEN target=NEW.id; ELSE target=NEW.save_id; END IF;
 SELECT * INTO saved FROM workbench.table_assistance_saves WHERE id=target;
 SELECT r.metadata INTO result FROM workbench.table_assistance_results r
  JOIN workbench.table_assistance_runs j ON j.id=r.run_id
  WHERE r.id=saved.result_id AND r.run_id=saved.run_id AND j.table_id=saved.table_id
   AND j.document_version_id=saved.document_version_id AND j.criterion_id=saved.criterion_id
   AND j.matter_id=saved.matter_id AND j.firm_id=saved.firm_id;
 SELECT e.metadata->'cell' INTO cell FROM workbench.review_table_cell_events e
  WHERE e.table_id=saved.table_id AND e.document_version_id=saved.document_version_id AND e.criterion_id=saved.criterion_id
   AND e.revision=saved.applied_cell_revision AND e.actor_id=saved.actor_id AND e.operation_id=saved.operation_id AND e.kind='answer';
 SELECT jsonb_agg(q->>'id' ORDER BY ordinal) INTO span_ids FROM jsonb_array_elements(result->'spans') WITH ORDINALITY s(q,ordinal);
 IF result IS NULL OR cell IS NULL OR result->>'outcome' IS DISTINCT FROM 'suggested'
  OR result->>'contentSha256' IS DISTINCT FROM saved.result_sha256
  OR (result->>'expectedCellRevision')::integer IS DISTINCT FROM saved.source_cell_revision
  OR saved.metadata->'spans' IS DISTINCT FROM result->'spans'
  OR (cell->>'answerVersion')::integer IS DISTINCT FROM saved.answer_version
  OR cell->'decision' IS DISTINCT FROM 'null'::jsonb OR cell->'locked' IS DISTINCT FROM 'false'::jsonb
  OR cell->'answer'->>'state' IS DISTINCT FROM 'answered'
  OR cell->'answer'->'value' IS DISTINCT FROM saved.metadata->'value'
  OR cell->'answer'->>'rationale' IS DISTINCT FROM saved.metadata->>'rationale'
  OR cell->'answer'->'spanIds' IS DISTINCT FROM span_ids
  OR (cell->>'updatedAt')::timestamptz IS DISTINCT FROM saved.created_at
  OR (SELECT count(*) FROM workbench.table_assistance_saved_spans WHERE save_id=target) IS DISTINCT FROM jsonb_array_length(result->'spans')::bigint
  OR EXISTS(SELECT 1 FROM workbench.table_assistance_saved_spans linked
    JOIN workbench.evidence_spans evidence ON evidence.id=linked.span_id
    WHERE linked.save_id=target AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(result->'spans') q
      WHERE (q->>'id')::uuid=evidence.id AND evidence.metadata IS NOT DISTINCT FROM q
       AND evidence.document_version_id=saved.document_version_id
       AND evidence.extraction_version_id=(q->>'extractionVersionId')::uuid))
 THEN RAISE EXCEPTION 'Human assistance save requires exact result, answer and evidence lineage' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER exact_table_assistance_save AFTER INSERT ON workbench.table_assistance_saves DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_table_assistance_save();
CREATE CONSTRAINT TRIGGER exact_table_assistance_saved_span AFTER INSERT ON workbench.table_assistance_saved_spans DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_table_assistance_save();
CREATE TRIGGER immutable_table_assistance_saves BEFORE UPDATE OR DELETE ON workbench.table_assistance_saves FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE TRIGGER immutable_table_assistance_saved_spans BEFORE UPDATE OR DELETE ON workbench.table_assistance_saved_spans FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
`;
