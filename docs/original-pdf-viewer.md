# Self-hosted original PDF pages

When configured, mixed Search opens the original PDF on the physical page recorded in the result.
The original and the extracted page share the verified document, extraction, and page map. Switch to
**Extracted text** to inspect or select the canonical page text directly.

The app verifies the original before passing it to a separate renderer hostname. The renderer
receives no app cookie or token. It serves only the admitted static runtime files, uses the pinned
PDF.js renderer and explicit workers, and admits frames only from the configured app origin.

Visual selection is available when standard-font glyphs align with the canonical page and the viewer
can verify their paint and geometry. Embedded or remapped fonts, uncertain text order, and unusual
paint use the extracted-text selection path. Use **Use selected text** inside the original page,
then review the exact quotation and click **Save evidence** in the app. Pages with uncertain text
order or paint still display their original page when the renderer supports it. Use **Extracted
text** to select evidence on those pages.

## Run the renderer

Prepare the pinned renderer assets from the same checkout as the application. The prepare step
verifies the PDF.js archive, the matching Liberation source, and their notices. Keep the prepared
inventory and matching source with any redistributed runtime.

```sh
python3 -I -B experiments/pdf-page-renderer/prepare.py \
  --pdfjs-audit /absolute/path/to/pdfjs-audit \
  --font-source /absolute/path/to/font-source-audit
node experiments/pdf-page-renderer/serve-original.mjs \
  --stage "$PWD/.artifacts/pdf-renderer-proof/public" \
  --origin https://pdf-reader.example.net \
  --app-origin https://workbench.example.org \
  --port 4581
```

The renderer listens on loopback. Route the renderer hostname to that port through the operator’s
TLS proxy, preserving the configured Host header. The app and renderer must have different
hostnames. Set `LEGAL_PDF_RENDERER_ORIGIN=https://pdf-reader.example.net` in the application process
environment and restart it. The application’s public origin must match `--app-origin`.

This setup runs the renderer separately from the managed Compose application package. Provision its
hostname and service separately.

## Deliver the font notices and source

The renderer serves `/THIRD_PARTY_NOTICES.txt` on its own origin. Its Liberation TTF responses link
to that file using the HTTP `Link` header. The served text retains the verified stage notice and
adds absolute download URLs using the configured renderer origin. Serving these URLs leaves the
prepared stage unchanged. If you prepared a stage before the v1 fixture archive was scrubbed of host
paths, run the preparation step again in a fresh directory. The fixture index and stage manifest
changed.

Keep these exact public GET paths reachable on that hostname alongside the font files.

- `/sources/liberation/fonts-liberation_1.07.4-11.dsc`
- `/sources/liberation/fonts-liberation_1.07.4.orig.tar.gz`
- `/sources/liberation/fonts-liberation_1.07.4-11.debian.tar.xz`

The renderer streams the three verified files as attachments. Forward these requests without cookies
or authorization headers. Do not mount the staging directory as a static site. The fixture tree and
stage manifest remain private. For an offline distribution include the same source files and notices
with the runtime. Compare downloads against
[the font source lock](../experiments/pdf-page-renderer/font-source-lock.json) after configuring the
proxy. These delivery checks leave license review and upstream signature verification to the release
owner.

## Run the owned browser proof

Build the application, prepare the verified stage above, and configure the verified local PDF parser
with the existing `LEGAL_PDF_RUNTIME_*` settings. The test starts a renderer on a different loopback
hostname and runs the actual app API, worker, and PostgreSQL in isolation.

```sh
LEGAL_BROWSER_PDF_PROOF=1 LEGAL_BROWSER_ORIGINAL_PDF_PROOF=1 \
  node scripts/isolated-postgres.mjs -- node scripts/browser-tests.mjs \
  pdf-original-viewer.spec.ts --project=built-chromium
```
