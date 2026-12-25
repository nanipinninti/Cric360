#!/usr/bin/env bash
set -euo pipefail
source tooling/db.sh local
exec node --env-file-if-exists=.env.local --import tsx apps/api/src/moveImages.ts
