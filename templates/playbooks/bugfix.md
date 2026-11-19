# Tasks: <item>

<!-- Owner: CTO. Exactly one task is NEXT. Round counter guards the loop (max 10).
     Playbook bugfix: a defect someone can reproduce with a command. New behaviour is a feature; an unknown cause is a spike.
     Fit it: set the engineer role (backend, frontend, mobile or devops) to whoever owns the code. Add a security row before
     Verify if the fix touches auth, payments, personal data, uploads or dependencies. Never drop a CEO row, Verify or Ship.
     Check: one line of `.eleven-checks` on `main`, no NAME=value; blank if none. QA runs it and records the exit code.
     Give the Fix row a Check: the Test line of `.eleven-checks`. -->

Round: 0 / 10

Playbook: bugfix

| # | Task | Role | Done condition | Check | Status |
|---|---|---|---|---|---|
| 1 | Write a short `brief.md`: the bug in one line, a command that reproduces it, one acceptance criterion | CTO | brief.md has `Status: draft` and a repro command that fails today | | NEXT |
| 2 | CEO: approve the brief | CEO | the CEO's word | | todo |
| 3 | Fix on branch `NNN/t-3`: first a test that fails without the fix, then the smallest change that makes it pass | backend | the new test fails on `main` and passes on the branch; project.md's Test and Lint commands exit 0, output in the report | | todo |
| 4 | Verify: run the repro command, the acceptance criterion and project.md's Build, Lint and Test commands | qa | every command and its exit code in the report; all pass | | todo |
| 5 | Push the branch, open a pull request, wait for every CI check, then show the CEO the commit review | CTO | PR open; every CI check green | | todo |
| 6 | CEO: review the commit and accept the fix | CEO | the CEO's word | | todo |
| 7 | Ship: merge with `--ff-only`, release, write the changelog line, remove the worktree | CTO | `main` has the commit; changelog line written; worktree gone | | todo |
| 8 | Retro: write `retro.md` from the ledger only (tasks.md, reports, notes.md) | CTO | retro.md has its five sections filled, at most 4,000 characters; no other file changed | | todo |
| 9 | CEO: decide the proposals in retro.md | CEO | the CEO's word on each proposal, with its date; `cancelled (no proposals)` if there are none | | todo |
