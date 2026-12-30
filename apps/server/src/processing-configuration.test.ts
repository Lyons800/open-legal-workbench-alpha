import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  parseProcessingConfiguration,
  ProcessingConfigurationError,
} from './processing-configuration.js';

const descriptor = () => ({
  id: 'regional-review',
  protocol: 'openai-responses-v1',
  processingMode: 'customer-controlled-cloud',
  endpoint: 'https://regional.processor.example/v1/responses',
  model: 'synthetic-model-2026-10-27',
  credentialEnvironmentVariable: 'LEGAL_MODEL_SYNTHETIC_KEY',
  accountBinding: 'synthetic-account-a',
  processingLocation: 'UK',
  dataPolicyReference: 'synthetic-policy-v1',
  storeResponses: false,
  limits: {
    maxInputBytes: 131_072,
    maxOutputTokens: 4096,
    maxResponseBytes: 262_144,
    requestTimeoutMs: 30_000,
  },
});
const configuration = (profile: unknown = descriptor()) => ({
  schemaVersion: 1,
  profiles: [profile],
});
const parse = (profile: unknown = descriptor()) =>
  parseProcessingConfiguration(configuration(profile));
function rejected(value: unknown) {
  assert.throws(
    () => parseProcessingConfiguration(value),
    (error: unknown) =>
      error instanceof ProcessingConfigurationError &&
      error.message === 'Invalid processing configuration.',
  );
}

test('the empty versioned catalog explicitly disables processing', () => {
  const profiles = parseProcessingConfiguration({ schemaVersion: 1, profiles: [] });
  assert.deepEqual(profiles, []);
  assert.equal(Object.isFrozen(profiles), true);
});

test('the catalog is bounded to sixteen explicitly configured profiles', () => {
  const profiles = Array.from({ length: 17 }, (_, index) => ({
    ...descriptor(),
    id: `profile-${index}`,
  }));
  assert.equal(
    parseProcessingConfiguration({ schemaVersion: 1, profiles: profiles.slice(0, 16) }).length,
    16,
  );
  rejected({ schemaVersion: 1, profiles });
});

test('validated operator destinations and references survive unchanged without credential resolution', () => {
  const profile = descriptor();
  const [configured] = parse(profile);
  assert.ok(configured);
  const { configurationSha256, ...actual } = configured;
  assert.deepEqual(actual, profile);
  assert.match(configurationSha256, /^[0-9a-f]{64}$/);
  assert.equal(Object.isFrozen(configured), true);
  assert.equal(Object.isFrozen(configured.limits), true);
  assert.equal(Reflect.set(configured, 'model', 'changed'), false);
  assert.equal(Reflect.set(configured.limits, 'maxInputBytes', 1), false);
  profile.model = 'later-source-mutation';
  profile.limits.maxInputBytes = 1;
  assert.equal(configured.model, 'synthetic-model-2026-10-27');
  assert.equal(configured.limits.maxInputBytes, 131_072);
});

test('canonical identity has an independent sorted-key reference including configuration version', () => {
  const exact =
    '{"accountBinding":"synthetic-account-a","credentialEnvironmentVariable":"LEGAL_MODEL_SYNTHETIC_KEY","dataPolicyReference":"synthetic-policy-v1","endpoint":"https://regional.processor.example/v1/responses","id":"regional-review","limits":{"maxInputBytes":131072,"maxOutputTokens":4096,"maxResponseBytes":262144,"requestTimeoutMs":30000},"model":"synthetic-model-2026-10-27","processingLocation":"UK","processingMode":"customer-controlled-cloud","protocol":"openai-responses-v1","schemaVersion":1,"storeResponses":false}';
  assert.equal(
    parse()[0]?.configurationSha256,
    createHash('sha256').update(exact, 'utf8').digest('hex'),
  );
  const profile = descriptor();
  const reordered: Record<string, unknown> = Object.fromEntries(
    Object.entries(profile).toReversed(),
  );
  reordered.limits = Object.fromEntries(Object.entries(profile.limits).toReversed());
  assert.equal(parse(reordered)[0]?.configurationSha256, parse()[0]?.configurationSha256);
});

