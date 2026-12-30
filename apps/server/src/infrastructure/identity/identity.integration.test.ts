import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../../test-support/postgres.js';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { IdentityRepository } from '../postgres/identity-repository.js';
import { migrate } from '../postgres/migrate.js';
import { Authentication, AuthenticationError, type AuthenticationOptions } from './index.js';
import { startTestOidcIssuer } from './testing/oidc-issuer.js';

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const authError = (code: AuthenticationError['code']) => (error: unknown) =>
  error instanceof AuthenticationError && error.code === code;

test('durable identity and real OIDC code/PKCE/token/JWKS protocol', async (t) => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString, 'Use the fresh isolated PostgreSQL runner');
  const admin = new pg.Pool({ connectionString });
  const suffix = randomUUID().replaceAll('-', '');
  const databaseName = `identity_test_${suffix}`;
  const roleName = `identity_app_${suffix}`;
  const databaseUrl = new URL(connectionString);
  databaseUrl.pathname = `/${databaseName}`;
  let owner: pg.Pool | undefined;
  let application: pg.Pool | undefined;
  const issuer = await startTestOidcIssuer();
  let databaseCreated = false;
  let roleCreated = false;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query(`CREATE DATABASE ${databaseName}`);
    databaseCreated = true;
    owner = new pg.Pool({ connectionString: databaseUrl.toString() });
    await migrate(owner);
    const operator = new IdentityRepository(owner);
    const principal = {
      id: randomUUID(),
      firmId: randomUUID(),
      displayName: 'Synthetic solicitor',
    };
    await operator.provisionPrincipal({ ...principal, createFirm: true }, 'owned-test-operator');
    await operator.linkExternalIdentity(
      {
        issuer: issuer.issuer,
        subject: 'synthetic-solicitor',
        principalId: principal.id,
        firmId: principal.firmId,
      },
      'owned-test-operator',
    );
    await admin.query(
      `CREATE ROLE ${roleName} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
    );
    roleCreated = true;
    await owner.query(`GRANT USAGE ON SCHEMA workbench TO ${roleName};
      GRANT SELECT ON workbench.principals, workbench.firms, workbench.external_identities,
        workbench.authentication_sessions, workbench.oidc_transactions TO ${roleName};
      GRANT INSERT, DELETE ON workbench.authentication_sessions, workbench.oidc_transactions TO ${roleName};
      GRANT UPDATE(idle_expires_at) ON workbench.authentication_sessions TO ${roleName};
      GRANT EXECUTE ON FUNCTION workbench.lock_external_identity(text, text), workbench.lock_active_principal(uuid) TO ${roleName}`);
    const appUrl = new URL(databaseUrl);
    appUrl.username = roleName;
    application = new pg.Pool({ connectionString: appUrl.toString(), max: 6 });
    const repository = new IdentityRepository(application);
    const options: AuthenticationOptions = {
      repository,
      oidc: {
        issuer: issuer.issuer,
        clientId: issuer.clientId,
        clientSecret: issuer.clientSecret,
        redirectUri: 'http://127.0.0.1:4310/api/auth/callback',
        allowInsecureLoopbackForTests: true,
      },
    };
    const auth = new Authentication(options);
    const login = async () => {
      const begun = await auth.begin();
      const callback = await issuer.authorize(begun.authorizationUrl);
      return auth.callback(callback, begun.correlationToken);
    };

    await t.test(
      'production transport/mode configuration fails closed; local fallback is never implicit',
      async () => {
        assert.throws(() => new Authentication({ repository }), authError('CONFIGURATION'));
        assert.throws(
          () => new Authentication({ ...options, localDevelopmentPrincipalId: principal.id }),
          authError('CONFIGURATION'),
        );
        assert.throws(
          () =>
            new Authentication({
              repository,
              oidc: { ...options.oidc!, allowInsecureLoopbackForTests: false },
            }),
          authError('CONFIGURATION'),
        );
        assert.throws(
          () =>
            new Authentication({
              repository,
              oidc: { ...options.oidc!, issuer: 'http://not-loopback.example' },
            }),
          authError('CONFIGURATION'),
        );
        await assert.rejects(auth.localDevelopment(), authError('DISABLED'));
      },
    );
    await t.test(
      'nonowner application can authenticate but cannot provision, change identity policy, audit or extend absolute expiry',
      async () => {
        await assert.rejects(
          application!.query('UPDATE workbench.principals SET active = false'),
          /permission denied/,
        );
        await assert.rejects(
          application!.query('UPDATE workbench.external_identities SET active = false'),
          /permission denied/,
        );
        await assert.rejects(
          application!.query(
            "UPDATE workbench.authentication_sessions SET absolute_expires_at = clock_timestamp() + interval '10 years'",
          ),
          /permission denied/,
        );
        await assert.rejects(
          application!.query(
            "INSERT INTO workbench.identity_admin_audit VALUES ($1, 'actor', 'forged', '{}', clock_timestamp())",
            [randomUUID()],
          ),
          /permission denied/,
        );
        await assert.rejects(
          repository.provisionPrincipal(
            { id: randomUUID(), firmId: principal.firmId, displayName: 'Denied' },
            'not-an-operator',
          ),
          /permission denied/,
        );
      },
    );
    await t.test(
      'explicit provisioning is firm-bound, audited and grants no matter access',
      async () => {
        await assert.rejects(
          operator.provisionPrincipal(
            { id: randomUUID(), firmId: randomUUID(), displayName: 'No implicit firm' },
            'operator',
          ),
          /active firm/,
        );
        await assert.rejects(
          operator.linkExternalIdentity(
            {
              issuer: issuer.issuer,
              subject: 'synthetic-solicitor',
              principalId: randomUUID(),
              firmId: principal.firmId,
            },
            'operator',
          ),
        );
        const second = {
          id: randomUUID(),
          firmId: principal.firmId,
          displayName: 'Second synthetic solicitor',
        };
        await operator.provisionPrincipal(second, 'operator');
        await assert.rejects(
          operator.linkExternalIdentity(
            {
              issuer: issuer.issuer,
              subject: 'synthetic-solicitor',
              principalId: second.id,
              firmId: second.firmId,
            },
            'operator',
          ),
          /already mapped/,
        );
        const memberships = await owner!.query(
          'SELECT 1 FROM workbench.matter_memberships WHERE principal_id = $1',
          [principal.id],
        );
        assert.equal(memberships.rowCount, 0);
        const audits = await owner!.query('SELECT 1 FROM workbench.identity_admin_audit');
        assert.ok((audits.rowCount ?? 0) >= 3);
        await assert.rejects(
          owner!.query("UPDATE workbench.identity_admin_audit SET operator_label = 'changed'"),
          /Immutable version/,
        );
      },
    );
    await t.test(
      'code login validates signatures/JWKS, stores only opaque hashes and survives service/database connection restart',
      async () => {
        const created = await login();
        assert.deepEqual(created.session.principal, principal);
        assert.equal(created.session.mode, 'oidc');
        assert.match(created.token, /^[A-Za-z0-9_-]{43}$/);
        const row = await owner!.query<{
          token_sha256: string;
          absolute_seconds: number;
          idle_seconds: number;
        }>(
          `SELECT token_sha256,
        extract(epoch FROM absolute_expires_at - created_at)::float8 AS absolute_seconds,
        extract(epoch FROM idle_expires_at - created_at)::float8 AS idle_seconds
        FROM workbench.authentication_sessions WHERE token_sha256 = $1`,
          [sha256(created.token)],
        );
        assert.equal(row.rows[0]?.token_sha256, sha256(created.token));
        assert.ok(Math.abs((row.rows[0]?.absolute_seconds ?? 0) - 28_800) < 2);
        assert.ok(Math.abs((row.rows[0]?.idle_seconds ?? 0) - 1_800) < 2);
        const restartedPool = new pg.Pool({ connectionString: appUrl.toString() });
        try {
          const restarted = new Authentication({
            ...options,
            repository: new IdentityRepository(restartedPool),
          });
          assert.deepEqual(await restarted.resolve(created.token), created.session);
        } finally {
          await restartedPool.end();
        }
        await auth.logout(created.token);
        assert.equal(await new Authentication(options).resolve(created.token), null);
        assert.equal(await auth.resolve('caller-selected-session'), null);
      },
    );
    await t.test(
      'persisted login transaction survives restart, binds the browser and is consumed once',
      async () => {
        const first = await auth.begin();
        const attacker = await auth.begin();
        const callback = await issuer.authorize(first.authorizationUrl);
        const before = issuer.tokenRequestCount();
        await assert.rejects(
          auth.callback(callback, attacker.correlationToken),
          authError('INVALID_LOGIN'),
        );
        assert.equal(issuer.tokenRequestCount(), before);
        const badState = new URL(callback);
        badState.searchParams.set('state', 'different-state');
        await assert.rejects(
          auth.callback(badState.href, first.correlationToken),
          authError('INVALID_LOGIN'),
        );
        const wrongOrigin = new URL(callback);
        wrongOrigin.hostname = 'not-our-app.example';
        await assert.rejects(
          auth.callback(wrongOrigin.href, first.correlationToken),
          authError('INVALID_LOGIN'),
        );
        const restarted = new Authentication(options);
        const created = await restarted.callback(callback, first.correlationToken);
        assert.deepEqual(created.session.principal, principal);
        await assert.rejects(
          restarted.callback(callback, first.correlationToken),
          authError('INVALID_LOGIN'),
        );
        assert.equal(issuer.tokenRequestCount(), before + 1);
        const remaining = await owner!.query(
          'SELECT 1 FROM workbench.oidc_transactions WHERE state_sha256 = $1',
          [sha256(new URL(first.authorizationUrl).searchParams.get('state')!)],
        );
        assert.equal(remaining.rowCount, 0);
      },
    );
    await t.test(
      'nonce, issuer, audience, expiry, missing ID token and forged signature are rejected by the real client',
      async () => {
        for (const behavior of [
          { nonce: 'wrong-nonce' },
          { issuer: 'https://wrong-issuer.example' },
          { audience: 'wrong-client' },
          { expired: true },
          { badSignature: true },
          { omitIdToken: true },
        ]) {
          const begun = await auth.begin();
          const callback = await issuer.authorize(begun.authorizationUrl, behavior);
          await assert.rejects(
            auth.callback(callback, begun.correlationToken),
            authError('INVALID_LOGIN'),
          );
        }
      },
    );
    await t.test('transaction expiry and incorrect PKCE cannot yield a session', async () => {
      const expired = await auth.begin();
      const callback = await issuer.authorize(expired.authorizationUrl);
      await owner!.query(
        "UPDATE workbench.oidc_transactions SET expires_at = clock_timestamp() - interval '1 second' WHERE state_sha256 = $1",
        [sha256(new URL(expired.authorizationUrl).searchParams.get('state')!)],
      );
      await assert.rejects(
        auth.callback(callback, expired.correlationToken),
        authError('INVALID_LOGIN'),
      );
      const wrongPkce = await auth.begin();
      const secondCallback = await issuer.authorize(wrongPkce.authorizationUrl);
      await owner!.query(
        "UPDATE workbench.oidc_transactions SET code_verifier = repeat('x', 43) WHERE state_sha256 = $1",
        [sha256(new URL(wrongPkce.authorizationUrl).searchParams.get('state')!)],
      );
      await assert.rejects(
        auth.callback(secondCallback, wrongPkce.correlationToken),
        authError('INVALID_LOGIN'),
      );
    });
    await t.test(
      'unmapped valid external identity creates no user, membership or session',
      async () => {
        const count = await owner!.query<{ count: string }>(
          'SELECT count(*) FROM workbench.principals',
        );
        const begun = await auth.begin();
        const callback = await issuer.authorize(begun.authorizationUrl, {
          subject: 'unprovisioned-user',
        });
        await assert.rejects(
          auth.callback(callback, begun.correlationToken),
          authError('IDENTITY_NOT_PROVISIONED'),
        );
        assert.deepEqual(
          (await owner!.query('SELECT count(*) FROM workbench.principals')).rows,
          count.rows,
        );
      },
    );
    await t.test(
      'login rotates opaque cookies, invalidates the previous session and enforces absolute and idle expiry',
      async () => {
        const old = await login();
        const begun = await auth.begin();
        const callback = await issuer.authorize(begun.authorizationUrl);
        const fresh = await auth.callback(callback, begun.correlationToken, old.token);
        assert.notEqual(fresh.token, old.token);
        assert.equal(await auth.resolve(old.token), null);
        assert.ok(await auth.resolve(fresh.token));
        await owner!.query(
          "UPDATE workbench.authentication_sessions SET idle_expires_at = clock_timestamp() - interval '1 second' WHERE token_sha256 = $1",
          [sha256(fresh.token)],
        );
        assert.equal(await auth.resolve(fresh.token), null);
        const absolute = await login();
        await owner!.query(
          "UPDATE workbench.authentication_sessions SET absolute_expires_at = clock_timestamp() - interval '1 second' WHERE token_sha256 = $1",
          [sha256(absolute.token)],
        );
        assert.equal(await auth.resolve(absolute.token), null);
      },
    );
    await t.test(
      'principal, firm and external-link revocation deny existing sessions without reactivation resurrection',
      async () => {
        let created = await login();
        await operator.setPrincipalActive(principal.id, false, 'operator');
        assert.equal(await auth.resolve(created.token), null);
        await operator.setPrincipalActive(principal.id, true, 'operator');
        assert.equal(await auth.resolve(created.token), null);
        created = await login();
        await operator.setFirmActive(principal.firmId, false, 'operator');
        assert.equal(await auth.resolve(created.token), null);
        await operator.setFirmActive(principal.firmId, true, 'operator');
        assert.equal(await auth.resolve(created.token), null);
        created = await login();
        await operator.setExternalIdentityActive(
          issuer.issuer,
          'synthetic-solicitor',
          false,
          'operator',
        );
        assert.equal(await auth.resolve(created.token), null);
        await operator.setExternalIdentityActive(
          issuer.issuer,
          'synthetic-solicitor',
          true,
          'operator',
        );
        assert.equal(await auth.resolve(created.token), null);
      },
    );
    await t.test(
      'local development sessions are explicit and cannot be used in the OIDC profile',
      async () => {
        const local = new Authentication({ repository, localDevelopmentPrincipalId: principal.id });
        const created = await local.localDevelopment();
        assert.equal(created.session.mode, 'local-development');
        assert.ok(await local.resolve(created.token));
        assert.equal(await auth.resolve(created.token), null);
        const oidcCreated = await login();
        assert.equal(await local.resolve(oidcCreated.token), null);
        const otherIssuer = new Authentication({
          repository,
          oidc: {
            issuer: 'https://different-issuer.example',
            clientId: 'other',
            clientSecret: 'synthetic',
            redirectUri: 'https://app.example/api/auth/callback',
          },
        });
        assert.equal(await otherIssuer.resolve(oidcCreated.token), null);
        const rotated = await local.localDevelopment(created.token);
        assert.notEqual(rotated.token, created.token);
        assert.equal(await local.resolve(created.token), null);
        await local.logout(rotated.token);
        assert.equal(await local.resolve(rotated.token), null);
        await assert.rejects(local.begin(), authError('DISABLED'));
      },
    );
  } finally {
    try {
      await issuer.close();
    } finally {
      await cleanupTestDatabase({
        admin,
        databaseName,
        created: databaseCreated,
        pools: [application, owner],
        afterDrop: async () => {
          if (roleCreated) await admin.query(`DROP ROLE ${roleName}`);
        },
      });
    }
  }
});
