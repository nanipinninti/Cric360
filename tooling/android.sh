#!/usr/bin/env bash
# Checks the Android app: types, its Android bundle, and every screen in a
# phone-sized browser against a fresh test database. Not a test on a phone.
set -euo pipefail
cd apps/android
export EXPO_NO_TELEMETRY=1
[[ -d node_modules ]] || pnpm install --frozen-lockfile
npx tsc --noEmit
# Uses this test's own server instead of the live site.
EXPO_PUBLIC_API_URL="" npx expo export -p web --output-dir dist/web
npx expo export -p android --output-dir dist/android
cd ../..
export NODE_ENV=test CRIC_DEMO=1
unset GOOGLE_CLIENT_ID CRIC_ADMIN_SUB CRIC_S3_BUCKET REDIS_URL
source tooling/db.sh test
trap 'psql_in -c "DROP DATABASE $db" >/dev/null' EXIT
pnpm exec playwright test -c tests/android/playwright.config.ts "$@"
