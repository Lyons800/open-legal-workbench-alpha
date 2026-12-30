import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type {
  AuthenticatedSession,
  IdentityPrincipal,
  IdentityStore,
  LoginTransaction,
} from '../../modules/identity/index.js';
import { transaction } from './repository.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const hash = /^[a-f0-9]{64}$/;
function validateHash(value: string): void {
  if (!hash.test(value)) throw new TypeError('Invalid authentication token digest');
}
function validateOperator(operator: string): void {
  if (!operator.trim() || operator.length > 180)
    throw new TypeError('An explicit operator label is required');
}
interface SessionRow {
  principal_id: string;
  firm_id: string;
  display_name: string;
  mode: AuthenticatedSession['mode'];
  absolute_expires_at: Date;
}
function session(row: SessionRow): AuthenticatedSession {
  return Object.freeze({
    principal: Object.freeze({
      id: row.principal_id,
      firmId: row.firm_id,
      displayName: row.display_name,
    }),
    mode: row.mode,
    expiresAt: row.absolute_expires_at.toISOString(),
  });
}
async function audit(
  client: PoolClient,
  operator: string,
  operation: string,
  identifiers: object,
): Promise<void> {
  await client.query(
    'INSERT INTO workbench.identity_admin_audit(id, operator_label, operation, identifiers) VALUES ($1, $2, $3, $4::jsonb)',
    [randomUUID(), operator, operation, JSON.stringify(identifiers)],
  );
}

export class IdentityRepository implements IdentityStore {
  constructor(private readonly pool: Pool) {}

  async provisionPrincipal(
    input: { id: string; firmId: string; displayName: string; createFirm?: boolean },
    operator: string,
  ): Promise<IdentityPrincipal> {
    validateOperator(operator);
    const accepted = { ...input };
    if (
      !uuid.test(accepted.id) ||
      !uuid.test(accepted.firmId) ||
      !accepted.displayName.trim() ||
      [...accepted.displayName].length > 180
    )
      throw new TypeError('Invalid principal provisioning');
    return transaction(this.pool, async (client) => {
      if (accepted.createFirm === true)
        await client.query('INSERT INTO workbench.firms(id) VALUES ($1) ON CONFLICT DO NOTHING', [
          accepted.firmId,
        ]);
      const firm = await client.query(
        'SELECT 1 FROM workbench.firms WHERE id = $1 AND active FOR SHARE',
        [accepted.firmId],
      );
      if (!firm.rowCount) throw new Error('An active firm must exist or be explicitly created');
      const existing = await client.query<{ firm_id: string; display_name: string }>(
        'SELECT firm_id, display_name FROM workbench.principals WHERE id = $1',
        [accepted.id],
      );
      if (existing.rows[0]) {
        if (
          existing.rows[0].firm_id !== accepted.firmId ||
          existing.rows[0].display_name !== accepted.displayName
        )
          throw new Error('Principal identity already exists with different attributes');
      } else {
        await client.query(
          'INSERT INTO workbench.principals(id, firm_id, display_name) VALUES ($1, $2, $3)',
          [accepted.id, accepted.firmId, accepted.displayName],
        );
        await audit(client, operator, 'principal.provisioned', {
          principalId: accepted.id,
          firmId: accepted.firmId,
        });
      }
      return Object.freeze({
        id: accepted.id,
        firmId: accepted.firmId,
        displayName: accepted.displayName,
      });
    });
  }

