#!/usr/bin/env bash
set -euo pipefail
pnpm exec vite build --config apps/web/vite.config.ts
export NODE_ENV=test CRIC_DEMO=1
unset GOOGLE_CLIENT_ID CRIC_ADMIN_SUB

# Auction setup persists a tournament and changes the organizer's event list.
# Keep the seeded guest and empty-directory checks independent of file order.
run_fixture() (
  source tooling/db.sh test
  trap 'psql_in -c "DROP DATABASE $db" >/dev/null' EXIT
  pnpm exec playwright test "$@"
)
run_fixture --grep-invert 'auctions\.spec\.ts' --output test-results/core
run_fixture auctions.spec.ts --output test-results/auctions
