/** Additive table execution subject. Existing model-review foreign keys and wire meanings remain. */
export const tableAssistanceMigration = `
CREATE TABLE workbench.table_assistance_runs (
 id uuid PRIMARY KEY, firm_id uuid NOT NULL, matter_id uuid NOT NULL, subject_id uuid NOT NULL,
 table_id uuid NOT NULL, document_version_id uuid NOT NULL, criterion_id uuid NOT NULL,
 profile_id text COLLATE "C" NOT NULL, configuration_sha256 text NOT NULL CHECK(configuration_sha256 ~ '^[a-f0-9]{64}$'),
 operation_id uuid NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 manifest_sha256 text NOT NULL CHECK(manifest_sha256 ~ '^[a-f0-9]{64}$'), manifest jsonb NOT NULL CHECK(jsonb_typeof(manifest)='object'),
 limits jsonb NOT NULL CHECK(jsonb_typeof(limits)='object'),
 prepared_body text NOT NULL, prepared_sha256 text NOT NULL CHECK(prepared_sha256=encode(sha256(convert_to(prepared_body,'UTF8')),'hex')),
 context_sha256 text NOT NULL CHECK(context_sha256 ~ '^[a-f0-9]{64}$'),
 active boolean NOT NULL DEFAULT true, phase text NOT NULL DEFAULT 'not-dispatched' CHECK(phase IN ('not-dispatched','dispatching','response-recorded','validated','unknown')),
 error_code text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(subject_id,operation_id), UNIQUE(id,manifest_sha256), UNIQUE(id,firm_id,profile_id),
 FOREIGN KEY(id,firm_id,matter_id,subject_id) REFERENCES workbench.execution_runs(id,firm_id,matter_id,subject_id),
 FOREIGN KEY(table_id,matter_id,firm_id) REFERENCES workbench.review_tables(id,matter_id,firm_id),
 FOREIGN KEY(table_id,document_version_id,criterion_id) REFERENCES workbench.review_table_cells(table_id,document_version_id,criterion_id),
 CHECK((manifest->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK((manifest->>'firmId')::uuid IS NOT DISTINCT FROM firm_id),
 CHECK((manifest->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((manifest->>'principalId')::uuid IS NOT DISTINCT FROM subject_id),
 CHECK(manifest->>'manifestSha256' IS NOT DISTINCT FROM manifest_sha256),
 CHECK((manifest->'table'->>'id')::uuid IS NOT DISTINCT FROM table_id),
 CHECK((manifest->'row'->>'documentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
 CHECK((manifest->>'criterionId')::uuid IS NOT DISTINCT FROM criterion_id),
 CHECK(manifest->'processor'->>'profileId' IS NOT DISTINCT FROM profile_id),
 CHECK(manifest->'processor'->>'configurationSha256' IS NOT DISTINCT FROM configuration_sha256)
);
CREATE UNIQUE INDEX one_active_table_assistance_cell ON workbench.table_assistance_runs(table_id,document_version_id,criterion_id) WHERE active;
CREATE TABLE workbench.table_assistance_dispatches (
 run_id uuid PRIMARY KEY, invocation_id uuid NOT NULL UNIQUE, firm_id uuid NOT NULL,
 profile_id text COLLATE "C" NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 dispatched_at timestamptz NOT NULL,
 UNIQUE(invocation_id,firm_id,profile_id),
 FOREIGN KEY(run_id,firm_id,profile_id) REFERENCES workbench.table_assistance_runs(id,firm_id,profile_id)
);
CREATE TABLE workbench.table_assistance_budget_holds (
 invocation_id uuid PRIMARY KEY, firm_id uuid NOT NULL, profile_id text COLLATE "C" NOT NULL,
 currency text NOT NULL CHECK(currency IN ('EUR','GBP','USD')),
 amount_micros bigint NOT NULL CHECK(amount_micros BETWEEN 1 AND 9007199254740991),
 FOREIGN KEY(invocation_id,firm_id,profile_id) REFERENCES workbench.table_assistance_dispatches(invocation_id,firm_id,profile_id),
 FOREIGN KEY(firm_id,profile_id) REFERENCES workbench.model_review_budget_guards(firm_id,profile_id)
);
CREATE TABLE workbench.table_assistance_uncertainties (
 run_id uuid PRIMARY KEY REFERENCES workbench.table_assistance_dispatches(run_id),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object')
);
CREATE TABLE workbench.table_assistance_receipts (
 run_id uuid PRIMARY KEY REFERENCES workbench.table_assistance_dispatches(run_id),
 response_bytes bytea NOT NULL CHECK(octet_length(response_bytes) BETWEEN 1 AND 262144),
 response_sha256 text NOT NULL CHECK(response_sha256=encode(sha256(response_bytes),'hex')),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(run_id,response_sha256)
);
CREATE TABLE workbench.table_assistance_results (
 run_id uuid PRIMARY KEY, id uuid NOT NULL UNIQUE, manifest_sha256 text NOT NULL,
 response_sha256 text NOT NULL CHECK(response_sha256 ~ '^[a-f0-9]{64}$'), metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 FOREIGN KEY(run_id,manifest_sha256) REFERENCES workbench.table_assistance_runs(id,manifest_sha256),
 FOREIGN KEY(run_id,response_sha256) REFERENCES workbench.table_assistance_receipts(run_id,response_sha256),
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id), CHECK((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id)
);
CREATE OR REPLACE FUNCTION workbench.protect_model_budget_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.firm_id IS DISTINCT FROM OLD.firm_id OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
 OR (NEW.currency IS DISTINCT FROM OLD.currency AND (EXISTS(SELECT 1 FROM workbench.model_review_budget_reservations b WHERE b.firm_id=OLD.firm_id AND b.profile_id=OLD.profile_id) OR EXISTS(SELECT 1 FROM workbench.table_assistance_budget_holds b WHERE b.firm_id=OLD.firm_id AND b.profile_id=OLD.profile_id)))
 THEN RAISE EXCEPTION 'Outstanding model budget currency cannot change' USING ERRCODE='55000'; END IF; RETURN NEW;
END; $$;
CREATE TABLE workbench.table_assistance_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 run_id uuid NOT NULL REFERENCES workbench.table_assistance_runs(id), kind text NOT NULL CHECK(kind IN ('enqueue','cancel')),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'), PRIMARY KEY(actor_id,operation_id)
);
CREATE FUNCTION workbench.protect_table_assistance_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['active','phase','error_code','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['active','phase','error_code','updated_at'])
 OR (NOT OLD.active AND NEW.active)
 OR (NEW.phase IS DISTINCT FROM OLD.phase AND NOT ((OLD.phase='not-dispatched' AND NEW.phase='dispatching') OR (OLD.phase='dispatching' AND NEW.phase IN ('response-recorded','unknown')) OR (OLD.phase='response-recorded' AND NEW.phase='validated')))
 THEN RAISE EXCEPTION 'Immutable table assistance subject' USING ERRCODE='55000'; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER protected_table_assistance_run BEFORE UPDATE OR DELETE ON workbench.table_assistance_runs FOR EACH ROW EXECUTE FUNCTION workbench.protect_table_assistance_run();
${['table_assistance_dispatches', 'table_assistance_uncertainties', 'table_assistance_budget_holds', 'table_assistance_receipts', 'table_assistance_results', 'table_assistance_operations'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
CREATE FUNCTION workbench.validate_table_assistance_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; j workbench.table_assistance_runs;
BEGIN
 IF TG_TABLE_NAME='table_assistance_runs' THEN target=NEW.id; ELSE target=NEW.run_id; END IF;
 SELECT * INTO j FROM workbench.table_assistance_runs WHERE id=target;
 IF NOT EXISTS(SELECT 1 FROM workbench.table_assistance_operations o WHERE o.run_id=j.id AND o.actor_id=j.subject_id AND o.operation_id=j.operation_id AND o.kind='enqueue' AND o.request_sha256=j.request_sha256)
 OR NOT EXISTS(SELECT 1 FROM workbench.outbox o WHERE o.aggregate_id=j.id AND o.event_type='table-assistance-enqueued')
 OR ((j.phase IN ('dispatching','response-recorded','validated','unknown')) AND NOT EXISTS(SELECT 1 FROM workbench.table_assistance_dispatches d JOIN workbench.table_assistance_budget_holds b ON b.invocation_id=d.invocation_id JOIN workbench.model_review_budget_guards g ON g.firm_id=b.firm_id AND g.profile_id=b.profile_id AND g.currency=b.currency WHERE d.run_id=j.id AND b.currency=(j.manifest->'budget'->>'currency') AND b.amount_micros=(j.manifest->'budget'->>'reservationMicros')::bigint))
 OR ((j.phase IN ('response-recorded','validated')) AND NOT EXISTS(SELECT 1 FROM workbench.table_assistance_receipts r WHERE r.run_id=j.id))
 OR ((j.phase='validated') IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.table_assistance_results r WHERE r.run_id=j.id))
 OR ((j.phase IN ('dispatching','response-recorded','validated','unknown')) IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.table_assistance_dispatches d WHERE d.run_id=j.id))
 OR ((j.phase IN ('response-recorded','validated')) IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.table_assistance_receipts r WHERE r.run_id=j.id))
 OR ((j.phase='unknown') IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.table_assistance_uncertainties u WHERE u.run_id=j.id))
 OR ((j.phase='validated') IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.execution_runs e WHERE e.id=j.id AND e.snapshot->>'status'='completed'))
 OR (j.active IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.execution_runs e WHERE e.id=j.id AND e.snapshot->>'status' IN ('queued','running')))
 OR EXISTS(SELECT 1 FROM workbench.table_assistance_results r JOIN workbench.table_assistance_dispatches d ON d.run_id=r.run_id WHERE r.run_id=j.id AND (
 (r.metadata->>'matterId')::uuid IS DISTINCT FROM j.matter_id OR (r.metadata->>'tableId')::uuid IS DISTINCT FROM j.table_id
 OR (r.metadata->>'rowDocumentVersionId')::uuid IS DISTINCT FROM j.document_version_id OR (r.metadata->>'criterionId')::uuid IS DISTINCT FROM j.criterion_id
 OR r.metadata->>'manifestSha256' IS DISTINCT FROM j.manifest_sha256 OR r.metadata->>'contextSha256' IS DISTINCT FROM j.context_sha256
 OR r.metadata->>'responseSha256' IS DISTINCT FROM r.response_sha256 OR (r.metadata->>'invocationId')::uuid IS DISTINCT FROM d.invocation_id
 OR r.metadata->'processor'->>'profileId' IS DISTINCT FROM j.profile_id OR r.metadata->'processor'->>'configurationSha256' IS DISTINCT FROM j.configuration_sha256))
 THEN RAISE EXCEPTION 'Incomplete table assistance journal' USING ERRCODE='23514'; END IF; RETURN NULL;
END; $$;
${['table_assistance_runs', 'table_assistance_dispatches', 'table_assistance_uncertainties', 'table_assistance_receipts', 'table_assistance_results'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_journal AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_table_assistance_journal();`).join('\n')}
`;
