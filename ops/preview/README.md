# Local Docker preview

Use Docker Engine 28+ with Compose v2.24 or newer, or Docker Desktop with Linux containers. From the
checkout run `docker compose up --build --wait`, then open [localhost:4311](http://localhost:4311).
Choose **Open local workspace**. The first build downloads dependencies. The workspace starts
without an AI account.

One shared developer identity. Anyone who can reach the app can read its matters. Use a trusted
computer and fictional files only. Keep the port bound to loopback, use a separate browser profile
if other local apps share this hostname and never put this preview behind a public proxy.

See [backup, recovery and upgrades](recovery.md) before updating.

For startup failures, check `docker compose ps -a` and `docker compose logs setup`. A successful
setup exits with code zero. Keep logs private. See the
[administrator package](../self-host/compose/README.md) for the separate Linux deployment and
recovery work.

## PDF text copies

Select a fictional, text-based PDF and choose **Convert and import**. A separate networkless
container extracts text using the pinned reader. The workspace saves a named TXT copy only.
Citations refer to that copy. Check it against the original for missing, reordered or incorrect
text. No OCR is included. The [verified PDF workflow](../../docs/original-pdf-viewer.md) has
separate Linux requirements for original files and physical pages.

## Enable an assistant

Choose one option below. Use the same pair of Compose files for every command, including `down`.
Stop the current stack before switching. Switching retains your work. A conversation started with a
different provider must be continued as a new chat. A healthy worker reports that its socket is
open. Model availability and billing are checked only when a request runs.

### Local Ollama on Docker Desktop

Install Ollama on the host. Download the model separately and review its terms. With Ollama running,
use the following commands.

```sh
ollama pull qwen2.5vl:7b
docker compose -f compose.yaml -f compose.ollama.yaml up --build --wait
```

The worker connects to `host.docker.internal:11434`. This preset is for Docker Desktop. On native
Linux use the [local socket setup](../../docs/unified-local-workspace.md) if the host listener is
unreachable. Keep Ollama private.

### OpenAI with your own key

Save a dedicated project API key in a private file outside the checkout. The file should contain
just the key. Its owner must be able to read it. On Linux the worker runs as UID 1000, so grant that
identity read access to the file if needed. Keep the parent directory private.

```sh
export WORKBENCH_OPENAI_KEY_FILE="$HOME/.config/workbench/openai.key"
docker compose -f compose.yaml -f compose.openai.yaml up --build --wait
```

On PowerShell, set `$env:WORKBENCH_OPENAI_KEY_FILE` to the absolute file path. Compose mounts the
file only in the answers container. Do not paste the key into the app, a command line or a tracked
configuration file.

**Send to OpenAI** confirms each request. Up to 32 passages, file labels, page references, the
question and any preceding question can leave your machine. Everyone with workspace access can spend
against the key. Requests can incur charges even if cancelled. Read the
[provider and retention details](../../docs/unified-local-workspace.md#openai-with-your-own-key).

To rotate the key, stop the stack with the command below, replace the file and start again. To turn
AI off, stop the stack with the same files you used to start it, then use plain
`docker compose up --wait`.

```sh
docker compose -f compose.yaml -f compose.openai.yaml down
```

## Maintainer verification

`bash ops/preview/verify.sh "$RUNNER_TEMP/preview" "$(git rev-parse HEAD)"` is a CI command. Use a
fresh runner, an empty temporary directory and a free port. It creates a synthetic workspace, checks
a restart with a dummy secret, tests PDF conversion and refusals, then scans the saved images. The
test refuses a populated workspace. The disposable CI project retains its volume until the runner is
discarded.

The [Docker preview workflow](../../.github/workflows/preview.yml) builds on native Linux amd64 and
arm64. It scans the installed image contents with Trivy, fails on fixable high or critical findings
and writes CycloneDX inventories. Base images use pinned manifests. Debian packages can change
between builds.

The workflow has read-only repository access. In a private repository, manual runs retain the tested
offline bundle for one day. The bundle includes checksums for the images, documentation and
inventories. It never pushes images or creates releases. Each runner starts the manual, dummy-key
and Ollama configurations against one disposable volume. These checks do not contact a model.

For each component, `inventory/` includes the image ID, platform, CycloneDX report and a
tab-separated list of Debian binary names, versions, source names and source versions. It also
includes Node's component versions and licence, the browser dependency notices and the converter
notices. These cover installed files. They are not a source archive for the base images or their
earlier layers. Before redistribution, review the [source checklist](../../docs/source-release.md),
retain matching sources where required and clear the terms of each component, including base layers.

Both PDF paths pin pypdf 7.4.2. The earlier native parser proof covered 6.21.4 only. Repeat both
Linux confinement checks before distributing the native parser.
