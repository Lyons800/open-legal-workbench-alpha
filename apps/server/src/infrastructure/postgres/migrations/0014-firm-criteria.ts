/** Source-free firm criteria, explicit local publisher policy, and immutable matter adoption. */
export const firmCriteriaMigration = `
CREATE TABLE workbench.criteria_library_publishers (
 principal_id uuid PRIMARY KEY, firm_id uuid NOT NULL, active boolean NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 FOREIGN KEY(principal_id,firm_id) REFERENCES workbench.principals(id,firm_id)
);
CREATE TABLE workbench.criteria_library_publisher_audit (
 id uuid PRIMARY KEY, principal_id uuid NOT NULL, firm_id uuid NOT NULL,
 revision integer NOT NULL, active boolean NOT NULL, operator text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(principal_id,revision), FOREIGN KEY(principal_id,firm_id) REFERENCES workbench.principals(id,firm_id),
 CHECK(length(operator) BETWEEN 1 AND 180)
);
CREATE TRIGGER immutable_criteria_library_publisher_audit BEFORE UPDATE OR DELETE ON workbench.criteria_library_publisher_audit FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE FUNCTION workbench.lock_criteria_library_publisher(actor uuid) RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT g.firm_id FROM workbench.criteria_library_publishers g
 JOIN workbench.principals p ON p.id=g.principal_id AND p.firm_id=g.firm_id AND p.active
 JOIN workbench.firms f ON f.id=g.firm_id AND f.active
 WHERE g.principal_id=actor AND g.active FOR SHARE OF g,p,f
$$;
REVOKE ALL ON FUNCTION workbench.lock_criteria_library_publisher(uuid) FROM PUBLIC;
CREATE TABLE workbench.firm_criteria_items (
 id uuid PRIMARY KEY, firm_id uuid NOT NULL REFERENCES workbench.firms(id),
 revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),
 created_by uuid NOT NULL, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
 UNIQUE(id,firm_id), FOREIGN KEY(created_by,firm_id) REFERENCES workbench.principals(id,firm_id)
);
CREATE TABLE workbench.firm_criteria_versions (
 item_id uuid NOT NULL, firm_id uuid NOT NULL, version integer NOT NULL CHECK(version BETWEEN 1 AND 30),
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'), created_by uuid NOT NULL,
 operation_id uuid NOT NULL, metadata jsonb NOT NULL,
 PRIMARY KEY(item_id,version), UNIQUE(item_id,version,digest),
 FOREIGN KEY(item_id,firm_id) REFERENCES workbench.firm_criteria_items(id,firm_id),
 FOREIGN KEY(created_by,firm_id) REFERENCES workbench.principals(id,firm_id),
 CHECK(jsonb_typeof(metadata)='object'), CHECK(metadata->'sourceDocuments' IS NOT DISTINCT FROM '[]'::jsonb),
 CHECK(metadata->>'authorship' IS NOT DISTINCT FROM 'independently-authored-source-free'),
 CHECK((metadata->>'itemId')::uuid IS NOT DISTINCT FROM item_id),
 CHECK((metadata->>'firmId')::uuid IS NOT DISTINCT FROM firm_id),
 CHECK((metadata->>'version')::integer IS NOT DISTINCT FROM version),
 CHECK(metadata->>'sha256' IS NOT DISTINCT FROM digest),
 CHECK((metadata->>'createdBy')::uuid IS NOT DISTINCT FROM created_by)
);
CREATE TABLE workbench.firm_criteria_publication_events (
 item_id uuid NOT NULL REFERENCES workbench.firm_criteria_items(id), revision integer NOT NULL CHECK(revision BETWEEN 1 AND 100),
 version integer NOT NULL, digest text NOT NULL, status text NOT NULL CHECK(status IN ('published','withdrawn')),
 note text NOT NULL, actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 created_at timestamptz NOT NULL, PRIMARY KEY(item_id,revision),
 UNIQUE(item_id,version,status), UNIQUE(item_id,revision,actor_id,operation_id),
 FOREIGN KEY(item_id,version,digest) REFERENCES workbench.firm_criteria_versions(item_id,version,digest),
 CHECK((status='published' AND note='') OR(status='withdrawn' AND length(btrim(note))>0))
);
CREATE TABLE workbench.firm_criteria_operations (
 actor_id uuid NOT NULL REFERENCES workbench.principals(id), operation_id uuid NOT NULL,
 item_id uuid NOT NULL, applied_revision integer NOT NULL, version integer NOT NULL,
 digest text NOT NULL, request_sha256 text NOT NULL CHECK(request_sha256 ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(actor_id,operation_id),
 FOREIGN KEY(item_id,applied_revision,actor_id,operation_id) REFERENCES workbench.firm_criteria_publication_events(item_id,revision,actor_id,operation_id),
 FOREIGN KEY(item_id,version,digest) REFERENCES workbench.firm_criteria_versions(item_id,version,digest)
);
CREATE TABLE workbench.criteria_library_adoptions (
 criteria_set_id uuid PRIMARY KEY, matter_id uuid NOT NULL, firm_id uuid NOT NULL,
 criteria_version integer NOT NULL CHECK(criteria_version=1), criteria_digest text NOT NULL,
 item_id uuid NOT NULL, item_version integer NOT NULL, item_digest text NOT NULL,
 adopted_by uuid NOT NULL, operation_id uuid NOT NULL, adopted_at timestamptz NOT NULL,
 metadata jsonb NOT NULL,
 FOREIGN KEY(criteria_set_id,matter_id,firm_id) REFERENCES workbench.review_criteria_sets(id,matter_id,firm_id),
 FOREIGN KEY(criteria_set_id,criteria_version,criteria_digest) REFERENCES workbench.review_criteria_versions(criteria_set_id,version,digest),
 FOREIGN KEY(criteria_set_id,criteria_version,adopted_by,operation_id) REFERENCES workbench.review_criteria_versions(criteria_set_id,version,created_by,operation_id),
 FOREIGN KEY(item_id,firm_id) REFERENCES workbench.firm_criteria_items(id,firm_id),
 FOREIGN KEY(item_id,item_version,item_digest) REFERENCES workbench.firm_criteria_versions(item_id,version,digest),
 FOREIGN KEY(adopted_by,firm_id) REFERENCES workbench.principals(id,firm_id),
 UNIQUE(adopted_by,operation_id), CHECK(jsonb_typeof(metadata)='object'),
 CHECK((metadata->>'criteriaSetId')::uuid IS NOT DISTINCT FROM criteria_set_id),
 CHECK((metadata->>'matterId')::uuid IS NOT DISTINCT FROM matter_id),
 CHECK((metadata->>'firmId')::uuid IS NOT DISTINCT FROM firm_id),
 CHECK((metadata->>'criteriaVersion')::integer IS NOT DISTINCT FROM criteria_version),
 CHECK(metadata->>'criteriaSha256' IS NOT DISTINCT FROM criteria_digest),
 CHECK((metadata->>'itemId')::uuid IS NOT DISTINCT FROM item_id),
 CHECK((metadata->>'itemVersion')::integer IS NOT DISTINCT FROM item_version),
 CHECK(metadata->>'itemSha256' IS NOT DISTINCT FROM item_digest),
 CHECK((metadata->>'adoptedBy')::uuid IS NOT DISTINCT FROM adopted_by),
 CHECK((metadata->>'adoptedAt')::timestamptz IS NOT DISTINCT FROM adopted_at)
);
CREATE FUNCTION workbench.validate_firm_criteria_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; head integer; count_events integer; last_revision integer;
BEGIN
 IF TG_TABLE_NAME='firm_criteria_items' THEN target=NEW.id; ELSE target=NEW.item_id; END IF;
 SELECT revision INTO head FROM workbench.firm_criteria_items WHERE id=target;
 SELECT count(*),max(revision) INTO count_events,last_revision FROM workbench.firm_criteria_publication_events WHERE item_id=target;
 IF head IS DISTINCT FROM count_events OR head IS DISTINCT FROM last_revision
 OR (SELECT count(*) FROM workbench.firm_criteria_versions WHERE item_id=target) IS DISTINCT FROM (SELECT max(version) FROM workbench.firm_criteria_versions WHERE item_id=target)::bigint
 OR EXISTS(SELECT 1 FROM workbench.firm_criteria_versions v WHERE v.item_id=target AND NOT EXISTS(SELECT 1 FROM workbench.firm_criteria_publication_events e WHERE e.item_id=v.item_id AND e.version=v.version AND e.digest=v.digest AND e.status='published' AND e.actor_id=v.created_by AND e.operation_id=v.operation_id AND e.created_at=(v.metadata->>'createdAt')::timestamptz))
 OR EXISTS(SELECT 1 FROM workbench.firm_criteria_publication_events e JOIN workbench.firm_criteria_items i ON i.id=e.item_id JOIN workbench.principals p ON p.id=e.actor_id WHERE e.item_id=target AND (p.firm_id<>i.firm_id OR NOT EXISTS(SELECT 1 FROM workbench.firm_criteria_operations o WHERE o.item_id=e.item_id AND o.applied_revision=e.revision AND o.actor_id=e.actor_id AND o.operation_id=e.operation_id AND o.version=e.version AND o.digest=e.digest) OR NOT EXISTS(SELECT 1 FROM workbench.outbox o WHERE o.aggregate_id=e.item_id AND (o.payload->>'operationId')::uuid=e.operation_id AND (o.payload->>'principalId')::uuid=e.actor_id AND (o.payload->>'revision')::integer=e.revision)))
 OR EXISTS(SELECT 1 FROM workbench.firm_criteria_publication_events e WHERE e.item_id=target AND e.status='withdrawn' AND NOT EXISTS(SELECT 1 FROM workbench.firm_criteria_publication_events p WHERE p.item_id=e.item_id AND p.version=e.version AND p.status='published' AND p.revision<e.revision))
 THEN RAISE EXCEPTION 'Firm criteria history is incomplete' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
${['firm_criteria_items', 'firm_criteria_versions', 'firm_criteria_publication_events'].map((table) => `CREATE CONSTRAINT TRIGGER exact_${table}_history AFTER INSERT OR UPDATE ON workbench.${table} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_firm_criteria_history();`).join('\n')}
CREATE FUNCTION workbench.protect_firm_criteria_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR ROW(NEW.id,NEW.firm_id,NEW.created_by,NEW.created_at) IS DISTINCT FROM ROW(OLD.id,OLD.firm_id,OLD.created_by,OLD.created_at) OR NEW.revision<>OLD.revision+1 THEN RAISE EXCEPTION 'Immutable firm criteria identity' USING ERRCODE='55000'; END IF; RETURN NEW;
END; $$;
CREATE TRIGGER protected_firm_criteria_item BEFORE UPDATE OR DELETE ON workbench.firm_criteria_items FOR EACH ROW EXECUTE FUNCTION workbench.protect_firm_criteria_item();
${['firm_criteria_versions', 'firm_criteria_publication_events', 'firm_criteria_operations', 'criteria_library_adoptions'].map((table) => `CREATE TRIGGER immutable_${table} BEFORE UPDATE OR DELETE ON workbench.${table} FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();`).join('\n')}
CREATE INDEX firm_criteria_by_firm ON workbench.firm_criteria_items(firm_id,updated_at DESC,id);
CREATE FUNCTION workbench.validate_criteria_library_adoption() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE local_version jsonb; published_version jsonb;
BEGIN
 SELECT metadata INTO local_version FROM workbench.review_criteria_versions WHERE criteria_set_id=NEW.criteria_set_id AND version=1;
 SELECT metadata INTO published_version FROM workbench.firm_criteria_versions WHERE item_id=NEW.item_id AND version=NEW.item_version;
 IF local_version->'sourceDocuments' IS DISTINCT FROM '[]'::jsonb
 OR (local_version->>'createdBy')::uuid IS DISTINCT FROM NEW.adopted_by
 OR (local_version->>'createdAt')::timestamptz IS DISTINCT FROM NEW.adopted_at
 OR local_version->'title' IS DISTINCT FROM published_version->'title'
 OR local_version->'instructions' IS DISTINCT FROM published_version->'instructions'
 OR local_version->'provenance' IS DISTINCT FROM published_version->'provenance'
 OR local_version->'criteria' IS DISTINCT FROM published_version->'criteria'
 OR NOT EXISTS(SELECT 1 FROM workbench.review_table_operations o WHERE o.criteria_set_id=NEW.criteria_set_id AND o.actor_id=NEW.adopted_by AND o.operation_id=NEW.operation_id AND o.applied_revision=1)
 THEN RAISE EXCEPTION 'Library adoption must bind the exact local snapshot' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END; $$;
CREATE CONSTRAINT TRIGGER exact_criteria_library_adoption AFTER INSERT ON workbench.criteria_library_adoptions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION workbench.validate_criteria_library_adoption();
`;
