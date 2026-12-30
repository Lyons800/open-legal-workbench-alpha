import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { reviewInputSetSha256 } from '../reviews/index.js';
import {
  createModelInvocation,
  createModelReviewManifest,
  createModelReviewRequest,
  markModelInvocationDispatching,
  markModelInvocationUnknown,
  modelInvocationRecoveryAction,
  modelReviewArgumentsSha256,
  normalizeModelResponseMetadata,
  recordModelResponse,
  type CreateModelReviewManifest,
  type ModelReviewInput,
  type ModelReviewManifest,
  type ModelResponseReceipt,
  type ModelResponseMetadata,
} from './index.js';
import type { CreateModelReviewRunInput } from '@open-legal-workbench/contracts';

const id = (suffix: number) => `10000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const hashText = (text: string) => sha(new TextEncoder().encode(text));
const contractText = '\uFEFFCafé “notice” 🧾 e\u0301.\nRepeated clause.\nRepeated clause.\n';
const amendmentText = 'Owned amendment: notice is 60 days.\n';
const binding = (
  number: number,
  role: 'contract' | 'amendment',
  text: string,
): ModelReviewInput => ({
  documentVersionId: id(number),
  extractionVersionId: id(number + 10),
  documentContentSha256: hashText(`owned-original-${number}`),
  extractionTextSha256: hashText(text),
  role,
});
function input(overrides: Partial<CreateModelReviewManifest> = {}): CreateModelReviewManifest {
  const value = {
    id: id(1),
    firmId: id(2),
    matterId: id(3),
    reviewId: id(4),
    principalId: id(5),
    reviewRevision: 7,
    policyRevision: 11,
    jurisdictionProfile: 'ireland' as const,
    playbookText: 'Owned playbook.',
    criteria: [{ id: 'notice', text: 'Check the notice period.' }],
    inputs: [binding(6, 'contract', contractText), binding(7, 'amendment', amendmentText)],
    processor: { profileId: 'owned-review', configurationSha256: 'a'.repeat(64) },
    promptVersion: 'contract-review-v1',
    responseSchemaVersion: 'assessment-v1',
    budget: {
      currency: 'EUR' as const,
      reservationMicros: 100,
      maxOutstandingMicros: 1000,
      maxConcurrentInvocations: 2,
    },
    ...overrides,
  };
  const bindings = value.inputs.map(({ role: discarded, ...source }) => {
    void discarded;
    return source;
  });
  return {
    ...value,
    inputSetSha256:
      overrides.inputSetSha256 ?? reviewInputSetSha256(bindings, value.playbookText, sha),
  };
}
const sources = () => [
  { documentVersionId: id(6), extractionVersionId: id(16), normalizedText: contractText },
  { documentVersionId: id(7), extractionVersionId: id(17), normalizedText: amendmentText },
];
const request = (): CreateModelReviewRunInput => ({
  profileId: 'owned-review',
  inputs: [
    { documentVersionId: id(6), role: 'contract' },
    { documentVersionId: id(7), role: 'amendment' },
  ],
  criteria: [{ id: 'notice', text: 'Check the notice period.' }],
  idempotencyKey: id(30),
  expectedReviewRevision: 7,
});
const manifest = () => createModelReviewManifest(input(), sha);
const invocation = () =>
  createModelInvocation({
    id: id(31),
    runId: id(1),
    manifestSha256: manifest().manifestSha256,
    requestSha256: 'b'.repeat(64),
  });
const receipt = (): ModelResponseReceipt => ({
  id: id(32),
  responseSha256: hashText('owned bounded receipt'),
  byteLength: 21,
  recordedAt: '2026-10-27T00:00:00.000Z',
});

test('manifest freezes the complete case, processing epoch, roles, criteria and budget', () => {
  const source = input();
  const value = createModelReviewManifest(source, sha);
  assert.match(value.manifestSha256, /^[a-f0-9]{64}$/);
  assert.equal(value.inputSetSha256, source.inputSetSha256);
  assert.equal(value.policyRevision, 11);
  for (const part of [
    value,
    value.inputs,
    ...value.inputs,
    value.criteria,
    ...value.criteria,
    value.processor,
    value.budget,
  ])
    assert.equal(Object.isFrozen(part), true);
  const reversed = {
    ...source,
    inputs: source.inputs.toReversed(),
    processor: { configurationSha256: 'a'.repeat(64), profileId: 'owned-review' },
  };
  assert.deepEqual(createModelReviewManifest(reversed, sha), value);
  source.criteria[0]!.text = 'later mutation';
  assert.equal(value.criteria[0]?.text, 'Check the notice period.');
});

test('manifest identity changes for processing and legal context rather than following newer state', () => {
  const original = manifest().manifestSha256;
  for (const change of [
    { id: id(99) },
    { principalId: id(99) },
    { reviewRevision: 8 },
    { policyRevision: 12 },
    { jurisdictionProfile: 'scotland' as const },
    { processor: { profileId: 'other-review', configurationSha256: 'a'.repeat(64) } },
    { processor: { profileId: 'owned-review', configurationSha256: 'c'.repeat(64) } },
    { promptVersion: 'contract-review-v2' },
    { responseSchemaVersion: 'assessment-v2' },
    { criteria: [{ id: 'notice', text: 'A changed criterion.' }] },
    { budget: { ...input().budget, reservationMicros: 101 } },
  ])
    assert.notEqual(createModelReviewManifest(input(change), sha).manifestSha256, original);
});

test('a manifest cannot omit an amendment, duplicate roles or use a stale input-set hash', () => {
  const original = input();
  for (const change of [
    { ...original, inputs: original.inputs.slice(0, 1) },
    { ...original, inputSetSha256: 'f'.repeat(64) },
    {
      ...original,
      inputs: original.inputs.map((source) => ({ ...source, role: 'contract' as const })),
    },
    { ...original, inputs: [binding(7, 'amendment', amendmentText)] },
    {
      ...original,
      inputs: [original.inputs[0]!, { ...original.inputs[0]!, role: 'amendment' as const }],
    },
  ])
    assert.throws(() => createModelReviewManifest(change, sha));
});

test('criterion IDs are unique and combined playbook/criteria count Unicode code points', () => {
  assert.throws(() =>
    createModelReviewManifest(
      input({
        criteria: [
          { id: 'notice', text: 'one' },
          { id: 'notice', text: 'two' },
        ],
      }),
      sha,
    ),
  );
  assert.throws(() =>
    createModelReviewManifest(input({ criteria: [{ id: 'notice', text: '\ud800' }] }), sha),
  );
  const allowed = input({
    playbookText: '🧾'.repeat(11_999),
    criteria: [{ id: 'notice', text: 'X' }],
  });
  assert.equal(createModelReviewManifest(allowed, sha).criteria.length, 1);
  assert.throws(() =>
    createModelReviewManifest(
      input({ playbookText: '🧾'.repeat(12_000), criteria: [{ id: 'notice', text: 'X' }] }),
      sha,
    ),
  );
});

test('manifest rejects invalid epochs, profile identities, budgets and hash adapters', () => {
  for (const change of [
    { policyRevision: -1 },
    { reviewRevision: Number.MAX_SAFE_INTEGER + 1 },
    { processor: { profileId: 'wrong--slug', configurationSha256: 'a'.repeat(64) } },
    { budget: { ...input().budget, maxOutstandingMicros: 99 } },
    { budget: { ...input().budget, maxConcurrentInvocations: 17 } },
  ])
    assert.throws(() => createModelReviewManifest(input(change), sha));
  assert.throws(() => createModelReviewManifest(input(), () => 'not-a-hash'));
});

test('idempotency argument digest excludes operation key and canonicalizes source role order', () => {
  const original = request();
  const reversed: CreateModelReviewRunInput = {
    ...original,
    idempotencyKey: id(40),
    inputs: [original.inputs[1]!, original.inputs[0]],
  };
  assert.equal(
    modelReviewArgumentsSha256(original, sha),
    modelReviewArgumentsSha256(reversed, sha),
  );
  assert.notEqual(
    modelReviewArgumentsSha256(original, sha),
    modelReviewArgumentsSha256({ ...original, expectedReviewRevision: 8 }, sha),
  );
  assert.throws(() =>
    modelReviewArgumentsSha256(
      {
        ...original,
        criteria: [
          { id: 'same', text: 'one' },
          { id: 'same', text: 'two' },
        ],
      },
      sha,
    ),
  );
  assert.throws(() =>
    modelReviewArgumentsSha256(
      {
        ...original,
        inputs: [
          { documentVersionId: id(6), role: 'contract' },
          { documentVersionId: id(6), role: 'amendment' },
        ],
      },
      sha,
    ),
  );
});

test('the request preserves every Unicode source byte and has a reproducible owned-envelope digest', () => {
  const value = createModelReviewRequest(manifest(), sources(), sha);
  assert.equal(value.inputBytes, new TextEncoder().encode(contractText + amendmentText).length);
  assert.equal(value.requestSha256, hashText(value.body));
  const decoded: unknown = JSON.parse(value.body);
  assert.ok(
    typeof decoded === 'object' &&
      decoded !== null &&
      'sources' in decoded &&
      Array.isArray(decoded.sources),
  );
  assert.equal((decoded.sources[0] as { normalizedText: string }).normalizedText, contractText);
  assert.deepEqual(createModelReviewRequest(manifest(), sources().toReversed(), sha), value);
  assert.equal(Object.isFrozen(value), true);
});

test('request preparation rejects stale versions, altered text, malformed Unicode and incomplete context', () => {
  for (const supplied of [
    sources().slice(0, 1),
    [sources()[0]!, sources()[0]!],
    sources().map((source) => ({ ...source, extractionVersionId: id(99) })),
    sources().map((source) => ({ ...source, normalizedText: source.normalizedText.trim() })),
    sources().map((source) => ({ ...source, normalizedText: '\ud800' })),
  ])
    assert.throws(() => createModelReviewRequest(manifest(), supplied, sha));
  assert.throws(() =>
    createModelReviewRequest(
      { ...manifest(), schemaVersion: 2 } as unknown as ModelReviewManifest,
      sources(),
      sha,
    ),
  );
  assert.throws(() =>
    createModelReviewRequest({ ...manifest(), manifestSha256: 'f'.repeat(64) }, sources(), sha),
  );
});

test('source admission counts aggregate UTF-8 bytes without truncation', () => {
  for (const length of [131_072, 131_073]) {
    const text = 'a'.repeat(length);
    const only = binding(6, 'contract', text);
    const prepared = () =>
      createModelReviewRequest(
        createModelReviewManifest(input({ inputs: [only] }), sha),
        [
          {
            documentVersionId: only.documentVersionId,
            extractionVersionId: only.extractionVersionId,
            normalizedText: text,
          },
        ],
        sha,
      );
    if (length === 131_072) assert.equal(prepared().inputBytes, length);
    else assert.throws(prepared);
  }
});

test('a dispatch intent is single-use and ambiguous recovery never submits automatically', () => {
  const prepared = invocation();
  assert.equal(modelInvocationRecoveryAction(prepared), 'dispatch');
  const submitted = markModelInvocationDispatching(prepared);
  assert.equal(modelInvocationRecoveryAction(submitted), 'stop-unknown');
  assert.throws(() => markModelInvocationDispatching(submitted));
  const unknown = markModelInvocationUnknown(submitted);
  assert.equal(markModelInvocationUnknown(unknown), unknown);
  assert.equal(modelInvocationRecoveryAction(unknown), 'stop-unknown');
  assert.throws(() => markModelInvocationDispatching(unknown));
  assert.throws(() => recordModelResponse(unknown, receipt()));
  assert.throws(() => markModelInvocationUnknown(prepared));
});

test('a stored receipt parks without another invocation and exact recording retries are idempotent', () => {
  const submitted = markModelInvocationDispatching(invocation());
  const recorded = recordModelResponse(submitted, receipt());
  assert.equal(modelInvocationRecoveryAction(recorded), 'park-receipt');
  assert.equal(recordModelResponse(recorded, { ...receipt() }), recorded);
  const reordered = {
    ...recorded,
    receipt: Object.fromEntries(
      Object.entries(receipt()).toReversed(),
    ) as unknown as ModelResponseReceipt,
  };
  assert.equal(recordModelResponse(reordered, receipt()), reordered);
  assert.throws(() =>
    recordModelResponse(recorded, { ...receipt(), responseSha256: 'c'.repeat(64) }),
  );
  assert.throws(() => markModelInvocationUnknown(recorded));
  assert.equal(Object.isFrozen(recorded.receipt), true);
  assert.equal(recorded.receipt?.usage, undefined);
});

test('receipt usage preserves unknown versus known zero and invalid receipt metadata fails', () => {
  const submitted = markModelInvocationDispatching(invocation());
  const known = recordModelResponse(submitted, {
    ...receipt(),
    usage: { inputTokens: 0, outputTokens: 0 },
  });
  assert.deepEqual(known.receipt?.usage, { inputTokens: 0, outputTokens: 0 });
  assert.equal(Object.isFrozen(known.receipt?.usage), true);
  for (const invalid of [
    { ...receipt(), byteLength: 262_145 },
    { ...receipt(), byteLength: -1 },
    { ...receipt(), recordedAt: 'not-a-timestamp' },
    { ...receipt(), usage: { inputTokens: -1, outputTokens: 0 } },
    { ...receipt(), usage: null },
  ])
    assert.throws(() => recordModelResponse(submitted, invalid as ModelResponseReceipt));
});

test('known failure retains detached metadata without inventing receipt bytes or zero usage', () => {
  const metadata = {
    providerRequestId: 'owned-request',
    usage: { inputTokens: 12, outputTokens: 0 },
  };
  const unknown = markModelInvocationUnknown(
    markModelInvocationDispatching(invocation()),
    metadata,
  );
  metadata.usage.inputTokens = 99;
  assert.equal(unknown.providerRequestId, 'owned-request');
  assert.deepEqual(unknown.usage, { inputTokens: 12, outputTokens: 0 });
  assert.equal(unknown.receipt, undefined);
  assert.equal(Object.isFrozen(unknown), true);
  assert.equal(Object.isFrozen(unknown.usage), true);
  assert.equal(markModelInvocationUnknown(unknown), unknown);
  assert.equal(
    markModelInvocationUnknown(unknown, {
      usage: { outputTokens: 0, inputTokens: 12 },
      providerRequestId: 'owned-request',
    }),
    unknown,
  );
  assert.throws(() => markModelInvocationUnknown(unknown, { providerRequestId: 'other-request' }));
  assert.throws(() => markModelInvocationUnknown(unknown, {}));
  const identityOnly = markModelInvocationUnknown(markModelInvocationDispatching(invocation()), {
    providerRequestId: 'owned-request',
  });
  assert.equal(identityOnly.usage, undefined);
  const absent = markModelInvocationUnknown(markModelInvocationDispatching(invocation()));
  assert.equal(absent.usage, undefined);
  assert.equal(absent.providerRequestId, undefined);
  assert.deepEqual(normalizeModelResponseMetadata({}), {});
});

test('response metadata rejects payloads, malformed identifiers and invalid usage before storage', () => {
  for (const value of [
    null,
    [],
    { bytes: new Uint8Array([1]) },
    { providerRequestId: '' },
    { providerRequestId: 'a'.repeat(181) },
    { providerRequestId: 'owned\nrequest' },
    { providerRequestId: 'owned\u009brequest' },
    { providerRequestId: '\ud800' },
    { usage: null },
    { usage: { inputTokens: 1 } },
    { usage: { inputTokens: 1, outputTokens: 2, extra: true } },
    { usage: { inputTokens: -1, outputTokens: 0 } },
    { usage: { inputTokens: 0, outputTokens: Number.MAX_SAFE_INTEGER + 1 } },
  ])
    assert.throws(() => normalizeModelResponseMetadata(value as unknown as ModelResponseMetadata));
  const normalized = normalizeModelResponseMetadata({
    providerRequestId: '🧾'.repeat(180),
    usage: { inputTokens: 0, outputTokens: 0 },
  });
  assert.equal(Object.isFrozen(normalized), true);
  assert.equal(Object.isFrozen(normalized.usage), true);
  assert.throws(() =>
    modelInvocationRecoveryAction({
      ...invocation(),
      providerRequestId: 'cannot-appear-before-unknown',
    }),
  );
});

test('actual HTTP status is bounded immutable receipt metadata and retained on known failures', () => {
  for (const httpStatus of [100, 200, 429, 599]) {
    assert.equal(normalizeModelResponseMetadata({ httpStatus }).httpStatus, httpStatus);
    const submitted = markModelInvocationDispatching(invocation());
    const unknown = markModelInvocationUnknown(submitted, { httpStatus });
    assert.equal(unknown.httpStatus, httpStatus);
    assert.equal(markModelInvocationUnknown(unknown, { httpStatus }), unknown);
    assert.throws(() =>
      markModelInvocationUnknown(unknown, { httpStatus: httpStatus === 200 ? 201 : 200 }),
    );
    const recorded = recordModelResponse(submitted, { ...receipt(), httpStatus });
    assert.equal(recorded.receipt?.httpStatus, httpStatus);
    assert.equal(recordModelResponse(recorded, { ...receipt(), httpStatus }), recorded);
    assert.throws(() =>
      recordModelResponse(recorded, { ...receipt(), httpStatus: httpStatus === 200 ? 201 : 200 }),
    );
  }
  assert.equal(normalizeModelResponseMetadata({}).httpStatus, undefined);
  for (const httpStatus of [99, 600, 200.5, NaN, Infinity, '200', null])
    assert.throws(() =>
      normalizeModelResponseMetadata({ httpStatus } as unknown as ModelResponseMetadata),
    );
});
