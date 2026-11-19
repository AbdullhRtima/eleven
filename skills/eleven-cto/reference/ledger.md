# The ledger is the CEO's screen

The live view (`eleven/ui/index.html`) and the phone build their picture of each item from two files: `brief.md` and
`tasks.md`. If those are stale or written in words the view doesn't read, the CEO sees the wrong state. That's worse
than seeing nothing.

## Status words
- The view sorts each row by the start of its Status cell. Read `statusKind()` in your copy of `ui/index.html` for the
  exact list your version understands. A typical set is:
  - `NEXT` → working (or waiting, when the row's role is the CEO);
  - `done`, `passed`, `shipped`, `merged` → done;
  - `blocked`, `failed`, `cancelled`;
  - anything else → to do.
- Words like "running", "on hold" or "in progress" may read as **to do**. Put the active task's status as
  `NEXT: in progress (…)`, so the detail in brackets doesn't hide the state.
- **Exactly one NEXT.** Two NEXT rows give the view a warning, and the second is ignored.
- Put the detail after the status word: `done (merged as #70, dev 76caaec; worktree removed)`. The phone shows that
  text, so make it the facts the CEO needs.

## Only the first table counts
The view parses only the **first** table in `tasks.md`. A second table, such as a follow-up round written lower down,
is invisible. Add follow-up work as new rows in the first table (`9a`, `10`, `11`) and keep the prose sections below
it.

## Sending back
"Send back to task N" (AGENTS.md, Guards) redoes task N and everything after it. Write it in place, in the first
table:

```
| 1 | Explore | architect | notes.md has a recommendation | done (reports/01-architect.md) |
| 2 | Build the parser | backend | tests pass | NEXT (sent back from task 3: empty input crashes, round 5; first try reports/02-backend.md) |
| 3 | Verify | qa | every criterion passes | todo (sent back from task 3; first run reports/03-qa.md) |
```

- Start the status with `NEXT` or `todo` and put the reason in brackets. `sent back, NEXT` reads as to do, and the
  item shows idle.
- Write the reason as `sent back from task M: <reason>`, with the colon right after M, on row N only.
- Never delete that phrase. Keep it when the row is done again (`done (sent back from task 3: empty input crashes;
  reports/02-backend-2.md)`), when a later send-back resets the row, or when the row is sent back again (add the new
  phrase beside the old). The retro counts one send-back per phrase.
- Remove the old NEXT, so there is still exactly one.
- Leave the rows before N and every report as they are. The redone task writes a new report,
  `reports/NN-<role>-2.md`, with the heading `# Report: task N, <role>`.
- Don't add copies (`2b`, `3b`) and don't mark the redone rows `failed` or `cancelled`. A copy makes the table grow, a
  `failed` row shows red while it's being redone, and a `cancelled` last row makes the item read as done.
- A row the CEO approved or accepted goes back to `todo` too, so ask the CEO before you send back past it, or before
  you reopen the brief.
- Sending back to the same task twice for the same failure is no progress: stop and ask the CEO.
- The send-back adds no round; each redone task costs one, and the counter never goes back. The redo starts on a
  fresh branch (`<NNN>/t-<n>-2`) from `main`.

## The Check column
- The view finds columns by their header name, so an old table without `Check` still parses.
- A row's `Check` holds one line of `.eleven-checks` on `main`, with no `NAME=value` and no shell operators.
  Leave it blank (or `none`) when the task has no check.
- QA writes the result under `## Check` in its report: ``Task 5: `node ui/test/run.mjs` exited 0``. The view shows
  that line as the row's dot: green for 0, red for any other code, grey until QA has run it. A row marked done with a
  red result gets a warning.
- The dot shows what QA wrote, not proof. Re-run the Check yourself before you merge.

## When an item is "waiting" and "done"
- **Waiting:** a NEXT row whose role is the CEO, the user or "you". Only then does the view show the brief's
  `## Open questions` on the item.
- **Done:** the **last** row of the first table is done or cancelled. A superseded row left as "to do" keeps the item
  open forever, so mark it `cancelled (superseded: …)`.
- `brief.md`'s `Status:` line matters only while `tasks.md` has no rows. Before then, "approved…" reads as working and
  anything else as "read the brief and approve it".
- **Retro:** every item ends with `Retro: write retro.md` (CTO) and `CEO: decide the proposals in retro.md`. The CEO row
  keeps the item waiting until the CEO decides; with no proposals, mark it `cancelled (no proposals)` and the item
  reads as done.

## Update as you go
- Edit the row the moment a task starts, finishes or changes owner. The CEO checks from a phone between meetings.
- When a subagent hands back, record its result in the row (key numbers, commit, verdict) before you reply.
- Keep `notes.md` short. The ledger is for state; reports are for evidence.
