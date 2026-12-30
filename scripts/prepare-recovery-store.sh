#!/usr/bin/env bash
# Populate only the pnpm store. Recovery must still build the genuine package offline.
set -euo pipefail
baseline=cacfaa349416149fbfc4e9763e38a2f9f868cb17
git merge-base --is-ancestor "$baseline" HEAD
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
git archive "$baseline" .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml patches \
  apps/server/package.json apps/web/package.json packages/contracts/package.json |
  tar -x -C "$scratch"
store=$(sed -n 's/^storeDir: //p' node_modules/.modules.yaml)
[[ "$store" == /* ]]
pnpm --dir "$scratch" install --frozen-lockfile --ignore-scripts --store-dir "$store"
