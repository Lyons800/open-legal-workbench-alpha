#!/usr/bin/env bash
# Run in a disposable CI checkout. No provider request or real key.
set -euo pipefail
out=$1
rev=$2
mkdir -p "$out"
export COMPOSE_PROJECT_NAME="preview-${rev:0:12}"
docker compose -f compose.yaml -f compose.ollama.yaml build app db pdf-text answers
for component in app db pdf-text answers; do
  docker tag "$COMPOSE_PROJECT_NAME-$component" "workbench-$component:$rev"
done
node ops/preview/package.mjs "$out/bundle" workbench-{app,db,pdf-text,answers}:"$rev"
export COMPOSE_FILE="$out/bundle/compose.yaml"
trap 'docker compose down' EXIT
docker compose up --wait --no-build --wait-timeout 120
PREVIEW_TEST_PASSWORD=$(node -p "require('node:crypto').randomUUID()")
export PREVIEW_TEST_PASSWORD
node ops/preview/smoke.mjs create
python3 ops/preview/pdf-test.py
docker compose down

# Check that the key stays in the answers container. Do not incur an API call.
export COMPOSE_FILE="$out/bundle/openai.yaml"
export WORKBENCH_OPENAI_KEY_FILE="$out/dummy.key"
printf 'sk-%s' 'synthetic-preview-only' > "$WORKBENCH_OPENAI_KEY_FILE"
docker compose up --wait --no-build --wait-timeout 120
docker compose exec -T answers test -r /run/secrets/openai_api_key
docker compose exec -T app test ! -e /run/secrets/openai_api_key
node ops/preview/smoke.mjs reopen
docker compose down
trap - EXIT
sh ops/preview/scan.sh "$out/images" "$rev"

# Exercise the local worker without relying on a host model or sending any prompt.
export COMPOSE_FILE="$out/bundle/ollama.yaml"
trap 'docker compose down' EXIT
docker compose up --wait --no-build --wait-timeout 120
node ops/preview/smoke.mjs reopen
docker compose down
trap - EXIT
bash ops/preview/inventory.sh "$out" "$rev"
