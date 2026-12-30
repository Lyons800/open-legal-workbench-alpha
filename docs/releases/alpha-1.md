# Open Legal Workbench v0.1.0-alpha.1

This source release is for trying a fictional matter on one trusted computer. It includes a Docker
Compose setup, a sample agreement and amendment, and a local search workflow. No prebuilt images,
model weights or API keys are included.

## Try it

From the repository root, run `docker compose up --build --wait`. The first build needs internet
access. Run `docker compose run --rm setup code`, open [the workspace](http://localhost:4311) and
create your administrator account within 15 minutes. Add the sample matter.

Search for `notice` and compare the original 30 days with the 14 days in the amendment. Stop with
`docker compose down`. Keep the same folder and volume when restarting. See
[backup and recovery](../../ops/preview/recovery.md) before upgrading.

## Evidence and assistants

You can search without a model. An optional
[local model or OpenAI key](../../ops/preview/README.md#enable-an-assistant) enables questions with
clickable sources. Local Qwen can quote an email subject and the following line together when both
fit in one passage. Ask again in a new chat to update an earlier answer.

## Limits

- Each installation has one firm with individual accounts.
  [Invite members](../../ops/preview/README.md#invite-a-member) on the same trusted computer. Keep
  the app on loopback. Never import client material.
- DOCX and TXT are supported. For readable PDFs the workspace saves and cites a text copy. Keep the
  original and check the reading order. Scanned pages require separate OCR.
- A citation can miss an exception, a later amendment or a contrary source. Review the full
  documents before drawing conclusions.
- Cloud requests require confirmation and can incur charges. Live OpenAI operation and billing
  remain unverified.
- [Source checks](../source-release.md) cover a fresh checkout. Historical upgrade fixtures are
  separate. This alpha carries no production deployment or legal accuracy assurance.

See [third-party notices](../../NOTICE), [contribution guidance](../../CONTRIBUTING.md) and
[private vulnerability reporting](../../SECURITY.md).
