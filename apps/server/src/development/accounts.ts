import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Pool } from 'pg';
import { ApplicationError } from '../application/workbench.js';
import { IdentityRepository } from '../infrastructure/postgres/identity-repository.js';
import { transaction } from '../infrastructure/postgres/repository.js';

type Fields = Record<string, unknown>;
function input(value: unknown): Fields {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ApplicationError('INVALID_ACCOUNT', 400, 'Check your account details.');
  return value as Fields;
}
function emailOf(fields: Fields) {
  const email = typeof fields.email === 'string' ? fields.email.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))
    throw new ApplicationError('INVALID_EMAIL', 400, 'Enter a valid email address.');
  return email;
}
function nameOf(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120)
    throw new ApplicationError('INVALID_NAME', 400, 'Enter a name of up to 120 characters.');
  return value.trim();
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
// Keep old developer cookies and password-authenticated cookies in separate namespaces.
const sessionKey = (token: string) => digest('workbench-account-v1:' + token);
const refused = () =>
  new ApplicationError('INVALID_CREDENTIALS', 401, 'Check your email and password.');
const invalidCode = () =>
  new ApplicationError(
    'INVALID_CODE',
    400,
    'This code is invalid or expired. Request a new code and check the email address.',
  );
const forbidden = () =>
  new ApplicationError(
    'ADMIN_REQUIRED',
    403,
    'Only the firm administrator can manage invitations.',
  );

function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (error, key) => {
        if (error) reject(error);
        else resolve(key);
      },
    );
  });
}

/** Single process, loopback-only preview. No developer sign-in fallback. */
export class PreviewAccounts {
  private readonly identities: IdentityRepository;
  private running = 0;
  private attempts: number[] = [];
  constructor(private readonly pool: Pool) {
    this.identities = new IdentityRepository(pool);
  }

  async configured() {
    return (await this.pool.query('SELECT FROM legal_preview.firm')).rowCount === 1;
  }
  async resolve(token: string) {
    if (!/^[\w-]{43}$/.test(token)) return null;
    return this.identities.resolveSession(sessionKey(token), { mode: 'local-development' });
  }
  async logout(token: string) {
    await this.identities.logoutSession(sessionKey(token));
  }

  async authenticate(action: string, body: unknown, previous: string) {
    const fields = input(body);
    const email = emailOf(fields);
    const password = fields.password;
    if (typeof password !== 'string' || [...password].length < 15 || [...password].length > 128)
      throw new ApplicationError('PASSWORD_LENGTH', 400, 'Use a password of 15 to 128 characters.');
    const now = Date.now();
    this.attempts = this.attempts.filter((t) => now - t < 60_000);
    if (this.running >= 2 || this.attempts.length >= 30)
      throw new ApplicationError('ACCOUNT_BUSY', 429, 'Please wait a minute before trying again.');
    this.attempts.push(now);
    this.running++;
    try {
      let encoded: string;
      if (action === 'login') {
        const { rows } = await this.pool.query<{ password_hash: string }>(
          'SELECT password_hash FROM legal_preview.accounts WHERE email=$1',
          [email],
        );
        const [version, salt, stored] = rows[0]?.password_hash.split('$') ?? [];
        const key = await derive(password, salt ?? randomBytes(16).toString('hex'));
        if (version !== 's1' || !stored || !timingSafeEqual(key, Buffer.from(stored, 'hex')))
          throw refused();
        encoded = rows[0]!.password_hash;
      } else {
        const salt = randomBytes(16).toString('hex');
        encoded = ['s1', salt, (await derive(password, salt)).toString('hex')].join('$');
      }
      const token = randomBytes(32).toString('base64url');
      return await transaction(this.pool, async (db) => {
        await db.query('SELECT pg_advisory_xact_lock(472032,hashtext($1))', [email]);
        if (action !== 'login') {
          if (typeof fields.code !== 'string' || !/^[\w-]{32}$/.test(fields.code.trim()))
            throw invalidCode();
          const result = await db.query<{ principal: string | null }>(
            'SELECT legal_preview.redeem($1,$2,$3,$4,$5,$6) AS principal',
            [
              action,
              email,
              digest(fields.code.trim()),
              encoded,
              action === 'reset' ? null : nameOf(fields.name),
              action === 'setup' ? nameOf(fields.firm) : null,
            ],
          );
          if (!result.rows[0]?.principal) throw invalidCode();
        }
        // Confirm the verified credential is still current, serializing with password recovery.
        const created = await db.query(
          `INSERT INTO workbench.authentication_sessions(token_sha256,principal_id,firm_id,mode)
           SELECT $1,a.principal,workbench.lock_active_principal(a.principal),'local-development'
           FROM legal_preview.accounts a JOIN workbench.principals p ON p.id=a.principal
           JOIN workbench.firms f ON f.id=p.firm_id
           WHERE a.email=$2 AND a.password_hash=$3 AND p.active AND f.active`,
          [sessionKey(token), email, encoded],
        );
        if (!created.rowCount) throw refused();
        await db.query('DELETE FROM workbench.authentication_sessions WHERE token_sha256=$1', [
          sessionKey(previous),
        ]);
        return token;
      });
    } finally {
      this.running--;
    }
  }

