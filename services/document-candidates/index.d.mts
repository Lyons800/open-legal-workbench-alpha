export interface CandidateRuntimeInput {
  readonly manifest: Readonly<Record<string, unknown>>;
  readonly requestSha256: string;
  readonly profileConfigurationSha256: string;
  readonly operationId: string;
  readonly proposalVersionId: string;
  readonly originalBytes: Uint8Array;
  readonly originalVersionId: string;
  readonly originalSha256: string;
  readonly normalizedText: string;
  readonly extractionTextSha256: string;
  readonly extractorId: string;
  readonly extractorVersion: string;
  readonly extractionConfigurationSha256: string;
  readonly warnings: readonly string[];
  readonly startByte: number;
  readonly endByte: number;
  readonly selectedText: string;
  readonly selectedTextSha256: string;
  readonly replacement: string;
  readonly replacementSha256: string;
}
export interface CandidateRuntimeProfile {
  readonly configurationSha256: string;
  readonly candidateBundleDirectory: string;
  readonly candidateManifestSha256: string;
  readonly readonlyBundleDirectory: string;
  readonly readonlyManifestSha256: string;
  readonly validatorSourceSha256: string;
}
export function prepareUnapprovedCandidate(
  input: CandidateRuntimeInput,
  profile: CandidateRuntimeProfile,
  signal?: AbortSignal,
): Promise<{
  rawBytes: Uint8Array;
  finalBytes: Uint8Array;
  receipt: Readonly<Record<string, unknown>>;
}>;

export function stageCandidateRuntime(
  outputDirectory: string,
): Promise<Omit<CandidateRuntimeProfile, 'configurationSha256'> & { readonly id: string }>;
