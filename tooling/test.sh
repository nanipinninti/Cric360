#!/usr/bin/env bash
set -euo pipefail
source tooling/db.sh test
trap 'psql_in -c "DROP DATABASE $db" >/dev/null' EXIT
psql_in -d "$db" < packages/db/test.sql
psql_in -d "$db" < packages/db/down.sql
migrate
export NODE_ENV=test CRIC_DEMO=1
unset GOOGLE_CLIENT_ID CRIC_ADMIN_SUB CRIC_S3_BUCKET REDIS_URL
pnpm exec vitest run tests/integration "$@"
