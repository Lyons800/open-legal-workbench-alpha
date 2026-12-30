import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { assertIsolatedTestAdmin, cleanupTestDatabase } from '../test-support/postgres.js';
import { prepareDevelopmentDatabase, DEVELOPMENT_PRINCIPAL_ID } from './setup.js';
import { prepareAccounts, issueOperatorCode } from './account-setup.js';
import { PreviewAccounts } from './accounts.js';

test('one firm, single-use invitations and isolated durable accounts', async () => {
  const connectionString = process.env.LEGAL_TEST_DATABASE_URL;
  assert.ok(connectionString);
  const admin = new Pool({ connectionString });
  const databaseName = 'legal_accounts_' + randomUUID().replaceAll('-', '');
  const url = new URL(connectionString);
  url.pathname = '/' + databaseName;
  let created = false;
  let owner: Pool | undefined;
  let app: Pool | undefined;
  try {
    await assertIsolatedTestAdmin(admin);
    await admin.query('CREATE DATABASE ' + databaseName);
    created = true;
    const appUrl = await prepareDevelopmentDatabase(url.href, true, false);
    owner = new Pool({ connectionString: url.href });
    app = new Pool({ connectionString: appUrl });
    await prepareAccounts(owner);
    const accounts = new PreviewAccounts(app);
    assert.equal(await accounts.configured(), false);
    const setup = {
      email: 'Owner@example.invalid',
      name: 'Alex',
      firm: 'Harbour Legal',
      password: randomUUID(),
      code: await issueOperatorCode(owner),
    };
    const first = await Promise.allSettled([
      accounts.authenticate('setup', setup, ''),
      accounts.authenticate('setup', setup, ''),
    ]);
    assert.equal(first.filter((x) => x.status === 'fulfilled').length, 1);
    const result = first.find((x) => x.status === 'fulfilled');
    assert.ok(result);
    const token = result.value;
    const principal = (await accounts.resolve(token))!.principal;
    assert.equal(principal.id, DEVELOPMENT_PRINCIPAL_ID);
    assert.equal((await accounts.profile(principal.id)).admin, true);
    await prepareAccounts(owner);
    assert.equal(await accounts.configured(), true);
    await assert.rejects(issueOperatorCode(owner));
    await assert.rejects(accounts.authenticate('login', { ...setup, password: randomUUID() }, ''), {
      code: 'INVALID_CREDENTIALS',
    });
    const email = 'invite@example.invalid';
    const member = { email, password: randomUUID(), name: 'Sam', admin: true };
    const cancelled = await accounts.invite(token, { email }, false);
    await accounts.invite(token, { email }, true);
    await assert.rejects(accounts.authenticate('join', { ...member, code: cancelled.code }, ''), {
      code: 'INVALID_CODE',
    });
    const expired = await accounts.invite(token, { email }, false);
    await owner.query("UPDATE legal_preview.invitations SET expires=now()-interval '1 second'");
    await assert.rejects(accounts.authenticate('join', { ...member, code: expired.code }, ''), {
      code: 'INVALID_CODE',
    });
    const { code } = await accounts.invite(token, { email }, false);
    await assert.rejects(
      accounts.authenticate('join', { ...member, email: 'other@example.invalid', code }, ''),
      { code: 'INVALID_CODE' },
    );
    const joined = await accounts.authenticate('join', { ...member, code }, '');
    await assert.rejects(accounts.authenticate('join', { ...member, code }, ''), {
      code: 'INVALID_CODE',
    });
    const other = (await accounts.resolve(joined))!.principal;
    assert.equal(other.firmId, principal.firmId);
    assert.notEqual(other.id, principal.id);
    assert.equal((await accounts.profile(other.id)).admin, false);
    await assert.rejects(accounts.invite(joined, member, false), { code: 'ADMIN_REQUIRED' });
    await assert.rejects(accounts.team(other.id), { code: 'ADMIN_REQUIRED' });
    assert.equal((await accounts.team(principal.id)).members.length, 2);
    const password = randomUUID();
    const recovery = await issueOperatorCode(owner, email);
    const reset = await accounts.authenticate('reset', { email, password, code: recovery }, '');
    assert.equal(await accounts.resolve(joined), null);
    await accounts.logout(reset);
    assert.equal(await accounts.resolve(reset), null);
    await assert.rejects(accounts.authenticate('login', member, ''), {
      code: 'INVALID_CREDENTIALS',
    });
    const current = await new PreviewAccounts(app).authenticate('login', { email, password }, '');
    assert.equal((await accounts.resolve(current))?.principal.id, other.id);
    assert.ok(await accounts.resolve(token));
    await accounts.logout(token);
    await assert.rejects(accounts.invite(token, member, false), { code: 'ADMIN_REQUIRED' });
  } finally {
    await cleanupTestDatabase({ admin, databaseName, created, pools: [app, owner] });
  }
});
