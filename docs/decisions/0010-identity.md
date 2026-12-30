# ADR 0010: Explicit OIDC identities and durable opaque sessions

Status: implemented protocol/session adapter; provider configuration and operational hardening
remain deployment responsibilities. No hosted identity control plane is required.

## Decision

Use the maintained `openid-client` authorization-code implementation with PKCE S256, random state,
nonce, required ID tokens and explicit signature/JWKS validation (`enableNonRepudiationChecks`). The
client validates issuer, audience, nonce, token expiry and authorization responses. Configuration is
an exact issuer, confidential client ID/secret and registered redirect URI. All provider endpoints
and the redirect require HTTPS. An explicit protocol-test switch permits literal loopback HTTP only;
it must never be enabled for a production provider. Discovery and protocol requests have a
ten-second timeout. See the
[maintainer's API](https://github.com/panva/openid-client/tree/v6.8.8/docs) and
[OIDC code-flow example](https://github.com/panva/openid-client/blob/v6.8.8/examples/oidc.ts).

Persist a five-minute login transaction containing the verifier/nonce and hashes of state and a
separate random browser-correlation cookie. The callback must match that cookie, exact redirect
origin/path and unique state. Atomic DELETE RETURNING consumes the transaction before exchanging the
code, so retries/replays fail closed and an API restart does not invalidate an otherwise valid
login. A failed provider exchange requires a new login. Transaction secrets are accessible only to
the trusted application database role and are deleted on consumption; expired unconsumed records
need operator housekeeping. No provider access/refresh/ID token is retained as a platform session.

## Provisioning and authority

An operator explicitly creates a firm/principal and links exact `(issuer, subject)` to that existing
principal and firm. The application role cannot provision identities or mutate their audit trail.
Email, display name, tenant/group claims and first login never create users, memberships or admin
grants. Existing links cannot silently move to another principal or firm. Operator commands record
immutable audit rows atomically with the change. The supplied operator label is a CLI assertion, not
independently verified operating-system identity.

Store only SHA-256 hashes of 256-bit opaque session tokens. Each successful login creates a fresh
token and can atomically invalidate the prior browser session, preventing fixation. Sessions survive
API restart, expire after eight hours absolutely and thirty minutes idle, and refresh their idle
deadline on resolution without extending absolute expiry. `expiresAt` reports absolute expiry for
the cookie; idle expiry is enforced server-side. Logout deletes the local database session. It does
not claim global IdP logout or back-channel logout support.

Every resolution checks the current active principal, firm and external identity link. Sessions are
bound to the configured authentication mode and issuer, so a development session cannot become a
production session after a profile change. Explicit operator deactivation deletes affected sessions;
reactivation does not resurrect those cookies. Matter/source permissions remain separate and must
still be checked on each application operation. Logout does not by itself cancel already authorized
background jobs.

## HTTP boundary

The HTTP composition owns cookies, Origin/Host validation, redirects and CSRF checks. Production
session cookies use `__Host-`, `Path=/`, Secure, HttpOnly and SameSite=Strict. The separate
short-lived correlation cookie uses SameSite=Lax so a cross-site GET IdP callback can carry it;
Strict would break that flow. Begin/logout require same-origin POST. Only the exact callback route
accepts the cross-site authentication response, after Host/redirect validation, and still requires
persisted browser correlation/state/PKCE/nonce. Clear correlation cookies after callback
success/failure. Never log tokens, codes, callback query strings, verifier, cookies or raw provider
errors. Public errors expose only safe fixed codes.

The secure OIDC profile separately permits a cross-site top-level GET of the public HTML shell, with
parsed pathname exactly `/` or `/index.html`, exact canonical Host, no Origin header and
`Sec-Fetch-Site: cross-site`, `Sec-Fetch-Mode: navigate`, `Sec-Fetch-Dest: document`. Normal
matter/view query parameters select browser navigation; they grant no authority or automatic
mutation. This exception serves no authenticated data and does not authorize API, source/preview,
other-path or POST requests. It does not apply to development or nonsecure application-cookie
profiles; the protocol fixture's allowed issuer transport is a separate test setting.

Actual Chromium verification showed that the issuer/callback redirect chain retains cross-site
metadata on the final shell navigation, which the previous blanket check rejected. The new Strict
session cookie was absent on an issuer-initiated return but present on the full
application-initiated login's final navigation. Both observed flows subsequently sent the stored
Strict cookie on same-origin application fetches, which undergo normal session and source
authorization. Public-shell admission never depends on cookie presence. Keep the session cookie
Strict. The [Fetch Metadata redirect model](https://www.w3.org/TR/fetch-metadata/#redirects)
preserves the redirect chain's site context;
[public-navigation guidance](https://web.dev/articles/fetch-metadata) distinguishes top-level
document navigation from protected resource requests. These sources inform the narrow shell rule,
not an exemption for protected cross-site requests.

Local development is an explicit separate profile with its own visible mode. It can issue the same
durable opaque sessions only for an explicitly configured active principal. It is never an OIDC
failure fallback. Production credentials, provider entitlement, tenant consent and Entra/Keycloak
deployment smoke tests are not supplied by a synthetic issuer test.

### Local preview forwarding

The local-development HTTP profile supports changing loopback preview ports. It validates canonical
literal HTTP loopback Host/Origin values rather than hard-coding Vite's public port. A supplied
Origin must exactly match Host, except that a loopback forwarder can rewrite Host when the browser
reports `Sec-Fetch-Site: same-origin`. JavaScript cannot set this `Sec-` header; see
[Mozilla's Fetch Metadata reference](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Sec-Fetch-Site).
`same-site` is insufficient because different local ports share a cookie site. Cross-site requests,
non-loopback names, malformed authorities and missing-Origin POSTs remain denied. No forwarded
header expands trust, and this exception does not apply to OIDC or its callback.

## Verification and remaining gates

Fresh isolated PostgreSQL tests use a nonowner application role and an actual loopback HTTP test
issuer with owned RSA signatures/JWKS. They cover browser binding/login CSRF, single-use callbacks,
PKCE, nonce/issuer/audience/expiry/signature rejection, unknown mappings, restart, token rotation,
absolute/idle expiry, logout, principal/firm/link revocation, audit immutability and profile
isolation. These demonstrate generic protocol behavior, not a completed Microsoft tenant or Keycloak
deployment. An internet deployment still needs TLS/proxy configuration, secret rotation, login rate
limiting, database/session housekeeping, backup/restore tests and its identity provider's real
acceptance test.
