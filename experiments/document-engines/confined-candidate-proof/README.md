# Confined literal mutation/save and final-byte validation

Excluded experimental adapter; no product candidate command, Apply, approval or download. Read
[ADR 0040](../../../docs/decisions/0040-confined-literal-candidate-proof.md). It combines the
[confined Node runtime](../confined-runtime-proof/README.md) with a separate fixed Python validation
profile and the unchanged V2 saved-literal preservation policy.

After the explicit [pinned engine build](../live-session-proof/README-build-notes.md) and the Linux
prerequisites in the read-only proof:

```sh
pnpm document:confined-candidate-proof
pnpm document:confined-candidate-proof -- --record
```

Python must be the operator-controlled `/usr/bin/python3.12` or `/usr/bin/python3.13` runtime with
its fixed stdlib and native library paths. Missing prerequisites fail closed. No host configuration,
database or provider account is changed by the proof. CI prepares its disposable host explicitly.

The owner never loads WASM or parses candidate ZIP/XML. A fixed schema-2 capability manifest stages
246 read-only assets and runs one `save-only` or `literal-edit` operation inside the unchanged Node
OS profile. Original requests bind exact binary/version, complete projection payload, selected
node/text, UTF-8 range and replacement. Inputs and bundle identities are copied before awaiting.
Saved bytes are capped at 512 KiB and returned as explicitly unvalidated raw output.

Independent Python reproduces the complete original projection, records raw validation, applies only
the verified declaration-label transform, runs the unchanged whole-package V2 checker and generates
fresh final-byte source identities. Its separate namespace/seccomp profile denies network, writes
and process/thread creation, closes every inherited descriptor, and limits CPU to 3 seconds, address
space to 256 MiB, wall time to 5 seconds and descriptors to 32. This is an address space limit, not
Node's cgroup memory budget. Only fixed trusted runtime/scripts are mounted.

The owner checks actual byte hashes and ordered lineage, then a fresh confined read-only Node opens
those exact final bytes and checks all supported source bindings. Output is accepted only after each
process completes cleanup. Same-session text observations and transformed bytes alone are not
preservation authority.

The complete denominator is four no-op saves and seven literal edits: second repeated body
paragraph, repeated table cell/story, cross-run punctuation, deletion and supplementary Unicode. All
eleven raw declaration refusals remain visible; V1's exact-attribute profile remains 8/11. V2 and
fresh final-byte reopens must pass 11/11. The forty legacy and four structural fixture hashes and
all five previous reports remain unchanged. The new result is emitted only after all gates.

Actual hostile controls cover the separate Python boundary, inherited file/directory/pipe/socket
capabilities at 31/511, unmounted files, writes, sockets, process creation, output overflow and
success-then-hang. Pure controls cover stale/ambiguous source authority, Unicode/framing, forged
lineage, byte substitution and complete input snapshots. The previous Node hostile proof remains a
separate required CI step.

Generated synthetic output and evidence stay under ignored
`.artifacts/docx-confined-candidate-proof/`. The opt-in Git report retains only sanitized hashes and
observations. It is measured host/build evidence, not a signature, supported installation, general
upload certification, Word fidelity or engine adoption. Tracked edits and durable product candidate
preparation remain subsequent gates.
