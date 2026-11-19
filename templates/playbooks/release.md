# Tasks: <item>

<!-- Owner: CTO. Exactly one task is NEXT. Round counter guards the loop (max 10).
     Playbook release: publish what is already merged (a version, a tag, a deploy). New code is a feature or a bugfix.
     Fit it: drop Security only if the release adds no dependency and no new code since the last security review.
     Never drop a CEO row, Verify or Ship. Never push to `main`; never merge on red CI or without the CEO's OK.
     Check: one line of `.eleven-checks` on `main`, no NAME=value; blank if none. QA runs it and records the exit code. -->

Round: 0 / 10

Playbook: release

| # | Task | Role | Done condition | Check | Status |
|---|---|---|---|---|---|
| 1 | Scope: write a short `brief.md`: the version, every change in it, how it is deployed and how to roll it back | CTO | brief.md has `Status: draft`, the change list and a rollback step | | NEXT |
| 2 | CEO: approve the release scope | CEO | the CEO's word | | todo |
| 3 | Prepare on branch `NNN/t-3`: version number, changelog and release notes | writer | the changelog lists every change in the brief and nothing else | | todo |
| 4 | Security: dependencies, secrets and open findings on the release diff | security | no open high-severity finding in the report | | todo |
| 5 | Verify on the branch: project.md's Build, Lint and Test commands and the brief's acceptance criteria | qa | every command and its exit code in the report; all pass | | todo |
| 6 | Push the branch (never `main`), open a pull request, wait for every CI check | devops | PR open; every CI check green | | todo |
| 7 | CEO: review the commit and approve the release | CEO | the CEO's word | | todo |
| 8 | Ship: merge with `--ff-only`, tag, deploy, confirm it is live; if it breaks, revert first | CTO | tag on `main`; the live check passes; worktree gone | | todo |
| 9 | Retro: write `retro.md` from the ledger only (tasks.md, reports, notes.md) | CTO | retro.md has its five sections filled, at most 4,000 characters; no other file changed | | todo |
| 10 | CEO: decide the proposals in retro.md | CEO | the CEO's word on each proposal, with its date; `cancelled (no proposals)` if there are none | | todo |
