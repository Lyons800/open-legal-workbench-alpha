# 0005 Durable execution behind application contracts

Status: Accepted execution boundary; runtime implementation remains open

## Decision

Own task inputs, identity, policies, artifact commits and action receipts. Treat delivery as at
least once. The first kernel defines lease ownership, expiry, monotonically increasing fencing
tokens, cancellation and idempotent artifact completion. Persistence must compare-and-swap the
revision and commit transitions atomically; pure transition tests alone do not establish concurrency
safety.

Use leases, heartbeats, attempts, cancellation and explicit terminal outcomes. Distinguish model
request attempted, response recorded and artifact committed. External mutations with uncertain
outcomes require reconciliation. A duplicate model call may incur cost even when output publication
is deduplicated.

## Runtime adoption gate

Evaluate self-hosted eve, LangGraph and a bounded application-worker composition against the same
crash, cancellation, approval and restoration cases. The agent skill's eve default is a candidate,
not a reason to couple domain records to it. Its documented self-hosting path permits direct model
providers and configured workflow worlds, but protocol-version compatibility, persistence and peer
transport need explicit tests. Do not assume it is Vercel-only or automatically independent.

A runtime adapter may orchestrate owned actions; it cannot grant access or directly write reviewed
artifact records. Avoid rebuilding a general workflow engine. Choose the smallest proven
implementation that supports recovery and firm policy.

## Sources and verification

- [eve self-hosting](https://github.com/vercel/eve/blob/main/docs/guides/deployment/self-hosting.md)
- [Harvey infrastructure](https://www.harvey.ai/blog/why-we-built-our-own-cloud-agent-infrastructure)
- [Temporal production deployment](https://docs.temporal.io/production-deployment)

Required integration evidence includes process termination at every commit boundary, expired-worker
rejection, idempotency-key argument conflicts, uncertain external save reconciliation and
restoration of suspended work on a different machine.
