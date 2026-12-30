#!/usr/bin/env bash
# Supplement scanner output with metadata from the actual files shipped in each image.
set -euo pipefail
out=$1
rev=$2
dest="$out/bundle/inventory"
mkdir "$dest"
for component in app answers db pdf-text; do
  image="workbench-$component:$rev"
  cp "$out/images/$component.cdx.json" "$dest/"
  docker image inspect --format '{{.Id}} {{.Os}}/{{.Architecture}}' "$image" > "$dest/$component.id"
  docker run --rm --network none --read-only --entrypoint dpkg-query "$image" \
    -W -f='${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n' \
    > "$dest/$component.packages.tsv"
  test -s "$dest/$component.packages.tsv"
done
# Check as root so traversal permissions on /etc/ssl/private cannot hide a retained key.
docker run --rm --network none --read-only --user 0 --entrypoint sh "workbench-db:$rev" \
  -ec 'test ! -e /etc/ssl/private/ssl-cert-snakeoil.key && test ! -e /etc/ssl/certs/ssl-cert-snakeoil.pem && test ! -e /usr/local/bin/gosu'
docker run --rm --network none --read-only --entrypoint sh "workbench-app:$rev" \
  -ec 'test ! -e apps/server/dist/infrastructure/identity/testing && test ! -e apps/server/dist/test-support'
read_image() {
  docker run --rm --network none --read-only --entrypoint cat "workbench-$1:$rev" "$2"
}
for component in app answers; do
  image="workbench-$component:$rev"
  docker run --rm --network none --read-only --entrypoint node "$image" \
    -p 'JSON.stringify(process.versions, null, 2)' > "$dest/$component.node.json"
  read_image "$component" /usr/local/share/doc/node/LICENSE > "$dest/$component.node.LICENSE"
done
read_image app /workbench/apps/web/dist/THIRD_PARTY_NOTICES.txt > "$dest/browser.txt"
read_image pdf-text /pdf-package/NOTICES.txt > "$dest/pypdf.txt"
grep -q '^react@' "$dest/browser.txt"
grep -q '^jszip@' "$dest/browser.txt"
test -s "$dest/pypdf.txt"
