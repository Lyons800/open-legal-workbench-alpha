# Identity and extraction worker

This milestone provides configurable OpenID Connect login, persisted opaque sessions and a separate
durable extraction process. Protocol tests use an owned signed OIDC issuer; no actual Entra,
Keycloak or firm tenant has been connected. The
[native release continuation](native-release-delivery.md) adds bounded artifact and restore/upgrade
rehearsals. Supported installation, operational recovery and real-provider validation remain release
gates.

## Local development

`pnpm dev` manages private PostgreSQL, API, worker, compiler watch and Vite. Choose **Open local
workspace** to start a session as the explicitly seeded local developer. Sign-out revokes it; reload
does not create a replacement. This local-only profile remains unsuitable for remote exposure.
Existing development matters and documents are preserved; migrations add tables without reseeding.

Uploads return HTTP 202 after immutable input and its queued run/outbox event commit. The worker
extracts one document at a time outside database transactions. Job reads and cancellation bind the
current authenticated creating user to the matter. Completed documents retain their source ACLs.

The worker polls the durable table rather than relying on delivery of an in-memory notification.
Competing workers skip locked runs; database time, leases, heartbeat and monotonically increasing
fences govern publication. Completion atomically writes the document, extraction, creator ACL,
execution receipt and outbox event while rechecking current authority. A stale or cancelled worker
cannot publish. Recognized transient extraction failures retry at most three attempts; deterministic
invalid documents fail immediately. After a process crash the lease expires and another worker can
reclaim the same immutable input. Outbox events are not claims of exactly-once external delivery.

## Configurable OIDC profile

Build first with `pnpm build`. Configure the API process using private environment injection:

| Variable                   | Meaning                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------- |
| `LEGAL_PARSER_PROFILE`     | Required `linux-bubblewrap-v1`; verifies the isolated extraction and binding runtime before startup |
| `LEGAL_DATABASE_URL`       | Application-role PostgreSQL connection; keep credentials outside Git                                |
| `LEGAL_PUBLIC_ORIGIN`      | Exact canonical HTTPS origin, without trailing slash or path                                        |
| `LEGAL_OIDC_ISSUER`        | Exact issuer identifier; HTTPS required                                                             |
| `LEGAL_OIDC_CLIENT_ID`     | Registered confidential client identifier                                                           |
| `LEGAL_OIDC_CLIENT_SECRET` | Private client credential                                                                           |
| `LEGAL_BIND_HOST`          | Optional `127.0.0.1` default; explicit `0.0.0.0`, `::1`, or `::` for operator-owned networking      |
| `LEGAL_PORT`               | Optional unprivileged API port, default 4310                                                        |

The isolated profile requires Linux x86-64, Python 3.12 or 3.13, Bubblewrap, `prlimit` and the
seccomp/runtime prerequisites in the [native bundle guide](../ops/self-host/bundle.md).
`LEGAL_DATABASE_URL_FILE` and `LEGAL_OIDC_CLIENT_SECRET_FILE` accept private, bounded, owned secret
files as alternatives to the corresponding direct values; configuring both forms is rejected.

Run `pnpm start:api`. Register the exact redirect URI
`https://your-configured-origin/api/auth/callback` at the provider, with authorization-code flow and
PKCE. The implementation currently uses client-secret authentication, `openid` scope and a GET
callback. Alternate client authentication, dynamic discovery policies or provider-specific claims
need explicit adapters and tests.

Terminate TLS at an operator-managed reverse proxy. Preserve the configured public `Host` exactly;
forwarded headers never select the application origin. Forward API and static requests to the same
application and do not cache authenticated responses. This is configuration guidance, not a tested
production proxy/container recipe. `LEGAL_DEVELOPMENT_MODE=1` must be absent in this profile.

Login starts with a same-origin POST. Durable five-minute, single-use transactions bind state, PKCE,
nonce and an HttpOnly SameSite=Lax correlation cookie. The exact callback accepts the cross-site
authentication response. ID-token signature, issuer, audience, expiry and nonce are verified by the
pinned protocol library. The application session is an opaque random token; only its SHA-256 digest
is stored. HTTPS uses `__Host-` Secure/HttpOnly SameSite=Strict cookies scoped to `/`.

The secure OIDC profile also serves the public HTML shell for a top-level cross-site GET with parsed
pathname exactly `/` or `/index.html`, canonical Host, no Origin header and Fetch Metadata exactly
`cross-site` / `navigate` / `document`. Matter/view query parameters still select browser
navigation. An issuer redirect can retain cross-site metadata on that final navigation. The stored
Strict cookie may accompany it depending on the initiating navigation; public-shell admission never
depends on cookie presence. Subsequent same-origin application requests use normal session
authorization with that cookie. The exception exposes no authenticated data. Protected
API/source/preview requests, POSTs, other paths, unknown Hosts and local-development handling retain
their existing checks. See [ADR 0010](decisions/0010-identity.md).

Every protected request checks the database session, current active firm/principal and exact
external mapping. Eight-hour absolute and thirty-minute idle expiry apply. Session resolution is
bound to the configured profile and issuer. Login never provisions from email, domain or provider
groups. Sign-out revokes this application session; it does not sign the user out of the firm's IdP
or every browser. Firm/principal/mapping deactivation revokes matching sessions, so reactivation
cannot resurrect them.

The [container entrypoint](../ops/self-host/container/README.md) selects a separate fixed
`container-manual-v1` / `linux-container-bubblewrap-v1` pair and supplies its Python/OS runtime in
the image. Native configuration above remains explicit and unchanged. Do not substitute the
container profile as an automatic fallback for failed native isolation.

## Explicit operator operations

