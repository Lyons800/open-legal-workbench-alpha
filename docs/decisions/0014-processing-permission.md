# 0014 Explicit processing permission bound to configuration

Status: implemented permission boundary; inference remains unimplemented.

## Context

The current source grants authorize reading, while the next review operation may disclose source
text to an external processor. Neither sign-in, a source read grant nor a configured API credential
establishes that permission. A model/account/destination change must not inherit approval merely
because it retains a friendly profile name.

## Decision

Keep a strict versioned, non-secret operator catalog and an independent persisted policy. Canonical
SHA-256 identity covers every accepted descriptor field, including endpoint, model, account/project
binding, declared data-policy/location and resource limits. Secret values are never read to compute
identity. Only the validated current catalog selects the identity used by application preflight;
clients cannot supply a historical fingerprint or a source subset.

Persist exact firm/profile/fingerprint approval, principal/matter processing permission, and exact
source-version processing permission. All are default deny and intersect the current active
principal/firm, matter membership and complete input-source read grants. The current review's
immutable original/extraction IDs and hashes remain authoritative, including an uncited input.

Use one firm policy revision as a concurrency guard. Operator mutations lock the existing firm,
initialize/lock its revision inside the transaction, compare the expected revision, mutate a scoped
grant and append an audit event atomically. A read locks firm/revision and current source authority
through the complete check; it never creates missing state. All mutation paths use the same lock
order, including insertion into previously absent grants. A policy decision ends with that
transaction and is not a reusable permission token.

The privileged operator CLI is the concrete administration consumer. Positive grants require the
current configured fingerprint; revocation can target a historical fingerprint without resolving a
credential or needing an available catalog. The asserted operator label is audit attribution backed
by database/OS access, not a separately authenticated application administrator. There is no public
policy administration route. The application SQL role receives policy SELECT and only the narrow
lock helper, with no policy/audit mutation authority.

Preserve the existing manual v1 wire contracts. No processor SDK, inference worker, provider
request, public capability or new hosted dependency enters this change. The optional cloud
descriptor is configuration for a future adapter, not evidence that it works. Changing accounts
behind an unchanged credential reference cannot be automatically detected; operators must change its
account binding and reapprove, with real account validation before inference.

## Alternatives and consequences

Reusing read grants would silently extend disclosure authority. A profile-name-only grant would
permit destination/account drift. Per-row locks without a firm guard cannot serialize insertion into
absent grants. Keeping policy only in environment files would omit scoped revocation and atomic
audit. A generic policy engine or a new workflow framework is unnecessary for this boundary.

This is conservative: changing limits also changes configuration identity and requires new grants.
Retained inactive grants and append-only audit support inspection. Operators remain trusted and
privileged SQL can bypass the workflow; this is not RLS, an OS sandbox or proof of account/region
controls. Future execution must recheck at enqueue, disclosure, heartbeat and publication and handle
the unavoidable in-flight remote disclosure boundary separately.

## Verification

Run pure configuration/policy tests and the isolated PostgreSQL/HTTP suite, including competing
operator CAS, absent-row initialization, revocation locking, audit failure rollback, immutable
audit, exact input checks and denied application-role mutations. Run the built/Vite/forwarded
browser suite to preserve manual review with no configured processor or new processing grants. The
[operator guide](../processing-permissions.md) describes the implemented commands and limits.
