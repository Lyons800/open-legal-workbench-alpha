import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:http';
import { test } from 'node:test';
import { createHttpServer } from './http.js';

// Accessing any application/identity port from an operational probe is a failure.
const inaccessible = new Proxy(
  {},
  { get: () => assert.fail('Health touched an application port') },
) as never;

async function fixture(readiness?: () => Promise<boolean>) {
  const server = createHttpServer({
    workbench: inaccessible,
    reviewTables: inaccessible,
    tasks: inaccessible,
    authentication: inaccessible,
    ingestions: inaccessible,
    reviews: inaccessible,
    extractionFidelity: inaccessible,
    modelReviews: inaccessible,
    assessments: inaccessible,
    authenticationMode: 'oidc',
    publicOrigin: 'https://firm.example.invalid',
    secureCookies: true,
    allowedOrigins: new Set(['https://firm.example.invalid']),
    ...(readiness ? { readiness } : {}),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return {
    send: (path: string, method = 'GET') =>
      new Promise<{ status: number; headers: Record<string, unknown>; body: string }>(
        (resolve, reject) => {
          const call = request(
            `http://127.0.0.1:${address.port}`,
            {
              method,
              path,
              headers: {
                Host: 'untrusted.invalid',
                Origin: 'https://untrusted.invalid',
                Cookie: 'PRIVATE-COOKIE',
                'Sec-Fetch-Site': 'cross-site',
              },
              signal: AbortSignal.timeout(3000),
            },
            (response) => {
              let body = '';
              response.setEncoding('utf8');
              response.on('data', (chunk) => {
                body += chunk;
              });
              response.on('end', () =>
                resolve({ status: response.statusCode!, headers: response.headers, body }),
              );
              response.on('error', reject);
            },
          );
          call.on('error', reject);
          call.end();
        },
      ),
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}

test('operational probes disclose fixed status only, with no session/origin side effects', async () => {
  let checks = 0;
  let ready = false;
  const f = await fixture(() => {
    checks++;
    return Promise.resolve(ready);
  });
  try {
    const live = await f.send('/healthz');
    assert.equal(live.status, 200);
    assert.equal(live.body, '{"status":"alive"}');
    assert.equal(checks, 0);
    for (const [path, status, body] of [
      ['/readyz', 503, '{"status":"not-ready"}'],
      ['/healthz', 200, '{"status":"alive"}'],
    ] as const) {
      const result = await f.send(path);
      assert.equal(result.status, status);
      assert.equal(result.body, body);
      assert.equal(result.headers['cache-control'], 'no-store');
      assert.equal(result.headers['access-control-allow-origin'], undefined);
      assert.equal(result.headers['set-cookie'], undefined);
      assert.equal(result.headers['content-type'], 'application/json; charset=utf-8');
      assert.equal(result.headers['x-content-type-options'], 'nosniff');
      const head = await f.send(path, 'HEAD');
      assert.equal(head.status, status);
      assert.equal(head.body, '');
      assert.equal(head.headers['content-length'], String(Buffer.byteLength(body)));
    }
    ready = true;
    assert.equal((await f.send('/readyz')).body, '{"status":"ready"}');
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const result = await f.send('/readyz', method);
      assert.equal(result.status, 405);
      assert.equal(result.headers.allow, 'GET, HEAD');
      assert.equal(result.body, '{"status":"method-not-allowed"}');
    }
    const before = checks;
    for (const path of [
      '/readyz?x=1',
      '/healthz?',
      '/readyz/',
      '/%72eadyz',
      '/a/../readyz',
      '/api/session',
      '//untrusted.invalid/readyz',
    ]) {
      assert.notEqual((await f.send(path)).status, 200);
    }
    assert.equal(checks, before, 'only exact raw operational paths invoke the probe');
  } finally {
    await f.close();
  }
});

test('missing or throwing readiness callback fails closed without raw exceptions', async () => {
  for (const callback of [undefined, () => Promise.reject(new Error('PRIVATE-DATABASE-ERROR'))]) {
    const f = await fixture(callback);
    try {
      assert.equal((await f.send('/healthz')).status, 200);
      const result = await f.send('/readyz');
      assert.equal(result.status, 503);
      assert.equal(result.body, '{"status":"not-ready"}');
    } finally {
      await f.close();
    }
  }
});
