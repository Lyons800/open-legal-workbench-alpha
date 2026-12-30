# Open Legal Workbench

Review an agreement alongside its amendments. Search across a matter, open the exact passage behind
a citation and save evidence for review. The workspace runs on your own machine and works without an
AI account.

**Developer alpha · Use fictional data only.** One local installation hosts one firm. Each person
signs in separately. The Docker preview is for a trusted computer and stays on loopback.

![The assistant shows both notice periods. The selected amendment opens beside the answer with the 14-day term highlighted.](docs/preview/assistant.png)

[Watch both citations open](docs/preview/walkthrough.mp4) · [Installation](ops/preview/README.md) ·
[Backup and restore](ops/preview/recovery.md) · [Contributing](CONTRIBUTING.md)

## Run with Docker

Clone this repository or extract the source archive. Open a terminal in its root directory. Use
Docker Desktop with Linux containers or Docker Engine 28+ with Compose v2.24 or newer. This alpha
builds the containers locally.

```sh
docker compose up --build --wait
```

For the first sign-in, run `docker compose run --rm setup code` and open
[localhost:4311](http://localhost:4311). Enter the code within 15 minutes to create your firm and
its administrator. Existing local matters belong to this first account. On subsequent visits, sign
in with your email and password.

Use **Manage team** to [invite a member](ops/preview/README.md#invite-a-member). Members can use the
configured assistant but do not inherit other people's matters. Run `docker compose down` to stop.
PostgreSQL keeps accounts, matters and saved work in a named volume.

### Try the sample

1. Choose **Add sample matter** in an empty workspace. This creates a fictional services agreement
   and an amendment.
2. In **Files**, search for `notice`. Check the 30-day clause against the amendment that changes the
   period to 14 days from 1 June.
3. With an assistant enabled, ask “What notice period applies, and how did the amendment change it?”
   Select a citation to inspect the passage. Reload to reopen the saved conversation.

The screenshot includes an additional fictional payment schedule converted from PDF.

## Choose where questions go

| Mode                                                               | Setup                                               | What leaves the workspace                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Manual                                                             | Default                                             | No model requests. Search, inspect sources and save evidence.                                                                                                                                                                           |
| [Local Qwen](ops/preview/README.md#local-ollama-on-docker-desktop) | Ollama on the Docker Desktop host                   | The local worker passes selected text to the host model.                                                                                                                                                                                |
| [OpenAI](ops/preview/README.md#openai-with-your-own-key)           | Your own API key, mounted only in the answer worker | On each confirmed send, OpenAI can receive your question, the previous question, file labels, page references and up to 32 passages. API charges and retention rules apply. Live OpenAI requests have not been verified for this alpha. |

The model selects passages. The server retrieves the quoted text and checks access to the sources.
Retrieval can miss relevant terms or select a passage that does not answer your question. Inspect
the surrounding text before drawing a conclusion.

## Document support

The Docker preview accepts DOCX and TXT. For a readable PDF, it asks before creating a labelled text
copy in a separate container. Only that copy is saved and cited. Check layout and reading order
against the original. Scans, OCR and secure redaction are outside this preview.

The separate [native PDF workflow](docs/original-pdf-viewer.md) supports original pages on its
verified Linux configuration. See the [project guide](docs/project-guide.md) for deployment limits,
editing, document review and evaluation.

## Development

Start with the [Linux development guide](docs/development.md),
[architecture](docs/architecture/overview.md) and
[verification commands](docs/project-guide.md#development). For a source snapshot without Git
history, follow the [source-only checks](docs/source-release.md). Use the
[security policy](SECURITY.md) for private vulnerability reports.

Read the [alpha release notes](docs/releases/alpha-1.md) for scope and known limitations.

Original code is licensed under [Apache 2.0](LICENSE). See [NOTICE](NOTICE) and the component
notices for third-party terms. The package does not include model weights or a licensed case-law
database.
