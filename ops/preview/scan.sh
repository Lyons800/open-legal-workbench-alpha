#!/bin/sh
# Scan saved images without giving a scanner the Docker socket.
set -eu
mkdir -p "$1"
scanner=aquasec/trivy@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36
for component in app db pdf-text answers; do
  docker save -o "$1/$component.tar" "workbench-$component:$2"
  docker run --rm -v "$1:/images:ro" -v workbench-trivy-cache:/root/.cache/ "$scanner" \
    image --quiet --scanners vuln --ignore-unfixed --severity HIGH,CRITICAL --exit-code 1 \
    --input "/images/$component.tar"
  docker run --rm -v "$1:/images:ro" "$scanner" image --quiet --format cyclonedx \
    --input "/images/$component.tar" > "$1/$component.cdx.json"
done
