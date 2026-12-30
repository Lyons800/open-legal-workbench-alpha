# Threat model

Status: evolving design requirements with bounded implemented controls. The native profile now
includes tested parser isolation under ADR 0047; no security certification or completed penetration
test is asserted here. Revisit this model when persistence, identity, document execution, extensions
or connectors change.

## Assets and trust boundaries

Protect client confidentiality, privileged work, source restrictions, document integrity, approvals,
credentials, attribution and recoverable records. A document's title, source URL or association with
a matter can be sensitive even without its contents.

The intended boundaries are:

- User browser and Office host ↔ authenticated application API.
- Application/worker ↔ database, object storage and credential broker.
- Trusted orchestration ↔ untrusted documents, parser processes, model output and extensions.
- Firm installation ↔ model, OCR, search, identity and repository providers.
- Live system ↔ backup, restore, upgrade and diagnostic tooling.

One firm per supported initial installation reduces operational complexity; it does not remove
identity separation, matter barriers or the risk of accidental cross-installation credential reuse.
Authentication and source-access tokens remain separate authorities.

## Threats and required controls

| Threat                    | Failure to prevent                                                                   | Required design and evidence                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Confused deputy           | A worker or connector uses broad service access for a restricted lawyer              | Bind actor, subject, firm, delegation and action at each call; test subject revocation during a run.                                                                                    |
| Source laundering         | A summary or export loses the source's restrictions                                  | Propagate transitive lineage; authorize recipients against contributing restricted sources, including metadata.                                                                         |
| Prompt/tool injection     | A contract, email, retrieved page or tool description authorizes another action      | Treat content as data; enforce tool, destination, identity and approval policy outside the model.                                                                                       |
| Credential exfiltration   | Model text, UI extension or diagnostics obtains provider secrets                     | Broker credentials server-side; never include them in prompts, browser state, exports or ordinary logs.                                                                                 |
| Parser compromise         | Malformed PDF/DOCX/archive escapes or exhausts the host                              | Parse outside the privileged API/worker process with scoped files, constrained network and CPU/memory/time limits.                                                                      |
| Unsafe extension          | An executable plugin reads unrelated matter data or inherits session secrets         | Separate declarative templates from executable code; use scoped mounts, brokered tools, restricted egress and resource limits. Isolate third-party UI panels from application sessions. |
| Stale decision            | Revoked membership, wall or provider access remains usable from caches               | Bound freshness, invalidate by policy epoch and recheck retrieval/disclosure/commit; block unknown authority after expiry.                                                              |
| Document corruption       | Concurrent edits hit wrong text or change an unrelated clause                        | Immutable input versions, expected-text preconditions, deterministic conflict detection and reviewed commits.                                                                           |
| Approval substitution     | A changed artifact, recipient or action reuses an old approval                       | Hash-bound approval, exact parameters and input/policy versions; invalidate on material change.                                                                                         |
| Duplicate external effect | Timeout/retry sends twice or creates duplicate versions                              | Durable operation state, provider idempotency where supported and reconciliation of unknown outcomes before retry.                                                                      |
| Supply-chain update       | Tool schema, model or dependency changes without review                              | Pin supported releases and tool definitions; record changes, review capabilities and run regression fixtures.                                                                           |
| Lost recovery             | Encrypted files restore without keys, permissions or corresponding database versions | Consistent backup inventory and separately controlled recovery material; restore a complete reviewed matter on a clean host.                                                            |

