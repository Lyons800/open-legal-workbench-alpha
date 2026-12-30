# Third-party materials in the source alpha

The [Apache 2.0 license](../LICENSE) covers original Open Legal Workbench code. Retain the
[project notice](../NOTICE) and the applicable upstream terms when copying these files.

| Material                 | Attribution and scope                                                                                                                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Container profiles       | [Moby notice](../ops/self-host/container/security/NOTICE), [Apache 2.0](../ops/self-host/container/security/LICENSE) and [changes](../ops/self-host/container/security/policy.json). These profiles belong to the separate Linux administrator package.                         |
| Popover and DropdownMenu | The adapted components identify their shadcn/ui revision. Keep the [MIT notice](../apps/web/src/ui/SHADCN-LICENSE.txt).                                                                                                                                                         |
| OpenID client            | The [type declaration patch](../patches/openid-client@6.8.8.patch) has [provenance](../scripts/licenses/openid-client-6.8.8/PROVENANCE.md) and [MIT terms](../scripts/licenses/openid-client-6.8.8/LICENSE.txt).                                                                |
| Docxodus experiment      | The [source patch](../experiments/document-engines/live-session-proof/structural-api.patch) accompanies the [MIT notice](../experiments/document-engines/licenses/docxodus-MIT.txt).                                                                                            |
| PDF test files           | See the [acceptance corpus license](../experiments/pdf-acceptance-fixtures/LICENSE), [parser notices](../services/documents/pdf/notices/) and [renderer notices](../experiments/pdf-page-renderer/fixture-notices/) for the Apache, DejaVu, Bitstream Vera and ReportLab terms. |

## Building locally

The source inventory covers locked dependencies and selected files. Building downloads other
components, including the base images. The [browser build](../scripts/web-notices.mjs) generates
`THIRD_PARTY_NOTICES.txt` from the installed components, including font licenses and the
[Source Serif attribution](../scripts/licenses/source-serif-4-5.3.1/PROVENANCE.md). The
[historical supplement](../scripts/licenses/react-remove-scroll-bar-2.3.8/PROVENANCE.md) applies
only to react-remove-scroll-bar 2.3.8.

If you distribute a build, check the exact files you ship, including operating system packages,
fonts, tools and any models you add. The source inventory does not cover those assembled images. See
[source release checks](source-release.md) for the scope of the review.
