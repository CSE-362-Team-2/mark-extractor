#!/usr/bin/env bash
set -euo pipefail

URL="http://localhost:5000/api/health"
echo "Waiting for server on ${URL}..."

for _ in $(seq 1 30); do
  if curl -fs "$URL" > /dev/null; then
    echo "Server is ready"
    exit 0
  fi
  sleep 1
done

echo "Error: Timed out waiting for the server."
exit 1