Read-only tools are not automatically harmless: search arguments and URLs can carry confidential
text. An allowlisted connector can return attacker-controlled content. Agent-to-agent delegation
cannot grant authority beyond the parent run.
[MCP's security guidance](https://modelcontextprotocol.io/docs/2025-11-25/tutorials/security/security_best_practices)
and [Harvey's runtime policy design](https://www.harvey.ai/blog/building-harveys-mcp-policy-engine)
describe relevant attack classes; neither demonstrates that prompt injection is solved.

## Integrity and legal reliability

Security checks do not establish a legal conclusion's correctness. Retrieved authorities can be
outdated, irrelevant, incomplete or misrepresented. Keep existence, exact quotation, proposition
support, jurisdiction and temporal applicability distinct in evaluation. Do not represent an
ordinary semantic-search hit as citator validation.

Keep signed originals immutable. Generated marked or clean copies are new artifacts, not preserved
signatures. Store source and extraction versions so a later parser change cannot silently alter what
a lawyer approved. Work-product and audit records require access control; a verbose log containing
the full matter is another sensitive repository.

## Operational controls

Model restrictions apply to embeddings, reranking, OCR, evaluation judges and diagnostics as well as
chat. Local mode must have no silent external fallback. Declare every external processor and region.
A connector's source region does not establish where our copies, backups or model requests are
processed.

Routine telemetry should use minimal structured identifiers and outcomes, without document text,
tool arguments, bearer tokens or provider download URLs. Security audit access is separately
authorized. Define retention and deletion of traces; retaining complete agent conversations
indefinitely is not an acceptable default.

Installation must generate or request credentials securely. Administrators need bootstrap recovery
without a shared vendor account. Updates need migration compatibility, a recovery point and a tested
return to service; application rollback does not reverse a database migration. Backup security
includes key custody and restoration of authorization data.

## Validation and release gates

Maintain adversarial fixtures for cross-matter disclosure, source poisoning, malformed binaries,
extension escape attempts, OAuth state/tenant confusion, stale approvals and network interruptions.
Assert that denied responses leak neither content nor sensitive existence metadata. Test alternate
access paths: search, preview, exports, notifications, caches and worker jobs.

Test local command contracts with deterministic adapters, then exercise real services in authorized
test tenants. Include permission removal, expiring credentials, throttling, provider outages and
uncertain write outcomes. Mocks cannot establish real API rights or provider revocation timing.

Before a confidential firm pilot: document the threat owner, actual implemented boundaries,
remaining gaps, test results and operational response. For a failed or suspected-compromised
integration, disable new calls, preserve controlled investigation evidence and reconcile pending
effects before resuming. Retention decisions remain explicit; access revocation is not synonymous
with immediate deletion of every historical record.

## Implemented identity and worker controls

The current slice validates signed OIDC code/PKCE/state/nonce flows, exact issuer/subject mappings,
persisted hashed sessions, expiry/revocation, same-origin mutation requests and Secure/HttpOnly
production cookies. Operator provisioning is separate from the nonowner application SQL role; setup
rejects privilege drift rather than silently resetting grants.

Durable extraction binds the initiating principal and immutable input to every claim. Current
principal/matter access is checked before parser disclosure and again at atomic publication; leases,
heartbeats and fences prevent stale commits. Completed job receipts also inherit source ACLs,
including filename/version metadata. Cancellation, process kill/reclaim, revocation and late
transaction failures have real PostgreSQL integration tests.

The native release continuation adds an explicit Linux namespace/seccomp/descriptor boundary for all
supported document parser consumers and an isolated artifact restore/upgrade rehearsal; see
[ADR 0047](../decisions/0047-native-release-recovery.md). The local-development parser remains a
bounded unsandboxed profile with no automatic fallback from native isolation. Row-level database
security, actual firm IdP compatibility, quotas/retention, operational key custody and
penetration-test completion remain outside this evidence. The local developer profile remains
loopback-only. See the [operator guide](../identity-and-worker.md) and accepted identity/worker
decisions for exact implemented scope.

The container continuation under [ADR 0048](../decisions/0048-container-clean-runner.md) uses a
separate fixed parser profile because Docker protects the native namespace-count proc path. It
retains the inner seccomp/descriptor/mount/resource boundary and adds narrowly scoped outer
seccomp/AppArmor setup permissions. The [container delivery](../container-release-delivery.md)
separates actual image checks from arbitrary-host, operator and confidential-pilot acceptance.
