/** Manual, source-bound criteria and review tables. No execution or document approval state. */
export const reviewTableMigration = `
CREATE TABLE workbench.review_criteria_sets (
 id uuid PRIMARY KEY, matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 created_by uuid NOT NULL, created_at timestamptz NOT NULL, metadata jsonb NOT NULL,
 UNIQUE(id,matter_id,firm_id),
 FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 FOREIGN KEY(created_by,firm_id) REFERENCES workbench.principals(id,firm_id),
 CHECK (jsonb_typeof(metadata)='object'),
 CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK ((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK ((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by),
 CHECK ((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
 CHECK ((metadata->>'latestVersion')::integer IS NOT DISTINCT FROM 1)
);
CREATE TABLE workbench.review_criteria_sources (
 criteria_set_id uuid NOT NULL, matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 document_version_id uuid NOT NULL, extraction_version_id uuid NOT NULL,
 document_content_sha256 text NOT NULL CHECK(document_content_sha256 ~ '^[a-f0-9]{64}$'),
 extraction_text_sha256 text NOT NULL CHECK(extraction_text_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(criteria_set_id,document_version_id),
 FOREIGN KEY(criteria_set_id,matter_id,firm_id) REFERENCES workbench.review_criteria_sets(id,matter_id,firm_id),
 FOREIGN KEY(document_version_id,matter_id,firm_id) REFERENCES workbench.document_versions(id,matter_id,firm_id),
 FOREIGN KEY(extraction_version_id,document_version_id) REFERENCES workbench.extraction_versions(id,document_version_id)
);
CREATE TABLE workbench.review_criteria_versions (
 criteria_set_id uuid NOT NULL REFERENCES workbench.review_criteria_sets(id),
 version integer NOT NULL CHECK(version BETWEEN 1 AND 30),
 created_by uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'), metadata jsonb NOT NULL,
 PRIMARY KEY(criteria_set_id,version), UNIQUE(criteria_set_id,version,digest),
 UNIQUE(criteria_set_id,version,created_by,operation_id),
 CHECK(jsonb_typeof(metadata)='object'),
 CHECK((metadata->>'setId')::uuid IS NOT DISTINCT FROM criteria_set_id),
 CHECK((metadata->>'version')::integer IS NOT DISTINCT FROM version),
 CHECK(metadata->>'sha256' IS NOT DISTINCT FROM digest),
 CHECK((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by)
);
CREATE TABLE workbench.review_tables (
 id uuid PRIMARY KEY, matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 criteria_set_id uuid NOT NULL, criteria_version integer NOT NULL,
 criteria_digest text NOT NULL, context_sha256 text NOT NULL CHECK(context_sha256 ~ '^[a-f0-9]{64}$'),
 revision bigint NOT NULL CHECK(revision BETWEEN 0 AND 8000),
 created_by uuid NOT NULL, operation_id uuid NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(id,matter_id,firm_id),
 FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
 FOREIGN KEY(created_by,firm_id) REFERENCES workbench.principals(id,firm_id),
 FOREIGN KEY(criteria_set_id,matter_id,firm_id) REFERENCES workbench.review_criteria_sets(id,matter_id,firm_id),
 FOREIGN KEY(criteria_set_id,criteria_version,criteria_digest) REFERENCES workbench.review_criteria_versions(criteria_set_id,version,digest),
 UNIQUE(id,created_by,operation_id),
 CHECK ((metadata->>'criteriaSetId')::uuid IS NOT DISTINCT FROM criteria_set_id),
 CHECK ((metadata->>'criteriaVersion')::integer IS NOT DISTINCT FROM criteria_version),
 CHECK (metadata->>'criteriaSha256' IS NOT DISTINCT FROM criteria_digest),
 CHECK (metadata->>'inputSetSha256' IS NOT DISTINCT FROM context_sha256),
 CHECK ((metadata->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK ((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK ((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by),
 CHECK ((metadata->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
  CHECK ((metadata->>'revision')::bigint IS NOT DISTINCT FROM revision)
);
CREATE TABLE workbench.review_table_rows (
 table_id uuid NOT NULL, matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 document_version_id uuid NOT NULL, extraction_version_id uuid NOT NULL,
 document_content_sha256 text NOT NULL CHECK(document_content_sha256 ~ '^[a-f0-9]{64}$'),
 extraction_text_sha256 text NOT NULL CHECK(extraction_text_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(table_id,document_version_id),
 FOREIGN KEY(table_id,matter_id,firm_id) REFERENCES workbench.review_tables(id,matter_id,firm_id),
 FOREIGN KEY(document_version_id,matter_id,firm_id) REFERENCES workbench.document_versions(id,matter_id,firm_id),
 FOREIGN KEY(extraction_version_id,document_version_id) REFERENCES workbench.extraction_versions(id,document_version_id)
);
CREATE TABLE workbench.review_table_criteria (
 table_id uuid NOT NULL REFERENCES workbench.review_tables(id), criterion_id uuid NOT NULL,
 PRIMARY KEY(table_id,criterion_id)
);
CREATE TABLE workbench.review_table_cells (
 table_id uuid NOT NULL, document_version_id uuid NOT NULL, criterion_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision BETWEEN 0 AND 100),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 PRIMARY KEY(table_id,document_version_id,criterion_id),
 FOREIGN KEY(table_id,document_version_id) REFERENCES workbench.review_table_rows(table_id,document_version_id),
 FOREIGN KEY(table_id,criterion_id) REFERENCES workbench.review_table_criteria(table_id,criterion_id),
 CHECK ((metadata->>'rowDocumentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
 CHECK ((metadata->>'criterionId')::uuid IS NOT DISTINCT FROM criterion_id),
 CHECK ((metadata->>'revision')::integer IS NOT DISTINCT FROM revision)
);
CREATE TABLE workbench.review_table_cell_events (
 table_id uuid NOT NULL, document_version_id uuid NOT NULL, criterion_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('answer','clear','decision','lock')),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 PRIMARY KEY(table_id,document_version_id,criterion_id,revision),
 FOREIGN KEY(table_id,document_version_id,criterion_id) REFERENCES workbench.review_table_cells(table_id,document_version_id,criterion_id),
 UNIQUE(actor_id,operation_id),
 UNIQUE(table_id,document_version_id,criterion_id,revision,actor_id,operation_id),
 CHECK((metadata->>'tableId')::uuid IS NOT DISTINCT FROM table_id),
 CHECK((metadata->'cell'->>'rowDocumentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
 CHECK((metadata->'cell'->>'criterionId')::uuid IS NOT DISTINCT FROM criterion_id),
 CHECK((metadata->'cell'->>'revision')::integer IS NOT DISTINCT FROM revision),
 CHECK((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM actor_id),
 CHECK((metadata->'cell'->>'updatedBy')::uuid IS NOT DISTINCT FROM actor_id),
 CHECK((metadata->>'createdAt')::timestamptz IS NOT NULL),
 CHECK((metadata->'cell'->>'updatedAt')::timestamptz IS NOT DISTINCT FROM (metadata->>'createdAt')::timestamptz),
 CHECK(metadata->>'kind' IS NOT DISTINCT FROM kind)
);
CREATE TABLE workbench.review_table_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 resource_kind text NOT NULL CHECK(resource_kind IN ('criteria','table','cell')),
 resource_id uuid NOT NULL, criteria_set_id uuid, table_id uuid, row_document_version_id uuid, criterion_id uuid,
 applied_revision integer NOT NULL CHECK(applied_revision BETWEEN 0 AND 100),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(actor_id,operation_id),
 FOREIGN KEY(table_id) REFERENCES workbench.review_tables(id),
 FOREIGN KEY(criteria_set_id,applied_revision,actor_id,operation_id) REFERENCES workbench.review_criteria_versions(criteria_set_id,version,created_by,operation_id),
 FOREIGN KEY(table_id,row_document_version_id,criterion_id,applied_revision,actor_id,operation_id) REFERENCES workbench.review_table_cell_events(table_id,document_version_id,criterion_id,revision,actor_id,operation_id),
 CHECK((resource_kind='criteria' AND criteria_set_id IS NOT NULL AND criteria_set_id=resource_id AND table_id IS NULL) OR (resource_kind IN ('table','cell') AND criteria_set_id IS NULL AND table_id IS NOT NULL AND table_id=resource_id)),
 CHECK((resource_kind='cell' AND row_document_version_id IS NOT NULL AND criterion_id IS NOT NULL AND applied_revision>=1)
 OR(resource_kind<>'cell' AND row_document_version_id IS NULL AND criterion_id IS NULL)),
 CHECK(resource_kind<>'criteria' OR applied_revision BETWEEN 1 AND 30),
 CHECK(resource_kind<>'table' OR applied_revision=0)
);
CREATE FUNCTION workbench.validate_review_table_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.resource_kind='table' AND NOT EXISTS(SELECT 1 FROM workbench.review_tables t WHERE t.id=NEW.table_id AND t.created_by=NEW.actor_id AND t.operation_id=NEW.operation_id) THEN RAISE EXCEPTION 'Invalid table creation receipt' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER validated_review_table_receipt BEFORE INSERT ON workbench.review_table_operations FOR EACH ROW EXECUTE FUNCTION workbench.validate_review_table_receipt();
CREATE FUNCTION workbench.validate_review_table_context() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; source_manifest jsonb; target_metadata jsonb; criterion_ids jsonb; row_count integer; criterion_count integer;
BEGIN
 IF TG_TABLE_NAME IN ('review_criteria_sets','review_criteria_sources','review_criteria_versions') THEN
  IF TG_TABLE_NAME='review_criteria_sets' THEN target=NEW.id; ELSE target=NEW.criteria_set_id; END IF;
  SELECT metadata INTO target_metadata FROM workbench.review_criteria_sets WHERE id=target;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('documentVersionId',document_version_id,'extractionVersionId',extraction_version_id,'documentContentSha256',document_content_sha256,'extractionTextSha256',extraction_text_sha256) ORDER BY document_version_id),'[]'::jsonb) INTO source_manifest FROM workbench.review_criteria_sources WHERE criteria_set_id=target;
  IF target_metadata->'sourceDocuments' IS DISTINCT FROM source_manifest OR jsonb_array_length(source_manifest)>8
   OR EXISTS(SELECT 1 FROM workbench.review_criteria_sources i JOIN workbench.document_versions d ON d.id=i.document_version_id JOIN workbench.extraction_versions e ON e.id=i.extraction_version_id WHERE i.criteria_set_id=target AND (i.document_content_sha256 IS DISTINCT FROM d.metadata->>'contentSha256' OR i.extraction_text_sha256 IS DISTINCT FROM e.metadata->>'textSha256'))
   OR EXISTS(SELECT 1 FROM workbench.review_criteria_versions WHERE criteria_set_id=target AND (metadata->'sourceDocuments' IS DISTINCT FROM source_manifest OR (metadata->>'matterId')::uuid IS DISTINCT FROM (target_metadata->>'matterId')::uuid))
   OR EXISTS(SELECT 1 FROM workbench.review_criteria_versions v JOIN workbench.principals p ON p.id=v.created_by JOIN workbench.review_criteria_sets s ON s.id=v.criteria_set_id WHERE v.criteria_set_id=target AND p.firm_id<>s.firm_id)
   OR NOT EXISTS(SELECT 1 FROM workbench.review_criteria_versions WHERE criteria_set_id=target AND version=1)
   OR (SELECT count(*) FROM workbench.review_criteria_versions WHERE criteria_set_id=target)<>(SELECT max(version) FROM workbench.review_criteria_versions WHERE criteria_set_id=target)
  THEN RAISE EXCEPTION 'Criteria source context is incomplete or invalid' USING ERRCODE='23514'; END IF;
 ELSE
  IF TG_TABLE_NAME='review_tables' THEN target=NEW.id; IF NEW.revision<>0 THEN RAISE EXCEPTION 'Table must start at revision zero' USING ERRCODE='23514'; END IF; ELSE target=NEW.table_id; END IF;
  SELECT t.metadata,v.metadata->'criteria' INTO target_metadata,criterion_ids FROM workbench.review_tables t JOIN workbench.review_criteria_versions v ON v.criteria_set_id=t.criteria_set_id AND v.version=t.criteria_version WHERE t.id=target;
  SELECT COALESCE(jsonb_agg(jsonb_build_object('documentVersionId',document_version_id,'extractionVersionId',extraction_version_id,'documentContentSha256',document_content_sha256,'extractionTextSha256',extraction_text_sha256) ORDER BY document_version_id),'[]'::jsonb),count(*) INTO source_manifest,row_count FROM workbench.review_table_rows WHERE table_id=target;
  SELECT count(*) INTO criterion_count FROM workbench.review_table_criteria WHERE table_id=target;
  IF target_metadata->'inputDocuments' IS DISTINCT FROM source_manifest OR row_count NOT BETWEEN 1 AND 8 OR criterion_count NOT BETWEEN 1 AND 10
   OR EXISTS(SELECT 1 FROM workbench.review_table_rows i JOIN workbench.document_versions d ON d.id=i.document_version_id JOIN workbench.extraction_versions e ON e.id=i.extraction_version_id WHERE i.table_id=target AND (i.document_content_sha256 IS DISTINCT FROM d.metadata->>'contentSha256' OR i.extraction_text_sha256 IS DISTINCT FROM e.metadata->>'textSha256'))
   OR jsonb_typeof(criterion_ids) IS DISTINCT FROM 'array'
   OR criterion_count IS DISTINCT FROM jsonb_array_length(criterion_ids)
   OR EXISTS(SELECT 1 FROM workbench.review_table_criteria c WHERE c.table_id=target AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(criterion_ids) q WHERE (q->>'id')::uuid=c.criterion_id))
   OR (SELECT count(*) FROM workbench.review_table_cells WHERE table_id=target)<>row_count*criterion_count
  THEN RAISE EXCEPTION 'Table matrix context is incomplete or invalid' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NULL;
END; $$;
${['review_criteria_sets', 'review_criteria_sources', 'review_criteria_versions', 'review_tables', 'review_table_rows', 'review_table_criteria', 'review_table_cells'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_context AFTER INSERT ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_review_table_context();`).join('\n')}
CREATE FUNCTION workbench.validate_review_table_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target_table uuid; target_actor uuid; target_operation uuid; applied integer; current_cell jsonb;
BEGIN
 IF TG_TABLE_NAME='review_tables' AND TG_OP='UPDATE' THEN
  IF NEW.revision IS DISTINCT FROM (SELECT COALESCE(sum(revision),0) FROM workbench.review_table_cells WHERE table_id=NEW.id) THEN RAISE EXCEPTION 'Table revision must equal its saved cell history' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 END IF;
 IF TG_TABLE_NAME='review_table_cells' THEN
  IF (SELECT revision FROM workbench.review_tables WHERE id=NEW.table_id) IS DISTINCT FROM (SELECT COALESCE(sum(revision),0) FROM workbench.review_table_cells WHERE table_id=NEW.table_id) THEN RAISE EXCEPTION 'Cell history requires its aggregate revision' USING ERRCODE='23514'; END IF;
  IF NEW.revision=0 THEN RETURN NULL; END IF;
  SELECT e.metadata->'cell' INTO current_cell FROM workbench.review_table_cell_events e WHERE e.table_id=NEW.table_id AND e.document_version_id=NEW.document_version_id AND e.criterion_id=NEW.criterion_id AND e.revision=NEW.revision;
  IF current_cell IS DISTINCT FROM NEW.metadata THEN RAISE EXCEPTION 'Cell change requires exact immutable event' USING ERRCODE='23514'; END IF;
  RETURN NULL;
 ELSIF TG_TABLE_NAME='review_table_cell_events' THEN
  target_table=NEW.table_id; target_actor=NEW.actor_id; target_operation=NEW.operation_id; applied=NEW.revision;
  IF NOT EXISTS(SELECT 1 FROM workbench.review_table_cells c WHERE c.table_id=NEW.table_id AND c.document_version_id=NEW.document_version_id AND c.criterion_id=NEW.criterion_id AND (c.revision>NEW.revision OR (c.revision=NEW.revision AND c.metadata IS NOT DISTINCT FROM NEW.metadata->'cell'))) THEN RAISE EXCEPTION 'Cell event requires its committed projection' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS(SELECT 1 FROM workbench.principals p JOIN workbench.review_tables t ON t.firm_id=p.firm_id WHERE p.id=target_actor AND t.id=target_table) THEN RAISE EXCEPTION 'Cell author must belong to its firm' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='review_criteria_versions' THEN
  target_table=NEW.criteria_set_id; target_actor=NEW.created_by; target_operation=NEW.operation_id; applied=NEW.version;
 ELSE
  target_table=NEW.id; target_actor=NEW.created_by; target_operation=NEW.operation_id; applied=0;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM workbench.review_table_operations o WHERE o.actor_id=target_actor AND o.operation_id=target_operation AND o.resource_id=target_table AND o.applied_revision=applied)
  OR NOT EXISTS(SELECT 1 FROM workbench.outbox o WHERE o.aggregate_id=target_table AND (o.payload->>'operationId')::uuid=target_operation AND (o.payload->>'principalId')::uuid=target_actor AND (o.payload->>'revision')::integer=applied)
 THEN RAISE EXCEPTION 'Human change requires atomic receipt and outbox event' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER exact_review_table_revision AFTER UPDATE ON workbench.review_tables DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_review_table_change();
