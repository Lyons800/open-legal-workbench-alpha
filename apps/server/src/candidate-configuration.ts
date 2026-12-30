import { createHash } from 'node:crypto';
import { isAbsolute, normalize } from 'node:path';
import type { CandidateProfile } from './application/candidateports.js';
import {
  readOperatorJson,
  assertNoModelCredentials,
} from './infrastructure/configuration/processing-profiles.js';

const invalid = () => new Error('Invalid experimental candidate configuration.');
const digest = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

/** Fixed local-only experimental capability; configuration is never caller-selected. */
export function parseCandidateProfile(input: unknown): CandidateProfile {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw invalid();
  const value = input as Record<string, unknown>;
  if (
    Object.keys(value).sort().join(',') !==
      [
        'id',
        'candidateBundleDirectory',
        'candidateManifestSha256',
        'readonlyBundleDirectory',
        'readonlyManifestSha256',
        'validatorSourceSha256',
      ]
        .sort()
        .join(',') ||
    value.id !== 'experimental-confined-literal-v1'
  )
    throw invalid();
  for (const key of ['candidateBundleDirectory', 'readonlyBundleDirectory']) {
    const path = value[key];
    if (
      typeof path !== 'string' ||
      !isAbsolute(path) ||
      normalize(path) !== path ||
      path.length > 4096 ||
      /[\x00-\x1f\x7f]/.test(path)
    )
      throw invalid();
  }
  for (const key of ['candidateManifestSha256', 'readonlyManifestSha256', 'validatorSourceSha256'])
    if (!digest(value[key])) throw invalid();
  const description = {
    id: value.id,
    candidateBundleDirectory: value.candidateBundleDirectory as string,
    candidateManifestSha256: value.candidateManifestSha256 as string,
    readonlyBundleDirectory: value.readonlyBundleDirectory as string,
    readonlyManifestSha256: value.readonlyManifestSha256 as string,
    validatorSourceSha256: value.validatorSourceSha256 as string,
  };
  return Object.freeze({
    ...description,
    configurationSha256: createHash('sha256').update(JSON.stringify(description)).digest('hex'),
  });
}

/** Disabled by default. Loading descriptors imports no engine, harness or confinement executable. */
export async function loadCandidateProfile(
  env: NodeJS.ProcessEnv,
): Promise<CandidateProfile | undefined> {
  assertNoModelCredentials(env);
  if (
    env.LEGAL_EXPERIMENTAL_CANDIDATES === undefined ||
    env.LEGAL_EXPERIMENTAL_CANDIDATES === '0'
  ) {
    if (env.LEGAL_CANDIDATE_CONFIG_FILE !== undefined) throw invalid();
    return undefined;
  }
  if (env.LEGAL_EXPERIMENTAL_CANDIDATES !== '1' || !env.LEGAL_CANDIDATE_CONFIG_FILE)
    throw invalid();
  try {
    return parseCandidateProfile(await readOperatorJson(env.LEGAL_CANDIDATE_CONFIG_FILE));
  } catch {
    throw invalid();
  }
}
