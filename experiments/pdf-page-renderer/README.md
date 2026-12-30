# Isolated PDF.js original-page adoption proof

Status: the strict candidate completed bounded local built, Vite and forwarded-origin proofs.
[OBSERVED_RESULTS.md](OBSERVED_RESULTS.md) records exact receipts, initial failed trials and open
gates. No product PDF intake, MIME/routes, migrations, dependency installation, model processing or
live preview changes. The base is page-map PR #73 at a90966d. The full ADR 0070 workflow remains
required.

## Owner and origin boundary

The parent imports no PDF.js. It synchronously snapshots original bytes, hashes that snapshot, then
transfers only those same bytes into a new cross-origin owner document. Exact configured origins,
message source and generation are checked; message envelopes contain only closed scalar results. No
engine/document/font/cache/worker reference leaves the renderer realm. Parent byte references are
released after transfer and on hide.

The realm owns all core orchestration, FontFaceSet, canvas, parse worker and canvas-render worker.
On denial, source/identity change, timeout or refusal, the parent immediately detaches the whole
realm. A laid-out pending frame is opacity-zero, inert, inaccessible and input-blocked until an
exact ready result; display:none would stop this pinned display-render scheduling. A later ready
worker fault also removes the outer owner immediately. The controller confirms the frame and all
child workers close, parent fonts stay at baseline, and late old-owner work cannot affect a new
realm. This deliberately avoids private-cache patching and waiting forever for Terminate after a
port is killed. Realm disposal is not a claim about immediate browser allocator reclamation or hard
OS memory/process limits.

A self-hosted product adoption would require a separate controlled, cookie-free renderer hostname
and its own TLS/origin configuration. No mandatory hosted service is introduced. The proof uses
different loopback hosts (127.0.0.1 and localhost), fixed listen origins and exact frame-ancestors.
Renderer hosts reject cookies and expose no API/fixture routes. Worker connect/font CSP is
restricted to that origin's /pdfjs/ asset path. Parent connections are restricted to its fixture
path. Neither Host nor forwarded headers select these policies.

## Exact assets, source and rights

The pinned pdfjs-dist 6.5.438 archive SHA256 is
7461aefcd27c4ef0dd76f9ca5760f09466eb6b3f934432670c12132e7b3d6faa. asset-lock.json selects 202
unmodified files (6,288,035 bytes), including 11 applicable full license files.
Viewer/sandbox/QuickJS, legacy builds, maps/types and optional native @napi-rs/canvas are excluded.
No package-manager installation is used.

The four LiberationSans TTFs are 1.07.4 under GPLv2 with specific exceptions. They are required by
this package's Helvetica map and are not covered by its Apache metadata. Primary Debian
fonts-liberation 1:1.07.4-11 contains byte-identical copies of all four. font-source-lock.json pins
the corresponding orig source, Debian overlay and DSC. The source includes all preferred SFD files,
Makefile, FontForge export scripts and complete COPYING/License.txt/README/AUTHORS. Staging includes
these complete unmodified source archives plus all runtime/fixture notices. Source/overlay hashes
match the DSC entries; its signature and a reproducible font build have not been verified. This
evidence does not establish blanket legal or full release compliance.

Old upstream Pagure source URLs now return 404; no 2.x substitution or unsafe system-font fallback
is made. The source is available from the primary Debian pool:
https://deb.debian.org/debian/pool/main/f/fonts-liberation/

prepare.py requires a fresh owned output and refuses reuse. verify-stage.mjs independently checks
every exact asset, fixture, source archive and reconstructed notice file before building; extra,
missing, changed or symlinked files fail. This prevents stale viewer/sandbox files surviving a
retry.

## Security and fidelity profile

This version does not implement isEvalSupported; passing that historical option is no control.
QuickJS is reached via the excluded viewer/scripting/sandbox path. Official advisories inspected 5
November 2026:
[2024 advisory](https://github.com/mozilla/pdf.js/security/advisories/GHSA-wgrm-67xf-hhpq) (affected
<=4.1.392, patched 4.2.67) and
[2026 advisory](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j) (advisory
affected range >=5.6.83, patched 6.2.108; scripting/CSP conditions). A later version is not complete
safety evidence.

Only verified data bytes and fixed same-origin assets reach the engine. Explicit parse/render worker
ports are required; source drawing on the realm main thread fails closed and actual RenderFrame
receipt is required before display. Main/FontLoader and worker warnings cause safe-code refusal. No
raw warning/source payload is forwarded. No AnnotationLayer, TextLayer, interactive fields, actions,
external links or scripting manager is mounted. Static annotation appearances use core canvas
ENABLE; DISABLE is solely an explicit omission comparison. XFA detection uses metadata IsXFAPresent,
not isPureXfa while XFA is disabled. Initial AcroForm/script/encrypted states refuse.

