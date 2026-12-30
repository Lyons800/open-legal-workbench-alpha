# Confined Node/WASM read-only adapter: delivery evidence

Date: 28 October 2026. Implementation: `0a5471f7bc4f4454c39679fce397f277625c3bc3`. Draft PR #30 is
based on unmerged PR #29 at `741df1a736e759a122ff43d3fd872a7bfc8a0b0d`. This evidence is a separate
documentation checkpoint; neither stack is merged or a supported release.

## Delivered boundary

The excluded experiment stages the verified 227-file compiled engine together with pinned Node,
seven explicit native libraries and fixed owned helpers: 241 regular files in an exact manifest. The
owner supplies the expected manifest digest independently of the staged manifest. The engine
initializes only inside the separate `linux-docx-node-wasm-v1` boundary, returns closed read-only
source bindings, checks repeated manifests/session state and never emits private native handles. It
adds no application imports, upload route, database change, candidate command or save operation.

The Linux boundary combines namespace and read-only mount restrictions, a fixed x86-64 seccomp
profile, verified inherited-descriptor closure and delegated cgroup v2 limits. Each job has 1 GiB
memory, no swap, 64 tasks, one CPU quota, 15 seconds of CPU time and 20 seconds of wall time. Its
ancestor is separately bounded. The trusted supervisor drains bounded streams, kills the whole job,
waits for its child and proves no remaining processes/threads; the owner confirms the scope stopped.
No missing-prerequisite fallback weakens the profile or the existing Python parser isolation.

See [ADR 0039](decisions/0039-confined-docx-runtime-proof.md) and the
[experiment instructions](../experiments/document-engines/confined-runtime-proof/README.md) for the
exact prerequisites, trust assumptions and remaining limits. Digests establish local integrity, not
signatures or protection against the host operator. Limits are per job; worker admission and
concurrency controls remain future product work.

## Local verification

Final runs exited zero with Node 24.22.1 and pnpm 10.20.0 on Linux x86-64, Debian 13.7, kernel
`6.12.113+deb13-amd64`, bubblewrap 0.12.0 and systemd 257.13. Heavy checks ran sequentially. Only
owned synthetic DOCX files, static probes and disposable process/cgroup resources were used; no
development database, private source or provider account was involved.

| Command                                    | Result                                                                                                                                                               |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm check`                               | Formatting, lint, types, dependency boundaries, production build and 80 generated schemas; 179 server/contracts, 83 scripts, 20 web and 22 service Python tests pass |
| `pnpm document:confined-proof -- --record` | 9 policy Python and 26 Node tests pass, with no skips, retries or failures                                                                                           |

The retained
[measured result](../experiments/document-engines/confined-runtime-proof/results/confined-runtime-proof.json)
records four actual compiled-engine projections, 14 resolved bindings and one explicit header
exclusion. Twenty hostile observations cover real unmounted files and a live host listener,
inherited file/directory/pipe/socket capabilities at descriptors 31 and 511, writes, spawning the
mounted Node executable, native task exhaustion, CPU/memory exhaustion, output floods, malformed
frames, invalid UTF-8 and a valid early response followed by a hang. Every executed job records
started/empty/reaped/stopped-scope observations. Staging tamper refusals are separate controls and
are not counted as payload denial.

The refreshed CPU control measured 15,830,611 microseconds before the wrapped termination; the task
control incremented `pids.events.max`, and the touched-memory control recorded OOM kills. The
success-then-hang control timed out and was cleaned up. The initial Worker stress test had stopped
before a kernel task event, for an unestablished reason, so it was not credited. The replacement
native libuv stressor triggers the unchanged task cap. Counter parsing and bounded probe-marker
retention were corrected before the final run; OS budgets, retries and timeouts were not widened.

All forty legacy fixture hashes and four historical reports remain exact. Eight enforcement source
hashes are retained alongside aggregate
`283e0c2922bc2282928dd6234876054a7c2d17960b966aa200c77b1f8fa9bb87`; independent review confirmed the
committed source bytes match this inventory. The report does not claim arbitrary-upload safety,
document fidelity, Microsoft Word acceptance or legal quality.

No local integration/browser rerun was required by this slice: it changes no application, HTTP,
identity, authorization or persistence behavior. The regular remote workflow still runs full
Workbench and browser checks, alongside both document proof jobs.

## Review and CI

Separate agents implemented the Linux enforcement and hostile harness while the root agent owned
bundle staging, framing and the read-only worker. Independent reviews covered the actual diffs,
measurement validity, exact staged provenance, cleanup and documentation. Review caught insufficient
task/CPU measurement, strict Python JSON numeric aliases and malformed source-path handling; these
were corrected and gained controls before the final run.

PR #29's exact head above passed Workbench and Browser regressions in run 40767633719. PR #30's
checks were pending at publication of this checkpoint. Its document workflow prepares only the
disposable hosted runner's user manager and namespace prerequisite, then executes the proof after
the pinned engine build. Remote acceptance belongs to the PR's current head; the local Debian result
does not assert Ubuntu CI success or supported-installation compatibility.

The first Ubuntu document run 40781201251 subsequently failed the new proof while Workbench, browser
regressions and the structural validator passed. Actual hang/CPU control timings reached their
intended deadlines, but no execution observation was returned. Review identified an omitted optional
`cpu.stat` counter, `core_sched.force_idle_usec`, emitted by Linux with `CONFIG_SCHED_CORE`. The
follow-up recognizes only that known counter, keeps `usage_usec` required and unknown fields
refused, and adds a regression. It also records a bounded public host/counter-name inventory before
tests to confirm the actual runner's interface. No namespace, syscall, mount, resource or timeout
policy changed. A refreshed local run again passes all nine policy and 26 Node tests; the result and
measurements above belong to this follow-up. The next remote run must confirm the runner counter
inventory and complete the entire proof; the first failed run is not counted as successful
containment evidence.

## Next acceptance boundary

Prove bounded mutation/save and independent final-byte validation inside this boundary. Then wire
durable unapproved-candidate preparation with exact manifests, fenced attempts, idempotency, current
authority at execution/commit, cancellation and crash recovery, following the
[candidate plan](plans/durable-document-candidates.md). No Apply, approval, download, general editor
or engine-adoption claim follows from this read-only experiment.
