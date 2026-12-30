import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { DEVELOPMENT_PRINCIPAL_ID } from '../development-identity.js';
import { transaction } from '../infrastructure/postgres/repository.js';

// Owner-only Compose setup. The HTTP role cannot modify principals, passwords or operator codes.
export async function prepareAccounts(owner: Pool) {
  await transaction(owner, async (db) => {
    const current = await db.query(
      'SELECT id FROM workbench.firms WHERE active AND id=(SELECT firm_id FROM workbench.principals WHERE id=$1 AND active) AND (SELECT count(*) FROM workbench.firms)=1',
      [DEVELOPMENT_PRINCIPAL_ID],
    );
    if (!current.rowCount) throw new Error('Expected one local workspace.');
    await db.query(`
      CREATE SCHEMA IF NOT EXISTS legal_preview;
      REVOKE ALL ON SCHEMA legal_preview FROM PUBLIC;
      GRANT USAGE ON SCHEMA legal_preview TO legal_workbench_app;
      CREATE TABLE IF NOT EXISTS legal_preview.firm (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
        administrator uuid NOT NULL UNIQUE REFERENCES workbench.principals(id)
      );
      CREATE TABLE IF NOT EXISTS legal_preview.accounts (
        principal uuid PRIMARY KEY REFERENCES workbench.principals(id),
        email text UNIQUE NOT NULL,
        password_hash text NOT NULL
      );
      CREATE TABLE IF NOT EXISTS legal_preview.operator_codes (
        purpose text NOT NULL CHECK(purpose IN ('setup','reset')),
        email text NOT NULL,
        digest text UNIQUE NOT NULL,
        expires timestamptz NOT NULL,
        PRIMARY KEY(purpose,email)
      );
      CREATE TABLE IF NOT EXISTS legal_preview.invitations (
        email text PRIMARY KEY, digest text UNIQUE NOT NULL,
        expires timestamptz NOT NULL
      );
      GRANT SELECT ON legal_preview.accounts, legal_preview.firm TO legal_workbench_app;
      GRANT SELECT, INSERT, UPDATE, DELETE ON legal_preview.invitations TO legal_workbench_app;

      CREATE OR REPLACE FUNCTION legal_preview.redeem(
        action text, address text, digest_in text, password_in text, person text, firm_name text
      ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
      DECLARE
        actor uuid;
        admin_id CONSTANT uuid := '${DEVELOPMENT_PRINCIPAL_ID}';
      BEGIN
        IF action='join' THEN
          DELETE FROM legal_preview.invitations
          WHERE digest=digest_in AND email=address AND expires>clock_timestamp();
          IF NOT FOUND OR NOT EXISTS (SELECT FROM legal_preview.firm)
            OR EXISTS (SELECT FROM legal_preview.accounts WHERE email=address) THEN RETURN NULL; END IF;
          actor := gen_random_uuid();
          INSERT INTO workbench.principals(id,firm_id,display_name)
            SELECT actor, firm_id, person FROM workbench.principals WHERE id=admin_id;
        ELSIF action IN ('setup','reset') THEN
          DELETE FROM legal_preview.operator_codes
          WHERE purpose=action AND digest=digest_in AND expires>clock_timestamp()
            AND email=CASE WHEN action='setup' THEN '' ELSE address END;
          IF NOT FOUND THEN RETURN NULL; END IF;
          IF action='setup' THEN
            IF EXISTS (SELECT FROM legal_preview.firm) THEN RETURN NULL; END IF;
            actor := admin_id;
            INSERT INTO legal_preview.firm(name,administrator) VALUES(firm_name,actor);
            UPDATE workbench.principals SET display_name=person WHERE id=actor;
          ELSE
            UPDATE legal_preview.accounts SET password_hash=password_in
              WHERE email=address RETURNING principal INTO actor;
            IF NOT FOUND THEN RETURN NULL; END IF;
          END IF;
          DELETE FROM workbench.authentication_sessions WHERE principal_id=actor;
        ELSE RETURN NULL;
        END IF;
        IF action <> 'reset' THEN
          INSERT INTO legal_preview.accounts(principal,email,password_hash) VALUES(actor,address,password_in);
        END IF;
        INSERT INTO workbench.identity_admin_audit(id,operator_label,operation,identifiers)
          VALUES(gen_random_uuid(),'local preview','account.' || action,jsonb_build_object('principalId',actor));
        RETURN actor;
      END $$;
      REVOKE ALL ON FUNCTION legal_preview.redeem(text,text,text,text,text,text) FROM PUBLIC;
      GRANT EXECUTE ON FUNCTION legal_preview.redeem(text,text,text,text,text,text) TO legal_workbench_app;
    `);
  });
}

export async function issueOperatorCode(owner: Pool, email?: string) {
  const code = randomBytes(24).toString('base64url');
  const address = email?.trim().toLowerCase() ?? '';
  const issued = await owner.query(
    `INSERT INTO legal_preview.operator_codes(purpose,email,digest,expires)
     SELECT $1::text,$2::text,$3,clock_timestamp()+interval '15 minutes'
     WHERE ($1='setup' AND NOT EXISTS (SELECT FROM legal_preview.firm))
        OR ($1='reset' AND EXISTS (SELECT FROM legal_preview.accounts WHERE email=$2))
     ON CONFLICT(purpose,email) DO UPDATE SET digest=excluded.digest,expires=excluded.expires`,
    [
      email === undefined ? 'setup' : 'reset',
      address,
      createHash('sha256').update(code).digest('hex'),
    ],
  );
  if (!issued.rowCount) throw new Error('No matching setup or recovery request.');
  return code;
}
