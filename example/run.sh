#!/usr/bin/env bash
set -euo pipefail

# Default is a release build (the SDK default). Pass "dev" explicitly for a dev
# build that does not require the white-box library.
#
#   ./example/run.sh version --server-base-url https://nas:5365 --auth-code FNK2_...
#   ./example/run.sh dev version ...
#   ./example/run.sh release arm64 version ...
MODE="release"
if [ "${1:-}" = "dev" ] || [ "${1:-}" = "release" ]; then
  MODE="$1"
  shift
fi
ARCH=""
if [ "${1:-}" = "x64" ] || [ "${1:-}" = "arm64" ]; then
  ARCH="$1"
  shift
fi

cd "$(dirname "$0")/.."

args=(--mode "$MODE")
if [ -n "$ARCH" ]; then
  args+=(--arch "$ARCH")
fi
node scripts/prepare-native.mjs "${args[@]}"
npx tsc -p tsconfig.json
node dist/example/main.js "$@"
