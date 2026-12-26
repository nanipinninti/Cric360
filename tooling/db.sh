# Source from the project root. Use an isolated Compose project and a fresh test DB.
set -euo pipefail
umask 077
mkdir -p .local
if [[ ! -s .local/db-password ]]; then
  node -p "require('crypto').randomBytes(32).toString('hex')" > .local/db-password
fi
export CRIC_DB_PASSWORD="$(cat .local/db-password)"
docker compose up -d --wait db
psql_in() {
  docker compose exec -T db psql -X -v ON_ERROR_STOP=1 -U cric "$@"
}
case "$1" in
  test) db="cric_test_$(date +%s)_$$" ;;
  local|demo) db="cric_$1" ;;
  *) exit 2 ;;
esac
if [[ "$(psql_in -Atc "select 1 from pg_database where datname='$db'")" != 1 ]]; then
  psql_in -c "create database $db"
fi
export DATABASE_URL="postgresql://cric:${CRIC_DB_PASSWORD}@127.0.0.1:${CRIC_DB_PORT:-55436}/$db"
migrate() {
  psql_in -q -d "$db" < packages/db/up.sql
  if [[ "$db" != cric_local ]]; then
    psql_in -q -d "$db" < packages/db/seed.sql
  else
    psql_in -q -d "$db" -c "INSERT INTO events(id,name) VALUES('00000000-0000-4000-8000-000000000005','Local practice') ON CONFLICT DO NOTHING"
  fi
}
migrate
