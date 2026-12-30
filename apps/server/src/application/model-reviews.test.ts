import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { CreateModelReviewRunInput } from '@open-legal-workbench/contracts';
import { parseProcessingConfiguration } from '../processing-configuration.js';
import { syntheticProcessingConfiguration } from '../test-support/processing.js';
import { ModelReviews } from './model-reviews.js';
import type { ModelReviewStore } from './model-reviewports.js';
import { ApplicationError } from './workbench.js';

test('missing real dispatcher or budget refuses enqueue before touching persistence', async () => {
  const profile = parseProcessingConfiguration(syntheticProcessingConfiguration)[0]!;
  const input: CreateModelReviewRunInput = {
    profileId: profile.id,
    inputs: [{ documentVersionId: randomUUID(), role: 'contract' }],
    criteria: [{ id: 'notice', text: 'Check notice.' }],
    idempotencyKey: randomUUID(),
    expectedReviewRevision: 0,
  };
  const store: ModelReviewStore = {
    submit() {
      throw new Error('Persistence must not be called');
    },
    list() {
      return Promise.resolve([]);
    },
    get() {
      return Promise.resolve(null);
    },
    cancel() {
      return Promise.resolve(null);
    },
  };
  for (const availableDispatchers of [new Set<string>(), new Set([profile.id])]) {
    const application = new ModelReviews({ store, profiles: [profile], availableDispatchers });
    await assert.rejects(
      application.submit(randomUUID(), randomUUID(), randomUUID(), input),
      (error: unknown) =>
        error instanceof ApplicationError && error.code === 'PROCESSOR_UNAVAILABLE',
    );
  }
  const withBudget = {
    ...profile,
    reviewBudget: {
      currency: 'EUR' as const,
      reservationMicros: 1,
      maxOutstandingMicros: 10,
      maxConcurrentInvocations: 1,
    },
  };
  await assert.rejects(
    new ModelReviews({ store, profiles: [withBudget], availableDispatchers: new Set() }).submit(
      randomUUID(),
      randomUUID(),
      randomUUID(),
      input,
    ),
    (error: unknown) => error instanceof ApplicationError && error.status === 503,
  );
});

test('disabling a dispatcher does not bypass current authorization or disable status/cancellation', async () => {
  const calls: string[] = [];
  const store: ModelReviewStore = {
    submit() {
      throw new Error('Not used');
    },
    list() {
      calls.push('list');
      return Promise.resolve([]);
    },
    get() {
      calls.push('get');
      return Promise.resolve(null);
    },
    cancel() {
      calls.push('cancel');
      return Promise.resolve(null);
    },
  };
  const application = new ModelReviews({ store, profiles: [], availableDispatchers: new Set() });
  assert.deepEqual(await application.list('actor', 'matter', 'review'), { runs: [] });
  await assert.rejects(
    application.get('actor', 'matter', 'review', 'run'),
    (error: unknown) => error instanceof ApplicationError && error.status === 404,
  );
  await assert.rejects(
    application.cancel('actor', 'matter', 'review', 'run'),
    (error: unknown) => error instanceof ApplicationError && error.status === 404,
  );
  assert.deepEqual(calls, ['list', 'get', 'cancel']);
});
