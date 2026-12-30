# Reviewing a source-only developer preview

The proposed release contains source, pinned dependency metadata and fictional fixtures. Keep the
review working directory, its Git history, local databases, model files, builds and private
acceptance material separate. This checklist describes validation. It does not publish anything.

## Scope of this alpha

The [release notes](releases/alpha-1.md) describe the source distribution. Build images locally. The
source inventory describes the locked JavaScript dependencies and selected files. It does not cover
the installed operating system or confer any redistribution rights for an image.

- See the [policy notices](../ops/self-host/container/security/NOTICE) for the Moby profiles. The
  upstream files are `seccomp/default.json` and `apparmor/template.go` at the recorded revision.
- The [synthetic PDF inventory](../experiments/pdf-parser-adoption/fixtures/inventory.json) records
  the historical generator digest. The generator matched that digest during private review. This
  checkout includes the fixture archive, without that historical generator.
- The [Docxodus experiment](../experiments/document-engines/live-session-proof/README.md) includes a
  source patch and upstream attribution. It ships no compiled engine.

## Before selecting the tree

1. Confirm ownership and contributor permissions for the revision, brand, code, documentation and
   fixture generators. Identify any material that requires separate permission. Keep the root
   LICENSE and NOTICE, adaptations, patches, vendored policy terms and fixture notices.
2. Review the exact tracked list, ignored files and pending changes. Scan both the history you
   intend to expose and an extracted copy of the exact source archive. Inspect compressed and
   document members, author metadata, home paths, internal endpoints, keys and screenshots. Review
   possible matches privately. If a real secret was exposed, rotate it and assess historical copies.
   A later deletion cannot retract a published value.
3. Review any existing repository's branches, tags, issues, pull requests, comments, CI logs,
   artifacts, releases, integrations and security settings before a visibility change. If only a
   source snapshot has been approved, use a fresh destination with that tree. Keep prior review
   history private. Preserve upstream attribution.
4. Distinguish current claims in the README from dated experiments. Older reports and issue
   references describe their original environments. Record which historical artifacts are
   unavailable. In particular, the historical DOCX comparison workflow needs an earlier Git object.
   A fresh source snapshot alone cannot reproduce that workflow. Supply a separately reviewed,
   verified baseline before enabling that job or claiming historical equivalence.
5. Check every source of dependencies, including npm, optional parser wheels, PDF.js assets, fonts,
   native builds, containers and externally acquired tools. Use the
   [rights decision](decisions/0006-license-and-dependencies.md) for scope. Keep reviewed provenance
   and an inventory for the exact artifact. An npm lockfile excludes separately installed runtimes.

## Rehearsal

Use a fresh non-root Linux environment with [documented prerequisites](development.md). Never point
the rehearsal at a firm database. Provide no model credentials. Use only the owned synthetic
controls. Keep the test logs private.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm audit
pnpm audit --prod
pnpm check:source
pnpm test:integration:source
pnpm exec playwright install --only-shell chromium
pnpm test:browser
```

The explicit `:source` commands omit one unit file (`historical-recovery-fixture`) and four
integration files (`mixed-document-read`, `pdf-intake-profile`, `pdf-page-evidence`,
`release-recovery`) which load historical Git objects. They cannot establish upgrade or recovery
compatibility. In a full-history checkout also run **pnpm check** and **pnpm test:integration** with
the historical dependency store available offline. The original CI requires this history. Before
enabling workflows in a new repository, configure separate source checks and provide reviewed
immutable historical inputs for the full release gates. Never silently fall back to source checks
when history is missing.

The general browser controller must start without the optional PDF proof environment variables. Run
the [two dedicated mixed-file browser checks](unified-local-workspace.md#verification) separately
with the verified runtime. Check that the [original viewer](original-pdf-viewer.md) offers the exact
matching font source and notices. Inspect the built site and verify local-only binding with a
fictional matter. Check the source profile, logs and errors before any public demo.

## Fixture and dependency notes

- The v1 PDF corpus was repacked to remove host paths from Fontconfig diagnostics. Only
  `render-results.json` changed within the archive. Original PDF bytes, screenshots, generator,
  manifest and verification records retain their hashes. Check all member hashes with
  `python3 -I -B scripts/pdf-runtime-corpus.py /absolute/empty/directory`.
- LibreOffice control output replaces host-specific command paths with portable labels. Place a
  trusted `soffice` on PATH for a new run. Historical control results are observations of the stated
  version.
- Build tools use pinned versions and targeted pnpm overrides for the ESLint and TypeScript ESLint
  subtrees. Review overrides when the upstream ranges change.
  [Source Serif](../scripts/licenses/source-serif-4-5.3.1/) and
  [OpenID patch](../scripts/licenses/openid-client-6.8.8/) materials supplement existing notices.

## Destination and follow-up

Before inviting contributions, name responsible reviewers and confirm account security, protected
branches, required checks and a tested private reporting channel. Review fork permissions, automatic
workflow triggers, network use and retained artifacts. Do not trust unreviewed code with write
tokens, deployment secrets or privileged runners. See [SECURITY.md](../SECURITY.md).

Record the exact revision, archive digest, checks, known failures, disclosure owner and scope. A
public source review does not authorize distribution of hosted models, compiled browser assets,
signed installers or production use. Each distribution requires its own notices, software bill of
materials, testing, recovery and update process.
