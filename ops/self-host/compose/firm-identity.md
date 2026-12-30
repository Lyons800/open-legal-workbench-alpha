# Firm identity and TLS acceptance

This is an administrator procedure for a separately authorized acceptance installation. It is not a
record of completed firm acceptance. Use synthetic or explicitly permissioned documents and firm
test accounts. Keep confidential material, tenant identifiers, exact user mappings, credential files
and private observations outside Git and public CI artifacts.

The [Compose administrator guide](README.md) defines package verification, host prerequisites,
installation and recovery. The
[research record](../../../docs/research/administrator-identity-tls-2026-11-01.md) explains the
provider and session constraints below. A package or successful synthetic CI run alone does not
establish this acceptance.

## Prerequisites

The firm supplies an authorized independent administrator, an acceptance host meeting the shipped
profile, canonical DNS and a separately administered HTTPS reverse proxy/certificate. Record the
exact package checksum, source/image identity and the independent recipient's custody verification.
No source checkout or host Node installation is required for the shipped operations.

The first recommended provider is a single Microsoft Entra workforce tenant. The firm's identity
administrator supplies:

- Exact GUID-specific issuer `https://login.microsoftonline.com/<tenant-guid>/v2.0` and confidential
  Web application client ID.
- Exact registered redirect URI `https://<canonical-host>/api/auth/callback`, authorization code
  with S256 PKCE and `openid`; keep implicit/hybrid flows and SPA redirect registration unused.
- A firm-approved client-secret file, its custodian, expiry and rotation procedure. Certificate
  client assertions are not implemented; stop this profile if the firm's policy requires them.
- Two acceptance accounts: one explicitly provisioned/linkable account and one unlinked account,
  with the firm's required assignment, MFA and Conditional Access policy.
- Independently verified `(issuer, sub)` values for the same client registration before linking. The
  platform has no enrollment-receipt tool. Directory `oid`, email and a subject from a different
  client, including public token-debug applications, are not substitutes. Do not paste raw tokens
  into chat, public sites or reports to obtain a subject.

Preserve exact client ID and issuer through this acceptance, including restore. Changes require
explicit mapping and session-invalidating operations; sessions do not currently bind client ID. The
API requires ordinary HTTPS outbound discovery, token and signing-key requests. Its edge bridge has
general outbound access; the package does not enforce destination allowlists. Workers and the inner
parser retain their documented network boundary.

## Verify the actual HTTPS edge

Before login, use an ordinary browser on the intended administrator network. Verify certificate
hostname, chain, validity and ordinary trust without warnings or verification bypasses. Record
certificate and renewal custody, plus the proxy's independently managed configuration version.
Ensure only intended TLS ingress reaches this acceptance installation; PostgreSQL and the loopback
application port must not be published externally.

Reject unknown inbound hosts at the proxy and preserve the exact canonical application Host,
including a nondefault port if configured. Route API and static requests to the same application; do
not change callback paths, Origin, Fetch Metadata, redirects or cookie attributes. Do not cache
authenticated responses. Keep callback query strings, cookies, authorization values and request
bodies out of access/error diagnostics. Reverse-proxy defaults differ: inspect the effective
behavior instead of relying on a generic example.

Verify that an alternate Host and cross-origin mutation remain refused; forwarded headers must not
select another origin. This test must not broaden application trust or disable CSRF/CSP checks to
make a proxy work.

## Provision and exercise the browser

Initialize/install using the primary guide's verified package and private configuration. Provision
the firm/principal and link the independently verified subject through separate `identity`
operations while runtime is stopped. An identity link grants no existing matter/source access;
create only the authorized acceptance work after login. Operator labels are assertions recorded by
the CLI, not independent OS identity authentication.

Start explicitly, then complete these observations in the built workspace:

1. Login through the actual tenant and observe the firm's required MFA/Conditional Access result.
   The full cross-site callback returns to the canonical workspace and same-origin API requests work
   under the built CSP. A readiness result alone is insufficient.
2. Inspect cookie attributes without copying values: application session `__Host-legal_session` uses
   Secure, HttpOnly, Path `/` and SameSite Strict; temporary correlation cookie `__Host-legal_login`
   uses SameSite Lax and is cleared after the callback. No provider token should become browser
   application storage.
