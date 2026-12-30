# Open Legal Workbench

A self-hosted workspace for reviewing legal documents. Search across a matter, compare amendments
and open a citation beside the exact words it quotes. You can work without a model or connect an
assistant when you want to ask questions.

**Source-only developer alpha.** Use fictional documents on one trusted computer. Keep the app on
localhost. This preview is unsuitable for client work or legal advice.

[Quick start](#quick-start) · [Watch the walkthrough](docs/preview/walkthrough.mp4) ·
[Release notes](docs/releases/alpha-1.md) · [Contribute](CONTRIBUTING.md)

![An answer cites both notice periods. The amendment opens alongside it with the 14-day term highlighted.](docs/preview/assistant.png)

## Quick start

Use Docker Desktop with Linux containers or Docker Engine 28+ with Compose v2.24 or newer. Choose
the native architecture for your machine. On Apple Silicon, use ARM64. The first build downloads
dependencies.

**Upgrading from shared sign-in?** [Back up first](ops/preview/recovery.md). The first administrator
inherits the previous local workspace.

Clone the repository or extract the [source release](docs/releases/alpha-1.md). Start the app from
the project root.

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

## Try a matter

1. With an empty matter list, choose **Add sample matter** to load a fictional services agreement
   and amendment.
2. Open **Files** and search for `notice`. The agreement requires 30 days. The amendment changes the
   period to 14 days from 1 June. Open each result to check the surrounding clause.
3. With an [assistant enabled](ops/preview/README.md#enable-an-assistant), ask “What notice period
   applies, and how did the amendment change it?” Select either citation to inspect the passage.
   Reload the page to reopen the saved conversation.

The screenshot also includes a fictional payment schedule converted from PDF. For your own fictional
matter, import DOCX and TXT together. For readable PDFs, the preview asks before saving and citing a
text copy. Keep the original and check the reading order. Scans, OCR and secure redaction are
outside this preview.

## Accounts and storage

One installation hosts one firm. In **Manage team**, create a one-time invitation and share the code
privately. The recipient chooses **Use an invitation** in a separate browser profile on the same
computer. Each account has its own matter list. Joining the firm does not grant access to existing
matters. [Manage invitations and recover accounts](ops/preview/README.md#invite-a-member).

Stop the default setup with `docker compose down`. Keep the same folder and named volume to preserve
your work. Avoid `down -v`, which removes the volume. See
[backup and restore](ops/preview/recovery.md).

## Choose where questions go

| Mode                                                               | What happens                                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Manual (default)                                                   | Search files and save evidence without model requests.                                     |
| [Local Qwen](ops/preview/README.md#local-ollama-on-docker-desktop) | An answer worker sends selected text to Ollama on the Docker Desktop host.                 |
| [OpenAI](ops/preview/README.md#openai-with-your-own-key)           | Mount your own key in the answer worker. Confirm each send before text leaves the machine. |

Assistant settings apply to the whole firm. Anyone with access can incur charges on the configured
key. A confirmed OpenAI request can include the question, the previous question, file labels, page
references and up to 32 passages. Provider retention rules apply. Live OpenAI usage and billing
remain unverified.

The model selects passages. The server checks access and retrieves the quoted text. A citation can
still miss an exception, a later amendment or a contrary source. Check the original documents.

## Help improve the alpha

If an import fails or a citation opens the wrong passage, a small fictional example helps us
reproduce it. Include the steps, the expected text and what appeared. Keep private documents,
credentials and raw logs out of issues. Follow [SECURITY.md](SECURITY.md) for vulnerabilities.

- [Development setup](docs/development.md) · [Source checks](docs/source-release.md) ·
  [Architecture](docs/architecture/overview.md)
- [Project guide](docs/project-guide.md) ·
  [Separate Linux PDF workflow](docs/original-pdf-viewer.md) · [Governance](GOVERNANCE.md)
- [Apache 2.0](LICENSE) for original code · [NOTICE](NOTICE) ·
  [Third-party materials](docs/third-party.md)

This source release includes no prebuilt Docker images, model weights, API keys or case-law
database.
