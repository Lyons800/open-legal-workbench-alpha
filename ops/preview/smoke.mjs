// Run only against an isolated Compose project. Never print a session token or response body.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const mode = process.argv[2];
assert.ok(['create', 'reopen'].includes(mode));
const origin = new URL('http://127.0.0.1:' + (process.env.WORKBENCH_PORT ?? 4311)).origin;
const password = process.env.PREVIEW_TEST_PASSWORD;
assert.ok(password);
const setup = mode === 'create';
const credentials = { email: 'admin@example.invalid', password };
const login = await globalThis.fetch(origin + '/api/auth/' + (setup ? 'setup' : 'login'), {
  method: 'POST',
  headers: { origin, 'content-type': 'application/json' },
  body: JSON.stringify(
    setup
      ? {
          ...credentials,
          firm: 'Preview firm',
          name: 'Preview admin',
          code: execFileSync(
            'docker',
            ['compose', 'run', '--rm', '--no-deps', '-T', 'setup', 'code'],
            { encoding: 'utf8' },
          ).trim(),
        }
      : credentials,
  ),
  redirect: 'error',
});
assert.equal(login.status, 200);
const cookie = login.headers.get('set-cookie').split(';')[0];
async function api(path, body) {
  const result = await globalThis.fetch(origin + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
  });
  assert.ok(result.ok, 'Unexpected HTTP status: ' + result.status);
  return result.json();
}

const reference = 'COMPOSE-CHECK';
const text = 'Notice must be given in writing within twenty days.';
const { matters } = await api('matters');
let matter = matters.find((item) => item.reference === reference);
if (mode === 'create') {
  assert.equal(matters.length, 0, 'Use an empty test project.');
  ({ matter } = await api('matters', {
    title: 'Sample agreement',
    jurisdiction: 'ireland',
    reference,
  }));
  await api('matters/' + matter.id + '/documents', {
    filename: 'Notice.txt',
    mediaType: 'text/plain',
    contentBase64: Buffer.from(text).toString('base64'),
  });
}
assert.ok(matter, 'Sample matter missing');
for (let i = 0; i < 40; i++) {
  const { items } = await api('matters/' + matter.id + '/source-search', { query: 'notice' });
  if (items.some((item) => item.filename === 'Notice.txt' && item.quote.includes(text))) {
    console.log('Verified the sample agreement and its searchable source.');
    break;
  }
  if (i === 39) throw new Error('Sample text was not indexed');
  await delay(500);
}
