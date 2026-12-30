/** Immutable local grouping; all external execution remains owned by the existing cell runs. */
export const tableAssistanceBatchMigration = `
ALTER TABLE workbench.table_assistance_runs ADD CONSTRAINT table_assistance_batch_child_identity
 UNIQUE(id,firm_id,matter_id,subject_id,table_id,document_version_id,criterion_id,profile_id,configuration_sha256,manifest_sha256);
CREATE TABLE workbench.table_assistance_batches (
 id uuid PRIMARY KEY, firm_id uuid NOT NULL, matter_id uuid NOT NULL, table_id uuid NOT NULL,
 subject_id uuid NOT NULL REFERENCES workbench.principals(id),
 profile_id text COLLATE "C" NOT NULL, configuration_sha256 text NOT NULL CHECK(configuration_sha256 ~ '^[a-f0-9]{64}$'),
 operation_id uuid NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[a-f0-9]{64}$'),
 manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'), manifest_text text NOT NULL,
 created_at timestamptz NOT NULL,
 UNIQUE(subject_id,operation_id), UNIQUE(id,firm_id,matter_id,subject_id,table_id,profile_id,configuration_sha256),
 FOREIGN KEY(table_id,matter_id,firm_id) REFERENCES workbench.review_tables(id,matter_id,firm_id),
 CHECK(manifest_text::jsonb=manifest),
 CHECK(manifest_sha256=encode(sha256(convert_to(manifest_text,'UTF8')),'hex')),
 CHECK((manifest->>'schemaVersion')::integer IS NOT DISTINCT FROM 1),
 CHECK((manifest->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK((manifest->>'firmId')::uuid IS NOT DISTINCT FROM firm_id),
 CHECK((manifest->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((manifest->>'tableId')::uuid IS NOT DISTINCT FROM table_id),
 CHECK((manifest->>'principalId')::uuid IS NOT DISTINCT FROM subject_id),
 CHECK(manifest->>'profileId' IS NOT DISTINCT FROM profile_id),
 CHECK(manifest->>'configurationSha256' IS NOT DISTINCT FROM configuration_sha256),
 CHECK((manifest->>'createdAt')::timestamptz IS NOT DISTINCT FROM created_at),
 CHECK(jsonb_typeof(manifest->'cells') IS NOT DISTINCT FROM 'array'),
 CHECK(jsonb_array_length(manifest->'cells') BETWEEN 1 AND 8)
);
CREATE TABLE workbench.table_assistance_batch_items (
 batch_id uuid NOT NULL, ordinal integer NOT NULL CHECK(ordinal BETWEEN 0 AND 7), run_id uuid NOT NULL UNIQUE,
 firm_id uuid NOT NULL, matter_id uuid NOT NULL, subject_id uuid NOT NULL, table_id uuid NOT NULL,
 profile_id text COLLATE "C" NOT NULL, configuration_sha256 text NOT NULL,
 document_version_id uuid NOT NULL, criterion_id uuid NOT NULL,
 expected_cell_revision integer NOT NULL CHECK(expected_cell_revision BETWEEN 0 AND 100), manifest_sha256 text NOT NULL,
 PRIMARY KEY(batch_id,ordinal), UNIQUE(batch_id,document_version_id,criterion_id),
 FOREIGN KEY(batch_id,firm_id,matter_id,subject_id,table_id,profile_id,configuration_sha256)
 REFERENCES workbench.table_assistance_batches(id,firm_id,matter_id,subject_id,table_id,profile_id,configuration_sha256),
 FOREIGN KEY(run_id,firm_id,matter_id,subject_id,table_id,document_version_id,criterion_id,profile_id,configuration_sha256,manifest_sha256)
 REFERENCES workbench.table_assistance_runs(id,firm_id,matter_id,subject_id,table_id,document_version_id,criterion_id,profile_id,configuration_sha256,manifest_sha256)
);
CREATE TABLE workbench.table_assistance_batch_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 batch_id uuid NOT NULL REFERENCES workbench.table_assistance_batches(id),
 kind text NOT NULL CHECK(kind IN ('enqueue','cancel')),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'), created_at timestamptz NOT NULL,
 PRIMARY KEY(actor_id,operation_id)
);
CREATE UNIQUE INDEX one_table_assistance_batch_enqueue ON workbench.table_assistance_batch_operations(batch_id) WHERE kind='enqueue';
CREATE INDEX table_assistance_batch_listing ON workbench.table_assistance_batches(table_id,created_at DESC,id DESC);
${['table_assistance_batches', 'table_assistance_batch_items', 'table_assistance_batch_operations'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
CREATE FUNCTION workbench.validate_table_assistance_batch_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; b workbench.table_assistance_batches;
BEGIN
 IF TG_TABLE_NAME='table_assistance_batches' THEN target=NEW.id; ELSE target=NEW.batch_id; END IF;
 SELECT * INTO b FROM workbench.table_assistance_batches WHERE id=target;
 IF NOT FOUND THEN RAISE EXCEPTION 'Missing table assistance batch' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS(SELECT 1 FROM workbench.table_assistance_batch_operations o WHERE o.batch_id=b.id AND o.actor_id=b.subject_id AND o.operation_id=b.operation_id AND o.kind='enqueue' AND o.request_sha256=b.request_sha256)
 OR NOT EXISTS(SELECT 1 FROM workbench.outbox o WHERE o.aggregate_id=b.id AND o.event_type='table-assistance-batch-enqueued' AND o.payload->>'operationId'=b.operation_id::text)
 OR jsonb_array_length(b.manifest->'cells')<>(SELECT count(*) FROM workbench.table_assistance_batch_items i WHERE i.batch_id=b.id)
 OR EXISTS(SELECT 1 FROM workbench.table_assistance_batch_items i JOIN workbench.table_assistance_runs j ON j.id=i.run_id WHERE i.batch_id=b.id AND (
   (b.manifest->'cells'->i.ordinal->>'runId')::uuid IS DISTINCT FROM i.run_id
   OR (b.manifest->'cells'->i.ordinal->>'operationId')::uuid IS DISTINCT FROM j.operation_id
   OR (b.manifest->'cells'->i.ordinal->>'rowDocumentVersionId')::uuid IS DISTINCT FROM i.document_version_id
   OR (b.manifest->'cells'->i.ordinal->>'criterionId')::uuid IS DISTINCT FROM i.criterion_id
   OR (b.manifest->'cells'->i.ordinal->>'expectedCellRevision')::integer IS DISTINCT FROM i.expected_cell_revision
   OR b.manifest->'cells'->i.ordinal->>'manifestSha256' IS DISTINCT FROM i.manifest_sha256
   OR (j.manifest->>'expectedCellRevision')::integer IS DISTINCT FROM i.expected_cell_revision
   OR j.manifest->'table' IS DISTINCT FROM b.manifest->'table'
   OR j.manifest->'criteriaVersion' IS DISTINCT FROM b.manifest->'criteriaVersion'
   OR j.manifest->'origin' IS DISTINCT FROM b.manifest->'origin'))
 OR EXISTS(SELECT 1 FROM workbench.table_assistance_batch_operations o WHERE o.batch_id=b.id AND (
   o.actor_id<>b.subject_id OR NOT EXISTS(SELECT 1 FROM workbench.outbox e WHERE e.aggregate_id=b.id AND e.event_type=CASE WHEN o.kind='enqueue' THEN 'table-assistance-batch-enqueued' ELSE 'table-assistance-batch-cancelled' END AND e.payload->>'operationId'=o.operation_id::text)))
 OR (EXISTS(SELECT 1 FROM workbench.table_assistance_batch_operations o WHERE o.batch_id=b.id AND o.kind='cancel')
   AND EXISTS(SELECT 1 FROM workbench.table_assistance_batch_items i JOIN workbench.table_assistance_runs j ON j.id=i.run_id WHERE i.batch_id=b.id AND j.active))
 THEN RAISE EXCEPTION 'Incomplete table assistance batch journal' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
${['table_assistance_batches', 'table_assistance_batch_items', 'table_assistance_batch_operations'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_journal AFTER INSERT ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_table_assistance_batch_journal();`).join('\n')}
`;
