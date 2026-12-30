/** Independent matter answers and versioned notes; migrations 1–17 remain unchanged. */
export const matterAssistantMigration = `
CREATE TABLE workbench.matter_assistant_runs (
 id uuid PRIMARY KEY, firm_id uuid NOT NULL, matter_id uuid NOT NULL, subject_id uuid NOT NULL,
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
 CHECK((manifest->>'id')::uuid IS NOT DISTINCT FROM id),
 CHECK((manifest->>'firmId')::uuid IS NOT DISTINCT FROM firm_id),
 CHECK((manifest->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((manifest->>'principalId')::uuid IS NOT DISTINCT FROM subject_id),
 CHECK(manifest->>'manifestSha256' IS NOT DISTINCT FROM manifest_sha256),
 CHECK(manifest->'processor'->>'profileId' IS NOT DISTINCT FROM profile_id),
 CHECK(manifest->'processor'->>'configurationSha256' IS NOT DISTINCT FROM configuration_sha256)
);
CREATE INDEX matter_assistant_run_listing ON workbench.matter_assistant_runs(matter_id,created_at DESC,id DESC);
CREATE TABLE workbench.matter_assistant_dispatches (
 run_id uuid PRIMARY KEY, invocation_id uuid NOT NULL UNIQUE, firm_id uuid NOT NULL,
 profile_id text COLLATE "C" NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 dispatched_at timestamptz NOT NULL,
 UNIQUE(invocation_id,firm_id,profile_id),
 FOREIGN KEY(run_id,firm_id,profile_id) REFERENCES workbench.matter_assistant_runs(id,firm_id,profile_id)
);
CREATE TABLE workbench.matter_assistant_budget_holds (
 invocation_id uuid PRIMARY KEY, firm_id uuid NOT NULL, profile_id text COLLATE "C" NOT NULL,
 currency text NOT NULL CHECK(currency IN ('EUR','GBP','USD')),
 amount_micros bigint NOT NULL CHECK(amount_micros BETWEEN 1 AND 9007199254740991),
 FOREIGN KEY(invocation_id,firm_id,profile_id) REFERENCES workbench.matter_assistant_dispatches(invocation_id,firm_id,profile_id),
 FOREIGN KEY(firm_id,profile_id) REFERENCES workbench.model_review_budget_guards(firm_id,profile_id)
);
CREATE TABLE workbench.matter_assistant_uncertainties (
 run_id uuid PRIMARY KEY REFERENCES workbench.matter_assistant_dispatches(run_id),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object')
);
CREATE TABLE workbench.matter_assistant_receipts (
 run_id uuid PRIMARY KEY REFERENCES workbench.matter_assistant_dispatches(run_id),
 response_bytes bytea NOT NULL CHECK(octet_length(response_bytes) BETWEEN 1 AND 262144),
 response_sha256 text NOT NULL CHECK(response_sha256=encode(sha256(response_bytes),'hex')),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 UNIQUE(run_id,response_sha256)
);
CREATE TABLE workbench.matter_assistant_results (
 run_id uuid PRIMARY KEY, id uuid NOT NULL UNIQUE, manifest_sha256 text NOT NULL,
 response_sha256 text NOT NULL CHECK(response_sha256 ~ '^[a-f0-9]{64}$'), metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),
 FOREIGN KEY(run_id,manifest_sha256) REFERENCES workbench.matter_assistant_runs(id,manifest_sha256),
 FOREIGN KEY(run_id,response_sha256) REFERENCES workbench.matter_assistant_receipts(run_id,response_sha256),
 CHECK((metadata->>'id')::uuid IS NOT DISTINCT FROM id), CHECK((metadata->>'runId')::uuid IS NOT DISTINCT FROM run_id)
);
CREATE OR REPLACE FUNCTION workbench.protect_model_budget_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.firm_id IS DISTINCT FROM OLD.firm_id OR NEW.profile_id IS DISTINCT FROM OLD.profile_id
 OR (NEW.currency IS DISTINCT FROM OLD.currency AND (EXISTS(SELECT 1 FROM workbench.model_review_budget_reservations b WHERE b.firm_id=OLD.firm_id AND b.profile_id=OLD.profile_id) OR EXISTS(SELECT 1 FROM workbench.table_assistance_budget_holds b WHERE b.firm_id=OLD.firm_id AND b.profile_id=OLD.profile_id) OR EXISTS(SELECT 1 FROM workbench.matter_assistant_budget_holds b WHERE b.firm_id=OLD.firm_id AND b.profile_id=OLD.profile_id)))
 THEN RAISE EXCEPTION 'Outstanding model budget currency cannot change' USING ERRCODE='55000'; END IF; RETURN NEW;
END; $$;
CREATE TABLE workbench.matter_assistant_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 run_id uuid NOT NULL REFERENCES workbench.matter_assistant_runs(id), kind text NOT NULL CHECK(kind IN ('enqueue','cancel')),
 request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'), PRIMARY KEY(actor_id,operation_id)
);
CREATE FUNCTION workbench.protect_matter_assistant_run() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['active','phase','error_code','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['active','phase','error_code','updated_at'])
 OR (NOT OLD.active AND NEW.active)
 OR (NEW.phase IS DISTINCT FROM OLD.phase AND NOT ((OLD.phase='not-dispatched' AND NEW.phase='dispatching') OR (OLD.phase='dispatching' AND NEW.phase IN ('response-recorded','unknown')) OR (OLD.phase='response-recorded' AND NEW.phase='validated')))
 THEN RAISE EXCEPTION 'Immutable matter assistance subject' USING ERRCODE='55000'; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER protected_matter_assistant_run BEFORE UPDATE OR DELETE ON workbench.matter_assistant_runs FOR EACH ROW EXECUTE FUNCTION workbench.protect_matter_assistant_run();
${['matter_assistant_dispatches', 'matter_assistant_uncertainties', 'matter_assistant_budget_holds', 'matter_assistant_receipts', 'matter_assistant_results', 'matter_assistant_operations'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
CREATE FUNCTION workbench.validate_matter_assistant_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; j workbench.matter_assistant_runs;
BEGIN
 IF TG_TABLE_NAME='matter_assistant_runs' THEN target=NEW.id; ELSE target=NEW.run_id; END IF;
 SELECT * INTO j FROM workbench.matter_assistant_runs WHERE id=target;
 IF NOT EXISTS(SELECT 1 FROM workbench.matter_assistant_operations o WHERE o.run_id=j.id AND o.actor_id=j.subject_id AND o.operation_id=j.operation_id AND o.kind='enqueue' AND o.request_sha256=j.request_sha256)
 OR NOT EXISTS(SELECT 1 FROM workbench.outbox o WHERE o.aggregate_id=j.id AND o.event_type='matter-assistant-enqueued')
 OR ((j.phase IN ('dispatching','response-recorded','validated','unknown')) AND NOT EXISTS(SELECT 1 FROM workbench.matter_assistant_dispatches d JOIN workbench.matter_assistant_budget_holds b ON b.invocation_id=d.invocation_id JOIN workbench.model_review_budget_guards g ON g.firm_id=b.firm_id AND g.profile_id=b.profile_id AND g.currency=b.currency WHERE d.run_id=j.id AND b.currency=(j.manifest->'budget'->>'currency') AND b.amount_micros=(j.manifest->'budget'->>'reservationMicros')::bigint))
 OR ((j.phase IN ('response-recorded','validated')) AND NOT EXISTS(SELECT 1 FROM workbench.matter_assistant_receipts r WHERE r.run_id=j.id))
 OR ((j.phase='validated') IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.matter_assistant_results r WHERE r.run_id=j.id))
 OR ((j.phase IN ('dispatching','response-recorded','validated','unknown')) IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.matter_assistant_dispatches d WHERE d.run_id=j.id))
 OR ((j.phase IN ('response-recorded','validated')) IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.matter_assistant_receipts r WHERE r.run_id=j.id))
 OR ((j.phase='unknown') IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.matter_assistant_uncertainties u WHERE u.run_id=j.id))
 OR ((j.phase='validated') IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.execution_runs e WHERE e.id=j.id AND e.snapshot->>'status'='completed'))
 OR (j.active IS DISTINCT FROM EXISTS(SELECT 1 FROM workbench.execution_runs e WHERE e.id=j.id AND e.snapshot->>'status' IN ('queued','running')))
 OR EXISTS(SELECT 1 FROM workbench.matter_assistant_results r JOIN workbench.matter_assistant_dispatches d ON d.run_id=r.run_id WHERE r.run_id=j.id AND (
 (r.metadata->>'matterId')::uuid IS DISTINCT FROM j.matter_id OR r.metadata->>'question' IS DISTINCT FROM j.manifest->>'question' OR r.metadata->'sources' IS DISTINCT FROM j.manifest->'sources'
 OR r.metadata->>'manifestSha256' IS DISTINCT FROM j.manifest_sha256 OR r.metadata->>'contextSha256' IS DISTINCT FROM j.context_sha256
 OR r.metadata->>'responseSha256' IS DISTINCT FROM r.response_sha256 OR (r.metadata->>'invocationId')::uuid IS DISTINCT FROM d.invocation_id
 OR r.metadata->'processor'->>'profileId' IS DISTINCT FROM j.profile_id OR r.metadata->'processor'->>'configurationSha256' IS DISTINCT FROM j.configuration_sha256))
 THEN RAISE EXCEPTION 'Incomplete matter assistance journal' USING ERRCODE='23514'; END IF; RETURN NULL;
END; $$;
${['matter_assistant_runs', 'matter_assistant_dispatches', 'matter_assistant_uncertainties', 'matter_assistant_receipts', 'matter_assistant_results'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_journal AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_matter_assistant_journal();`).join('\n')}

