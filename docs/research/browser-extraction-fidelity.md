# Browser comparison of retained DOCX and extracted text

Research checked **27 October 2026**. This is a bounded read-only preview decision for human
extraction comparison. It extends [the human fidelity method](human-extraction-fidelity.md) and does
not adopt an editing engine under [ADR 0007](../decisions/0007-document-engine-adoption.md). No
client documents, external conversion service or model provider were used.

## Candidate and primary evidence

`docx-preview` **0.4.1** is an Apache-2.0 HTML rendering adapter, separately pinned from JSZip
**3.10.2**, which supplies archive reading. The npm renderer artifact was downloaded for inspection;
its SHA-512 matched the registry integrity string retained in `pnpm-lock.yaml`. Its registry
`gitHead` is `c533f383069008d4a1e05c6171ef8777fd078385`; source references below use that exact
commit rather than an unpinned default branch. The installed renderer's public declarations match
the inspected `renderAsync`, options and `h` factory API. This verifies inspected release inputs; it
is not a reproducible-build or vulnerability-free claim.

Primary sources opened or fetched on the research date:

| Source                                                                                                                                                                                                                                                                                                                                | Observation applied here                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Renderer 0.4.1 registry manifest](https://registry.npmjs.org/docx-preview/0.4.1), [source package manifest](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/package.json) and [licence](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/LICENSE) | Apache-2.0 renderer; its sole declared runtime dependency is broadly ranged JSZip. Neither direct dependency has an install lifecycle script.                                                                                                                                                                                                    |
| [Renderer API/options](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/src/docx-preview.ts)                                                                                                                                                                                                 | Embedded HTML and fonts are enabled by default. Comments and change rendering are separate options; an explicit `h` factory is available.                                                                                                                                                                                                        |
| [HTML renderer](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/src/html-renderer.ts) and [element factory](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/src/html.ts)                                                                          | External hyperlink targets, embedded-HTML `srcdoc`, document-derived CSS, asynchronous image assignments and direct VML/SVG attribute mutation require explicit containment. The default factory uses the current global document.                                                                                                               |
| [Package loader](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/src/common/open-xml-package.ts) and [XML parser](https://github.com/VolodymyrBaydalka/docxjs/blob/c533f383069008d4a1e05c6171ef8777fd078385/src/parser/xml-parser.ts)                                                       | The renderer calls ordinary JSZip loading and browser DOM parsing without application archive or XML complexity budgets.                                                                                                                                                                                                                         |
| [JSZip loading documentation](https://stuk.github.io/jszip/documentation/api_jszip/load_async.html), [stream documentation](https://stuk.github.io/jszip/documentation/api_zipobject/internal_stream.html) and [3.10.2 registry manifest](https://registry.npmjs.org/jszip/3.10.2)                                                    | ZIP names can be normalized; duplicate entries can replace each other. Full CRC checking loads all files. A documented pausable byte stream supports our separate actual-expansion admission pass. This method is absent from the package's object TypeScript declarations, so the adapter supplies a narrow structural type for the pinned API. |
| [WHATWG iframe sandbox](https://html.spec.whatwg.org/multipage/iframe-embed-object.html#attr-iframe-sandbox) and [CSP3](https://www.w3.org/TR/CSP3/)                                                                                                                                                                                  | Script execution, same-origin access and resource permissions are distinct controls. Additional policies restrict rather than relax existing policies; `srcdoc` is unsuitable for relaxing the main application's style policy.                                                                                                                  |

The prior document-engine experiment already measured a bundled LibreOffice development build as a
no-edit normalization control, with unresolved review-state and text differences. No `libreoffice`
or `soffice` executable is on this host's PATH. Making a server conversion runtime, fonts and a
second retained derivative part of this milestone would require its own operational and
interoperability evidence. The selected read-only adapter avoids a mandatory hosted conversion
service and keeps the separate editing-engine adoption gates intact.

## Containment and bounded admission

The main application retains its existing script and style policy. A dedicated same-origin
`/document-preview.html` resource is the only frame entry; it contains a literal blank document, no
document data and no script. The iframe grants `allow-same-origin` so the trusted parent can
populate it, and does **not** grant `allow-scripts`, forms, popups, downloads or top navigation. Its
separate response policy permits inline styles only inside this frame, data images only, and forbids
scripts, connections, fonts, objects, nested frames, base URLs and form actions. The Vite
development route and built server implement the same preview response policy. The main application
permits same-origin frame loading without allowing document styles into its DOM.

The parent fetches the original through the authorized document route and verifies its exact byte
length and SHA-256 before passing the bytes to the adapter. Rendered output never becomes an
original, extraction, evidence anchor or mechanical-verification receipt. The renderer is loaded
only when an original preview is requested.

Before calling the renderer, application code checks both ZIP directories, entry overlap, part
paths, duplicate case-insensitive names, methods, encryption flags, entry kinds, macro filenames,
local/central consistency and the required DOCX part names. ZIP64, Unicode path overrides and
non-ASCII part names are rejected by this bounded preview profile; rejection does not imply the
original is corrupt. The profile admits at most 8 MiB of input, 256 entries, 16 MiB of declared
expanded bytes, a 100:1 declared compression ratio and 4 MiB per XML part. The production upload
limit remains narrower where the existing application sets it.

All parts then pass a pausable decompression stream that counts actual bytes and checks CRC32
against the admitted directory. A stream crossing its admitted length or total budget is paused and
rejected. XML is decoded as strict UTF-8; DTD/entity declarations are rejected before DOM parsing.
XML traversal limits the aggregate element count to 100,000, depth to 128 and attributes per element
to 128. Legacy VML and every `pict` element, including foreign-namespace lookalikes, cause preview
rejection before renderer execution. The pinned parser dispatches `pict` by local name without
checking namespaces, and that path performs direct SVG mutations and deferred layout outside the
configurable factory. Relationship candidates mirror the pinned loader's namespace-insensitive
attribute and child-element handling. Every internal relationship requires a lowercase `.xml`
target, except the explicitly allowed binary image, font and thumbnail types. Recognized XML part
types require that suffix even with `TargetMode="External"`, since the pinned loader ignores that
flag for its XML dispatch. This conservative profile prevents an alternate main document, style or
story named `.dat` from skipping XML budgets; nonstandard part naming can require external review.
These are application admission limits, not an operating-system sandbox, memory reservation or hard
execution-time guarantee. The renderer and decompressor remain trusted dependencies executing in the
parent browser process; bounded input and inert output do not prove resistance to every
implementation defect or every browser resource-exhaustion case.

Every renderer-created node comes from an inactive document through the explicit factory. Nothing is
inserted into the application's document. Factory tag and property allowlists exclude active
elements and hyperlinks, and asynchronous image `.src` assignments are intercepted before any image
request. Only bounded embedded PNG/JPEG/GIF data with bounded declared pixel dimensions is admitted.
Embedded fonts, HTML chunks, experimental tab layout and comments are disabled; supported changes,
headers, footers, footnotes and endnotes are requested. A second pass strips event and
navigation/resource attributes and resource-bearing CSS before adopting the inert nodes into the
script-free frame. CSS backslash escapes are conservatively omitted as well, so escaped `url` or
`@import` identifiers cannot bypass the resource check; escaped font names or other harmless escaped
styling can consequently be omitted. The inactive document avoids transient document-derived
resources in the parent before that pass. Removing the view aborts admission work and clears frame
content, including Activity effect cleanup; asynchronous completions cannot repopulate a disposed
view.

## Rights and fidelity limits

The direct versions are exact and the lockfile pins the installed runtime graph. JSZip's
`(MIT OR GPL-3.0-or-later)` declaration is explicitly used under its MIT option. Pako 1.0.11
requires both its root MIT licence and its upstream Zlib notice in `lib/zlib/README`; both are
preserved. Isarray 1.0.0 includes its full MIT text in `README.md` rather than a licence-named file;
the notice generator accepts that exact inspected package/version only when the expected copyright,
grant and warranty text are present. Other missing or unknown licence material still fails the
build. The installed runtime notice graph is not a complete release SBOM or font/data rights audit.

An HTML approximation is not an independent Word reference renderer. Font substitution, pagination,
field results, numbering, drawing placement, hidden content, markup compatibility and revision
semantics can differ. Comments, embedded HTML, unsupported image formats, resource-bearing styles
and image-based numbering can be omitted; VML packages are rejected rather than partially executed.
The UI displays these limitations and preserves the exact original for separate approved-app
inspection. A successful render only enables recording that this preview was opened; it does not
mark fidelity checks, whole-source coverage or warnings as assessed. The reviewer must use
not-assessed or outside-scope labels where the available view cannot support a judgment. Rendering
or a saved self-attested record never grants model/legal acceptance or verified holdout status.

Security and disclosure tests use owned synthetic DOCX fixtures and fabricated reviewer records.
Their passing establishes the tested implementation behavior, not visual interoperability with Word,
human participation, extraction accuracy or legal correctness. Word Windows/Mac/web comparison,
broader hostile package testing, font/runtime audit and supported installation remain separate
gates.
