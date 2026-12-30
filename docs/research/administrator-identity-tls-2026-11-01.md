# Administrator acceptance: firm identity and TLS

Research date: 1 November 2026. This records primary-source compatibility research against the
existing OIDC and Compose boundaries. No firm tenant, external endpoint, certificate, credential or
user account was accessed. Actual administrator observations remain pending.

## Recommended first acceptance profile

Use one Microsoft Entra workforce tenant and its exact GUID-specific issuer
`https://login.microsoftonline.com/<tenant-guid>/v2.0`. Register a confidential **Web** application,
with the exact canonical HTTPS `/api/auth/callback` redirect URI. Keep the existing
authorization-code flow, S256 PKCE, nonce and `openid` scope. A React browser does not make this a
SPA OAuth client: the trusted API exchanges the code and holds the confidential client credential.
Do not enable implicit/hybrid grant flows or add Graph permissions for this workflow. These are
recommendations for a bounded acceptance profile, not measured tenant compatibility.

Microsoft documents tenant-scoped discovery and key endpoints. Its code-flow specification supports
PKCE with confidential clients, exact registered redirect matching, client-secret POST
authentication and an ID token from token redemption when `openid` was requested. The installed
`openid-client@6.8.8` implementation defaults to `ClientSecretPost` with the application's current
secret configuration. The platform already checks the exact issuer and uses the protocol library for
ID-token signature, audience, expiry and nonce validation. No provider SDK or authentication
migration is required for this profile.

Sources:
[Microsoft OIDC endpoints](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc),
[authorization-code flow](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow),
[openid-client discovery interface](https://github.com/panva/openid-client/blob/v6.8.8/docs/functions/discovery.md).

## Identity mapping and credential constraints

Entra's `sub` is immutable and pairwise to the application client ID. It differs from the directory
object ID `oid`; names and email claims are mutable and unsuitable for authorization. Preserve the
existing exact `(issuer, subject)` link and explicit operator provisioning. An account's directory
object ID, email, tenant claim or a subject obtained through another application is not an
acceptable substitute. An IdP mapping does not grant matter membership or source access.

The current callback deliberately discards a validated but unprovisioned identity without exposing
its subject or token. There is no shipped verified-subject enrollment receipt. Administrators need
independently verified subjects for this same client registration before linking users. That is an
explicit acceptance prerequisite, not a reason to inspect tokens in public debugging sites, log
callback payloads, guess mappings or create users automatically. A future enrollment mechanism needs
its own design and tests.

The current profile accepts a client secret, not certificate-based client assertions. Microsoft
recommends stronger credentials. A firm that mandates certificate authentication cannot accept this
profile without a separate adapter. A firm-approved secret acceptance must record its private
custodian, expiry and rotation procedure. Keep the exact client registration constant through the
rehearsal: local sessions currently bind mode and issuer, not client ID, while subjects are specific
to that registration.

Sources:
[ID-token claim definitions](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference),
[application credential guidance](https://learn.microsoft.com/en-us/entra/identity-platform/security-best-practices-for-app-registration).

## TLS and reverse proxy boundary

The shipped API publication is host-loopback HTTP behind independently administered TLS. Its exact
public Host selects the configured application origin; forwarded headers grant no authority.
Acceptance must verify the externally trusted certificate chain, hostname and validity from an
ordinary administrator browser without certificate overrides, and record renewal ownership.

Do not assume a proxy's defaults preserve Host. NGINX normally uses the upstream host unless
configured otherwise. Caddy passes Host through for ordinary HTTP upstreams, but its HTTPS upstream
behavior has a separate documented rule. The actual proxy must reject unknown inbound hosts and
preserve the canonical application Host, URI, browser Origin and Fetch Metadata, redirects and
cookie attributes. Disable authenticated caching and avoid callback-query, cookie and authorization
logging. A public-shell response or `/readyz` success alone does not prove working OIDC or TLS.

Sources:
[NGINX proxy header defaults](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_set_header),
[Caddy reverse proxy defaults](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

## Revocation and recovery

Microsoft distinguishes IdP sessions from an application's own session cookie: disabling an account
or revoking Entra sessions cannot directly revoke the application's cookie. The platform's local
logout revokes the current application session and does not claim global logout, front-channel
logout, SCIM or automatic directory synchronization. Test both authorities separately; fresh SSO
after local sign-out is not evidence that the old application cookie survived.

The existing native identity operator supports audited `principal-active`, `firm-active` and
`identity-active` changes; deactivation deletes affected local sessions. The Compose continuation
exposes those same bounded operations through the existing private-input finite operator while
retaining stopped runtime, resource guards and explicit restart. It introduces no HTTP identity
administration or new authorization model.

A database recovery point includes old session hashes and authority rows. Restoring a snapshot from
before a revocation can restore access. Keep restored runtime stopped, invalidate recovered firm
sessions using explicit firm deactivation, and reconcile current principal/identity authority from
the independently retained authoritative record before any reactivation/start/traffic switch.
Reactivation does not resurrect deleted cookies. Record unavailable reconciliation evidence as a
blocked gate; archive integrity is not authority freshness.

Source:
[Microsoft application-session revocation guidance](https://learn.microsoft.com/en-us/entra/identity/users/users-revoke-access).

## What establishes acceptance

Use the [firm identity and TLS guide](../../ops/self-host/compose/firm-identity.md) with the shipped
administrator package, ordinary browser and authorized firm test accounts. Preserve private
observations with exact source/image/package identity, operator and independent reviewer, timestamp,
environment and bounded outcomes. Keep raw tokens, callback queries, browser storage, database
archives and actual identities outside Git and CI artifacts. An observation's declaration does not
independently authenticate its author or prove that a manual step happened.

Synthetic CI proves repeatable mechanics; it cannot supply the firm's tenant policies, certificate
custody, recovery-key holders or independent administrator signoff. These remain explicit pending
gates until the actual environment and observations exist.
