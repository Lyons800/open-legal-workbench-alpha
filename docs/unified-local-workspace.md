# Mixed files and local questions

The shared Files view uses the existing versioned document list, upload receipts, search and
evidence readers. When the API advertises a mixed reader, the overview and Files list include
authorized PDF, DOCX and TXT sources and the creator's retained jobs. Selecting a file opens its
reader. Selecting a result uses its immutable passage coordinates. The original viewer remains
optional.

## Synthetic preview

Use only fictional files and questions. Without an answer socket the mixed-file assistant is off.
Reading, search and evidence capture still work. These development workers are unavailable with OIDC
or secure deployment cookies. The separate assessment and conversation workers are unchanged.

### Local Ollama

1. On the machine running Ollama, have the local model `qwen2.5vl:7b` available. Give the worker a
   new absolute socket path inside a private directory and run
   `node scripts/local-answer-worker.mjs /absolute/private/path/answer.sock`.
2. On the development host set `LEGAL_SYNTHETIC_ANSWER_SOCKET` to that socket or a private SSH
   reverse forward to it. Forward only the answer socket. Keep Ollama private.
3. Build and start the usual local development profile with the verified PDF parser. The
   [original viewer instructions](original-pdf-viewer.md) cover the separate renderer origin. For a
   built preview use `node scripts/development.mjs --api-only` after building, then visit the
   loopback API on port 4310.
4. Restart the worker and development launcher together on upgrade. The launcher prepares the local
   journal using the development database owner. The application role can only read and append. Keep
   the existing development data directory to retain earlier files.
5. In Assistant ask a question, then select a file beside an excerpt. Check the highlighted text or
   mapped PDF page. Open the coverage details to see which sources contributed passages, had no
   matching text or fell outside the limits. The sample link opens one supplied passage from that
   file. Check other matches for contrary terms.
6. Continue in the same conversation or choose **New chat**. Use **Conversation history** to switch
   between the last 100 accessible conversations. Refresh reopens the selected conversation or the
   latest visible one. A new file can participate in the next question. Earlier answers keep their
   original coverage.

Ollama listens on port 11434. The worker uses loopback unless its operator sets `LEGAL_OLLAMA_HOST`
to `host.docker.internal` or the Compose service `ollama`. Keep that connection private. Only use a
trusted installation with a local copy of the model.

### OpenAI with your own key

To enable the cloud option, set `LEGAL_PREVIEW_PROVIDER=openai` on both the app and answer worker.
Mount the key as a read-only file at `/run/secrets/openai_api_key` in the worker alone. Leave
`LEGAL_OLLAMA_HOST` unset. Keep the host file outside the repository. Restart the worker after
rotating the key. Neither the browser nor the application server needs the key.

**Send to OpenAI** confirms a single request. When retrieval finds evidence, the worker sends the
question, previous question if any, up to 32 excerpts, file labels and page numbers to
[GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) at
`api.openai.com/v1/responses`. The worker pins `gpt-5.4-mini-2026-03-17`, requests
[structured passage IDs](https://developers.openai.com/api/docs/guides/structured-outputs) and sets
`store: false`. [Provider retention rules](https://developers.openai.com/api/docs/guides/your-data)
still apply. Every person with access to the shared developer identity can spend against this key.
Use a dedicated project and monitor usage. Cancellation or an error can follow a billable request.
Check usage before sending again. The worker does not retry, follow redirects or switch providers.

## Storage, disclosure and compatibility

The development contracts are `local-turn-input-v2` and `local-history-v2`. GET on
`/api/matters/:matterId/local-history-v2` returns the authorized index and latest thread. Append the
thread UUID to load a specific one. POST to the collection appends a completed turn using the exact
prior turn ID. The original `local-question-input-v2` and `local-answer-v2` single-question endpoint
remains stateless and accepts only Qwen. The new cloud branch of `local-turn-input-v2` requires both
the configured processor ID and `sendToOpenAI: true`. The OpenAI worker refuses the old socket
route. New saved turns record the processor. A missing processor on an older turn means local Qwen.
Changing providers requires a new chat, so an earlier local question cannot become cloud context.
Upgrade the UI, API and worker together. Older clients reject the extra history field.

Only explicit development setup with the socket enabled creates `legal_preview.mixed_turns_v1`. The
preview journal leaves production migrations and older conversation routes unchanged. This journal
is outside the supported release backup workflow. It persists questions, timestamps, coverage,
selected exact excerpts, one sample per supplied source and hashes covering every readable source,
including uncited versions. It does not retain the raw model output. There is no expiry or in-app
purge. Signing out, closing a tab and revoking a grant do not delete stored material. The workspace
uses a shared fixed developer identity. Anyone who can sign in as that identity can see its
authorized conversations. Use fictional files and questions only.

Reads filter by creator and matter. The current authorized inventory must include each contributing
source binding on every turn before even the title is visible. The server rechecks the session and
source set before inference and after it, checks the previous turn before sending its question, and
compares sources and head again under database locks at append. A lost acknowledgement can be
replayed with the same turn ID. Concurrent submissions can perform inference twice, but a unique
position prevents conflicting writes. A stopped request can have completed before cancellation.
Refresh before resubmitting if uncertain.

Each chat allows eight turns. For a follow-up the worker receives the current and immediately
preceding questions. Earlier model output never becomes source evidence. Retrieval uses words from
the current question, limited topic expansions and the previous question for referential follow-ups.
For local Qwen, a matching `Subject:` line can include the next complete line on the same page,
skipping one blank line. This may be another header in a raw email. The extra line is not added for
OpenAI. The service scores complete sentence or line excerpts within physical pages, deduplicates
repeats per source and gives each matching file one opportunity before adding second hits. At most
32 passages and 12,000 bytes of quoted text plus file labels and page numbers are supplied. Very
long sentences (over 600 UTF-16 code units), low-scoring passages or excess sources can be omitted.
Without eligible matches, the service returns no answer without contacting the model.

The model selects up to six passage IDs or abstains. The server supplies the displayed wording and
the exact immutable original, extraction, UTF-8 byte range and optional PDF page-map binding.
Invented references and altered statements fail closed. Retrieval can miss synonyms, adjoining
exceptions and superseding documents. A selected passage can be irrelevant. Look at the surrounding
text and applicable versions before relying on an excerpt. There is no automatic conflict
resolution, legal advice, OCR or external research.

The locked question inventory covers up to 64 rows, including incomplete jobs. Beyond this limit,
history and inference are unavailable. Missing text and unready files are excluded. Mixed Search has
separate limits of 64 committed files, 16 MiB of PDF originals, 8 MiB of extracted text and 16 MiB
of serialized passage rows. The worker accepts one request at a time.

## Verification

Run the mixed-document database integration suite through the isolated PostgreSQL controller. With
the verified parser, run the browser controller for `pdf-flow-product.spec.ts` with
`LEGAL_BROWSER_PDF_PROOF=1`. Run `pdf-original-viewer.spec.ts` separately with the additional flag
`LEGAL_BROWSER_ORIGINAL_PDF_PROOF=1` and the prepared renderer assets. Use synthetic data for a
separate real-model check covering a multi-file question and a question with no answer.
