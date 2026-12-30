# Open Legal Workbench v0.1.0-alpha.1

Try a fictional matter on one trusted computer. The source alpha includes individual accounts, DOCX
and TXT import, conversion of readable PDFs to text, search across files and optional assistant
answers with clickable citations. Docker Compose builds the images locally.

## Verify the download

Download `workbench-source.tar.gz`, `source.cdx.json` and `SHA256SUMS` from the same release. The
JSON file lists dependencies and selected source files. In the download folder, run
`shasum -a 256 -c SHA256SUMS` on macOS or `sha256sum -c SHA256SUMS` on Linux. Both files should
pass. Stop if either check fails.

Extract the archive and open its top-level folder. Use Docker Desktop with Linux containers or
Docker Engine 28+ and Compose v2.24 or newer. The first build needs internet access. This release
includes no prebuilt images, model weights or API keys.

**Upgrading an existing preview?** [Back up and test a restore](../../ops/preview/recovery.md)
before starting. The first administrator inherits the old shared account’s matters.

## Try the sample

```sh
docker compose up --build --wait
```

Open [localhost:4311](http://localhost:4311). If the firm is already set up, sign in with your
account.

**First administrator only** — run this command in the same directory and keep the code private.

```sh
docker compose run --rm setup code
```

Enter the code in the browser within 15 minutes to register your firm and create its administrator
account.

1. With an empty matter list, choose **Add sample matter**. In **Files**, search for `notice` and
   compare the original 30 days with the 14 days in the amendment.
2. Optionally,
   [enable a local model or use your own OpenAI key](../../ops/preview/README.md#enable-an-assistant).
   Ask how the amendment changed the notice period and select a citation to inspect the clause.

Stop the default setup with `docker compose down`. Keep the same folder and volume when restarting.

## Limits

- Keep the app on loopback and use fictional documents only. Each installation has one firm.
  [Invited members](../../ops/preview/README.md#invite-a-member) have separate matter lists and
  share the configured assistant. The preview has no account suspension or matter sharing controls.
- PDF import retains and cites a text copy. Keep the original and check the reading order. Scans
  require separate OCR.
- A citation can miss an exception or later amendment. Review the full documents. This alpha
  provides no assurance of legal accuracy or production readiness.
- Cloud requests require confirmation and can incur charges. Live OpenAI usage and billing remain
  unverified.

[Source checks](../source-release.md) · [Third-party materials](../third-party.md) ·
[Contributing](../../CONTRIBUTING.md) · [Security policy](../../SECURITY.md)