CREATE TABLE workbench.matter_notes (
 id uuid PRIMARY KEY,firm_id uuid NOT NULL,matter_id uuid NOT NULL,created_by uuid NOT NULL REFERENCES workbench.principals(id),
 latest_version integer NOT NULL CHECK(latest_version BETWEEN 1 AND 100),created_at timestamptz NOT NULL,updated_at timestamptz NOT NULL,
 UNIQUE(id,matter_id,firm_id),FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id)
);
CREATE TABLE workbench.matter_note_sources (
 note_id uuid NOT NULL REFERENCES workbench.matter_notes(id),document_version_id uuid NOT NULL REFERENCES workbench.document_versions(id),
 extraction_version_id uuid NOT NULL,metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),PRIMARY KEY(note_id,document_version_id),
 FOREIGN KEY(extraction_version_id,document_version_id) REFERENCES workbench.extraction_versions(id,document_version_id),
 CHECK((metadata->>'documentVersionId')::uuid IS NOT DISTINCT FROM document_version_id),
 CHECK((metadata->>'extractionVersionId')::uuid IS NOT DISTINCT FROM extraction_version_id),
 CHECK((metadata->>'documentContentSha256' ~ '^[a-f0-9]{64}$') IS TRUE),CHECK((metadata->>'extractionTextSha256' ~ '^[a-f0-9]{64}$') IS TRUE)
);
CREATE TABLE workbench.matter_note_versions (
 note_id uuid NOT NULL REFERENCES workbench.matter_notes(id),version integer NOT NULL CHECK(version BETWEEN 1 AND 100),
 metadata jsonb NOT NULL CHECK(jsonb_typeof(metadata)='object'),PRIMARY KEY(note_id,version),
 CHECK((metadata->>'noteId')::uuid IS NOT DISTINCT FROM note_id),CHECK((metadata->>'version')::integer IS NOT DISTINCT FROM version)
);
CREATE TABLE workbench.matter_note_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id),operation_id uuid NOT NULL,note_id uuid NOT NULL,
 applied_version integer NOT NULL,request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(actor_id,operation_id),FOREIGN KEY(note_id,applied_version) REFERENCES workbench.matter_note_versions(note_id,version)
);
${['matter_note_sources', 'matter_note_versions', 'matter_note_operations'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
CREATE FUNCTION workbench.protect_matter_note() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['latest_version','updated_at']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['latest_version','updated_at']) OR NEW.latest_version<>OLD.latest_version+1
 THEN RAISE EXCEPTION 'Immutable matter note identity' USING ERRCODE='55000';END IF;RETURN NEW;
END;$$;
CREATE TRIGGER protected_matter_note BEFORE UPDATE OR DELETE ON workbench.matter_notes FOR EACH ROW EXECUTE FUNCTION workbench.protect_matter_note();
CREATE FUNCTION workbench.validate_matter_note_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; n workbench.matter_notes;
BEGIN
 IF TG_TABLE_NAME='matter_notes' THEN target=NEW.id;ELSE target=NEW.note_id;END IF;
 SELECT * INTO n FROM workbench.matter_notes WHERE id=target;
 IF NOT EXISTS(SELECT 1 FROM workbench.matter_note_versions v WHERE v.note_id=target AND v.version=n.latest_version)
 OR (SELECT count(*) FROM workbench.matter_note_versions v WHERE v.note_id=target)<>n.latest_version
 OR EXISTS(SELECT 1 FROM workbench.matter_note_sources s JOIN workbench.document_versions d ON d.id=s.document_version_id JOIN workbench.extraction_versions e ON e.id=s.extraction_version_id WHERE s.note_id=target AND (d.matter_id<>n.matter_id OR d.firm_id<>n.firm_id OR s.metadata->>'documentContentSha256' IS DISTINCT FROM d.metadata->>'contentSha256' OR s.metadata->>'extractionTextSha256' IS DISTINCT FROM e.metadata->>'textSha256'))
 OR EXISTS(SELECT 1 FROM workbench.matter_note_versions v WHERE v.note_id=target AND (
 NOT EXISTS(SELECT 1 FROM workbench.matter_note_operations o WHERE o.note_id=v.note_id AND o.applied_version=v.version)
 OR NOT EXISTS(SELECT 1 FROM workbench.outbox o WHERE o.aggregate_id=v.note_id AND o.event_type='matter-note-saved' AND (o.payload->>'version')::integer=v.version)
 OR (v.metadata->>'matterId')::uuid IS DISTINCT FROM n.matter_id
 OR jsonb_array_length(v.metadata->'sources')<>(SELECT count(*) FROM workbench.matter_note_sources s WHERE s.note_id=target)
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v.metadata->'sources') binding WHERE NOT EXISTS(SELECT 1 FROM workbench.matter_note_sources s WHERE s.note_id=target AND s.metadata=binding))
 OR (v.metadata->'origin'<>'null'::jsonb AND NOT EXISTS(SELECT 1 FROM workbench.matter_assistant_results r JOIN workbench.matter_assistant_runs j ON j.id=r.run_id WHERE r.id=(v.metadata->'origin'->>'resultId')::uuid AND r.run_id=(v.metadata->'origin'->>'runId')::uuid AND j.matter_id=n.matter_id AND j.firm_id=n.firm_id AND r.metadata->>'outcome'='answered' AND r.metadata->>'contentSha256'=v.metadata->'origin'->>'resultContentSha256' AND r.metadata->'sources'=v.metadata->'sources' AND r.metadata->'spans'=v.metadata->'origin'->'spans' AND r.metadata->>'question'=v.metadata->'origin'->>'question' AND r.metadata->>'answer'=v.metadata->'origin'->>'answer'))
 OR v.metadata->'sources' IS DISTINCT FROM (SELECT metadata->'sources' FROM workbench.matter_note_versions WHERE note_id=target AND version=1)
 OR v.metadata->'origin' IS DISTINCT FROM (SELECT metadata->'origin' FROM workbench.matter_note_versions WHERE note_id=target AND version=1)))
 THEN RAISE EXCEPTION 'Incomplete matter note journal' USING ERRCODE='23514';END IF;RETURN NULL;
END;$$;
${['matter_notes', 'matter_note_sources', 'matter_note_versions', 'matter_note_operations'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_journal AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_matter_note_journal();`).join('\n')}
`;
