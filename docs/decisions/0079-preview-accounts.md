# 0079 · Individual accounts in the Docker preview

Accepted for the single-firm, loopback-only Docker preview. Supersedes the shared browser sign-in in
[0078](0078-docker-preview.md). Developer fixtures and the separate OIDC deployment keep their
existing sign-in paths.

## First use

The Docker operator generates a short-lived setup code on demand. The first successful redemption
names the firm and claims the existing local principal. This preserves existing matter and journal
ownership. The database permits one firm record and one administrator. The HTTP role cannot write
principals or operator codes directly. The owner installs a narrow redemption function with a fixed
search path in the preview schema. A failed redemption rolls back all identity and session changes.

## Access

The administrator can issue, replace and revoke pending invitations. A code is a bearer credential,
bound to one normalized email address. No mailbox verification or email sending is implied. A member
gets a new principal without any additional matter access. Existing matter and source authorization
applies to every read. The assistant configuration is shared.

Passwords use Node scrypt with a random per-account salt and versioned parameters. Authentication
work is bounded per process. Codes and session tokens are stored as digests. Account cookies have a
separate name and digest namespace from synthetic sessions. Session resolution retains the existing
idle and absolute expiry checks. Docker operators handle recovery for both roles. Reset invalidates
the account's existing sessions. See [the operator guide](../../ops/preview/README.md).

## Compatibility

The auth configuration and session responses gain optional fields only in the Docker profile. This
build pairs the browser and server. Older strict clients reject these extended responses. The team
and invitation endpoints are preview-only. A missing or mismatched account schema stops local server
startup. Use a matched backup to roll back. Never attach an old shared-login server to an upgraded
volume.

Keep the preview on a trusted computer. It does not provide a remote TLS endpoint, MFA, individual
provider budgets, account suspension or multi-firm hosting.
