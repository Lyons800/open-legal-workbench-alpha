import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { previewPdfText } from '../development/pdf-text.js';
import { createHttpServer, type HttpOptions } from './http.js';

test('a PDF conversion needs a live local session and never substitutes for native intake', async (t) => {
  const never = new Proxy({}, { get: () => assert.fail('Unexpected application call') }) as never;
  let live = false;
  let calls = 0;
  let nativeFailed = false;
  const options: HttpOptions = {
    workbench: never,
    reviewTables: never,
    tasks: never,
    ingestions: never,
    reviews: never,
    extractionFidelity: never,
    modelReviews: never,
    assessments: never,
    authentication: {
      resolve: () => Promise.resolve(live ? { principal: { id: 'local' } } : null),
    } as unknown as HttpOptions['authentication'],
    authenticationMode: 'local-development',
    publicOrigin: 'http://127.0.0.1',
    secureCookies: false,
    allowedOrigins: new Set(['http://127.0.0.1']),
    pdfIntakeCapability: () => ({
      available: false,
      reason: nativeFailed ? 'runtime-unavailable' : 'runtime-unconfigured',
    }),
    previewPdfText: (input) => {
      calls++;
      if (input.toString() === '%PDF-revoke') live = false;
      return Promise.resolve('Ten days.\n');
    },
  };
  const server = createHttpServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const url = origin + '/api/preview/pdf-text-v1';
  const send = (body = '%PDF-sample', type = 'application/pdf', site = origin) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': type, Origin: site }, body });
  assert.equal((await send()).status, 401);
  live = true;
  assert.equal(
    (await send('%PDF-sample', 'application/pdf', 'https://example.invalid')).status,
    403,
  );
  assert.equal((await send('raw', 'text/plain')).status, 415);
  assert.equal((await send('not a PDF')).status, 422);
  nativeFailed = true;
  assert.equal((await send()).status, 404);
  nativeFailed = false;
  assert.equal(calls, 0);
  assert.equal((await fetch(url)).status, 204);
  const converted = await send();
  assert.equal(converted.status, 200);
  assert.equal(converted.headers.get('cache-control'), 'no-store');
  assert.equal(await converted.text(), 'Ten days.\n');
  const revoked = await send('%PDF-revoke');
  assert.equal(revoked.status, 401);
  assert.doesNotMatch(await revoked.text(), /Ten days/);
  assert.equal(calls, 2);
});

test('the preview socket forwards only file bytes and rejects unsafe converter replies', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'olw-'));
  const socket = join(directory, 'pdf.sock');
  let status = 200;
  let reply: Buffer = Buffer.from('Payment in 14 days.\n');
  const server = createServer((request, response) => {
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/convert');
    assert.equal(request.headers.cookie, undefined);
    assert.equal(request.headers.authorization, undefined);
    assert.equal(request.headers['content-type'], 'application/pdf');
    request.resume();
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(reply);
  });
  server.listen(socket);
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await rm(directory, { recursive: true, force: true });
  });
  const convert = previewPdfText(socket);
  const input = Buffer.from('%PDF-sample');
  assert.equal(await convert(input), reply.toString());
  for (reply of [
    Buffer.from(''),
    Buffer.from([0xff]),
    Buffer.from('a\0b'),
    Buffer.alloc(2_097_153, 65),
  ]) {
    await assert.rejects(convert(input), { status: 503 });
  }
  status = 422;
  reply = Buffer.from('private parser diagnostic');
  await assert.rejects(convert(input), {
    status: 422,
    message: 'This PDF could not be converted.',
  });
});
