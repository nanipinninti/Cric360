#!/usr/bin/env bash
# Capture the existing built website, without rebuilding a retained baseline.
set -euo pipefail
export CAPTURE="${1:?choose before, after or repeat}"
case "$CAPTURE" in before|after|repeat) ;; *) exit 2 ;; esac
test -f apps/web/dist/index.html
if [[ "$CAPTURE" == before && -e private/m11/before/report.json ]]; then
  echo "Baseline already exists. Preserve it before rerunning." >&2
  exit 1
fi
source tooling/db.sh test
trap 'psql_in -c "DROP DATABASE $db" >/dev/null' EXIT
export NODE_ENV=test CRIC_DEMO=1
unset GOOGLE_CLIENT_ID CRIC_ADMIN_SUB CRIC_S3_BUCKET REDIS_URL
pnpm exec playwright test --config tests/visual/config.ts