test('every variable processing parameter changes identity and catalog order does not', () => {
  const baseline = parse()[0]?.configurationSha256;
  for (const change of [
    { id: 'another-review' },
    { endpoint: 'https://another-region.processor.example/v1/responses' },
    { model: 'another-explicit-model' },
    { credentialEnvironmentVariable: 'LEGAL_MODEL_ANOTHER_KEY' },
    { accountBinding: 'synthetic-account-b' },
    { processingLocation: 'Ireland' },
    { dataPolicyReference: 'synthetic-policy-v2' },
    ...Object.keys(descriptor().limits).map((field) => ({
      limits: { ...descriptor().limits, [field]: 2048 },
    })),
  ])
    assert.notEqual(parse({ ...descriptor(), ...change })[0]?.configurationSha256, baseline);
  const first = descriptor();
  const second = { ...descriptor(), id: 'second-review', accountBinding: 'synthetic-account-b' };
  const ordered = parseProcessingConfiguration({ schemaVersion: 1, profiles: [first, second] });
  const reversed = parseProcessingConfiguration({ schemaVersion: 1, profiles: [second, first] });
  assert.equal(ordered[0]?.configurationSha256, reversed[1]?.configurationSha256);
  assert.equal(ordered[1]?.configurationSha256, reversed[0]?.configurationSha256);
});

test('unknown fields and embedded credentials are rejected with value-free errors', () => {
  const embedded = 'owned-synthetic-credential-never-log';
  for (const value of [
    { ...configuration(), apiKey: embedded },
    configuration({ ...descriptor(), apiKey: embedded }),
    configuration({ ...descriptor(), headers: { Authorization: `Bearer ${embedded}` } }),
    configuration({ ...descriptor(), limits: { ...descriptor().limits, secret: embedded } }),
    configuration({ ...descriptor(), credentialEnvironmentVariable: embedded }),
  ])
    rejected(value);
});

test('only explicit versioned cloud profiles with response storage disabled are admitted', () => {
  for (const value of [
    undefined,
    null,
    [],
    {},
    { schemaVersion: 2, profiles: [] },
    { schemaVersion: '1', profiles: [] },
    { schemaVersion: 1, profiles: null },
    { schemaVersion: 1, profiles: {} },
    { schemaVersion: 1, profiles: new Array<unknown>(1) },
    configuration(null),
    configuration({ ...descriptor(), protocol: 'openai-compatible' }),
    configuration({ ...descriptor(), processingMode: 'local' }),
    configuration({ ...descriptor(), storeResponses: true }),
    configuration({ ...descriptor(), storeResponses: 'false' }),
  ])
    rejected(value);
  for (const field of Object.keys(descriptor())) {
    const incomplete: Record<string, unknown> = { ...descriptor() };
    delete incomplete[field];
    rejected(configuration(incomplete));
  }
});

test('profile IDs and credential references cannot substitute system environment variables', () => {
  for (const id of ['', 'A', 'review_id', '-review', 'review-', 'two--parts', 'a'.repeat(65)])
    rejected(configuration({ ...descriptor(), id }));
  for (const credentialEnvironmentVariable of [
    'HOME',
    'PATH',
    'OPENAI_API_KEY',
    'LEGAL_MODEL_',
    'LEGAL_MODEL_lowercase',
    'LEGAL_MODEL_KEY;OTHER',
    'LEGAL_MODEL_KEY\n',
  ])
    rejected(configuration({ ...descriptor(), credentialEnvironmentVariable }));
  rejected({ schemaVersion: 1, profiles: [descriptor(), descriptor()] });
  assert.equal(parse({ ...descriptor(), id: 'a' })[0]?.id, 'a');
  assert.equal(parse({ ...descriptor(), id: 'a'.repeat(64) })[0]?.id.length, 64);
});

test('endpoints must be exact absolute HTTPS destinations without user information or suffixes', () => {
  for (const endpoint of [
    'http://processor.example/v1/responses',
    'file:///v1/responses',
    'data:text/plain,synthetic',
    '/v1/responses',
    'https:processor.example/v1/responses',
    'https://PROCESSOR.example/v1/responses',
    'https://processor.example:443/v1/responses',
    'https://processor.example/v1/../responses',
    'https://processor.example',
    'https://user:synthetic@processor.example/v1/responses',
    'https://@processor.example/v1/responses',
    'https://processor.example/v1/responses?api_key=synthetic',
    'https://processor.example/v1/responses?',
    'https://processor.example/v1/responses#synthetic',
    'https://processor.example/v1/responses#',
    'https://processor.example/\nresponses',
    'https://processor.example\\responses',
    ' https://processor.example/v1/responses',
  ])
    rejected(configuration({ ...descriptor(), endpoint }));
});