  async linkExternalIdentity(
    input: { issuer: string; subject: string; principalId: string; firmId: string },
    operator: string,
  ): Promise<void> {
    validateOperator(operator);
    const accepted = { ...input };
    if (
      !accepted.issuer ||
      accepted.issuer.length > 2048 ||
      !accepted.subject ||
      accepted.subject.length > 255 ||
      !uuid.test(accepted.principalId) ||
      !uuid.test(accepted.firmId)
    )
      throw new TypeError('Invalid external identity mapping');
    const issuer = new URL(accepted.issuer);
    if (
      issuer.username ||
      issuer.password ||
      issuer.search ||
      issuer.hash ||
      !['https:', 'http:'].includes(issuer.protocol)
    )
      throw new TypeError('Invalid issuer identifier');
    return transaction(this.pool, async (client) => {
      const principal = await client.query(
        'SELECT p.id FROM workbench.principals p JOIN workbench.firms f ON f.id = p.firm_id WHERE p.id = $1 AND p.firm_id = $2 AND p.active AND f.active FOR SHARE OF p, f',
        [accepted.principalId, accepted.firmId],
      );
      if (!principal.rowCount)
        throw new Error('An active principal in the specified firm must already exist');
      const existing = await client.query<{
        principal_id: string;
        firm_id: string;
        active: boolean;
      }>(
        'SELECT principal_id, firm_id, active FROM workbench.external_identities WHERE issuer = $1 AND subject = $2',
        [accepted.issuer, accepted.subject],
      );
      if (existing.rows[0]) {
        if (
          existing.rows[0].principal_id !== accepted.principalId ||
          existing.rows[0].firm_id !== accepted.firmId ||
          !existing.rows[0].active
        )
          throw new Error(
            'External identity is already mapped or revoked; it cannot be silently reassigned',
          );
        return;
      }
      await client.query(
        'INSERT INTO workbench.external_identities(issuer, subject, principal_id, firm_id) VALUES ($1, $2, $3, $4)',
        [accepted.issuer, accepted.subject, accepted.principalId, accepted.firmId],
      );
      await audit(client, operator, 'external-identity.linked', accepted);
    });
  }

  async setPrincipalActive(principalId: string, active: boolean, operator: string): Promise<void> {
    validateOperator(operator);
    await transaction(this.pool, async (client) => {
      const result = await client.query(
        'UPDATE workbench.principals SET active = $2 WHERE id = $1',
        [principalId, active],
      );
      if (result.rowCount !== 1) throw new Error('Principal does not exist');
      if (!active)
        await client.query(
          'DELETE FROM workbench.authentication_sessions WHERE principal_id = $1',
          [principalId],
        );
      await audit(client, operator, 'principal.active-set', { principalId, active });
    });
  }
  async setFirmActive(firmId: string, active: boolean, operator: string): Promise<void> {
    validateOperator(operator);
    await transaction(this.pool, async (client) => {
      const result = await client.query('UPDATE workbench.firms SET active = $2 WHERE id = $1', [
        firmId,
        active,
      ]);
      if (result.rowCount !== 1) throw new Error('Firm does not exist');
      if (!active)
        await client.query('DELETE FROM workbench.authentication_sessions WHERE firm_id = $1', [
          firmId,
        ]);
      await audit(client, operator, 'firm.active-set', { firmId, active });
    });
  }
  async setExternalIdentityActive(
    issuer: string,
    subject: string,
    active: boolean,
    operator: string,
  ): Promise<void> {
    validateOperator(operator);
    await transaction(this.pool, async (client) => {
      const result = await client.query(
        'UPDATE workbench.external_identities SET active = $3 WHERE issuer = $1 AND subject = $2',
        [issuer, subject, active],
      );
      if (result.rowCount !== 1) throw new Error('External identity does not exist');
      if (!active)
        await client.query(
          'DELETE FROM workbench.authentication_sessions WHERE issuer = $1 AND subject = $2',
          [issuer, subject],
        );
      await audit(client, operator, 'external-identity.active-set', { issuer, subject, active });
    });
  }

  async createLoginTransaction(input: LoginTransaction): Promise<{ expiresAt: string }> {
    validateHash(input.stateSha256);
    validateHash(input.correlationSha256);
    const result = await this.pool.query<{ expires_at: Date }>(
      'INSERT INTO workbench.oidc_transactions(state_sha256, correlation_sha256, issuer, redirect_uri, nonce, code_verifier) VALUES ($1, $2, $3, $4, $5, $6) RETURNING expires_at',
      [
        input.stateSha256,
        input.correlationSha256,
        input.issuer,
        input.redirectUri,
        input.nonce,
        input.codeVerifier,
      ],
    );
    return { expiresAt: result.rows[0]!.expires_at.toISOString() };
  }
  async consumeLoginTransaction(
    input: Pick<LoginTransaction, 'stateSha256' | 'correlationSha256' | 'issuer' | 'redirectUri'>,
  ): Promise<{ nonce: string; codeVerifier: string } | null> {
    validateHash(input.stateSha256);
    validateHash(input.correlationSha256);
    const result = await this.pool.query<{ nonce: string; code_verifier: string }>(
      'DELETE FROM workbench.oidc_transactions WHERE state_sha256 = $1 AND correlation_sha256 = $2 AND issuer = $3 AND redirect_uri = $4 AND expires_at > clock_timestamp() RETURNING nonce, code_verifier',
      [input.stateSha256, input.correlationSha256, input.issuer, input.redirectUri],
    );
    return result.rows[0]
      ? { nonce: result.rows[0].nonce, codeVerifier: result.rows[0].code_verifier }
      : null;
  }

