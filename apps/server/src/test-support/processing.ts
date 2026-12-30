/** Original synthetic metadata; no credential or real account and no network operation. */
export const syntheticProcessingConfiguration = {
  schemaVersion: 1,
  profiles: [
    {
      id: 'synthetic-review',
      protocol: 'openai-responses-v1',
      processingMode: 'customer-controlled-cloud',
      endpoint: 'https://processor.example.invalid/v1/responses',
      model: 'synthetic-model-v1',
      credentialEnvironmentVariable: 'LEGAL_MODEL_SYNTHETIC_KEY',
      accountBinding: 'synthetic-account-project',
      processingLocation: 'synthetic-declared-location',
      dataPolicyReference: 'synthetic-policy-v1',
      storeResponses: false,
      limits: {
        maxInputBytes: 131_072,
        maxOutputTokens: 4096,
        maxResponseBytes: 262_144,
        requestTimeoutMs: 30_000,
      },
    },
  ],
} as const;
