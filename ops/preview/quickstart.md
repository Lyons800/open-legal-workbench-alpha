# Open Legal Workbench · Docker preview

Use fictional matters on one trusted machine. Each person signs in to the same firm. It does not
provide production access controls. Use Docker Desktop with Linux containers or Docker Engine 28+
with a recent Compose plugin.

From the extracted folder, verify the files with `shasum -a 256 -c SHA256SUMS` on macOS or
`sha256sum -c SHA256SUMS` on Linux. Stop if a check fails. On the matching architecture, run
`docker load -i images.tar` before starting Compose. Keep the folder name and location stable so
Compose finds the same data volume. Compose will not pull missing images. If an image is
unavailable, check the architecture and reload the verified archive.

```sh
docker compose up --wait
```

Run `docker compose run --rm setup code`. Open [localhost:4311](http://localhost:4311) and use the
code within 15 minutes to register the firm and administrator. Use **Manage team** to create
one-time invitations. Share each code privately with the intended user, who selects **Use an
invitation** on the same installation. Choose **Add sample matter**. Search for **notice**. The
agreement says 30 days and the amendment says 14. DOCX and TXT are supported. For PDF conversion
only the text copy is retained and cited. Check all excerpts against the originals.

Run `docker compose down` to stop. Do not remove the data volume. For backup, restore and upgrades,
see the included [operations guide](recovery.md).

## Optional AI

Stop the running stack before changing modes. Each file here is a **complete configuration**. Always
use the same file for `up` and `down`.

- **Local Qwen** requires Ollama on the Docker Desktop host and `ollama pull qwen2.5vl:7b`. Run
  `docker compose -f ollama.yaml up --wait`. Stop with `docker compose -f ollama.yaml down`.
- **OpenAI** requires a dedicated key in a private file outside this directory. Set
  `WORKBENCH_OPENAI_KEY_FILE` to the absolute path. Only the worker reads the key. Run
  `docker compose -f openai.yaml up --wait`. Stop with `docker compose -f openai.yaml down`. Each
  send asks for confirmation. The provider can receive file names, page references, up to 32
  excerpts, the current question and the preceding question. Anyone with workspace access can incur
  charges. Review provider retention and use only fictional content.

When enabled, open Assistant and ask “What notice period applies, and how did the amendment change
it?” Select the amendment citation to inspect the passage.
