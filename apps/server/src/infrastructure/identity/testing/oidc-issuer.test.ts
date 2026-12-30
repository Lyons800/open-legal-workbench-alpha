import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTestOidcIssuer } from './oidc-issuer.js';

test('synthetic issuer defaults retain ephemeral loopback HTTP discovery', async () => {
  const issuer = await startTestOidcIssuer();
  try {
    assert.match(issuer.issuer, /^http:\/\/127\.0\.0\.1:[0-9]+$/);
    const discovery = await fetch(`${issuer.issuer}/.well-known/openid-configuration`);
    assert.equal(discovery.status, 200);
    const body = (await discovery.json()) as { issuer: string; token_endpoint: string };
    assert.equal(body.issuer, issuer.issuer);
    assert.equal(body.token_endpoint, `${issuer.issuer}/token`);
    assert.equal(issuer.tokenRequestCount(), 0);
  } finally {
    await issuer.close();
  }
});

test('synthetic container issuer advertises only an owned HTTPS test hostname', async () => {
  const hostname = `legal-issuer-${'a'.repeat(32)}.test`;
  const issuer = await startTestOidcIssuer({ tls: {}, advertisedHostname: hostname });
  try {
    assert.match(issuer.issuer, new RegExp(`^https://${hostname.replaceAll('.', '\\.')}:[0-9]+$`));
  } finally {
    await issuer.close();
  }
});

test('synthetic native issuer permits localhost only with HTTPS on literal loopback', async () => {
  const issuer = await startTestOidcIssuer({ tls: {}, advertisedHostname: 'localhost' });
  try {
    assert.match(issuer.issuer, /^https:\/\/localhost:[0-9]+$/);
  } finally {
    await issuer.close();
  }
  await assert.rejects(startTestOidcIssuer({ advertisedHostname: 'localhost' }), /binding refused/);
  await assert.rejects(
    startTestOidcIssuer({ tls: {}, bindHost: '10.0.0.1', advertisedHostname: 'localhost' }),
    /binding refused/,
  );
});

test('synthetic HTTPS issuer may advertise its exact permitted bind address', async () => {
  const issuer = await startTestOidcIssuer({ tls: {}, advertisedHostname: '127.0.0.1' });
  try {
    assert.match(issuer.issuer, /^https:\/\/127\.0\.0\.1:[0-9]+$/);
  } finally {
    await issuer.close();
  }
  for (const options of [
    { advertisedHostname: '127.0.0.1' },
    { tls: {}, bindHost: '10.0.0.1', advertisedHostname: '10.0.0.2' },
    { tls: {}, bindHost: '8.8.8.8', advertisedHostname: '8.8.8.8' },
  ])
    await assert.rejects(startTestOidcIssuer(options), /binding refused/);
});

test('synthetic issuer refuses wildcard/public binds and unowned advertised names before listening', async () => {
  for (const bindHost of ['0.0.0.0', '::', '8.8.8.8', '127.0.0.2', '10.999.0.1', 'localhost'])
    await assert.rejects(startTestOidcIssuer({ bindHost }), /binding refused/);
  for (const advertisedHostname of ['firm.example', 'localhost.example', 'legal-issuer-other.test'])
    await assert.rejects(startTestOidcIssuer({ tls: {}, advertisedHostname }), /binding refused/);
  await assert.rejects(
    startTestOidcIssuer({ advertisedHostname: `legal-issuer-${'a'.repeat(32)}.test` }),
    /binding refused/,
  );
});
