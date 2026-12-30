# 0009 First executable web workspace

Status: Accepted for the local source/evidence milestone

## Decision

Use React with Vite for a static browser application backed by explicit HTTP application operations.
The first screen is a matter/source/evidence workspace. No server rendering or native desktop
runtime is required for this authenticated working surface. Introduce a router and server-state
library when multiple real routes and shared cache behavior justify them; keep transport decoding
isolated.

TypeBox schemas and strict runtime validation cover requests and responses. The browser consumes a
dedicated CSP-safe interpreter entry derived from the same schemas; server validation uses Ajv.
Parity tests cover references, formats, unknown fields and Unicode code-point limits. Browser
contracts must work with dynamic code generation disabled; strict CSP remains enabled.

The initial HTTP adapter uses Node's HTTP server with an explicit bounded route set, input caps,
origin checks and error mapping. This is not a commitment to maintain a general HTTP framework;
reevaluate the adapter when production identity, streaming, multipart uploads and a public API are
introduced.

Use a standard-library Python extractor in a separately resource-bounded process for the first
genuine DOCX/plaintext ingestion path. It returns versioned text and warnings, not a page-faithful
document representation. This adapter neither chooses the future editing engine nor replaces the
DOCX fidelity experiment.

## Development and security scope

This section records the initial milestone. OIDC, persisted sessions and the running ingestion
worker are now implemented by [ADR 0010](0010-identity.md) and [ADR 0011](0011-ingestion-worker.md),
which supersede the initial session/worker limitations below.

The current server composition is explicitly local development: loopback HTTP, a private persistent
PostgreSQL Unix socket, a constrained nonowner SQL role and one fresh-workspace developer identity.
Cookies are opaque random session tokens, HttpOnly and SameSite Strict. API restart rotates the
token. No production login, multi-user administration, remote exposure or supported installation is
implied.

Source and evidence reads check current local authority. Approved-source lineage and
external-provider authority remain later integration boundaries. There is no model inference, remote
service, editor mutation or active durable worker in this milestone. Stored execution transitions
and outbox behavior are separately tested.

## Evidence

Real PostgreSQL/HTTP/Python integration tests cover access removal, immutable hashes/versions,
Unicode anchors, malformed input and restart persistence. Browser verification uses a fresh
disposable workspace and synthetic TXT/DOCX inputs. Public Sans and Source Serif 4 are self-hosted;
their OFL terms remain applicable. See [development](../development.md),
[persistence](0008-persistence.md) and
[document-engine selection](0007-document-engine-adoption.md).

Sources: [React](https://react.dev/learn/build-a-react-app-from-scratch),
[Vite](https://vite.dev/guide/),
[node-postgres transactions](https://node-postgres.com/features/transactions).