3. Perform the permissioned DOCX/evidence/review workflow. Reload and restart using the supported
   administrator operations; verify saved work and current authority remain correct.
4. In a separate browser profile, the unlinked account remains denied without an automatically
   created principal, membership or source grant. Record the safe outcome, not provider payloads.
5. Sign out and verify the old application session cannot fetch protected work. Login again may
   reuse the firm's IdP SSO session: local logout does not perform global IdP logout.

Do not change session lifetimes or retain cookie values to accelerate acceptance. Absolute expiry is
eight hours and idle expiry thirty minutes; record time-based observations separately if required by
the firm's acceptance plan.

## Explicit deactivation and recovery authority

All identity changes require stopped runtime and private inputs. The shipped command has five fixed
operations: `provision`, `link`, `principal-active`, `firm-active`, `identity-active`. It does not
accept arbitrary commands. The last three reuse existing audited native operations and do not
introduce HTTP administration.

Prepare private, root-custodied input files using the primary guide's required permissions. These
are field descriptions; placeholders are not executable tenant configuration:

| Operation          | Required fields besides `operator`                |
| ------------------ | ------------------------------------------------- |
| `principal-active` | `principalId` UUID, `active` boolean              |
| `firm-active`      | `firmId` UUID, `active` boolean                   |
| `identity-active`  | exact `issuer`, exact `subject`, `active` boolean |

The command shape is:

```text
python3 <verified-package>/admin.py --installation <private-installation> stop
python3 <verified-package>/admin.py --installation <private-installation> identity --operation principal-active --input <private-deactivation.json>
python3 <verified-package>/admin.py --installation <private-installation> start
```

For each deactivation type required by the acceptance plan, set `active` to `false`, restart
explicitly, and verify the previously authenticated browser is denied protected work. Stop again,
reactivate only when authorized, and verify the old cookie remains invalid and a fresh login is
required. Deactivation deletes affected sessions; reactivation does not resurrect them. Disabling
the Entra account is a separate identity-administrator action: verify it blocks fresh login, and
document that existing application cookies require local deactivation. Automatic directory
synchronization and IdP logout callbacks are not implemented.

After a restored backup, keep runtime and traffic stopped. The snapshot can contain sessions and
authority predating a later revocation. Before reopening:

1. Independently verify the encrypted backup and recovery custody, then complete fresh-target
   restore through the primary guide. Database restore success does not establish current authority.
2. For every restored firm, explicitly apply `firm-active` with `active: false` to invalidate its
   recovered sessions. Use the independently retained complete firm inventory; if unavailable, leave
   acceptance blocked rather than guessing coverage.
3. Reconcile every affected principal and external mapping against the current authoritative
   offboarding/incident record, applying the corresponding stopped-state operations. Preserve
   revoked people/mappings as inactive. Keep that record outside the database snapshot it checks.
4. Reactivate a firm only when its current authority has been reconciled and that action is
   approved. Start explicitly for the bounded acceptance test. The old browser cookie must be
   denied; fresh actual-provider login and authorized saved-work inspection must succeed.
5. Record unresolved post-snapshot grants, revocations, sessions or external effects as blocked. Any
   traffic switch is a separate explicit operation after reconciliation; restore never performs it
   automatically.

An interrupted/refused identity operator leaves recovery state and private input for inspection. Do
not edit the journal, delete receipts, rerun blindly, reseed data or start services to bypass a
refusal. The tool prints only fixed diagnostics; keep failure custody private.

## Evidence and remaining limits

Record exact source/image/package identities, installation identity, operator/reviewer assertions,
timestamps, browser/environment versions, bounded pass/fail/blocked outcomes and private evidence
references. Do not put actual subjects, cookies, secrets, callback URLs containing codes, raw
screenshots of tenant accounts or database archives into the repository or CI artifacts. A manual
attestation does not independently prove that its author is independent or that a step occurred.

Real tenant/TLS, independent administrator execution, approved credential policy, encrypted off-host
backup custody and successful key-holder recovery remain pending until observed in the firm's
authorized environment. Passing these operations does not establish broader DOCX/Word fidelity,
legal quality, artifact approval/export, external model processing or production support.