CREATE CONSTRAINT TRIGGER exact_review_table_cell_change AFTER UPDATE ON workbench.review_table_cells DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_review_table_change();
${['review_table_cell_events', 'review_criteria_versions', 'review_tables'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_change AFTER INSERT ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_review_table_change();`).join('\n')}
CREATE INDEX review_criteria_matter ON workbench.review_criteria_sets(matter_id,created_at DESC,id);
CREATE INDEX review_tables_matter ON workbench.review_tables(matter_id,updated_at DESC,id);
CREATE FUNCTION workbench.protect_review_table() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable review table history' USING ERRCODE='55000'; END IF;
 IF ROW(NEW.id,NEW.matter_id,NEW.firm_id,NEW.criteria_set_id,NEW.criteria_version,NEW.criteria_digest,NEW.context_sha256,NEW.created_by,NEW.operation_id,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.matter_id,OLD.firm_id,OLD.criteria_set_id,OLD.criteria_version,OLD.criteria_digest,OLD.context_sha256,OLD.created_by,OLD.operation_id,OLD.created_at)
 OR (NEW.metadata - 'revision') IS DISTINCT FROM (OLD.metadata - 'revision')
 OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Immutable table context or invalid revision' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER protected_review_table BEFORE UPDATE OR DELETE ON workbench.review_tables FOR EACH ROW EXECUTE FUNCTION workbench.protect_review_table();
CREATE FUNCTION workbench.initialize_review_table_cell() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.revision<>0 OR NEW.metadata IS DISTINCT FROM jsonb_build_object('rowDocumentVersionId',NEW.document_version_id,'criterionId',NEW.criterion_id,'revision',0,'answerVersion',0,'answer',jsonb_build_object('state','unanswered'),'decision',NULL,'locked',false,'updatedBy',NULL,'updatedAt',NULL)
 THEN RAISE EXCEPTION 'Cell must start unanswered with no review history' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER initial_review_table_cell BEFORE INSERT ON workbench.review_table_cells FOR EACH ROW EXECUTE FUNCTION workbench.initialize_review_table_cell();
CREATE FUNCTION workbench.protect_review_table_cell() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Immutable cell history' USING ERRCODE='55000'; END IF;
 IF ROW(NEW.table_id,NEW.document_version_id,NEW.criterion_id) IS DISTINCT FROM ROW(OLD.table_id,OLD.document_version_id,OLD.criterion_id)
 OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Immutable cell identity or invalid revision' USING ERRCODE='55000'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER protected_review_table_cell BEFORE UPDATE OR DELETE ON workbench.review_table_cells FOR EACH ROW EXECUTE FUNCTION workbench.protect_review_table_cell();
${['review_criteria_sets', 'review_criteria_sources', 'review_criteria_versions', 'review_table_rows', 'review_table_criteria', 'review_table_cell_events', 'review_table_operations'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
`;
