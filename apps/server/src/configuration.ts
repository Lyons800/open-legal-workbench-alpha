import { assertReleaseProfile } from './infrastructure/configuration/release-profile.js';
import { DEVELOPMENT_PRINCIPAL_ID } from './development-identity.js';
import type { OidcConfiguration } from './infrastructure/identity/index.js';

export interface ServerConfiguration {
  readonly mode: 'local-development' | 'oidc';
  readonly databaseUrl: string;
  readonly port: number;
  readonly host: string;
  readonly publicOrigin: string;
  readonly allowedOrigins: ReadonlySet<string>;
  readonly secureCookies: boolean;
  readonly oidc?: OidcConfiguration;
  readonly localDevelopmentPrincipalId?: string;
}
const required = (env: NodeJS.ProcessEnv, key: string) => {
  const value = env[key];
  if (!value?.trim()) throw new Error(`Missing required configuration: ${key}`);
  return value;
};
/** Validate without discovery, migration, provisioning or secret-bearing diagnostics. */
export function readServerConfiguration(env: NodeJS.ProcessEnv): ServerConfiguration {
  assertReleaseProfile(env);
  const databaseUrl = required(env, 'LEGAL_DATABASE_URL');
  let database: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw new Error('Invalid database configuration.');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol))
    throw new Error('Invalid database configuration.');
  const container = env.LEGAL_PREVIEW_CONTAINER === '1';
  if (
    env.LEGAL_PREVIEW_CONTAINER !== undefined &&
    (!container ||
      env.LEGAL_DEVELOPMENT_MODE !== '1' ||
      databaseUrl !==
        'postgresql://legal_workbench_app@localhost/postgres?host=/var/run/postgresql')
  )
    throw new Error('The preview requires its dedicated local database socket.');
  if (env.LEGAL_DEVELOPMENT_MODE === '1') {
    if (
      database.hostname !== 'localhost' ||
      database.username !== 'legal_workbench_app' ||
      !database.searchParams.get('host')?.startsWith('/')
    )
      throw new Error('Local development requires its private Unix-socket application database.');
    if (env.LEGAL_OIDC_ISSUER || env.LEGAL_PUBLIC_ORIGIN || env.LEGAL_BIND_HOST || env.LEGAL_PORT)
      throw new Error(
        'Local development cannot be combined with deployment identity or network overrides.',
      );
    return {
      mode: 'local-development',
      databaseUrl,
      port: 4310,
      host: container ? '0.0.0.0' : '127.0.0.1',
      publicOrigin: 'http://127.0.0.1:4310',
      allowedOrigins: new Set(['http://127.0.0.1:4310', 'http://127.0.0.1:5178']),
      secureCookies: false,
      localDevelopmentPrincipalId: DEVELOPMENT_PRINCIPAL_ID,
    };
  }
  const publicOrigin = required(env, 'LEGAL_PUBLIC_ORIGIN');
  let origin: URL;
  try {
    origin = new URL(publicOrigin);
  } catch {
    throw new Error('Invalid public origin configuration.');
  }
  if (origin.origin !== publicOrigin || origin.protocol !== 'https:')
    throw new Error('OIDC requires one canonical HTTPS public origin without path or credentials.');
  const port = Number(env.LEGAL_PORT ?? '4310');
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid API port.');
  const host = env.LEGAL_BIND_HOST ?? '127.0.0.1';
  if (!['127.0.0.1', '0.0.0.0', '::1', '::'].includes(host))
    throw new Error('Invalid API bind address.');
  return {
    mode: 'oidc',
    databaseUrl,
    host,
    port,
    publicOrigin,
    allowedOrigins: new Set([publicOrigin]),
    secureCookies: true,
    oidc: {
      issuer: required(env, 'LEGAL_OIDC_ISSUER'),
      clientId: required(env, 'LEGAL_OIDC_CLIENT_ID'),
      clientSecret: required(env, 'LEGAL_OIDC_CLIENT_SECRET'),
      redirectUri: `${publicOrigin}/api/auth/callback`,
    },
  };
}