test('limits reject coercion, fractional or unsafe integers and every unsupported bound', () => {
  const bounds = {
    maxInputBytes: [1, 131_072],
    maxOutputTokens: [1, 32_768],
    maxResponseBytes: [1, 262_144],
    requestTimeoutMs: [1000, 120_000],
  } as const;
  for (const [field, [minimum, maximum]] of Object.entries(bounds)) {
    for (const value of [
      minimum - 1,
      maximum + 1,
      1.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER + 1,
      '1000',
      null,
      undefined,
    ])
      rejected(
        configuration({ ...descriptor(), limits: { ...descriptor().limits, [field]: value } }),
      );
    for (const value of [minimum, maximum])
      assert.equal(
        parse({ ...descriptor(), limits: { ...descriptor().limits, [field]: value } }).length,
        1,
      );
  }
});

test('labels and model identity reject missing, oversized, malformed and invisible values', () => {
  for (const [field, maximum] of [
    ['model', 256],
    ['accountBinding', 128],
    ['processingLocation', 128],
    ['dataPolicyReference', 180],
  ] as const)
    for (const value of [
      '',
      ' ',
      'leading ',
      '\nline',
      '\u0000',
      '\ud800',
      'a'.repeat(maximum + 1),
      null,
    ])
      rejected(configuration({ ...descriptor(), [field]: value }));
});

test('non-JSON object properties cannot be hidden from strict validation', () => {
  const profile = descriptor();
  Object.defineProperty(profile, 'model', {
    get: () => {
      throw new Error('Getter must not run.');
    },
  });
  rejected(configuration(profile));
  rejected(
    configuration(Object.assign(Object.create({ inherited: true }) as object, descriptor())),
  );
  const profiles: unknown[] = [descriptor()];
  Object.assign(profiles, { hidden: 'owned synthetic value' });
  rejected({ schemaVersion: 1, profiles });
  const nonEnumerable: unknown[] = [descriptor()];
  Object.defineProperty(nonEnumerable, 'hidden', { value: 'owned synthetic value' });
  rejected({ schemaVersion: 1, profiles: nonEnumerable });
  const getterArray: unknown[] = [descriptor()];
  Object.defineProperty(getterArray, '0', {
    get: () => {
      throw new Error('Array getter must not run.');
    },
  });
  rejected({ schemaVersion: 1, profiles: getterArray });
  rejected(
    new Proxy(
      {},
      {
        getPrototypeOf: () => {
          throw new Error('owned synthetic redaction sentinel');
        },
      },
    ),
  );
});

test('review budgets are optional, strict, immutable and part of processing identity', () => {
  const budget = {
    currency: 'EUR',
    reservationMicros: 50_000,
    maxOutstandingMicros: 200_000,
    maxConcurrentInvocations: 2,
  };
  const configured = parse({ ...descriptor(), reviewBudget: budget })[0]!;
  assert.deepEqual(configured.reviewBudget, budget);
  assert.equal(Object.isFrozen(configured.reviewBudget), true);
  assert.notEqual(configured.configurationSha256, parse()[0]?.configurationSha256);
  for (const change of [
    { currency: 'GBP' },
    { reservationMicros: 60_000 },
    { maxOutstandingMicros: 300_000 },
    { maxConcurrentInvocations: 3 },
  ])
    assert.notEqual(
      parse({ ...descriptor(), reviewBudget: { ...budget, ...change } })[0]?.configurationSha256,
      configured.configurationSha256,
    );
  budget.reservationMicros = 1;
  assert.equal(configured.reviewBudget?.reservationMicros, 50_000);
  assert.equal(parse()[0]?.reviewBudget, undefined);
});

test('review budgets reject incomplete, coercible or unsafe capacity without resolving prices', () => {
  const budget = {
    currency: 'EUR',
    reservationMicros: 50_000,
    maxOutstandingMicros: 200_000,
    maxConcurrentInvocations: 2,
  };
  for (const change of [
    { currency: 'eur' },
    { currency: 1 },
    { currency: null },
    { reservationMicros: 0 },
    { reservationMicros: 200_001 },
    { reservationMicros: '1' },
    { reservationMicros: 1.5 },
    { maxOutstandingMicros: 0 },
    { maxOutstandingMicros: Number.MAX_SAFE_INTEGER + 1 },
    { maxConcurrentInvocations: 0 },
    { maxConcurrentInvocations: 17 },
    { maxConcurrentInvocations: 1.5 },
    { tariff: 'invented' },
  ])
    rejected(configuration({ ...descriptor(), reviewBudget: { ...budget, ...change } }));
  for (const key of Object.keys(budget)) {
    const incomplete: Record<string, unknown> = { ...budget };
    delete incomplete[key];
    rejected(configuration({ ...descriptor(), reviewBudget: incomplete }));
  }
  rejected(configuration({ ...descriptor(), reviewBudget: undefined }));
});
