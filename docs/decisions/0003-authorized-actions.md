# ADR 0003: Authorize shared actions outside agent execution

Status: accepted design direction; implementation and acceptance remain separate. This ADR does not
assert that a complete authorization system exists.

## Context

People, native browser tools, Office bridges, scheduled jobs and agents must operate on the same
matters and artifacts. A worker service identity, source import or model-generated instruction must
not create broader authority. Derived work can disclose restricted source content even when its
destination matter is widely accessible.

Long-running work also outlives membership, source permissions, document versions and approvals. A
permission snapshot taken at run creation cannot safely authorize every later effect. Vendor OAuth
scopes differ from local matter policy, and remote effects cannot share a transaction with our
database.

## Decision

Expose typed application actions shared by interactive and automated callers. Each action declares
its resource, purpose, input/version preconditions, contributing sources, destination,
processor/tool requirements and possible effects. Framework-specific handlers and model tools are
adapters to these actions, not alternative mutation paths.

Record an authenticated actor and an authoritative subject. Service actors require valid delegation;
they do not lend their own broad permissions to the subject. Scheduled work uses an explicitly
configured principal. Agent output cannot select an authority or grant consent.

An action must satisfy firm/matter policy, source restrictions, current authorization freshness,
processor/egress policy and any required approval. Explicit denial wins. Re-evaluate at retrieval,
disclosure and commit. Carry transitive source lineage into generated artifacts; destination
membership alone is insufficient to share them.

Approvals bind the exact artifact hash, action parameters and destination, relevant input versions,
subject, approver, policy context and expiry. Material changes invalidate approval. Approval never
substitutes for current authorization.

Use local transactions for committed state and an outbox/receipts for external operations. Record
unknown outcomes and reconcile them before retrying a potentially completed effect. Enforce tool
policy outside prompts. MCP is one adapter protocol, not the authorization system; its
[security guidance](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices)
and Harvey's [policy-engine account](https://www.harvey.ai/blog/building-harveys-mcp-policy-engine)
describe relevant risks.

Keep revocation enforcement separate from retained-work-product disposition. Block unauthorized
future operations, then apply explicit firm retention/quarantine/deletion policy to existing
records. Neither automatic deletion nor indefinite unrestricted retention is the universal default.

## Consequences and alternatives

This adds structured inputs, policy decisions and operation records to early implementation. In
return, UI and agent behavior can be tested through the same boundary. Module-specific internal
reads remain possible behind that boundary; a generic HTTP CRUD surface must not become an
authorization bypass.

Rejected alternatives: authorization expressed only in prompts; permission checks only at the route;
agents using a privileged repository account; and approvals attached only to a chat message or run
ID. Each permits authority or approved content to drift before an effect occurs.

Acceptance requires cross-firm and cross-matter isolation, inherited-source disclosure, revocation
during a run, changed-artifact approval, stale-edit rejection and crash/retry tests. SQL row
security and real connector tests will be added when those implementations exist; mocks cannot prove
provider permissions or integration rights. See
[domain and authorization](../architecture/domain-and-authorization.md),
[threat model](../architecture/threat-model.md) and
[integration gates](../architecture/integrations.md).
