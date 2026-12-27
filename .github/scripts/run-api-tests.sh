#!/usr/bin/env bash
# Runs every Postman collection and reports all failures, not just the first.
set -uo pipefail

cd "$(dirname "$0")/../../server"

failed=()
for collection in tests/postman/*.json; do
  # Upload paths in the collections are relative to the working directory.
  pnpm dlx newman@6 run "$collection" --working-dir tests/fixtures || failed+=("$collection")
done

if [ "${#failed[@]}" -gt 0 ]; then
  echo "Failed collections: ${failed[*]}"
  exit 1
fi
