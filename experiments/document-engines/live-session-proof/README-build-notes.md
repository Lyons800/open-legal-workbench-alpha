# Experimental engine build

This is an excluded Linux x64 experiment, derived from the exact MIT Docxodus source commit in
`toolchain-lock.json`. It is not the published `docxodus@14.2.0` binary, a selected product engine
or a supported installation profile. Its upstream source package version remains `0.0.0`; do not
substitute that marker for the source commit, patch and compiled artifact identities.

The lock pins Microsoft's .NET SDK 10.0.301 archive with its official SHA-512, workload set
10.0.300, the two relevant workload manifests, the complete upstream npm lockfile hash, eight
resolved NuGet lockfiles including package content hashes, the reviewed build inputs and every
patched source file. The original source archive is independently SHA-256 bound. The controller
checks all unchanged original archive files and refuses unreviewed additional compiler/build inputs.
These are reproduction controls, not a sandbox for hostile source code.

Use Node 24 on Linux x64. The machine also needs Python 3, tar, patch, bash and the ordinary native
prerequisites of Microsoft's WASM workload. From the repository root:

```sh
# Explicit network acquisition. Existing source/toolchain directories are preserved and verified.
node experiments/document-engines/live-session-proof/build-engine.mjs --acquire

# Explicit local workload installation; package-signature verification remains enabled.
node experiments/document-engines/live-session-proof/build-engine.mjs --install-workload

# Focused native tests, then full upstream Release/profiled-AOT WASM and matching TypeScript.
node experiments/document-engines/live-session-proof/build-engine.mjs --native-tests --build

# No flags: verify existing inputs/toolchain only. No downloads or compilation.
node experiments/document-engines/live-session-proof/build-engine.mjs
```

Acquisition extracts into ignored `.artifacts/docx-engine-source` and
`.artifacts/toolchains/dotnet-10.0.301`; it does not install global tools, change the user's HOME or
use an unrelated toolchain. The controller assigns `DOTNET_CLI_HOME`, NuGet/npm caches and `TMPDIR`
inside its own ignored toolchain directory and passes a small explicit environment, excluding
credential and compiler/startup-hook variables. This also avoids the host's nearly full shared
`/tmp` filesystem. Failed partial acquisitions or workload installations require explicit inspection
and cleanup of this experiment's own directories before retry; the controller does not erase them.
Its generated NuGet configuration clears inherited feeds and selects only public NuGet; generated
empty npm user/global configuration and the explicit public registry keep user credentials out of
package acquisition. These controls do not make host compiler tools hermetic or establish identical
binary output across different machines.

The successful build writes `.artifacts/docx-live-session-proof/build-receipt.json`, binding the
source archive, patch, toolchain profile and a SHA-256 inventory of **every** regular file in the
compiled npm `dist` directory, including JavaScript, declarations, boot configuration and all WASM
runtime/assembly assets. The entry point is the rebuilt `npm/dist/core.js`. A proof must verify the
receipt and actual artifact bytes before importing that entry point. An old published runtime or a
TypeScript-only build cannot satisfy this receipt. Logs and native TRX results stay beside it; no
toolchain, third-party source, runtime binary or upstream fixture is vendored in Git.

## Reviewed execution boundary

- `scripts/build-wasm.sh` explicitly runs `dotnet publish -c Release`, stages its actual AppBundle,
  applies upstream's credentials/integrity-field compatibility patches, precompresses with Brotli
  and enforces the unchanged wire-size budget. Its profiled AOT, trimming roots, runtime environment
  policy and `AotProfile.targets` cache checks remain enabled. No interpreter-only substitute is
  silently accepted.
- The `Directory.Build.*` files, selected project files and AOT targets are hash-checked. The
  project references and fixed native-test filter were inspected before execution. The filter runs
  the new structural tests and upstream session/precondition regressions. Native tests restore
  against the retained NuGet lockfiles; the WASM restore uses locked mode.
- `npm ci --ignore-scripts --no-audit --no-fund` retains the upstream lock. Neither esbuild's
  postinstall nor the optional macOS fsevents lifecycle script is enabled. The locked Linux esbuild
  optional binary is consumed by the explicitly inspected editor bundle operation.
- The TypeScript compiler runs directly, followed only by the inspected
  `npm/scripts/bundle-editor-deps.mjs`. The top-level npm build/pretest/prepublish scripts are not
  invoked: they include unrelated demo staging and an external Doom fixture download. No browser
  suite or visual acceptance is implied by building TypeScript or passing the focused native tests.

SDK/workload/package notices, complete distribution rights, browser CSP, Word compatibility,
rendering fidelity, uploaded-file confinement and supported deployment remain separate adoption
gates. Source hashes and successful compilation do not establish safe document application.
