# Supplemental Source Serif 4 attribution

The installed `@fontsource/source-serif-4` 5.3.1 package begins its SIL Open Font License with
“Google Inc.” The twelve normal-weight 400 WOFF and WOFF2 assets referenced by `400.css` also
identify Adobe and the reserved font name Source in their embedded OpenType name tables.

The [reviewed inventory](provenance.json) records the exact copyright from name ID 0, the
[Adobe 4.004 release license](https://github.com/adobe-fonts/source-serif/blob/4.004R/LICENSE.md)
and digests of the installed license, CSS and twelve files. The browser build preserves the package
license and appends the embedded attribution. The font binaries are unchanged.

To update, inspect every referenced font with a font metadata reader (for example FontTools
`TTFont(path)["name"].getDebugName(0)` and name ID 5 for version), review the matching
[SIL Open Font License](https://openfontlicense.org/open-font-license-official-text/) and reserved
name terms, and update the inventory and tests together. Review new weights or styles separately.
