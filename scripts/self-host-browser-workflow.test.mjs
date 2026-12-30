import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  browserRequestDiagnostic,
  initialBrowserFailureSummary,
} from './self-host-browser-workflow.mjs';
const origins = {
  publicOrigin: 'https://127.0.0.1:4443',
  issuerOrigin: 'https://legal-issuer.test:5555',
};

test('browser diagnostics retain only fixed request surface, network category and bounded HTTP status', () => {
  const secret = 'PRIVATE_AUTH_CODE';
  assert.deepEqual(
    browserRequestDiagnostic({
      ...origins,
      url: `${origins.issuerOrigin}/authorize?code=${secret}`,
      errorText: 'net::ERR_NAME_NOT_RESOLVED',
    }),
    { surface: 'identity-authorization', type: 'network', code: 'name-resolution' },
  );
  assert.deepEqual(
    browserRequestDiagnostic({
      ...origins,
      url: `${origins.publicOrigin}/api/auth/callback?code=${secret}`,
      status: 400,
    }),
    { surface: 'workspace-callback', type: 'http', status: 400 },
  );
  const summary = browserRequestDiagnostic({
    ...origins,
    url: `${origins.publicOrigin}/matters/${secret}`,
    errorText: `PRIVATE ${secret}`,
  });
  assert.deepEqual(summary, { surface: 'workspace', type: 'network', code: 'unknown-network' });
  assert.equal(JSON.stringify(summary).includes(secret), false);
  assert.equal(
    browserRequestDiagnostic({ ...origins, url: 'invalid PRIVATE', status: 500 }),
    undefined,
  );
  for (const status of [200, 302, 600, 400.1, 'PRIVATE'])
    assert.equal(
      browserRequestDiagnostic({ ...origins, url: origins.publicOrigin, status }),
      undefined,
    );
});

test('initial browser failure summaries reject injected phases and diagnostic fields without exposing identity URLs', () => {
  assert.deepEqual(
    initialBrowserFailureSummary(
      'browser signed in state',
      { surface: 'workspace-login', type: 'http', status: 503 },
      false,
    ),
    {
      phase: 'browser signed in state',
      event: 'workspace-login/http-503',
      tokenExchange: 'not-observed',
    },
  );
  assert.equal(initialBrowserFailureSummary('PRIVATE', undefined, true), undefined);
  for (const diagnostic of [
    { surface: 'PRIVATE', type: 'network', code: 'name-resolution' },
    { surface: 'workspace', type: 'network', code: 'PRIVATE' },
    { surface: 'workspace', type: 'http', status: 400, private: 'PRIVATE' },
  ]) {
    const summary = initialBrowserFailureSummary('browser initial navigation', diagnostic, true);
    assert.equal(summary.event, 'none');
    assert.equal(JSON.stringify(summary).includes('PRIVATE'), false);
  }
});
