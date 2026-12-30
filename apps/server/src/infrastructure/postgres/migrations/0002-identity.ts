export const identityMigration = `
CREATE TABLE workbench.external_identities (
  issuer text NOT NULL CHECK (length(issuer) BETWEEN 1 AND 2048),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  principal_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (issuer, subject),
  UNIQUE (issuer, subject, principal_id, firm_id),
  FOREIGN KEY (principal_id, firm_id) REFERENCES workbench.principals(id, firm_id)
);
CREATE TABLE workbench.oidc_transactions (
  state_sha256 text PRIMARY KEY CHECK (state_sha256 ~ '^[a-f0-9]{64}$'),
  correlation_sha256 text NOT NULL CHECK (correlation_sha256 ~ '^[a-f0-9]{64}$'),
  issuer text NOT NULL,
  redirect_uri text NOT NULL,
  nonce text NOT NULL,
  code_verifier text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '5 minutes'
);
CREATE INDEX oidc_transactions_expiry ON workbench.oidc_transactions(expires_at);
CREATE TABLE workbench.authentication_sessions (
  token_sha256 text PRIMARY KEY CHECK (token_sha256 ~ '^[a-f0-9]{64}$'),
  principal_id uuid NOT NULL,
  firm_id uuid NOT NULL,
  mode text NOT NULL CHECK (mode IN ('oidc', 'local-development')),
  issuer text,
  subject text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  absolute_expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '8 hours',
  idle_expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '30 minutes',
  CHECK ((mode = 'oidc' AND issuer IS NOT NULL AND subject IS NOT NULL) OR
    (mode = 'local-development' AND issuer IS NULL AND subject IS NULL)),
  FOREIGN KEY (principal_id, firm_id) REFERENCES workbench.principals(id, firm_id),
  FOREIGN KEY (issuer, subject, principal_id, firm_id)
    REFERENCES workbench.external_identities(issuer, subject, principal_id, firm_id)
);
CREATE INDEX authentication_sessions_principal ON workbench.authentication_sessions(principal_id);
CREATE INDEX authentication_sessions_expiry ON workbench.authentication_sessions(absolute_expires_at);
CREATE TABLE workbench.identity_admin_audit (
  id uuid PRIMARY KEY,
  operator_label text NOT NULL CHECK (length(btrim(operator_label)) > 0),
  operation text NOT NULL,
  identifiers jsonb NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TRIGGER immutable_identity_audit BEFORE UPDATE OR DELETE ON workbench.identity_admin_audit
  FOR EACH ROW EXECUTE FUNCTION workbench.reject_immutable_change();
CREATE FUNCTION workbench.lock_external_identity(target_issuer text, target_subject text)
RETURNS TABLE (principal_id uuid, firm_id uuid, display_name text)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT p.id, p.firm_id, p.display_name FROM workbench.external_identities e
  JOIN workbench.principals p ON p.id = e.principal_id AND p.firm_id = e.firm_id AND p.active
  JOIN workbench.firms f ON f.id = p.firm_id AND f.active
  WHERE e.issuer = target_issuer AND e.subject = target_subject AND e.active
  FOR SHARE OF e, p, f
$$;
REVOKE ALL ON FUNCTION workbench.lock_external_identity(text, text) FROM PUBLIC;
`;
