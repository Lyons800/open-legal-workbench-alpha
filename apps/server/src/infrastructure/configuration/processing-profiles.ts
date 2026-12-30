import { open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isAbsolute } from 'node:path';
import {
  parseProcessingConfiguration,
  ProcessingConfigurationError,
  type ConfiguredProcessor,
} from '../../processing-configuration.js';

const invalid = () => new Error('Invalid private configuration.');

/** Bounded regular-file read shared by operators and compositions. No supplied value is logged. */
export async function readOperatorJson(path: string): Promise<unknown> {
  if (!isAbsolute(path)) throw invalid();
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    if (!(await file.stat()).isFile()) throw invalid();
    const bytes = Buffer.alloc(65537);
    let length = 0;
    while (length < bytes.length) {
      const result = await file.read(bytes, length, bytes.length - length, null);
      if (result.bytesRead === 0) break;
      length += result.bytesRead;
    }
    if (length > 65536) throw invalid();
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)),
    ) as unknown;
  } finally {
    await file.close();
  }
}

/** Reads only a private non-secret descriptor file; it never resolves model credentials. */
export async function loadProcessingProfiles(
  env: NodeJS.ProcessEnv,
): Promise<readonly ConfiguredProcessor[]> {
  if (env.LEGAL_PROCESSOR_CONFIG_FILE === undefined) return Object.freeze([]);
  try {
    return parseProcessingConfiguration(await readOperatorJson(env.LEGAL_PROCESSOR_CONFIG_FILE));
  } catch {
    throw new ProcessingConfigurationError();
  }
}

export function assertNoModelCredentials(env: NodeJS.ProcessEnv): void {
  if (Object.keys(env).some((key) => /^LEGAL_MODEL_/.test(key)))
    throw new Error('Model credentials belong only to the separate assessment worker.');
}

export function assessmentExecutionEnabled(env: NodeJS.ProcessEnv): boolean {
  assertNoModelCredentials(env);
  if (env.LEGAL_ASSESSMENT_EXECUTION === undefined || env.LEGAL_ASSESSMENT_EXECUTION === '0')
    return false;
  if (env.LEGAL_ASSESSMENT_EXECUTION !== '1')
    throw new Error('Invalid assessment execution availability.');
  return true;
}

/** Separate opt-in: enabling legacy assessments never silently enables cell assistance. */
export function tableAssistanceExecutionEnabled(env: NodeJS.ProcessEnv): boolean {
  const value = env.LEGAL_TABLE_ASSISTANCE_EXECUTION_ENABLED;
  if (value === undefined || value === '0') return false;
  if (value !== '1') throw new Error('Invalid cell assistance execution availability.');
  return true;
}

/** Refuse URL query overrides before a database connection is created. */
export function assessmentDatabaseUrl(env: NodeJS.ProcessEnv): string {
  const connectionString = env.LEGAL_DATABASE_URL;
  try {
    if (!connectionString) throw invalid();
    const address = new URL(connectionString);
    if (
      !['postgres:', 'postgresql:'].includes(address.protocol) ||
      address.username !== 'legal_workbench_app' ||
      address.searchParams.has('user') ||
      address.searchParams.has('options')
    )
      throw invalid();
    return connectionString;
  } catch {
    throw new Error('The assessment worker requires the restricted application database.');
  }
}

/** Independent opt-in for matter questions; manual notes remain available without execution. */
export function matterAssistanceExecutionEnabled(env: NodeJS.ProcessEnv): boolean {
  const value = env.LEGAL_MATTER_ASSISTANCE_EXECUTION_ENABLED;
  if (value === undefined || value === '0') return false;
  if (value !== '1') throw new Error('Invalid matter assistance execution availability.');
  return true;
}
