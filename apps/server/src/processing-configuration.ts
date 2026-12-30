import { createHash } from 'node:crypto';

export interface ProcessorLimits {
  readonly maxInputBytes: number;
  readonly maxOutputTokens: number;
  readonly maxResponseBytes: number;
  readonly requestTimeoutMs: number;
}

/** Operator-asserted worst-case hold, not a provider tariff or enforceable invoice ceiling. */
export interface ReviewBudget {
  readonly currency: 'EUR' | 'GBP' | 'USD';
  readonly reservationMicros: number;
  readonly maxOutstandingMicros: number;
  readonly maxConcurrentInvocations: number;
}

export interface ConfiguredProcessor {
  readonly id: string;
  readonly configurationSha256: string;
  readonly protocol: 'openai-responses-v1';
  readonly processingMode: 'customer-controlled-cloud';
  readonly endpoint: string;
  readonly model: string;
  readonly credentialEnvironmentVariable: string;
  readonly accountBinding: string;
  readonly processingLocation: string;
  readonly dataPolicyReference: string;
  readonly storeResponses: false;
  readonly limits: ProcessorLimits;
  readonly reviewBudget?: ReviewBudget;
}

/** Deliberately contains no supplied value, URL, credential reference or parser exception. */
export class ProcessingConfigurationError extends Error {
  constructor() {
    super('Invalid processing configuration.');
    this.name = 'ProcessingConfigurationError';
  }
}

const invalid = (): never => {
  throw new ProcessingConfigurationError();
};

function record(
  value: unknown,
  fields: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value) as object | null)
  )
    return invalid();
  const keys = Reflect.ownKeys(value);
  if (
    fields.some((field) => !keys.includes(field)) ||
    !keys.every((key) => {
      if (typeof key !== 'string' || (!fields.includes(key) && !optional.includes(key)))
        return false;
      const property = Object.getOwnPropertyDescriptor(value, key);
      return property?.enumerable === true && 'value' in property;
    })
  )
    return invalid();
  return value as Record<string, unknown>;
}

function text(value: unknown, maximum: number): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maximum ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/u.test(value) ||
    !value.isWellFormed()
  )
    return invalid();
  return value;
}

function integer(value: unknown, minimum: number, maximum: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  )
    return invalid();
  return value;
}

function endpoint(value: unknown): string {
  const exact = text(value, 2048);
  let parsed: URL;
  try {
    parsed = new URL(exact);
  } catch {
    return invalid();
  }
  if (
    !exact.startsWith('https://') ||
    parsed.protocol !== 'https:' ||
    !parsed.hostname ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    parsed.href !== exact ||
    /^https:\/\/[^/]*@/u.test(exact) ||
    /[\s\\]/u.test(exact) ||
    exact.includes('?') ||
    exact.includes('#')
  )
    return invalid();
  return exact;
}

/** All keys are owned constants; sorting makes insertion order irrelevant to policy identity. */
function canonical(value: string | number | boolean | Record<string, unknown>): string {
  if (typeof value !== 'object') return JSON.stringify(value);
  return `{${Object.keys(value)
    .sort()
    .map((key) => {
      const field = value[key];
      if (
        typeof field !== 'string' &&
        typeof field !== 'number' &&
        typeof field !== 'boolean' &&
        (typeof field !== 'object' || field === null || Array.isArray(field))
      )
        return invalid();
      return `${JSON.stringify(key)}:${canonical(field as string | number | boolean | Record<string, unknown>)}`;
    })
    .join(',')}}`;
}

