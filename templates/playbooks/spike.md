# Tasks: <item>

<!-- Owner: CTO. Exactly one task is NEXT. Round counter guards the loop (max 10).
     Playbook spike: a question to answer before anyone builds (which library, why is it slow, can we do X). No code is
     written or merged. Fit it: give Research to the role that knows the area best (architect, security, devops, designer).
     The answer usually becomes a new feature or bugfix item; the CEO decides.
     Check: one line of `.eleven-checks` on `main`, no NAME=value; blank if none. QA runs it and records the exit code. -->

Round: 0 / 10

Playbook: spike

| # | Task | Role | Done condition | Check | Status |
|---|---|---|---|---|---|
| 1 | Write a short `brief.md`: the question, why it matters, the round limit, what a useful answer looks like | CTO | brief.md has `Status: draft`, the question and a round limit | | NEXT |
| 2 | CEO: approve the question and the round limit | CEO | the CEO's word | | todo |
| 3 | Research: read the code, docs and sources; write the facts into notes.md. No code | architect | every finding in notes.md names its source (a file path or a link) | | todo |
| 4 | Options: 2–3 answers with cost, risk and a recommendation. No code | architect | notes.md has a verdict and what would change it | | todo |
| 5 | Report to the CEO: the answer, the evidence, the recommendation and proposed follow-up items | CTO | the report exists and lists the CEO's choices under `## Open questions for the user` | | todo |
| 6 | Retro: write `retro.md` from the ledger only (tasks.md, reports, notes.md) | CTO | retro.md has its five sections filled, at most 4,000 characters; no other file changed | | todo |
| 7 | CEO: decide the proposals in retro.md | CEO | the CEO's word on each proposal, with its date; `cancelled (no proposals)` if there are none | | todo |