  createOidcSession(input: {
    issuer: string;
    subject: string;
    tokenSha256: string;
    previousTokenSha256?: string;
  }): Promise<AuthenticatedSession | null> {
    validateHash(input.tokenSha256);
    return transaction(this.pool, async (client) => {
      const identity = await client.query<{
        principal_id: string;
        firm_id: string;
        display_name: string;
      }>('SELECT * FROM workbench.lock_external_identity($1, $2)', [input.issuer, input.subject]);
      const row = identity.rows[0];
      if (!row) return null;
      return this.insertSession(
        client,
        { ...row, mode: 'oidc' },
        input.tokenSha256,
        input.previousTokenSha256,
        input.issuer,
        input.subject,
      );
    });
  }
  createLocalSession(input: {
    principalId: string;
    tokenSha256: string;
    previousTokenSha256?: string;
  }): Promise<AuthenticatedSession | null> {
    validateHash(input.tokenSha256);
    return transaction(this.pool, async (client) => {
      const identity = await client.query<{
        principal_id: string;
        firm_id: string;
        display_name: string;
      }>(
        'SELECT p.id AS principal_id, p.firm_id, p.display_name FROM workbench.principals p WHERE p.id = $1 AND p.firm_id = workbench.lock_active_principal($1)',
        [input.principalId],
      );
      const row = identity.rows[0];
      if (!row) return null;
      return this.insertSession(
        client,
        { ...row, mode: 'local-development' },
        input.tokenSha256,
        input.previousTokenSha256,
      );
    });
  }
  private async insertSession(
    client: PoolClient,
    identity: Omit<SessionRow, 'absolute_expires_at'>,
    tokenSha256: string,
    previousTokenSha256?: string,
    issuer?: string,
    subject?: string,
  ): Promise<AuthenticatedSession> {
    const result = await client.query<{ absolute_expires_at: Date }>(
      'INSERT INTO workbench.authentication_sessions(token_sha256, principal_id, firm_id, mode, issuer, subject) VALUES ($1, $2, $3, $4, $5, $6) RETURNING absolute_expires_at',
      [
        tokenSha256,
        identity.principal_id,
        identity.firm_id,
        identity.mode,
        issuer ?? null,
        subject ?? null,
      ],
    );
    if (previousTokenSha256 && hash.test(previousTokenSha256))
      await client.query('DELETE FROM workbench.authentication_sessions WHERE token_sha256 = $1', [
        previousTokenSha256,
      ]);
    return session({ ...identity, absolute_expires_at: result.rows[0]!.absolute_expires_at });
  }
  async resolveSession(
    tokenSha256: string,
    scope: { mode: AuthenticatedSession['mode']; issuer?: string },
  ): Promise<AuthenticatedSession | null> {
    validateHash(tokenSha256);
    const result = await this.pool.query<SessionRow>(
      `UPDATE workbench.authentication_sessions s
      SET idle_expires_at = LEAST(s.absolute_expires_at, clock_timestamp() + interval '30 minutes')
      FROM workbench.principals p, workbench.firms f
      WHERE s.token_sha256 = $1 AND s.principal_id = p.id AND s.firm_id = p.firm_id
        AND s.mode = $2 AND s.issuer IS NOT DISTINCT FROM $3::text
        AND f.id = p.firm_id AND p.active AND f.active
        AND s.absolute_expires_at > clock_timestamp() AND s.idle_expires_at > clock_timestamp()
        AND (s.mode = 'local-development' OR EXISTS (SELECT 1 FROM workbench.external_identities e
          WHERE e.issuer = s.issuer AND e.subject = s.subject AND e.principal_id = p.id AND e.firm_id = f.id AND e.active))
      RETURNING p.id AS principal_id, p.firm_id, p.display_name, s.mode, s.absolute_expires_at`,
      [tokenSha256, scope.mode, scope.issuer ?? null],
    );
    return result.rows[0] ? session(result.rows[0]) : null;
  }
  async logoutSession(tokenSha256: string): Promise<void> {
    validateHash(tokenSha256);
    await this.pool.query('DELETE FROM workbench.authentication_sessions WHERE token_sha256 = $1', [
      tokenSha256,
    ]);
  }
}
