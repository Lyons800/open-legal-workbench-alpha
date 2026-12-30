import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import { isAbsolute } from 'node:path';

type Composition = 'api' | 'ingestion' | 'assessment' | 'preflight' | 'candidate' | 'operator';
const limit = 16_384;
const invalid = () => new Error('Private composition secret configuration refused.');

/** Linux secret leaf; containing directories and the host administrator remain trusted. */
async function readSecretFile(path: string): Promise<string> {
  try {
    if (!isAbsolute(path) || process.platform !== 'linux') throw invalid();
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      const mode = stat.mode & 0o7777;
      if (
        !stat.isFile() ||
        ![process.geteuid!(), 0].includes(stat.uid) ||
        ![0o400, 0o600].includes(mode) ||
        stat.size < 1 ||
        stat.size > limit
      )
        throw invalid();
      const bytes = Buffer.alloc(limit + 1);
      let length = 0;
      while (length < bytes.length) {
        const result = await file.read(bytes, length, bytes.length - length, null);
        if (!result.bytesRead) break;
        length += result.bytesRead;
      }
      if (!length || length > limit) throw invalid();
      let value = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
        bytes.subarray(0, length),
      );
      if (value.endsWith('\r\n')) value = value.slice(0, -2);
      else if (value.endsWith('\n')) value = value.slice(0, -1);
      if (!value.trim() || /[\r\n\0]/.test(value)) throw invalid();
      return value;
    } finally {
      await file.close();
    }
  } catch {
    // Never disclose an OS exception, path, filename or secret value.
    throw invalid();
  }
}

/**
 * Resolve only the current executable's explicitly owned secret inputs. Existing direct values
 * retain their validation at the consuming configuration boundary. Never mutate process.env.
 */
export async function resolveCompositionSecrets(
  environment: NodeJS.ProcessEnv,
  composition: Composition,
  modelCredentialNames: readonly string[] = [],
): Promise<NodeJS.ProcessEnv> {
  const names = [composition === 'operator' ? 'LEGAL_ADMIN_DATABASE_URL' : 'LEGAL_DATABASE_URL'];
  if (composition === 'api') names.push('LEGAL_OIDC_CLIENT_SECRET');
  if (composition === 'assessment') {
    if (modelCredentialNames.some((name) => !/^LEGAL_MODEL_[A-Z0-9_]+$/.test(name)))
      throw invalid();
    names.push(...new Set(modelCredentialNames));
  } else if (modelCredentialNames.length) throw invalid();
  const direct = new Set(names);
  const files = new Set(names.map((name) => `${name}_FILE`));
  // A descriptor cannot assign one name both direct-value and file-path semantics.
  if (names.some((name) => files.has(name))) throw invalid();
  for (const [key, value] of Object.entries(environment)) {
    if (value === undefined) continue;
    if (
      /^LEGAL_.*_FILE$/.test(key) &&
      !['LEGAL_PROCESSOR_CONFIG_FILE', 'LEGAL_CANDIDATE_CONFIG_FILE'].includes(key) &&
      !files.has(key) &&
      !direct.has(key)
    )
      throw invalid();
    if (
      composition === 'assessment' &&
      /^LEGAL_MODEL_/.test(key) &&
      !direct.has(key) &&
      !files.has(key)
    )
      throw invalid();
    if (files.has(key) && environment[key.slice(0, -5)] !== undefined) throw invalid();
  }
  const resolved = { ...environment };
  for (const name of names) {
    const path = environment[`${name}_FILE`];
    if (path !== undefined) {
      resolved[name] = await readSecretFile(path);
      delete resolved[`${name}_FILE`];
    }
  }
  return resolved;
}
