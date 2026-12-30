import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { Agent, createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { DocumentVersion, ExtractionVersion } from '@open-legal-workbench/contracts';
import type { AssessmentValidationInput } from '../../application/assessmentports.js';
import type { PreparedModelReview } from '../../application/model-reviewports.js';
import { createModelReviewManifest } from '../../modules/model-review/index.js';
import type { AssessmentSource } from '../../modules/model-review/assessment.js';
import { reviewInputSetSha256 } from '../../modules/reviews/index.js';
import { parseProcessingConfiguration } from '../../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../../test-support/processing.js';
import {
  decodeAssessmentResponse,
  OpenAIResponsesTransport,
  planAssessmentDispatch,
  RESPONSES_ADAPTER_VERSION,
  ResponsesAdapterError,
} from './responses.js';

const sha = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
const id = (value: number) => `10000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
const createdAt = '2026-10-27T00:00:00.000Z';
function fixture(endpoint = 'https://processor.example.invalid/v1/responses') {
  const profile = parseProcessingConfiguration({
    schemaVersion: 1,
    profiles: [
      {
        ...syntheticProcessingConfiguration.profiles[0],
        endpoint,
        reviewBudget: {
          currency: 'EUR',
          reservationMicros: 100,
          maxOutstandingMicros: 1000,
          maxConcurrentInvocations: 2,
        },
      },
    ],
  })[0]!;
  const source = (number: number, text: string): AssessmentSource => {
    const bytes = Buffer.from(text);
    const document: DocumentVersion = {
      schemaVersion: 1,
      id: id(number),
      matterId: id(3),
      contentSha256: sha(bytes),
      byteLength: bytes.length,
      mediaType: 'text/plain',
      createdAt,
    };
    const extraction: ExtractionVersion = {
      schemaVersion: 1,
      id: id(number + 10),
      documentVersionId: document.id,
      documentContentSha256: document.contentSha256,
      normalizedText: text,
      textSha256: sha(bytes),
      textEncoding: 'utf-8',
      extractorId: 'synthetic-responses-test',
      extractorVersion: '1',
      configurationSha256: sha('{}'),
      createdAt,
    };
    return { document, extraction, warnings: ['Synthetic extraction warning.'] };
  };
  const sources = [
    source(6, '\uFEFFSynthetic Éire 🧾. Notice is thirty days.\n'),
    source(7, 'Synthetic amendment: notice is sixty days.\n'),
  ];
  const inputs = sources.map((value, index) => ({
    documentVersionId: value.document.id,
    extractionVersionId: value.extraction.id,
    documentContentSha256: value.document.contentSha256,
    extractionTextSha256: value.extraction.textSha256,
    role: index === 0 ? ('contract' as const) : ('amendment' as const),
  }));
  const playbookText = 'Use the complete contract and amendment.';
  const manifest = createModelReviewManifest(
    {
      id: id(1),
      firmId: id(2),
      matterId: id(3),
      reviewId: id(4),
      principalId: id(5),
      reviewRevision: 0,
      policyRevision: 3,
      inputSetSha256: reviewInputSetSha256(
        inputs.map(({ role, ...value }) => {
          void role;
          return value;
        }),
        playbookText,
        sha,
      ),
      jurisdictionProfile: 'ireland',
      playbookText,
      criteria: [{ id: 'notice', text: 'Assess the notice period.' }],
      inputs,
      processor: { profileId: profile.id, configurationSha256: profile.configurationSha256 },
      promptVersion: 'contract-review-segments-v1',
      responseSchemaVersion: 'criterion-assessments-v1',
      budget: profile.reviewBudget!,
    },
    sha,
  );
  const plan = planAssessmentDispatch(manifest, sources, profile);
  const request: PreparedModelReview = {
    manifest,
    invocationId: id(30),
    body: plan.body,
    requestSha256: plan.requestSha256,
    protocol: {
      adapterVersion: plan.adapterVersion,
      contextSha256: plan.context.contextSha256,
      requestedModel: plan.requestedModel,
    },
    sources: sources.map((value) => ({
      documentVersionId: value.document.id,
      extractionVersionId: value.extraction.id,
      normalizedText: value.extraction.normalizedText,
    })),
  };
  return { profile, sources, manifest, plan, request };
}
const output = {
  schemaVersion: 1,
  assessments: [
    {
      criterionId: 'notice',
      outcome: 'unassessed',
      explanation: 'Synthetic limitation.',
      limitations: ['Not legal-quality evidence.'],
      citations: [],
      suggestion: null,
    },
  ],
};
function response(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'resp_synthetic_1',
    object: 'response',
    model: 'synthetic-returned-model-v1',
    status: 'completed',
    error: null,
    incomplete_details: null,
    output: [
      { type: 'reasoning', id: 'rs_synthetic', summary: [] },
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(output), annotations: [] }],
      },
    ],
    usage: {
      input_tokens: 10,
      output_tokens: 5,
      total_tokens: 15,
      input_tokens_details: { cached_tokens: 0 },
    },
    future_additive_metadata: true,
    ...overrides,
  };
}
function validation(
  value: unknown = response(),
  overrides: Partial<AssessmentValidationInput> = {},
): AssessmentValidationInput {
  const { manifest, sources, plan } = fixture();
  const bytes = value instanceof Uint8Array ? value : Buffer.from(JSON.stringify(value));
  return {
    manifest,
    sources,
    context: plan.context,
    invocationId: id(30),
    requestSha256: plan.requestSha256,
    adapterVersion: plan.adapterVersion,
    requestedModel: plan.requestedModel,
    receipt: {
      bytes,
      metadata: {
        id: id(31),
        byteLength: bytes.length,
        responseSha256: sha(bytes),
        recordedAt: createdAt,
        httpStatus: 200,
        providerRequestId: 'req_synthetic_header',
      },
    },
    ...overrides,
  };
}
function code(expected: string) {
  return (error: unknown): boolean => {
    assert.ok(error instanceof ResponsesAdapterError);
    assert.equal(error.code, expected);
    assert.equal(error.message, expected);
    assert.equal(error.cause, undefined);
    return true;
  };
}

test('planner binds the complete Unicode context and exact pinned Responses wire bytes', () => {
  const { manifest, profile, sources, plan } = fixture();
  assert.deepEqual(planAssessmentDispatch(manifest, sources.toReversed(), profile), plan);
  assert.equal(plan.requestSha256, sha(Buffer.from(plan.body)));
  assert.equal(
    plan.inputBytes,
    sources.reduce((sum, value) => sum + Buffer.byteLength(value.extraction.normalizedText), 0),
  );
  assert.equal(plan.adapterVersion, RESPONSES_ADAPTER_VERSION);
  const body = JSON.parse(plan.body) as Record<string, unknown>;
  assert.deepEqual(
    [body.store, body.stream, body.background, body.tool_choice, body.truncation, body.tools],
    [false, false, false, 'none', 'disabled', []],
  );
  const input = body.input as { content: { text: string }[] }[];
  const text = input[0]!.content[0]!.text;
  const supplied = JSON.parse(text) as {
    context: { segments: { text: string }[] };
    criteria: unknown;
    jurisdictionProfile: string;
  };
  assert.equal(
    supplied.context.segments.map((part) => part.text).join(''),
    sources.map((value) => value.extraction.normalizedText).join(''),
  );
  assert.deepEqual(supplied.criteria, manifest.criteria);
  assert.equal(supplied.jurisdictionProfile, 'ireland');
  assert.ok(!plan.body.includes(profile.credentialEnvironmentVariable));
  assert.throws(
    () =>
      planAssessmentDispatch(
        { ...manifest, processor: { ...manifest.processor, configurationSha256: 'f'.repeat(64) } },
        sources,
        profile,
      ),
    code('PROCESSOR_UNAVAILABLE'),
  );
  assert.throws(() =>
    planAssessmentDispatch(
      manifest,
      [
        {
          ...sources[0]!,
          extraction: { ...sources[0]!.extraction, normalizedText: 'Different bytes.' },
        },
        sources[1]!,
      ],
      profile,
    ),
  );
});

test('decoder reads durable bytes, permits reasoning and additive envelope metadata, and separates body identity from request trace', () => {
  const decoded = decodeAssessmentResponse(validation());
  assert.deepEqual(decoded.output, output);
  assert.equal(decoded.providerResponseId, 'resp_synthetic_1');
  assert.equal(decoded.returnedModel, 'synthetic-returned-model-v1');
  assert.deepEqual(decoded.usage, { inputTokens: 10, outputTokens: 5 });
  assert.equal(Object.isFrozen(decoded), true);
  assert.equal(Object.isFrozen(decoded.usage), true);
  assert.equal(decodeAssessmentResponse(validation(response({ usage: null }))).usage, undefined);
});

test('decoder rejects refusal, incomplete output, provider failure and unexpected actionable output', () => {
  assert.throws(
    () =>
      decodeAssessmentResponse(
        validation(
          response({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } }),
        ),
      ),
    code('RESPONSE_INCOMPLETE'),
  );
  assert.throws(
    () =>
      decodeAssessmentResponse(
        validation(
          response({ status: 'failed', error: { message: 'SYNTHETIC PRIVATE DIAGNOSTIC' } }),
        ),
      ),
    code('PROVIDER_ERROR'),
  );
  assert.throws(
    () =>
      decodeAssessmentResponse(
        validation(
          response({
            output: [
              {
                type: 'message',
                role: 'assistant',
                status: 'completed',
                content: [{ type: 'refusal', refusal: 'SYNTHETIC PRIVATE REFUSAL' }],
              },
            ],
          }),
        ),
      ),
    code('PROVIDER_REFUSAL'),
  );
  for (const item of [
    { type: 'function_call', name: 'unexpected', arguments: '{}' },
    { type: 'web_search_call', status: 'completed' },
    { type: 'future_action' },
    { type: 'message', role: 'assistant', status: 'incomplete', content: [] },
  ])
    assert.throws(
      () => decodeAssessmentResponse(validation(response({ output: [item] }))),
      code('RESPONSE_INVALID'),
    );
  const message = {
    type: 'message',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: JSON.stringify(output), annotations: [] }],
  };
  assert.throws(
    () => decodeAssessmentResponse(validation(response({ output: [message, message] }))),
    code('RESPONSE_INVALID'),
  );
  assert.throws(
    () =>
      decodeAssessmentResponse(
        validation(
          response({
            output: [
              {
                ...message,
                content: [
                  {
                    type: 'output_text',
                    text: JSON.stringify(output),
                    annotations: [{ type: 'url_citation', url: 'https://example.invalid' }],
                  },
                ],
              },
            ],
          }),
        ),
      ),
    code('RESPONSE_INVALID'),
  );
});

test('decoder rejects corrupt receipts, invalid UTF-8/JSON, invalid usage and malformed identities without raw diagnostics', () => {
  const input = validation();
  assert.throws(
    () =>
      decodeAssessmentResponse({
        ...input,
        receipt: {
          ...input.receipt,
          metadata: { ...input.receipt.metadata, responseSha256: 'f'.repeat(64) },
        },
      }),
    code('RESPONSE_INVALID'),
  );
  assert.throws(
    () =>
      decodeAssessmentResponse({
        ...input,
        receipt: {
          ...input.receipt,
          metadata: { ...input.receipt.metadata, byteLength: input.receipt.bytes.length + 1 },
        },
      }),
    code('RESPONSE_INVALID'),
  );
  assert.throws(
    () =>
      decodeAssessmentResponse({
        ...input,
        receipt: { ...input.receipt, metadata: { ...input.receipt.metadata, httpStatus: 429 } },
      }),
    code('PROVIDER_ERROR'),
  );
  for (const bytes of [
    Buffer.from([0xff, 0xfe]),
    Buffer.from('SYNTHETIC PRIVATE NON-JSON'),
    new Uint8Array(0),
    new Uint8Array(262_145),
  ])
    assert.throws(() => decodeAssessmentResponse(validation(bytes)), code('RESPONSE_INVALID'));
  for (const usage of [
    { input_tokens: -1, output_tokens: 5, total_tokens: 4 },
    { input_tokens: 1, output_tokens: 1, total_tokens: 3 },
    { input_tokens: '1', output_tokens: 2, total_tokens: 3 },
    {
      input_tokens: Number.MAX_SAFE_INTEGER,
      output_tokens: 1,
      total_tokens: Number.MAX_SAFE_INTEGER,
    },
  ])
    assert.throws(
      () => decodeAssessmentResponse(validation(response({ usage }))),
      code('RESPONSE_INVALID'),
    );
  for (const change of [
    { id: '\nprivate' },
    { model: '' },
    { object: 'different' },
    { error: undefined },
    { incomplete_details: { reason: 'unknown' } },
  ])
    assert.throws(() => decodeAssessmentResponse(validation(response(change))));
});

test('decoder rejects deeply nested and malformed assessment payloads as deterministic assessment failures', () => {
  const deep = `{"schemaVersion":1,"assessments":[],"unexpected":${'{"nested":'.repeat(100)}null${'}'.repeat(100)}}`;
  for (const payload of [
    deep,
    JSON.stringify({ ...output, assessments: [{ ...output.assessments[0], explanation: 42 }] }),
  ]) {
    const value = response({
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          content: [{ type: 'output_text', text: payload, annotations: [] }],
        },
      ],
    });
    assert.throws(() => decodeAssessmentResponse(validation(value)), code('INVALID_ASSESSMENT'));
  }
});

test('transport submits exact bytes once over verified HTTPS, durably exposes non-2xx bodies, and never follows redirects', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legal-responses-tls-'));
  const keyPath = join(root, 'synthetic.key');
  const certificatePath = join(root, 'synthetic.crt');
  const generated = spawnSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      keyPath,
      '-out',
      certificatePath,
      '-days',
      '2',
      '-subj',
      '/CN=localhost',
      '-addext',
      'subjectAltName=DNS:localhost,IP:127.0.0.1',
    ],
    { stdio: 'ignore' },
  );
  assert.equal(generated.status, 0, 'Synthetic local TLS certificate generation must succeed.');
  const certificate = await readFile(certificatePath);
  const key = await readFile(keyPath);
  const requests: {
    body: Buffer;
    authorization: string | undefined;
    clientId: string | undefined;
    path: string | undefined;
  }[] = [];
  let status = 200;
  const server = createServer({ key, cert: certificate }, (incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
    incoming.on('end', () => {
      requests.push({
        body: Buffer.concat(chunks),
        authorization: incoming.headers.authorization,
        clientId: incoming.headers['x-client-request-id'] as string | undefined,
        path: incoming.url,
      });
      outgoing.writeHead(status, {
        'content-type': 'application/json',
        'x-request-id': 'req_synthetic_tls',
        ...(status === 302 ? { location: '/must-not-follow' } : {}),
      });
      outgoing.end(
        status === 200
          ? JSON.stringify(response())
          : JSON.stringify({ error: 'Synthetic protocol failure.' }),
      );
    });
  });
  const agent = new Agent({ ca: certificate, keepAlive: false });
  try {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const { profile, request } = fixture(`https://127.0.0.1:${address.port}/v1/responses`);
    let credentialReads = 0;
    const transport = new OpenAIResponsesTransport({
      profiles: [profile],
      credentialFor: () => {
        credentialReads++;
        return 'synthetic-not-a-provider-key';
      },
      httpsAgent: agent,
    });
    const captured = await transport.dispatch(request, new AbortController().signal);
    const chunks: Uint8Array[] = [];
    for await (const chunk of captured.body) chunks.push(chunk);
    assert.equal(captured.httpStatus, 200);
    assert.equal(captured.providerRequestId, 'req_synthetic_tls');
    assert.equal(Buffer.concat(chunks).toString(), JSON.stringify(response()));
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0]!.body, Buffer.from(request.body));
    assert.equal(requests[0]!.authorization, 'Bearer synthetic-not-a-provider-key');
    assert.equal(requests[0]!.clientId, request.invocationId);
    assert.equal(requests[0]!.path, '/v1/responses');
    for (const failureStatus of [429, 500, 302]) {
      status = failureStatus;
      const result = await transport.dispatch(request, new AbortController().signal);
      const received: Uint8Array[] = [];
      for await (const chunk of result.body) received.push(chunk);
      assert.equal(result.httpStatus, failureStatus);
      assert.equal(
        Buffer.concat(received).toString(),
        JSON.stringify({ error: 'Synthetic protocol failure.' }),
      );
    }
    assert.equal(requests.length, 4, 'No retry or redirect may create another request.');
    const before = credentialReads;
    const altered = JSON.parse(request.body) as Record<string, unknown>;
    for (const flags of [
      { store: true },
      { tools: [{ type: 'web_search' }] },
      { previous_response_id: 'resp_foreign' },
      { model: 'different-model' },
      { instructions: 'Hostile replacement' },
    ]) {
      const body = JSON.stringify({ ...altered, ...flags });
      await assert.rejects(
        transport.dispatch(
          { ...request, body, requestSha256: sha(body) },
          new AbortController().signal,
        ),
      );
    }
    await assert.rejects(
      transport.dispatch({ ...request, body: `${request.body} ` }, new AbortController().signal),
      code('PROCESSOR_UNAVAILABLE'),
    );
    assert.equal(
      credentialReads,
      before,
      'Malformed persisted requests must fail before credential access.',
    );
    assert.equal(requests.length, 4);
    const defaultTrust = new OpenAIResponsesTransport({
      profiles: [profile],
      credentialFor: () => 'synthetic-not-a-provider-key',
    });
    await assert.rejects(
      defaultTrust.dispatch(request, new AbortController().signal),
      code('DISPATCH_OUTCOME_UNKNOWN'),
    );
    assert.equal(requests.length, 4, 'A self-signed server is not trusted by default.');
    // Isolate the unsafe ambient setting: production transport must explicitly override it.
    const child = spawn(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import { OpenAIResponsesTransport } from ${JSON.stringify(new URL('./responses.js', import.meta.url).href)};
      let input = ''; for await (const chunk of process.stdin) input += chunk;
      const { profile, request } = JSON.parse(input);
      try {
        await new OpenAIResponsesTransport({profiles:[profile],credentialFor:()=> 'synthetic-only'}).dispatch(request,new AbortController().signal);
        process.exitCode=7;
      } catch(error) { process.exitCode=error.code==='DISPATCH_OUTCOME_UNKNOWN'?0:8; }
    `,
      ],
      {
        env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
        stdio: ['pipe', 'ignore', 'ignore'],
      },
    );
    const childExited = new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    const childDeadline = setTimeout(() => child.kill('SIGKILL'), 5000);
    childDeadline.unref();
    child.stdin.end(JSON.stringify({ profile, request }));
    try {
      assert.equal(
        await childExited,
        0,
        'Explicit verification must survive the unsafe ambient TLS setting.',
      );
    } finally {
      clearTimeout(childDeadline);
    }
    assert.equal(requests.length, 4);
    assert.throws(
      () =>
        new OpenAIResponsesTransport({
          profiles: [profile],
          credentialFor: () => '',
          httpsAgent: new Agent({ rejectUnauthorized: false }),
        }),
      code('PROCESSOR_UNAVAILABLE'),
    );
    const credentialFailure = new OpenAIResponsesTransport({
      profiles: [profile],
      credentialFor: () => {
        throw new Error('SYNTHETIC PRIVATE CREDENTIAL ERROR');
      },
      httpsAgent: agent,
    });
    await assert.rejects(
      credentialFailure.dispatch(request, new AbortController().signal),
      code('PROCESSOR_UNAVAILABLE'),
    );
  } finally {
    agent.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});

test('transport rejects a changed configured fingerprint or insecure endpoint before credentials', async () => {
  const { profile, request } = fixture();
  let reads = 0;
  for (const configured of [
    { ...profile, configurationSha256: 'f'.repeat(64) },
    { ...profile, endpoint: 'http://127.0.0.1:1/v1/responses' },
  ]) {
    const transport = new OpenAIResponsesTransport({
      profiles: [configured],
      credentialFor: () => {
        reads++;
        return 'synthetic-only';
      },
    });
    await assert.rejects(
      transport.dispatch(request, new AbortController().signal),
      code('PROCESSOR_UNAVAILABLE'),
    );
  }
  assert.equal(reads, 0);
});
