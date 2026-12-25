#!/usr/bin/env bash
set -euo pipefail
pnpm exec vite build --config apps/web/vite.config.ts
source tooling/db.sh "$1"
export NODE_ENV=development CRIC_DEMO=0
if [[ "$1" = demo ]]; then
  export CRIC_DEMO=1 GOOGLE_CLIENT_ID='' CRIC_ADMIN_SUB='' CRIC_S3_BUCKET='' REDIS_URL=''
fi
exec node --env-file-if-exists=.env.local --import tsx apps/api/src/server.ts
