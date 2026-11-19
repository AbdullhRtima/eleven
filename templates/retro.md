# Retro: <item>

<!-- Owner: CTO, at Ship (step 6), for every item. Build it from the ledger only: tasks.md, reports/, notes.md.
     Not from memory. Max 4,000 characters, plain Markdown. Every section gets text: write "none", never leave one empty.
     Short form: nothing bounced, no guard fired, nothing to propose? One line per section, Proposed edits "none".
     Delete these comments when you fill it in. -->

Closed: <YYYY-MM-DD> · Outcome: shipped | cancelled

## Rounds used
<n> / 10
<!-- Copy the numbers of the Round line in tasks.md exactly. If the counter looks stale, add one line saying so;
     don't correct it. Writing this retro is not a round. -->

## Failed or bounced tasks
Send-backs: <k>. Failed checks: <j>.

- Task <n>, <role>: <one-line cause>. Source: `reports/<NN>-<role>.md`
<!-- Send-backs: count every "sent back from task M:" (a colon right after M) in tasks.md, and a row that holds two
     counts two: grep -o 'sent back from task [0-9]*:' tasks.md | wc -l
     Each send-back writes exactly one, on the row it reopens; the later rows say "sent back from task M" without a
     colon and don't count. A report named <NN>-<role>-2.md shows that task NN was redone. Failed checks: count the QA "## Check" lines that say
     "exited" with a code other than 0. Also list a task whose report's "## Result" is failed, partial or blocked,
     or whose row says failed or blocked. The cause is one line from that report; no report? Source: "no report".
     Or: none -->

## Guards fired
- <guard> at task <n>: <what happened>. Source: <row or report>
<!-- The guards in AGENTS.md: round budget, no progress, switch don't polish, out of context, open questions
     (raised by a report mid-loop, not the brief's). Send-backs are listed above; don't repeat them here.
     Rows tagged "guard: <name>" are the main source. A guard you infer from the ledger says "inferred from <file>".
     Or: none -->

## Token cost
All figures are estimates. Source: tool-reported (the agent tool showed the total for that task), agent-reported
(the worker saw its own count), or not available. How rough: close for one task's run; it leaves out the CTO's own
context unless the lead row has a figure.

| # | Role | Tokens (estimate) | Source |
|---|---|---|---|
| 1 | <role> | <whole number, e.g. 48000> | tool-reported |
| 2 | <role> | n/a | not available |
| lead | CTO | n/a | not available |

Known rows total: <sum> tokens, estimate (<k> of <m> rows not available).
<!-- One row per task (a redone task gets one row per run: "4", "4 (2nd)"). Tokens: a whole number or n/a. Never guess.
     Optional, never split into the rows: "User-reported item total: about <N> tokens, from <tool>'s usage page,
     <date>; rough: whole item." -->

## Proposed edits
<!-- At most 3. Each names one file, quotes the current text (or describes the spot), gives the new text and the
     evidence. Nothing is applied until the user decides. Where it lands:
     - a lesson about this project → eleven/project.md (it survives install --update);
     - a lesson about how a role or playbook works → eleven/agents/<role>.md or eleven/templates/playbooks/<name>.md,
       marked "upstream candidate": install --update replaces those files, so the kit itself should change.
     Then record the decision and date on the Decision line. Or: none -->

### 1. `agents/<role>.md` (upstream candidate)
- Now: "<the current sentence, quoted>" (section <name>)
- New: "<the new sentence>"
- Why: task <n>, `reports/<NN>-<role>.md`: <one line>
- Decision: pending
<!-- pending → approved <date> | rejected <date> | deferred <date>. Once applied: "approved <date>, applied <date>".
     If the "Now" text no longer matches the file, don't apply; write "deferred <date> (text changed)". -->
