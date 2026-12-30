export type AuthenticationMode = 'oidc' | 'local-development';
export interface IdentityPrincipal {
  readonly id: string;
  readonly firmId: string;
  readonly displayName: string;
}
export interface AuthenticatedSession {
  readonly principal: IdentityPrincipal;
  readonly mode: AuthenticationMode;
  /** Absolute expiry; the repository independently enforces the shorter idle deadline. */
  readonly expiresAt: string;
}
export type AuthenticationErrorCode =
  'INVALID_LOGIN' | 'IDENTITY_NOT_PROVISIONED' | 'CONFIGURATION' | 'UNAVAILABLE' | 'DISABLED';
export class AuthenticationError extends Error {
  override readonly name = 'AuthenticationError';
  constructor(readonly code: AuthenticationErrorCode) {
    super(
      code === 'CONFIGURATION'
        ? 'Authentication configuration is invalid.'
        : code === 'IDENTITY_NOT_PROVISIONED'
          ? 'This identity is not provisioned for the workspace.'
          : code === 'UNAVAILABLE'
            ? 'Authentication is temporarily unavailable.'
            : code === 'DISABLED'
              ? 'This authentication method is disabled.'
              : 'The login request is invalid or expired. Start a new login.',
    );
  }
}
export interface LoginTransaction {
  readonly stateSha256: string;
  readonly correlationSha256: string;
  readonly issuer: string;
  readonly redirectUri: string;
  readonly nonce: string;
  readonly codeVerifier: string;
}
export interface IdentityStore {
  createLoginTransaction(input: LoginTransaction): Promise<{ readonly expiresAt: string }>;
  consumeLoginTransaction(
    input: Pick<LoginTransaction, 'stateSha256' | 'correlationSha256' | 'issuer' | 'redirectUri'>,
  ): Promise<{ readonly nonce: string; readonly codeVerifier: string } | null>;
  createOidcSession(input: {
    readonly issuer: string;
    readonly subject: string;
    readonly tokenSha256: string;
    readonly previousTokenSha256?: string;
  }): Promise<AuthenticatedSession | null>;
  createLocalSession(input: {
    readonly principalId: string;
    readonly tokenSha256: string;
    readonly previousTokenSha256?: string;
  }): Promise<AuthenticatedSession | null>;
  resolveSession(
    tokenSha256: string,
    scope: { readonly mode: AuthenticationMode; readonly issuer?: string },
  ): Promise<AuthenticatedSession | null>;
  logoutSession(tokenSha256: string): Promise<void>;
}