  async profile(actor: string) {
    const { rows } = await this.pool.query<{ firm: string; admin: boolean; email: string }>(
      `SELECT f.name AS firm,f.administrator=a.principal AS admin,a.email
       FROM legal_preview.firm f CROSS JOIN legal_preview.accounts a WHERE a.principal=$1`,
      [actor],
    );
    if (!rows[0]) throw refused();
    return rows[0];
  }

  async team(actor: string) {
    if (!(await this.profile(actor)).admin) throw forbidden();
    const members = await this.pool.query(
      `SELECT a.email,p.display_name AS name,a.principal=$1 AS admin
       FROM legal_preview.accounts a JOIN workbench.principals p ON a.principal=p.id
       ORDER BY admin DESC,a.email`,
      [actor],
    );
    const invites = await this.pool.query<{ email: string; expires: Date }>(
      'SELECT email,expires FROM legal_preview.invitations WHERE expires>clock_timestamp() ORDER BY email',
    );
    return {
      members: members.rows,
      invitations: invites.rows.map(({ email, expires }) => ({
        email,
        expiresAt: expires.toISOString(),
      })),
    };
  }

  async invite(token: string, body: unknown, revoke: boolean) {
    return transaction(this.pool, async (db) => {
      const email = emailOf(input(body));
      // Serialize with redemption. Recheck the live administrator after reading the body.
      await db.query('SELECT pg_advisory_xact_lock(472032,hashtext($1))', [email]);
      const authorized = await db.query(
        `SELECT 1 FROM workbench.authentication_sessions s
       JOIN legal_preview.firm local_firm ON local_firm.administrator=s.principal_id
       JOIN workbench.principals p ON p.id=s.principal_id AND p.active
       JOIN workbench.firms f ON f.id=p.firm_id AND f.active
       WHERE s.token_sha256=$1 AND s.mode='local-development'
         AND s.absolute_expires_at>clock_timestamp() AND s.idle_expires_at>clock_timestamp()
       FOR UPDATE OF s`,
        [sessionKey(token)],
      );
      if (!authorized.rowCount) throw forbidden();
      if (revoke) {
        await db.query('DELETE FROM legal_preview.invitations WHERE email=$1', [email]);
        return { revoked: true };
      }
      const code = randomBytes(24).toString('base64url');
      const result = await db.query<{ expires: Date }>(
        `INSERT INTO legal_preview.invitations(email,digest,expires)
       SELECT $1::text,$2,clock_timestamp()+interval '48 hours'
       WHERE NOT EXISTS (SELECT FROM legal_preview.accounts WHERE email=$1)
       ON CONFLICT(email) DO UPDATE SET digest=excluded.digest,expires=excluded.expires
       RETURNING expires`,
        [email, digest(code)],
      );
      if (!result.rowCount)
        throw new ApplicationError(
          'ALREADY_JOINED',
          409,
          'This email already belongs to a firm member.',
        );
      return { email, code, expiresAt: result.rows[0]!.expires.toISOString() };
    });
  }
}
