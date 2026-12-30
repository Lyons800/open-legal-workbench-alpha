import { createHash, randomBytes } from 'node:crypto';
import * as oidc from 'openid-client';
import {
  AuthenticationError,
  type AuthenticatedSession,
  type IdentityStore,
} from '../../modules/identity/index.js';

export { AuthenticationError } from '../../modules/identity/index.js';
export type { AuthenticatedSession } from '../../modules/identity/index.js';
export interface OidcConfiguration {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  readonly allowInsecureLoopbackForTests?: boolean;
}
export interface AuthenticationOptions {
  readonly repository: IdentityStore;
  readonly oidc?: OidcConfiguration;
  readonly localDevelopmentPrincipalId?: string;
}
export interface CreatedSession {
  readonly token: string;
  readonly session: AuthenticatedSession;
}
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const validToken = (value: string) => /^[A-Za-z0-9_-]{43}$/.test(value);
function endpoint(value: string, insecure: boolean): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new AuthenticationError('CONFIGURATION');
  }
  if (
    url.username ||
    url.password ||
    url.hash ||
    url.search ||
    (url.protocol !== 'https:' &&
      !(insecure && url.protocol === 'http:' && ['127.0.0.1', '[::1]'].includes(url.hostname)))
  )
    throw new AuthenticationError('CONFIGURATION');
  return url;
}

export class Authentication {
  private readonly options: AuthenticationOptions;
  private configuration: Promise<oidc.Configuration> | undefined;
  constructor(options: AuthenticationOptions) {
    if (Boolean(options.oidc) === Boolean(options.localDevelopmentPrincipalId))
      throw new AuthenticationError('CONFIGURATION');
    if (options.oidc) {
      const config = options.oidc;
      endpoint(config.issuer, config.allowInsecureLoopbackForTests === true);
      endpoint(config.redirectUri, config.allowInsecureLoopbackForTests === true);
      if (!config.clientId.trim() || !config.clientSecret.trim())
        throw new AuthenticationError('CONFIGURATION');
    }
    this.options = {
      ...options,
      ...(options.oidc ? { oidc: Object.freeze({ ...options.oidc }) } : {}),
    };
  }
  private getConfiguration(): Promise<oidc.Configuration> {
    const config = this.options.oidc;
    if (!config) throw new AuthenticationError('DISABLED');
    this.configuration ??= oidc
      .discovery(new URL(config.issuer), config.clientId, config.clientSecret, undefined, {
        timeout: 10,
        execute: [
          ...(config.allowInsecureLoopbackForTests ? [oidc.allowInsecureRequests] : []),
          oidc.enableNonRepudiationChecks,
        ],
      })
      .then((discovered) => {
        // Even the test-only insecure profile may not follow metadata to non-loopback HTTP endpoints.
        const metadata = discovered.serverMetadata();
        for (const location of [
          metadata.authorization_endpoint,
          metadata.token_endpoint,
          metadata.jwks_uri,
        ]) {
          if (!location) throw new AuthenticationError('CONFIGURATION');
          endpoint(location, config.allowInsecureLoopbackForTests === true);
        }
        return discovered;
      })
      .catch(() => {
        this.configuration = undefined;
        throw new AuthenticationError('UNAVAILABLE');
      });
    return this.configuration;
  }
  async begin(): Promise<{
    authorizationUrl: string;
    correlationToken: string;
    expiresAt: string;
  }> {
    const config = this.options.oidc;
    if (!config) throw new AuthenticationError('DISABLED');
    const configuration = await this.getConfiguration();
    const state = oidc.randomState();
    const nonce = oidc.randomNonce();
    const codeVerifier = oidc.randomPKCECodeVerifier();
    const correlationToken = token();
    const transaction = await this.options.repository.createLoginTransaction({
      stateSha256: hash(state),
      correlationSha256: hash(correlationToken),
      issuer: config.issuer,
      redirectUri: config.redirectUri,
      nonce,
      codeVerifier,
    });
    const url = oidc.buildAuthorizationUrl(configuration, {
      redirect_uri: config.redirectUri,
      response_type: 'code',
      scope: 'openid',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
      code_challenge_method: 'S256',
    });
    return { authorizationUrl: url.href, correlationToken, expiresAt: transaction.expiresAt };
  }
  async callback(
    callbackUrl: string,
    correlationToken: string,
    previousSessionToken?: string,
  ): Promise<CreatedSession> {
    const config = this.options.oidc;
    if (!config) throw new AuthenticationError('DISABLED');
    let url: URL;
    try {
      url = new URL(callbackUrl);
    } catch {
      throw new AuthenticationError('INVALID_LOGIN');
    }
    const expected = new URL(config.redirectUri);
    const state = url.searchParams.get('state');
    if (
      !validToken(correlationToken) ||
      url.origin !== expected.origin ||
      url.pathname !== expected.pathname ||
      url.username ||
      url.password ||
      url.hash ||
      !state ||
      state.length > 256 ||
      url.searchParams.getAll('state').length !== 1
    )
      throw new AuthenticationError('INVALID_LOGIN');
    const transaction = await this.options.repository.consumeLoginTransaction({
      stateSha256: hash(state),
      correlationSha256: hash(correlationToken),
      issuer: config.issuer,
      redirectUri: config.redirectUri,
    });
    if (!transaction) throw new AuthenticationError('INVALID_LOGIN');
    let subject: string;
    try {
      const response = await oidc.authorizationCodeGrant(await this.getConfiguration(), url, {
        expectedState: state,
        expectedNonce: transaction.nonce,
        pkceCodeVerifier: transaction.codeVerifier,
        idTokenExpected: true,
      });
      const claims = response.claims();
      if (!claims || claims.iss !== config.issuer || typeof claims.sub !== 'string' || !claims.sub)
        throw new AuthenticationError('INVALID_LOGIN');
      subject = claims.sub;
    } catch {
      throw new AuthenticationError('INVALID_LOGIN');
    }
    const next = token();
    const session = await this.options.repository.createOidcSession({
      issuer: config.issuer,
      subject,
      tokenSha256: hash(next),
      ...(previousSessionToken && validToken(previousSessionToken)
        ? { previousTokenSha256: hash(previousSessionToken) }
        : {}),
    });
    if (!session) throw new AuthenticationError('IDENTITY_NOT_PROVISIONED');
    return { token: next, session };
  }
  async resolve(sessionToken: string): Promise<AuthenticatedSession | null> {
    if (!validToken(sessionToken)) return null;
    return this.options.repository.resolveSession(
      hash(sessionToken),
      this.options.oidc
        ? { mode: 'oidc', issuer: this.options.oidc.issuer }
        : { mode: 'local-development' },
    );
  }
  async logout(sessionToken: string): Promise<void> {
    if (validToken(sessionToken)) await this.options.repository.logoutSession(hash(sessionToken));
  }
  async localDevelopment(previousSessionToken?: string): Promise<CreatedSession> {
    const principalId = this.options.localDevelopmentPrincipalId;
    if (!principalId) throw new AuthenticationError('DISABLED');
    const next = token();
    const session = await this.options.repository.createLocalSession({
      principalId,
      tokenSha256: hash(next),
      ...(previousSessionToken && validToken(previousSessionToken)
        ? { previousTokenSha256: hash(previousSessionToken) }
        : {}),
    });
    if (!session) throw new AuthenticationError('INVALID_LOGIN');
    return { token: next, session };
  }
}
