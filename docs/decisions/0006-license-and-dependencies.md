# 0006 Apache 2 and component rights

Status: Accepted for original code

## Decision

License original platform code under Apache 2.0. This supports firm customization, redistribution
and independent extension development with an explicit patent grant. Proprietary downstream reuse is
permitted; commercial value is expected to come from product quality, operations, support and
implementation.

The repository licence does not relicense dependencies, data, model weights or fonts. Keep
third-party notices and record terms for each distributed component. Synthetic fixtures authored
here use the repository licence unless marked otherwise.

## Alternatives and adoption gates

AGPL reciprocity is a valid alternative for a complete application distribution. Embedding
SuperDoc's AGPL edition or copying GPL application code would require an explicit distribution
decision. An optional adapter or process boundary alone is not a complete licence analysis. SuperDoc
remains outside the current dependency graph pending its technical and rights review.

Docling and Docxodus advertise MIT code; model and other component terms still need version-specific
checks. LQAI's root Apache licence does not erase its inherited frontend conditions. Do not describe
the complete product as uniformly Apache without checking the assembled release.

## Verification

Before public distribution, inventory runtime and build dependencies, models, fonts, fixture
provenance and container contents. Generate an SBOM from actual release artifacts and preserve
required notices. Contribution terms must remain consistent with the code licence; no outside
application code is copied merely because it is visible on GitHub.

Sources: [OSI](https://opensource.org/faq), [SuperDoc](https://www.superdoc.dev/about),
[Docling](https://github.com/docling-project/docling),
[LQAI frontend](https://github.com/LegalQuants/lq-ai/blob/main/web/LICENSE).

## Initial kernel dependency baseline: 26 October 2026

Read `pnpm licenses list --prod --json` against the installed workspace and its lockfile. The
initial kernel production dependency graph contained these packages:

| Package                | Installed version | Declared licence |
| ---------------------- | ----------------- | ---------------- |
| `@sinclair/typebox`    | `0.34.52`         | MIT              |
| `ajv`                  | `8.20.0`          | MIT              |
| `ajv-formats`          | `3.0.1`           | MIT              |
| `fast-deep-equal`      | `3.1.3`           | MIT              |
| `json-schema-traverse` | `1.0.0`           | MIT              |
| `require-from-string`  | `2.0.2`           | MIT              |
| `fast-uri`             | `3.1.9`           | BSD-3-Clause     |

The licence files of all seven installed production packages were inspected. Their notices remain
applicable when their code is distributed. In particular, MIT packages require their copyright and
permission notices; `fast-uri` includes the BSD source/binary redistribution conditions and
non-endorsement condition. No document editor or agent runtime is installed in this baseline.

The separate `pnpm licenses list --json` build/development inventory reports MIT, Apache-2.0,
BSD-2-Clause, BSD-3-Clause, ISC and BlueOak-1.0.0 package declarations. Notable installed build
packages include TypeScript `6.0.3` (Apache-2.0), ESLint `10.13.0` (MIT), `typescript-eslint`
`8.72.0` (MIT), dependency-cruiser `18.7.0` (MIT), Prettier `3.9.10` (MIT), and minimatch `10.2.6`
(BlueOak-1.0.0). Build dependencies are not automatically part of a future production artifact;
inspect what is actually shipped rather than relabeling the entire install as runtime.

Package declarations alone do not enumerate every embedded third-party notice. For example,
installed TypeScript has `ThirdPartyNoticeText.txt` covering material including DefinitelyTyped,
Unicode, W3C and WHATWG terms. Preserve that notice if shipping the compiler or relevant
incorporated material. The installed minimatch licence requires its licence text or the specified
licence link with distributed copies. These are inventory observations, not a full SBOM or release
compliance assessment.

Before shipping a package, bundle or image, inventory the actual contents and include the applicable
third-party copyright, licence and notice texts in that artifact or its accompanying materials. A
generic sentence in the project's `NOTICE` is not a replacement for those component notices. Recheck
this baseline when the lockfile or release packaging changes, including any runtime binaries,
models, fonts and system packages introduced later.

## First web workflow dependency update

The installed production graph now contains 26 package declarations, recorded in
[dependency-baseline.json](../research/dependency-baseline.json). New direct dependencies are `pg`
8.23.1, React/React DOM 19.3.1 (MIT), Public Sans Variable 5.3.0 and Source Serif 4 5.3.1 (OFL-1.1).
PostgreSQL-client transitive declarations add ISC alongside MIT/BSD-3-Clause. The original-code
recommendation remains Apache-2.0. No document editor or model runtime was added.

Fonts are self-hosted. The browser build must preserve their OFL texts and the applicable notices
for bundled JavaScript dependencies. Node, PostgreSQL and the Python interpreter are separately
installed prerequisites in this profile, not bundled by this source repository. Their rights and
system components must be inventoried when packaging an installation image.

Vite 8.3.5 and its React plugin 6.1.2 are build tools. This declared-package snapshot does not
enumerate embedded Rust/native notices or establish compliance for a future container or release.
Keep the actual artifact notice/SBOM gate above.

## Authentication and engine experiment update

The workspace production declaration inventory now contains 29 packages. Authentication adds
`openid-client` 6.8.8 and its `jose`/`oauth4webapi` dependencies, all MIT. The maintained protocol
library handles discovery, code/PKCE exchange and signed ID-token checks; no provider SDK enters the
domain modules. Preserve their installed licence texts in a server distribution.

A narrow checked-in pnpm patch corrects two optional properties in openid-client's declaration of
`ConfigurationProperties` for `exactOptionalPropertyTypes`. It changes no executable code. Remove it
when an upstream version passes the unchanged strict build; do not use global `skipLibCheck`.

The current SuperDoc wrapper's root licence does not describe the complete dependency graph. The
[engine comparison](../research/document-engines.md) records the current proprietary DOCX-engine
component and its restrictions. Do not adopt or benchmark that component under an assumed AGPL
permission. The isolated MIT experiment adds no editor to the platform dependency graph. Apache-2.0
remains the original-code recommendation.

## Browser regression tooling

The browser suite adds development-only `@playwright/test`, `playwright` and `playwright-core`, all
pinned to 1.66.1. The three installed manifests declare Apache-2.0, Node 20+ and no installation
lifecycle scripts. Their installed `LICENSE` and `NOTICE` files were inspected; `playwright` and
`playwright-core` also carry `ThirdPartyNotices.txt`. Preserve the actual embedded material if
distributing this tooling. The browser application bundle does not acquire a Playwright dependency.

The new headless shell is Chromium 161.0.8219.4 (revision 1260). Earlier PDF results describe the
browser recorded in that run.

The matching Chromium headless shell and FFmpeg are explicitly downloaded testing prerequisites,
with their own applicable component terms. They are not shipped as application assets. Inventory
their actual binary contents and operating-system dependencies if producing a test or installation
image; the JavaScript package declarations do not relicense those binaries. Existing `pg`, Vite,
types and shared contracts are reused at their existing exact versions by the root test harness.

Sources: the pinned upstream
[test package](https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-test/package.json),
[library](https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright/package.json),
[core](https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/package.json),
[licence](https://github.com/microsoft/playwright/blob/v1.66.1/LICENSE) and
[browser revisions](https://github.com/microsoft/playwright/blob/v1.66.1/packages/playwright-core/browsers.json).
