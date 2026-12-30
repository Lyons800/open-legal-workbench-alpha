import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { ProcessingPermissions } from '../application/processing.js';
import { ProcessingRepository } from '../infrastructure/postgres/processing-repository.js';
import {
  readOperatorJson,
  loadProcessingProfiles,
} from '../infrastructure/configuration/processing-profiles.js';
export {
  readOperatorJson,
  loadProcessingProfiles,
} from '../infrastructure/configuration/processing-profiles.js';

interface PolicyChangeScope {
  readonly firmId: string;
  readonly profileId: string;
  readonly configurationSha256: string;
  readonly active: boolean;
  readonly expectedRevision: number;
}
type PolicyChange = PolicyChangeScope & { readonly operator: string } & (
    | { readonly command: 'set-profile' }
    | { readonly command: 'set-matter'; readonly matterId: string; readonly principalId: string }
    | {
        readonly command: 'set-source';
        readonly matterId: string;
        readonly documentVersionId: string;
      }
  );
export type ProcessingCommand =
  | PolicyChange
  | { readonly command: 'revision'; readonly firmId: string }
  | {
      readonly command: 'check-review';
      readonly principalId: string;
      readonly matterId: string;
      readonly reviewId: string;
      readonly profileId: string;
    };

function changeScope(input: PolicyChange): PolicyChangeScope {
  return {
    firmId: input.firmId,
    profileId: input.profileId,
    configurationSha256: input.configurationSha256,
    active: input.active,
    expectedRevision: input.expectedRevision,
  };
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const profileIdPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const hash = /^[a-f0-9]{64}$/;
const invalidInput = () => new Error('Invalid processing operator input.');

/** Strict operator input: no supplied principal or fingerprint becomes public API authority. */
export function parseProcessingCommand(command: string, raw: unknown): ProcessingCommand {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw invalidInput();
  const input = raw as Record<string, unknown>;
  const exact = (keys: readonly string[]) => {
    if (
      Object.keys(input).length !== keys.length ||
      Object.keys(input).some((key) => !keys.includes(key))
    )
      throw invalidInput();
  };
  const id = (key: string) => {
    const value = input[key];
    if (typeof value !== 'string' || !uuid.test(value)) throw invalidInput();
    return value.toLowerCase();
  };
  const profile = () => {
    if (
      typeof input.profileId !== 'string' ||
      input.profileId.length > 64 ||
      !profileIdPattern.test(input.profileId)
    )
      throw invalidInput();
    return input.profileId;
  };
  if (command === 'revision') {
    exact(['firmId']);
    return { command, firmId: id('firmId') };
  }
  if (command === 'check-review') {
    exact(['principalId', 'matterId', 'reviewId', 'profileId']);
    return {
      command,
      principalId: id('principalId'),
      matterId: id('matterId'),
      reviewId: id('reviewId'),
      profileId: profile(),
    };
  }
  if (!['set-profile', 'set-matter', 'set-source'].includes(command)) throw invalidInput();
  const scope =
    command === 'set-matter'
      ? ['matterId', 'principalId']
      : command === 'set-source'
        ? ['matterId', 'documentVersionId']
        : [];
  exact([
    'operator',
    'firmId',
    'profileId',
    'configurationSha256',
    'active',
    'expectedRevision',
    ...scope,
  ]);
  if (
    typeof input.operator !== 'string' ||
    !input.operator.trim() ||
    [...input.operator].length > 180 ||
    !input.operator.isWellFormed() ||
    /[\u0000-\u001f\u007f]/u.test(input.operator) ||
    typeof input.configurationSha256 !== 'string' ||
    !hash.test(input.configurationSha256) ||
    typeof input.active !== 'boolean' ||
    typeof input.expectedRevision !== 'number' ||
    !Number.isSafeInteger(input.expectedRevision) ||
    input.expectedRevision < 0 ||
    input.expectedRevision >= Number.MAX_SAFE_INTEGER
  )
    throw invalidInput();
  const common: PolicyChangeScope & { readonly operator: string } = {
    operator: input.operator,
    firmId: id('firmId'),
    profileId: profile(),
    configurationSha256: input.configurationSha256,
    active: input.active,
    expectedRevision: input.expectedRevision,
  };
  if (command === 'set-profile') return { ...common, command };
  if (command === 'set-matter')
    return { ...common, command, matterId: id('matterId'), principalId: id('principalId') };
  return {
    ...common,
    command: 'set-source',
    matterId: id('matterId'),
    documentVersionId: id('documentVersionId'),
  };
}

async function main(): Promise<void> {
  const [command, inputFile, ...extra] = process.argv.slice(2);
  if (command === 'inspect-config') {
    if (inputFile || extra.length) throw invalidInput();
    const profiles = await loadProcessingProfiles(process.env);
    console.log(
      JSON.stringify({
        profiles: profiles.map((profile) => ({
          id: profile.id,
          configurationSha256: profile.configurationSha256,
        })),
      }),
    );
    return;
  }
  if (!command || !inputFile || extra.length) throw invalidInput();
  const input = parseProcessingCommand(command, await readOperatorJson(inputFile));
  const profiles =
    input.command === 'check-review' || ('active' in input && input.active)
      ? await loadProcessingProfiles(process.env)
      : [];
  if (input.command === 'check-review' && !profiles.some((item) => item.id === input.profileId)) {
    console.log(JSON.stringify({ allowed: false, reason: 'processor-unavailable' }));
    return;
  }
  if (
    'active' in input &&
    input.active &&
    !profiles.some(
      (profile) =>
        profile.id === input.profileId && profile.configurationSha256 === input.configurationSha256,
    )
  )
    throw new Error('A grant requires the exact current configured processor.');

  const connectionString = process.env.LEGAL_ADMIN_DATABASE_URL;
  if (!connectionString) throw new Error('A processing operator database connection is required.');
  const pool = new Pool({
    connectionString,
    max: 1,
    application_name: 'legal-workbench-processing-operator',
    connectionTimeoutMillis: 3000,
    statement_timeout: 10_000,
  });
  pool.on('error', () => {
    console.error('Processing operator database connection interrupted.');
    process.exitCode = 1;
  });
  try {
    const repository = new ProcessingRepository(pool);
    switch (input.command) {
      case 'revision':
        console.log(JSON.stringify({ revision: await repository.getRevision(input.firmId) }));
        break;
      case 'check-review':
        console.log(
          JSON.stringify(
            await new ProcessingPermissions({ store: repository, profiles }).checkReview(
              input.principalId,
              input.matterId,
              input.reviewId,
              input.profileId,
            ),
          ),
        );
        break;
      case 'set-profile':
        console.log(
          JSON.stringify(await repository.setProfile(changeScope(input), input.operator)),
        );
        break;
      case 'set-matter':
        console.log(
          JSON.stringify(
            await repository.setMatter(
              { ...changeScope(input), matterId: input.matterId, principalId: input.principalId },
              input.operator,
            ),
          ),
        );
        break;
      case 'set-source':
        console.log(
          JSON.stringify(
            await repository.setSource(
              {
                ...changeScope(input),
                matterId: input.matterId,
                documentVersionId: input.documentVersionId,
              },
              input.operator,
            ),
          ),
        );
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(() => {
    // Input, profile files and PostgreSQL diagnostics can contain confidential values.
    console.error('Processing operation refused or unavailable. No policy change is implied.');
    process.exitCode = 1;
  });
}
