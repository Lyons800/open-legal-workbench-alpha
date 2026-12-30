/** Owned synthetic protocol fixture. Never use this issuer or its keys outside tests. */
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { createServer, type RequestListener } from 'node:http';
import { createServer as createTlsServer, type ServerOptions } from 'node:https';
import { isIPv4 } from 'node:net';
export interface TestTokenBehavior {
  readonly subject?: string;
  readonly nonce?: string;
  readonly issuer?: string;
  readonly audience?: string;
  readonly expired?: boolean;
  readonly badSignature?: boolean;
  readonly omitIdToken?: boolean;
}
export async function startTestOidcIssuer(
  options: {
    readonly tls?: ServerOptions;
    /** Owned loopback or Docker-bridge fixture; defaults remain loopback/ephemeral. */
    readonly bindHost?: string;
    readonly advertisedHostname?: string;
  } = {},
) {
  const bindHost = options.bindHost ?? '127.0.0.1';
  if (
    !isIPv4(bindHost) ||
    !/^(?:127\.0\.0\.1|172\.(?:1[6-9]|2[0-9]|3[01])\.[0-9]{1,3}\.[0-9]{1,3}|10\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}|192\.168\.[0-9]{1,3}\.[0-9]{1,3})$/.test(
      bindHost,
    ) ||
    (options.advertisedHostname !== undefined &&
      (!options.tls ||
        !(
          /^legal-issuer-[a-f0-9]{32}\.test$/.test(options.advertisedHostname) ||
          options.advertisedHostname === bindHost ||
          (options.advertisedHostname === 'localhost' && bindHost === '127.0.0.1')
        )))
  )
    throw new Error('Owned issuer binding refused');
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const wrong = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const clientId = 'owned-synthetic-client';
  const clientSecret = 'owned-synthetic-client-secret';
  const codes = new Map<
    string,
    { nonce: string; challenge: string; redirectUri: string; behavior: TestTokenBehavior }
  >();
  let next: TestTokenBehavior = {};
  let issuer = '';
  let tokenRequests = 0;
  const create = options.tls
    ? (listener: RequestListener) => createTlsServer(options.tls!, listener)
    : createServer;
  const server = create((request, response) => {
    const json = (status: number, value: object) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    const url = new URL(request.url ?? '/', issuer || 'http://127.0.0.1');
    if (url.pathname === '/.well-known/openid-configuration') {
      json(200, {
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
        authorization_response_iss_parameter_supported: true,
      });
      return;
    }
    if (url.pathname === '/jwks') {
      json(200, {
        keys: [
          {
            ...keys.publicKey.export({ format: 'jwk' }),
            kid: 'synthetic-signing-key',
            use: 'sig',
            alg: 'RS256',
          },
        ],
      });
      return;
    }
    if (url.pathname === '/authorize') {
      const p = url.searchParams;
      const redirect = p.get('redirect_uri');
      if (
        p.get('client_id') !== clientId ||
        p.get('response_type') !== 'code' ||
        p.get('code_challenge_method') !== 'S256' ||
        !p.get('code_challenge') ||
        !p.get('state') ||
        !p.get('nonce') ||
        !redirect
      ) {
        json(400, { error: 'invalid_request' });
        return;
      }
      const code = randomUUID();
      codes.set(code, {
        nonce: p.get('nonce')!,
        challenge: p.get('code_challenge')!,
        redirectUri: redirect,
        behavior: next,
      });
      next = {};
      const callback = new URL(redirect);
      callback.searchParams.set('code', code);
      callback.searchParams.set('state', p.get('state')!);
      callback.searchParams.set('iss', issuer);
      response.writeHead(302, { Location: callback.href });
      response.end();
      return;
    }
    if (url.pathname === '/token' && request.method === 'POST') {
      tokenRequests++;
      void (async () => {
        let body = '';
        for await (const chunk of request) {
          body += String(chunk);
          if (body.length > 16_384) throw new Error('Fixture request exceeds bound');
        }
        const p = new URLSearchParams(body);
        const basic =
          request.headers.authorization ===
          `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
        if (
          !basic &&
          (p.get('client_id') !== clientId || p.get('client_secret') !== clientSecret)
        ) {
          json(401, { error: 'invalid_client' });
          return;
        }
        const code = p.get('code') ?? '';
        const record = codes.get(code);
        codes.delete(code);
        if (
          !record ||
          p.get('grant_type') !== 'authorization_code' ||
          p.get('redirect_uri') !== record.redirectUri ||
          createHash('sha256')
            .update(p.get('code_verifier') ?? '')
            .digest('base64url') !== record.challenge
        ) {
          json(400, { error: 'invalid_grant' });
          return;
        }
        const now = Math.floor(Date.now() / 1000);
        const behavior = record.behavior;
        const encoded = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
        const header = encoded({ alg: 'RS256', kid: 'synthetic-signing-key', typ: 'JWT' });
        const claims = encoded({
          iss: behavior.issuer ?? issuer,
          sub: behavior.subject ?? 'synthetic-solicitor',
          aud: behavior.audience ?? clientId,
          iat: now,
          exp: behavior.expired ? now - 120 : now + 300,
          nonce: behavior.nonce ?? record.nonce,
        });
        const signingInput = `${header}.${claims}`;
        const idToken = `${signingInput}.${sign('RSA-SHA256', Buffer.from(signingInput), behavior.badSignature ? wrong.privateKey : keys.privateKey).toString('base64url')}`;
        json(200, {
          access_token: 'owned-synthetic-access-token',
          token_type: 'Bearer',
          expires_in: 300,
          ...(!behavior.omitIdToken ? { id_token: idToken } : {}),
        });
      })().catch(() => {
        if (!response.headersSent) json(500, { error: 'fixture_failure' });
        else response.end();
      });
      return;
    }
    json(404, { error: 'not_found' });
  });
  await new Promise<void>((accept, reject) => {
    server.once('error', reject);
    server.listen(0, bindHost, accept);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No fixture address');
  issuer = `${options.tls ? 'https' : 'http'}://${options.advertisedHostname ?? '127.0.0.1'}:${address.port}`;
  return {
    issuer,
    clientId,
    clientSecret,
    tokenRequestCount: () => tokenRequests,
    async authorize(authorizationUrl: string, behavior: TestTokenBehavior = {}): Promise<string> {
      next = behavior;
      const response = await fetch(authorizationUrl, { redirect: 'manual' });
      const callback = response.headers.get('location');
      if (response.status !== 302 || !callback) throw new Error('Synthetic authorization failed');
      return callback;
    },
    async close(): Promise<void> {
      await new Promise<void>((accept, reject) => {
        server.close((error) => (error ? reject(error) : accept()));
        server.closeAllConnections();
      });
    },
  };
}
