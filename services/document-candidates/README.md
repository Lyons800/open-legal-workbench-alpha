# Confined document candidate runtime

The public application boundary is `index.mjs` and its `index.d.mts` declaration. Only the explicit
candidate worker imports it; the default API loads profile configuration and repository operations.
This local adapter is experimental and disabled by default. It prepares private unapproved bytes,
not approved or downloadable documents. See [operator guidance](../../docs/candidate-worker.md) and
[ADR 0041](../../docs/decisions/0041-durable-unapproved-candidate-preparation.md).

The internal directories retain the names of their originating measured capabilities for source and
receipt traceability. They contain enforcement implementation, not fixture controllers:

- `confined-runtime-proof`: fixed Linux namespace/cgroup supervisor, verified bundle and Node entry.
- `confined-candidate-proof`: literal mutation, independent Python validation/source reproduction
  and final-byte reopen orchestration.
- `saved-candidate-proof` and `structural-proof`: literal adapter and strict whole-package
  validators.
- `live-session-proof`: structural bindings and build-integrity checks; `controls.mjs` contains only
  the owned SHA helper required by the literal adapter, with no fixture or engine import.

The corresponding experiment entries delegate to these sources. Experiments own synthetic controls,
reports and pinned engine build research. Product code cannot import their harnesses. Operator
staging and runtime verification currently require the reviewed repository build receipt and lock;
this is not a standalone supported distribution. No queued request acquires a toolchain or builds an
engine. A supported release assembly remains a separate gate.
