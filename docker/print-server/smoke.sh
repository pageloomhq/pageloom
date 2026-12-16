#!/usr/bin/env bash
# Builds the print server image and checks that it prints (CI job `print-server`).
set -euo pipefail
bun run scripts/build-print.ts
docker build -q -f docker/print-server/Dockerfile -t pageloom/print-server:ci dist/print
docker run -d --rm --name print-server -p 3000:3000 -e PAGELOOM_PRINT_TOKEN=ci-token pageloom/print-server:ci
trap 'docker stop print-server >/dev/null' EXIT
for _ in $(seq 1 30); do curl -sf http://127.0.0.1:3000/health >/dev/null && break; sleep 1; done
code=$(curl -s -o /tmp/print.pdf -w '%{http_code}' -H 'authorization: Bearer ci-token' \
  -H 'content-type: text/html' --data '<h1>Print server</h1><p>Latin, ไทย, العربية</p>' \
  http://127.0.0.1:3000/v1/print)
[ "$code" = 200 ] || { echo "print returned $code"; exit 1; }
head -c 5 /tmp/print.pdf | grep -q '%PDF-' || { echo 'not a PDF'; exit 1; }
denied=$(curl -s -o /dev/null -w '%{http_code}' -X POST http://127.0.0.1:3000/v1/print)
[ "$denied" = 401 ] || { echo "no token gave $denied"; exit 1; }
echo "print server image OK ($(wc -c </tmp/print.pdf) bytes)"
