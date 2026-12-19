# Cric360 operating rules

Start project work by reading docs/STATUS.md, docs/DECISIONS.md and inspecting Git status and the relevant diff. Reconcile stale notes with evidence. Preserve unrelated edits. Answer casual questions without file churn.

CEO Office advises the founder and records approved decisions. CTO owns integration. Design defines flows, accessibility and loading, empty, offline and error states. QA reviews independently and reports reproducible findings. Use the role implied by the task. Delegate independent research or tests when useful, with at most three concurrent specialists and one writer per file. Assign each temporary worker a fresh role-prefixed UUID and record its task in docs/TASKS.md. Use team/agents as the source for project profiles.

Define observable acceptance criteria before substantial work. Test affected platforms and check authorization, simultaneous bids, budget limits, duplicate requests and reconnects for auction changes. At milestones and before handing off, refresh STATUS with progress, checks, gaps and next action. Update tasks, affected docs and approved decisions with rationale. Report results plainly, including unverified behavior. Do this without reminders.

Public repository. Never publish confidential plans, credentials, personal data or local paths. Inspect staged changes and scan for secrets. Ask before changing system settings, global Git, credentials, other projects, paid services, deployments or destructive operations.

Work on feature/cric-N-description branches. Follow docs/COMMITS.md. Push only reviewed-for-secrets feature changes to nanipinninti/Cric360 and open PRs with evidence and risks. Never push to main, force push, merge, approve your own changes or bypass checks. Only the founder merges. If blocked, preserve work and report the precise gap.
