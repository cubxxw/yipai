#!/usr/bin/env bash
# Run from a checkout with the locked dependencies installed and Gitleaks on PATH.
# Scan only the commit to be published. Do not copy local logins or test databases.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
snapshot=$(mktemp -d)
trap 'rm -rf -- "$snapshot"' EXIT
revision=$(git rev-parse HEAD)
echo "Checking $revision"
git archive "$revision" | tar -xf - -C "$snapshot"
gitleaks dir --no-banner --redact "$snapshot"
ln -s "$PWD/node_modules" "$snapshot/node_modules"
cd "$snapshot"
node --test test/security.test.mjs test/agent-play.test.mjs test/duo.test.mjs test/pa.test.mjs
