---
description: Show each eleven item's status, round and NEXT task. Reads the ledger, changes nothing.
allowed-tools: Read(./eleven/**)
disallowed-tools: Write, Edit, NotebookEdit, Agent
---

Report the state of this project's eleven ledger. This is read-only: do not create, edit or delete any file, do not
start work on any item, and do not delegate.

1. List the folders in `eleven/work/` with `ls eleven/work`. The `eleven/` folder is git-ignored, so search tools may
   skip it: open its files by their exact path. If `eleven/work/` doesn't exist, say that eleven isn't installed here
   and stop.
2. For each item folder, read by exact path:
   - `brief.md`: the `Status:` line, and the questions under `## Open questions` that are not struck through.
   - `tasks.md`: the `Round: n / 10` line and the **first** table only. Find the row whose Status starts with `NEXT`.
     The item is **done** when the last row of that table is done, passed, shipped, merged or cancelled.
   A missing file is not an error: show "-" for what it would have given.
3. Answer with one table, newest item first:

   | Item | Brief | Round | NEXT task (role) |
   |---|---|---|---|

   Then, under **Waiting on you**, list each item whose NEXT row's role is the CEO, the user or "you", with its open
   questions. Then any warning you saw: more than one NEXT row, no NEXT row in an unfinished item, a round past 10.

Keep it short. Quote the ledger; don't judge the work.