Use a separate administrator connection as `LEGAL_ADMIN_DATABASE_URL` or
`LEGAL_ADMIN_DATABASE_URL_FILE`; never give the API/worker this credential or its file path.
`pnpm db:operator` explicitly applies checksum-checked migrations and prepares the constrained
`legal_workbench_app` role. It creates no firm or identity. Configure that role's database login
credentials/network/TLS through your own PostgreSQL administration; the command creates no password.
It refuses an existing NOLOGIN, superuser, database/role creator or bypass-RLS role, role
memberships, ownership of the target database/workbench objects, and broader workbench mutation
privileges. It never silently resets customer grants.

The application SQL role may read authorization data and mutate only the tables/columns needed for
owned operations. It cannot provision identities, alter principal/firm state, modify staged input,
rewrite originals or administer the audit. Internal SQL credentials remain trusted; this is not
per-user database isolation or RLS.

`pnpm identity:operator <command> /absolute/path/to/private-input.json` applies an explicit audited
operation. Keep the input outside Git. The `operator` label is asserted by the OS/database operator;
it is not independently authenticated by this CLI. An external mapping is the exact verified
`issuer` + `subject`, never an email. Collisions cannot silently remap another principal.

| Command            | JSON fields in addition to `operator`                        |
| ------------------ | ------------------------------------------------------------ |
| `provision`        | `principalId`, `firmId`, `displayName`, `createFirm` boolean |
| `link`             | `issuer`, `subject`, `principalId`, `firmId`                 |
| `principal-active` | `principalId`, `active` boolean                              |
| `firm-active`      | `firmId`, `active` boolean                                   |
| `identity-active`  | `issuer`, `subject`, `active` boolean                        |

Provision the firm/principal first, then link the externally verified subject. The CLI exposes no
public administration route. Audit rows commit atomically with mutations and resist updates/deletes.
Matter membership administration, SCIM, invitation flows, group sync and a firm-admin UI remain
subsequent work; an IdP mapping alone grants no existing matter/source access.

The [processing-permission operator](processing-permissions.md) separately administers
configuration-bound firm/profile, person/matter and source-version processing permission. It uses
the privileged operator connection and cannot be called through a public administration route.
Neither identity provisioning nor source reading implicitly approves external inference.

The [durable review-execution boundary](durable-review-execution.md) adds a separate application
worker and invocation journal. The optional [assessment backend](assessments.md) now has a separate
`pnpm start:assessments` executable and explicit availability configuration. `pnpm start:worker`
remains the ingestion worker. Both it and the API refuse inherited model credentials; only the
separately configured assessment process may receive them. Assessment enqueue remains off by
default.

## Separate worker process

Give the worker its application-role `LEGAL_DATABASE_URL` (or `LEGAL_DATABASE_URL_FILE`),
`LEGAL_WORKER_MODE=1`, `LEGAL_PARSER_PROFILE=linux-bubblewrap-v1`, and the isolated runtime
requirements above. Run `pnpm start:worker`. No IdP or model-provider credential is required.
Optional `LEGAL_INGESTION_LEASE_MS` defaults to 30000 and `LEGAL_INGESTION_POLL_MS` to 500; invalid
ranges fail. One process handles one extraction at a time; additional processes compete through
database leases. Supervisor restarts must preserve the database.

SIGTERM stops claiming new work and allows current bounded extraction to finish. Abrupt termination
recovers through lease expiry. The configured isolated profile runs fixed parser operations inside a
database-free Bubblewrap boundary with seccomp, resource limits and closed inherited descriptors.
The API verifies extraction and proposal binding at startup; the ingestion worker verifies
extraction before opening its queue. An unavailable sandbox fails closed. API `/healthz` and
`/readyz` provide bounded liveness and read-only database/schema/privilege readiness. They do not
prove worker freshness, IdP or whole-installation health. Retention, quotas, queue observability,
encrypted backup and key custody, clean-host installation and operational recovery remain work
before firm deployment.

## Wire compatibility

These private v0 contracts have no published compatibility guarantee. This milestone deliberately
changes upload from 201 `{document}` to 202 `{job}`, removes implicit login on GET `/api/session`,
and adds session `mode`/`expiresAt`, auth and ingestion endpoints. Browser/server are released
together; persisted original/extraction identities are unchanged. Generated JSON Schema remains
version 1 within this unpublished foundation. Establish a public versioning policy before external
clients depend on these routes.

## Verification record — 26 October 2026

`pnpm check` passed formatting, ESLint, dependency boundaries, 23 generated schema checks, strict
builds, 44 Node contract/domain/adapter tests, 9 launcher/notice test results, 5 browser-selection
tests and 12 Python tests. `pnpm test:integration` passed 55 PostgreSQL/protocol/HTTP/worker test
results. The final replication-role guard also passed its focused six-result fresh-database suite.
All integration databases were disposable and independent of the persistent developer workspace.

Chrome verification exercised both Vite and the built static application under the HTTP server's
strict CSP: explicit sign-in, matter creation, real worker upload, exact Unicode evidence creation
and resolution, reload persistence, sign-out revocation, reload while signed out and re-login with
saved data. Desktop 1440px, tablet 1024px and phone 390px had no horizontal page overflow or
JavaScript exceptions in the exercised flow. Keyboard drawer dismissal/focus and self-hosted fonts
passed.

Additional browser checks paused only the owned disposable worker to verify visible queued jobs and
real cancellation, resumed it and verified terminal malformed-DOCX errors. Network-blocked logout
immediately evicted cached sources, blocked login until sign-out retry, and then revoked the
session. Server-side logout followed by focus evicted the open workspace. An authoritative omitted
completed job could not resurrect an optimistic queued filename. Whitespace-only upload filenames
returned 400. Screenshots and harnesses are local QA artifacts; this is not a claim of a committed
browser CI suite, cross-browser certification, physical-device testing or real-tenant IdP
acceptance.