The candidate bounds are 5 MiB input, 128 pages, one displayed page, 4096 max edge, 4M output/image
pixels, 16 MiB canvas-resizer threshold, 5 s load/10 s render deadlines. maxImageSize with
stopAtErrors rejects oversized declared images. canvasMaxAreaInBytes is not a universal decoder
allocation cap. Streams/fonts/operator lists/caches can use more memory. Hostile decoding and hard
total browser memory remain unproved. Static redaction appearance never establishes removal of
underlying text.

## Owned controls and execution gates

The original 15 research PDFs are unchanged, with their Apache/DejaVu/ReportLab notices retained.
The shared experiments/pdf-acceptance-fixtures capsule adds 13 exact root-verified originals plus
generator/verification/Poppler observation provenance. No fixture is regenerated or edited here. The
generator-defect Unicode control is labelled; source text order is not inferred from pixels.

The isolated controller prepares built-CSP, Vite and forwarded parent paths, each with a disposable
renderer host. It enforces known refusals and useful positive controls, static Square annotation
pixels, explicit strict Redact refusal, exact input/page boundaries, blank physical pages, caller
mutation during a held digest, late-source and real worker/font failures, realm teardown and
restrictive WASM/API-CSP controls. Compiler-only WASM controls are not decoder execution proof.
Stress 2 MiB originals are resource observations, not visual-fidelity positives. A sandboxed fresh
browser is required; no silent unsandboxed fallback exists.

After independent actual-diff review and root first-execution approval, explicit staging consumes
the already audited archive and font-source audit directory. Both original fixture capsules are
repository-owned, hash-closed transports; no ignored VPS research directory is required. A safe
exploratory --mode built run revealed and corrected explicit worker boot ordering, hidden-frame
scheduling and the pinned canvas-only worker-render call. The current result is bounded local
evidence; final independent visual review, unsupported Redact appearance support, hostile corpus,
product authorization/installation and complete release rights/source acceptance remain separate.

From the repository root, with the exact archives downloaded to task-owned ignored directories and a
fresh public staging target:

```sh
python3 -I -B experiments/pdf-page-renderer/prepare.py --pdfjs-audit .artifacts/pdfjs-adoption --font-source .artifacts/pdf-font-source
node experiments/pdf-page-renderer/run.mjs --mode built
node experiments/pdf-page-renderer/run.mjs
```

The existing pinned repository Node/Vite/Playwright dependencies and sandbox-capable Chromium are
required. The proof does not install PDF.js or its optional native canvas package.

## Clean committed-head CI

The narrow PDF renderer workflow checks out the exact PR head and consumes the two committed fixture
capsules, the direct hash/SRI-locked PDF.js tar and the three locked complete font-source files. It
uses the existing pinned Node, package manager, Vite, Playwright and Chromium revision. It starts no
product backend, database or model service. Current CI success requires an actual clean-head
receipt; the earlier local observations above do not stand in for that receipt.

The disposable Ubuntu runner retains restricted unprivileged user namespaces. An exact root-owned
copy of the installed headless-shell executable receives a path-specific AppArmor userns permission
shim, following the
[Chromium documentation](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md).
Its named unconfined mode adds permission; it does not add AppArmor confinement. No global sysctl
value is changed. Runner preparation is rejected outside the hosted Linux job, and the exact
root-owned browser closure/profile is rechecked before execution. These are CI toolchain operations,
not a self-host product installation instruction.

The controller keeps chromiumSandbox:true, rejects observed sandbox-disabling launch flags and
records available owned renderer Seccomp/NoNewPrivs/AppArmor process metadata. Point-in-time
metadata remains narrower than complete OS/process confinement proof. Root browser assets, runtime
files, public/dist trees and arbitrary workspaces are excluded from artifact upload.

A process-local subreaper tracks the private detached proof invocation and its descendants,
including Chromium's separate sessions. Stable pidfds receive bounded TERM/KILL cleanup on timeout,
exception and ordinary leader exit; unrelated processes/groups are never signal targets. This is
controller ownership cleanup, not an extra browser memory/confinement guarantee.

The export directory contains only exact synthetic fixture screenshots and bounded JSON
receipts/inventories. Original bindings, image hashes, all three delivery paths and both WASM/CSP
control pairs must match before success export. The total export is capped at64 files/16MiB,
individual PNGs at1MiB and reports at2MiB. Run-stage failures retain only available bounded proof
metadata; setup failures can precede export.