function parseConfiguration(raw: unknown): readonly ConfiguredProcessor[] {
  const configuration = record(raw, ['schemaVersion', 'profiles']);
  if (configuration.schemaVersion !== 1 || !Array.isArray(configuration.profiles)) return invalid();
  const profiles: unknown[] = configuration.profiles;
  if (
    profiles.length > 16 ||
    Reflect.ownKeys(profiles).length !== profiles.length + 1 ||
    !Array.from({ length: profiles.length }, (_, index) => {
      const property = Object.getOwnPropertyDescriptor(profiles, String(index));
      return property?.enumerable === true && 'value' in property;
    }).every(Boolean)
  )
    return invalid();
  const seen = new Set<string>();
  const configured: ConfiguredProcessor[] = [];
  for (const candidate of profiles) {
    const profile = record(
      candidate,
      [
        'id',
        'protocol',
        'processingMode',
        'endpoint',
        'model',
        'credentialEnvironmentVariable',
        'accountBinding',
        'processingLocation',
        'dataPolicyReference',
        'storeResponses',
        'limits',
      ],
      ['reviewBudget'],
    );
    const id = text(profile.id, 64);
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) || seen.has(id)) return invalid();
    seen.add(id);
    if (
      profile.protocol !== 'openai-responses-v1' ||
      profile.processingMode !== 'customer-controlled-cloud' ||
      profile.storeResponses !== false
    )
      return invalid();
    const credentialEnvironmentVariable = text(profile.credentialEnvironmentVariable, 128);
    if (!/^LEGAL_MODEL_[A-Z0-9_]+$/.test(credentialEnvironmentVariable)) return invalid();
    const limits = record(profile.limits, [
      'maxInputBytes',
      'maxOutputTokens',
      'maxResponseBytes',
      'requestTimeoutMs',
    ]);
    let reviewBudget: ReviewBudget | undefined;
    if (Object.hasOwn(profile, 'reviewBudget')) {
      const budget = record(profile.reviewBudget, [
        'currency',
        'reservationMicros',
        'maxOutstandingMicros',
        'maxConcurrentInvocations',
      ]);
      if (typeof budget.currency !== 'string' || !['EUR', 'GBP', 'USD'].includes(budget.currency))
        return invalid();
      const maxOutstandingMicros = integer(budget.maxOutstandingMicros, 1, Number.MAX_SAFE_INTEGER);
      reviewBudget = Object.freeze({
        currency: budget.currency as ReviewBudget['currency'],
        reservationMicros: integer(budget.reservationMicros, 1, maxOutstandingMicros),
        maxOutstandingMicros,
        maxConcurrentInvocations: integer(budget.maxConcurrentInvocations, 1, 16),
      });
    }
    const descriptor = {
      id,
      protocol: 'openai-responses-v1' as const,
      processingMode: 'customer-controlled-cloud' as const,
      endpoint: endpoint(profile.endpoint),
      model: text(profile.model, 256),
      credentialEnvironmentVariable,
      accountBinding: text(profile.accountBinding, 128),
      processingLocation: text(profile.processingLocation, 128),
      dataPolicyReference: text(profile.dataPolicyReference, 180),
      storeResponses: false as const,
      limits: Object.freeze({
        maxInputBytes: integer(limits.maxInputBytes, 1, 131_072),
        maxOutputTokens: integer(limits.maxOutputTokens, 1, 32_768),
        maxResponseBytes: integer(limits.maxResponseBytes, 1, 262_144),
        requestTimeoutMs: integer(limits.requestTimeoutMs, 1000, 120_000),
      }),
      ...(reviewBudget ? { reviewBudget } : {}),
    };
    const configurationSha256 = createHash('sha256')
      .update(canonical({ schemaVersion: 1, ...descriptor }), 'utf8')
      .digest('hex');
    configured.push(Object.freeze({ ...descriptor, configurationSha256 }));
  }
  return Object.freeze(configured);
}

/** Parse an already-decoded JSON value. This never reads credentials or performs I/O. */
export function parseProcessingConfiguration(raw: unknown): readonly ConfiguredProcessor[] {
  try {
    return parseConfiguration(raw);
  } catch {
    // Even an unexpected non-JSON object must not disclose an exception containing input values.
    throw new ProcessingConfigurationError();
  }
}
