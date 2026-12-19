#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
repo=nanipinninti/Cric360
url=https://github.com/$repo.git
branch=feature/cric-1-organization
die() { echo "$*" >&2; exit 1; }
owner=nanipinninti
[[ -z ${GH_TOKEN:-} && -z ${GITHUB_TOKEN:-} && ${GH_HOST:-github.com} == github.com ]] || die "Unset GitHub token or host overrides first"
if ! gh auth switch -h github.com -u "$owner"; then
  echo "Sign in as $owner in the browser. Decline global Git configuration prompts."
  gh auth login -h github.com --web --git-protocol https --skip-ssh-key --scopes workflow
  gh auth switch -h github.com -u "$owner"
fi
test "$(gh api user --jq .login)" = "$owner" || die "Wrong GitHub identity"
if ! status=$(gh api "repos/$repo" --include | sed -n 1p); then
  [[ "$status" == *" 404"* ]] || die "Cannot verify repository"
  gh repo create "$repo" --public --add-readme
fi
id=$(gh api user --jq .id)
test "$(gh api repos/$repo --jq '[.visibility,.default_branch,.permissions.push]|join(":")')" = public:main:true || die "Check public main and owner access"
if ! git rev-parse --git-dir >/dev/null 2>&1; then git init -b main; fi
test "$(git rev-parse --show-toplevel)" = "$PWD" || die "Unexpected repository"
if ! git remote get-url origin >/dev/null 2>&1; then git remote add origin "$url"; fi
check_remote() {
  test "$(git remote get-url --all origin)" = "$url" &&
    test "$(git remote get-url --push --all origin)" = "$url" || die "Unexpected remote"
}
check_remote
git config --local user.name "$owner"
git config --local user.email "$id+$owner@users.noreply.github.com"
git config --local --replace-all credential.https://github.com.helper ''
git config --local --add credential.https://github.com.helper '!gh auth git-credential'
git fetch origin main:refs/remotes/origin/main
check_setup_branch() {
  local remote
  remote=$(git ls-remote --heads origin "refs/heads/$branch") || die "Cannot inspect setup branch"
  if [[ -n "$remote" && "${remote%%[[:space:]]*}" != "$(git rev-parse HEAD)" ]]; then
    die "Setup branch already published. Preserve this checkout and review $branch in a fresh clone before resuming there."
  fi
}
current=$(git branch --show-current)
if [[ "$current" == main ]]; then
  if ! git rev-parse --verify HEAD >/dev/null 2>&1; then
    git switch -c main origin/main
  fi
  test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)" || die "Sync main before setup"
fi
if [[ "$current" == main ]] && ! git cat-file -e origin/main:AGENTS.md 2>/dev/null; then
  check_setup_branch
  if git show-ref --verify --quiet "refs/heads/$branch"; then
    die "Existing setup branch. Inspect it before resuming setup"
  fi
  git switch -c "$branch" origin/main --no-track
fi
current=$(git branch --show-current)
[[ "$current" == "$branch" || "$current" == main ]] || die "Unexpected branch"
git config --local core.hooksPath hooks
mkdir -p .codex/agents
for src in team/agents/*.toml; do
  dest=".codex/agents/${src##*/}"
  if test -e "$dest"; then cmp "$src" "$dest" || die "Profile conflict $dest"; else cp "$src" "$dest"; fi
done
bash scripts/test.sh
if [[ "$current" == main ]]; then echo "Already initialized"; exit 0; fi
if test "$(git rev-parse HEAD)" = "$(git rev-parse origin/main)"; then
  check_setup_branch
  git diff --cached --quiet || die "Unexpected staged changes"
  git add .gitignore AGENTS.md .github/CODEOWNERS .github/workflows/{verify,attribution}.yml docs/{COMMITS,STATUS,TASKS,DECISIONS}.md SETUP.md hooks/{commit-msg,pre-push} scripts/{setup.sh,check.py,test.sh} team/agents/*.toml
  git commit -m '[CTO-01] chore: Establish Cric360 project rules' -m 'Agent-ID: CTO-01
Agent-Role: CTO
Agent-Type: Permanent
Task-ID: CRIC-1'
fi
python3 scripts/check.py origin/main HEAD
check_remote
check_setup_branch
git push -u origin "$branch" || {
  check_setup_branch
  die "Push failed. Inspect the error before retrying setup."
}
gh pr view "$branch" -R "$repo" || gh pr create -R "$repo" --base main --head "$branch" --title 'CRIC-1 Establish Cric360 operating rules' --body 'Local hook and profile tests passed. Founder review required. Verify Actions, CODEOWNERS, branch protection and fresh session discovery before merging.'
