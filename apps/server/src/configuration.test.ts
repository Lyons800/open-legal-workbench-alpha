import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readServerConfiguration } from './configuration.js';
const deployment = {
  LEGAL_DATABASE_URL: 'postgresql://legal_workbench_app@localhost/legal',
  LEGAL_PUBLIC_ORIGIN: 'https://legal.example',
  LEGAL_OIDC_ISSUER: 'https://identity.example',
  LEGAL_OIDC_CLIENT_ID: 'synthetic',
  LEGAL_OIDC_CLIENT_SECRET: 'synthetic-secret',
};
test('OIDC deployment uses one configured HTTPS origin and never auto-falls back to local identity', () => {
  const configuration = readServerConfiguration(deployment);
  assert.equal(configuration.mode, 'oidc');
  assert.equal(configuration.host, '127.0.0.1');
  assert.equal(configuration.secureCookies, true);
  assert.equal(configuration.oidc?.redirectUri, 'https://legal.example/api/auth/callback');
  assert.equal(configuration.localDevelopmentPrincipalId, undefined);
  for (const LEGAL_PUBLIC_ORIGIN of [
    'http://legal.example',
    'https://legal.example/path',
    'https://user:secret@legal.example',
    'https://legal.example/',
  ])
    assert.throws(() => readServerConfiguration({ ...deployment, LEGAL_PUBLIC_ORIGIN }));
  assert.throws(() =>
    readServerConfiguration({ LEGAL_DATABASE_URL: deployment.LEGAL_DATABASE_URL }),
  );
});
test('development identity cannot be combined with deployment or remote database settings', () => {
  const local = {
    LEGAL_DEVELOPMENT_MODE: '1',
    LEGAL_DATABASE_URL:
      'postgresql://legal_workbench_app@localhost/postgres?host=/tmp/owned-socket',
  };
  assert.equal(readServerConfiguration(local).mode, 'local-development');
  assert.throws(() =>
    readServerConfiguration({ ...local, LEGAL_PUBLIC_ORIGIN: 'https://legal.example' }),
  );
  assert.throws(() =>
    readServerConfiguration({
      ...local,
      LEGAL_DATABASE_URL: 'postgresql://owner@localhost/postgres',
    }),
  );
});

test('only the socket-bound Compose preview can opt into a container listener', () => {
  const local = {
    LEGAL_PREVIEW_CONTAINER: '1',
    LEGAL_DEVELOPMENT_MODE: '1',
    LEGAL_DATABASE_URL:
      'postgresql://legal_workbench_app@localhost/postgres?host=/var/run/postgresql',
  };
  assert.equal(readServerConfiguration(local).host, '0.0.0.0');
  assert.equal(
    readServerConfiguration({ ...local, LEGAL_PREVIEW_CONTAINER: undefined }).host,
    '127.0.0.1',
  );
  assert.throws(() =>
    readServerConfiguration({ ...local, LEGAL_DATABASE_URL: local.LEGAL_DATABASE_URL + '-other' }),
  );
  assert.throws(() => readServerConfiguration({ ...deployment, LEGAL_PREVIEW_CONTAINER: '1' }));
});
