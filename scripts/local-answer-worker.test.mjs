import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { OPENAI_PREVIEW } from '@open-legal-workbench/contracts';
import { answerProvider } from './local-answer-worker-providers.mjs';

const key = 'sk-' + randomUUID();
const cloud = { LEGAL_PREVIEW_PROVIDER: 'openai' };
const reply = (value) => globalThis.Response.json(value);
const mockKey = (path) => {
  assert.equal(path, '/run/secrets/openai_api_key');
  return key + '\n';
};
const message = {
  type: 'message',
  role: 'assistant',
  status: 'completed',
  content: [{ type: 'output_text', text: '{"sources":[2]}' }],
};
const complete = {
  object: 'response',
  model: 'gpt-5.4-mini-2026-03-17',
  status: 'completed',
  error: null,
  incomplete_details: null,
  output: [{ type: 'reasoning' }, message],
};

test('local preview never opens a credential or accepts a custom network destination', async () => {
  const worker = await answerProvider(
    {},
    (url, opts) => {
      assert.equal(url, 'http://127.0.0.1:11434/api/generate');
      assert.equal(opts.headers.Authorization, undefined);
      assert.equal(opts.redirect, 'error');
      return reply({ done_reason: 'stop', response: '[{"source":0}]' });
    },
    () => assert.fail(),
  );
  assert.equal(worker.path, '/answer');
  assert.deepEqual(await worker.select('synthetic', 1), []);
  for (const env of [
    { LEGAL_PREVIEW_PROVIDER: 'other' },
    { LEGAL_OLLAMA_HOST: 'external.example' },
    { ...cloud, LEGAL_OLLAMA_HOST: 'ollama' },
  ])
    await assert.rejects(answerProvider(env, assert.fail, assert.fail), /Unsupported|Invalid/);
  await assert.rejects(
    answerProvider(cloud, assert.fail, () => 'bad\nkey'),
    /Invalid OpenAI secret/,
  );
});

test('the OpenAI worker requires its model-bound path and returns only source identifiers', async () => {
  const worker = await answerProvider(
    cloud,
    (url, opts) => {
      assert.equal(url, 'https://api.openai.com/v1/responses');
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.headers.Authorization, 'Bearer ' + key);
      assert.ok(!opts.body.includes(key));
      const request = JSON.parse(opts.body);
      assert.equal(request.model, complete.model);
      assert.equal(request.store, false);
      assert.equal(request.input, 'synthetic');
      assert.equal(request.text.format.strict, true);
      assert.equal(request.text.format.schema.properties.sources.items.maximum, 2);
      return reply(complete);
    },
    mockKey,
  );
  assert.equal(worker.path, '/answer/' + OPENAI_PREVIEW);
  assert.deepEqual(await worker.select('synthetic', 2), [{ source: 2 }]);
});

test('refusals, timeouts, redirects and malformed output never trigger a retry or fallback', async () => {
  for (const result of [
    () => {
      throw new Error('timeout');
    },
    () => new globalThis.Response(null, { status: 307 }),
    () => new globalThis.Response('x'.repeat(262145)),
    () => reply({ ...complete, status: 'incomplete' }),
    () => reply({ ...complete, error: {} }),
    () => reply({ ...complete, model: 'unexpected' }),
    () => reply({ ...complete, output: [message, message] }),
    () => reply({ ...complete, output: [{ ...message, content: [{ type: 'refusal' }] }] }),
    () => reply(complete), // passage 2 is out of range here
  ]) {
    let calls = 0;
    const worker = await answerProvider(
      cloud,
      () => {
        calls++;
        return result();
      },
      mockKey,
    );
    await assert.rejects(worker.select('synthetic', 1));
    assert.equal(calls, 1);
  }
});
