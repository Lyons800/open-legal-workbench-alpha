# Domain and authorization

Status: proposed architecture contract. This document specifies intended behavior and acceptance
gates; it does not establish that the current repository implements them. Original project code is
Apache-2.0; dependency, model, dataset and connected-service rights remain separate.

## Ownership and dependency direction

Start with a modular monolith and a separate worker process. A process boundary provides isolation
or independent execution; it does not create a second authorization model. Extract services only
when measured load, isolation or operational ownership requires them.

| Context                | Owns                                                                                      | Must not own                                               |
| ---------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Identity               | Firm, principal, external identity, group mapping, session, service identity              | Matter access inferred from successful sign-in             |
| Matters and policy     | Client, matter, membership, information barrier, action policy, policy version            | Provider credentials or document bytes                     |
| Documents and evidence | Source reference, document/version, extraction/version, source span, ingestion state      | Unreviewed output presented as approved work               |
| Work product           | Artifact/version, finding, claim, evidence link, proposed edit, review decision, approval | Model execution or direct provider writes                  |
| Execution              | Run, step, attempt, checkpoint, budget, tool invocation, action receipt                   | Direct mutations of another context's records              |
| Connections            | Connection, credential reference, provider identity, sync cursor, external operation      | Local authorization policy or canonical document structure |

The dependency direction is transport/UI → application command → domain and policy → port → adapter.
Workers invoke the same application commands as interactive callers. Domain modules do not import
vendor SDKs. Each module owns its tables and migrations and exposes a small public interface. Shared
identifiers and clocks are useful; a shared business-entity dumping ground is not.

Local state changes use database transactions. Durable external work uses an outbox and recorded
receipts. Neither a browser request nor a model tool call is a transaction spanning a remote
provider.

## Canonical records

These are semantic requirements, not a prescribed framework or current schema:

| Record             | Required identity and invariants                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Source reference   | Firm, provider, connection/tenant, region, repository, object ID, provider version, retrieval time, canonical URL and policy context. Path and filename are mutable attributes. |
| Document version   | Immutable original bytes, hash, media type and provenance. Signed originals are never edited in place.                                                                          |
| Extraction version | Input document version, parser/model versions, structure and coordinates. Reprocessing creates another extraction.                                                              |
| Source span        | Immutable document/extraction version and precise location. Historical citations continue resolving to their original evidence.                                                 |
| Artifact version   | Immutable content/hash, input versions, instruction/playbook versions, source dependencies and review state.                                                                    |
| Proposed edit      | Target document version, anchor, expected existing text/hash, operation and author. Stale or ambiguous targets fail visibly.                                                    |
| Approval           | Subject, approver, exact artifact hash, action/parameters, source/input versions, policy context and expiry. It is not a reusable permission grant.                             |

The initial evidence kernel's narrower wire contracts are specified in
[ADR 0004](../decisions/0004-document-evidence-identity.md). Its UTF-8 extraction offsets are
evidence coordinates, not OOXML editing coordinates. Evidence validation alone does not authorize
access; application boundaries must supply the policy checks described here before exposing it to a
caller.

An editable representation is not the original file. Keep their relationship explicit. An editor
transaction owns mutations of its document representation; concurrent workers propose edits against
versions or branches, followed by reconciliation. Stable identifiers must not be claimed to survive
arbitrary edits unless tested. Harvey's published
[branch-and-reconcile design](https://www.harvey.ai/blog/rebuilding-playbook-review-as-a-multi-agent-system)
is useful implementation evidence, not validation of this project.

## Principals and decisions

Record both **actor** and **subject**. An actor performs the operation; the subject supplies its
authority. An interactive lawyer is usually both. A worker is a service actor acting for the
initiating subject. A scheduled run needs an explicitly configured subject and valid delegation.
Agent text cannot choose a more privileged identity.

Identity-provider groups are inputs to an explicit mapping. An access token, app consent, DMS
connection or source import is not a local matter grant. Service and migration identities must be
distinct from ordinary application identities.

Every action must pass all applicable checks:

1. Actor and subject are authenticated, correctly firm-scoped, and bound by valid delegation.
2. Local role, matter membership and information-barrier policies permit the specific action.
3. Contributing sources permit the requested retrieval, processing or disclosure for this subject
   and destination.
4. Source authorization is sufficiently fresh; unknown or stale authority does not become an allow
   decision.
5. Processor, region, egress, budget and tool restrictions permit the operation.
6. Any required approval matches the exact operation and remains valid.

Denial wins. Evaluate read, analyze, edit, approve, share, export and external-send separately. A
read-only external search can still disclose confidential information in its query. Enforce
consequential tool restrictions outside model prompts; see
[Harvey's MCP policy-engine account](https://www.harvey.ai/blog/building-harveys-mcp-policy-engine).

## Source lineage and disclosure

Matter membership alone never authorizes all documents or outputs within that matter. Preserve
transitive source dependencies through extraction, chunks, citations, findings, review cells,
artifacts and conversation attachments. Copying or summarizing a source does not remove its
restrictions.

The conservative initial rule is to authorize an entire derived artifact against every contributing
restricted source. A recipient must satisfy their combined restrictions; taking the union of source
audiences would widen access. Segment-level redaction is a future capability requiring proof that
text, metadata and context cannot reveal excluded sources.

Titles, snippets, URLs, citation lists, counts, previews, notifications and exports are disclosure
paths. Do not reveal that a forbidden object exists through error details. Background indexes and
caches require the same checks as live retrieval. Public authorities also carry provenance,
permitted-use and processing constraints; publicly readable does not mean unrestricted bulk reuse.

## Revocation and retained work product

Re-evaluate authority at retrieval, disclosure and commit, including after a long-running job
starts. Policy/security epochs can invalidate caches and approvals; they are not proof of current
provider authority. Each connector must declare how it verifies access and its maximum acceptable
authorization age. An outage may leave access unknown; once its freshness bound expires, new access
or disclosure fails closed.

Separate two decisions:

- Stop future retrieval, processing and disclosure when authority is revoked.
- Retain, restrict, quarantine or delete existing legal work product under the firm's documented
  retention policy and obligations.

Do not indiscriminately delete reviewed records, or let an agent invent a retention exception. Any
exception requires explicit policy, provenance and an auditable decision. Disconnecting a connector
must state what happens to originals, derived artifacts, indexes, backups and pending jobs.

## Required architecture tests

These are future acceptance gates, not a claim of passing checks:

- Reject forbidden cross-module imports and direct cross-context persistence access.
- Exercise cross-firm IDs, confused service identities, unauthorized group mappings and invalid
  delegation.
- Prove that placing restricted-source output in a broader matter does not expand disclosure.
- Revoke access during generation, after approval and immediately before export; exercise stale
  provider authority and provider outages.
- Reject stale edits and invalidated approvals without mutating the document.
- Preserve historical citation resolution after reprocessing and restore.
- For future SQL persistence, use a non-owner application role and test tenant isolation, worker
  connections, transaction-local identity and row-security bypass roles. PostgreSQL documents that
  owners and `BYPASSRLS` roles can bypass normal protections:
  [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

Deterministic tests and connector fakes establish local behavior. Real provider authorization,
revocation and save-back require approved integration environments.
