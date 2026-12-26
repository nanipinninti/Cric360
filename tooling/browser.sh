#!/usr/bin/env bash
# Runs every journey file, or only the named ones: pnpm browser home rules
set -euo pipefail
if (($# == 0)); then
  for spec in tests/e2e/*.spec.ts; do set -- "$@" "$(basename "$spec" .spec.ts)"; done
fi
pnpm exec vite build --config apps/web/vite.config.ts
export NODE_ENV=test CRIC_DEMO=1
unset GOOGLE_CLIENT_ID CRIC_ADMIN_SUB CRIC_S3_BUCKET REDIS_URL

# Journeys leave tournaments, profiles and matches behind. A fresh database for
# each file keeps empty-state and first-use checks independent of file order.
run_fixture() (
  source tooling/db.sh test
  trap 'psql_in -c "DROP DATABASE $db" >/dev/null' EXIT
  pnpm exec playwright test "/$1.spec.ts" --output "test-results/$1"
)
failed=()
for name in "$@"; do
  # Testing the call directly would switch off -e inside it.
  set +e
  run_fixture "$name"
  code=$?
  set -e
  if ((code)); then failed+=("$name"); fi
done
if ((${#failed[@]})); then
  echo "Failed: ${failed[*]}" >&2
  exit 1
fi
