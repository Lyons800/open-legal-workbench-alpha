#!/usr/bin/env bash
# Archive only the exact, locally tested images. Never include the scratch directory or key.
set -euo pipefail
out=$1
rev=$2
bundle="$out/bundle"
images=()
for component in app db pdf-text answers; do
  image="workbench-$component:$rev"
  expected=$(cut -d' ' -f1 "$bundle/inventory/$component.id")
  test "$(docker image inspect --format '{{.Id}}' "$image")" = "$expected"
  images+=("$image")
done
docker save -o "$bundle/images.tar" "${images[@]}"
cd "$bundle"
shasum -a 256 LICENSE NOTICE README.md recovery.md *.yaml inventory/* images.tar > SHA256SUMS
shasum -a 256 -c SHA256SUMS
