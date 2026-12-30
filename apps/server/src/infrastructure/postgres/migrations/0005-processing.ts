/** Processing permission is separate from source reading and bound to an exact profile fingerprint. */
export const processingMigration = `
CREATE TABLE workbench.processing_policy_revisions (
  firm_id uuid PRIMARY KEY REFERENCES workbench.firms(id),
  revision bigint NOT NULL CHECK (revision BETWEEN 0 AND 9007199254740991),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE workbench.processing_profile_approvals (
  firm_id uuid NOT NULL REFERENCES workbench.processing_policy_revisions(firm_id),
  profile_id text COLLATE "C" NOT NULL CHECK (length(profile_id) <= 64 AND profile_id ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
  configuration_sha256 text COLLATE "C" NOT NULL CHECK (configuration_sha256 ~ '^[a-f0-9]{64}$'),
  active boolean NOT NULL,
  PRIMARY KEY(firm_id,profile_id,configuration_sha256)
);
CREATE TABLE workbench.matter_processing_grants (
  firm_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  profile_id text COLLATE "C" NOT NULL,
  configuration_sha256 text COLLATE "C" NOT NULL,
  active boolean NOT NULL,
  PRIMARY KEY(firm_id,matter_id,principal_id,profile_id,configuration_sha256),
  FOREIGN KEY(matter_id,firm_id) REFERENCES workbench.matters(id,firm_id),
  FOREIGN KEY(principal_id,firm_id) REFERENCES workbench.principals(id,firm_id),
  FOREIGN KEY(firm_id,profile_id,configuration_sha256)
    REFERENCES workbench.processing_profile_approvals(firm_id,profile_id,configuration_sha256)
);
CREATE TABLE workbench.source_processing_grants (
  firm_id uuid NOT NULL,
  matter_id uuid NOT NULL,
  document_version_id uuid NOT NULL,
  profile_id text COLLATE "C" NOT NULL,
  configuration_sha256 text COLLATE "C" NOT NULL,
  active boolean NOT NULL,
  PRIMARY KEY(firm_id,matter_id,document_version_id,profile_id,configuration_sha256),
  FOREIGN KEY(document_version_id,matter_id,firm_id) REFERENCES workbench.document_versions(id,matter_id,firm_id),
  FOREIGN KEY(firm_id,profile_id,configuration_sha256)
    REFERENCES workbench.processing_profile_approvals(firm_id,profile_id,configuration_sha256)
);
CREATE TABLE workbench.processing_admin_audit (
  id uuid PRIMARY KEY,
  firm_id uuid NOT NULL REFERENCES workbench.firms(id),
  policy_revision bigint NOT NULL CHECK (policy_revision BETWEEN 1 AND 9007199254740991),
  operator_label text COLLATE "C" NOT NULL CHECK (length(btrim(operator_label)) BETWEEN 1 AND 180 AND operator_label !~ '[[:cntrl:]]'),
  operation text NOT NULL CHECK (operation IN ('profile.active-set','matter.active-set','source.active-set')),
  identifiers jsonb NOT NULL CHECK (jsonb_typeof(identifiers)='object'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE(firm_id,policy_revision)
);
CREATE TRIGGER immutable_processing_audit BEFORE UPDATE OR DELETE ON workbench.processing_admin_audit
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();

-- The application may lock policy for a coherent current check, but cannot create/approve/revoke it.
-- Lock order matches the operator transaction: firm, then epoch, then authorization rows.
CREATE FUNCTION workbench.lock_processing_policy(target_firm uuid) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE current_revision bigint;
BEGIN
  PERFORM 1 FROM workbench.firms WHERE id=target_firm FOR SHARE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT revision INTO current_revision FROM workbench.processing_policy_revisions
    WHERE firm_id=target_firm FOR SHARE;
  RETURN current_revision;
END;
$$;
REVOKE ALL ON FUNCTION workbench.lock_processing_policy(uuid) FROM PUBLIC;
`;
