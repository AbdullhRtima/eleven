# Tasks: <item>

<!-- Owner: CTO. Exactly one task is NEXT. Round counter guards the loop (max 10).
     Playbook feature: new behaviour a user will notice. A defect is a bugfix; an open question is a spike.
     Fit it: add a designer row before Build for any new screen, a security row before Verify for auth, payments, personal
     data, uploads or new dependencies, and one Build row per engineer role. Never drop a CEO row, Verify or Ship.
     Check: one line of `.eleven-checks` on `main`, no NAME=value; blank if none. QA runs it and records the exit code.
     Give each Build row a Check: the Test line of `.eleven-checks`. -->

Round: 0 / 10

Playbook: feature

| # | Task | Role | Done condition | Check | Status |
|---|---|---|---|---|---|
| 1 | Intake: write `brief.md` from the CEO's request: problem, acceptance criteria QA can check literally, non-goals, open questions | product | brief.md has `Status: draft` and every criterion is checkable | | NEXT |
| 2 | CEO: approve the brief and answer its open questions | CEO | the CEO's word | | todo |
| 3 | Plan: write `plan.md` and fit the rows below to the brief | CTO | plan.md under 4,000 characters; rows below match the brief | | todo |
| 4 | Explore: core difficulty, 2–3 approaches with a verdict, interfaces, pitfalls. No code | architect | an engineer could start Build from notes.md alone | | todo |
| 5 | Build on branch `NNN/t-5`, tests first | backend | new tests fail without the change; project.md's Build, Lint and Test commands exit 0, output in the report | | todo |
| 6 | Docs: README, docs and changelog match the change | writer | every doc that shows the change is updated | | todo |
| 7 | Verify every acceptance criterion in `brief.md` | qa | each criterion checked with evidence in the report; all pass | | todo |
| 8 | Push the branch, open a pull request, wait for every CI check, then show the CEO the commit review | CTO | PR open; every CI check green | | todo |
| 9 | CEO: review the commit and accept the result | CEO | the CEO's word | | todo |
| 10 | Ship: merge with `--ff-only`, release, remove the worktree | CTO | `main` has the commit; released; worktree gone | | todo |
| 11 | Retro: write `retro.md` from the ledger only (tasks.md, reports, notes.md) | CTO | retro.md has its five sections filled, at most 4,000 characters; no other file changed | | todo |
| 12 | CEO: decide the proposals in retro.md | CEO | the CEO's word on each proposal, with its date; `cancelled (no proposals)` if there are none | | todo |
