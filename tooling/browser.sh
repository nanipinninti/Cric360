#!/usr/bin/env bash
set -euo pipefail
pnpm exec vite build --config apps/web/vite.config.ts
source tooling/db.sh test
trap 'psql_in -c "DROP DATABASE $db" >/dev/null' EXIT
export NODE_ENV=test CRIC_DEMO=1
unset GOOGLE_CLIENT_ID CRIC_ADMIN_SUB
pnpm exec playwright test
