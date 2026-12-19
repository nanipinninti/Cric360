#!/bin/bash
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -r hooks scripts team "$tmp/"
cd "$tmp"
python3 - <<'PY'
from pathlib import Path
import tomllib
profiles=[tomllib.loads(p.read_text()) for p in Path('team/agents').glob('*.toml')]
assert len({p['name'] for p in profiles if p['description'] and p['developer_instructions']})==9
PY
git init -qb main
git config user.name Tester
git config user.email test@example.invalid
git commit -qm seed --allow-empty
git switch -qc feature/cric-1-test
git config core.hooksPath hooks
git add hooks scripts team
stamp='[QA-01] test: Verify controls

Agent-ID: QA-01
Agent-Role: QA
Agent-Type: Permanent
Task-ID: CRIC-1'
reject() { if "$@" >/dev/null 2>&1; then echo "Unexpected success: $1"; exit 1; fi; }
reject git commit -m unstamped
reject git commit -m "${stamp/QA-01/CTO-01}"
mkdir -p config/nested
echo test > config/nested/.env
git add -f config/nested/.env
reject git commit -m "$stamp"
git reset -q -- config/nested/.env
token=$(printf 'ghp_%035d' 2)
reject git commit -m "${stamp/controls/$token}"
reject git commit -m "$stamp" -m "$token"
echo test > .env
git add .env
reject git commit -m "$stamp"
git reset -q -- .env
printf 'ghp_%035d' 1 > sample
git add sample
reject git commit -m "$stamp"
git reset -q -- sample
git commit -qm "$stamp"
uuid=BE-12345678-1234-4321-8123-123456789abc
echo ok > sample
git add sample
echo "$stamp" | sed "s/QA-01/$uuid/g;s/Role: QA/Role: Backend/;s/Permanent/Temporary/" | git commit -qF -
python3 scripts/check.py main HEAD
git init -q --bare remote.git
reject git push remote.git HEAD:main
git push -q remote.git HEAD
echo 'Local checks passed'
