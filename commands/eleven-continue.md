---
description: Pick up an eleven item where it stopped. The agent acts as the CTO and continues the loop.
argument-hint: [item number or folder name; empty picks the one in progress]
disable-model-invocation: true
---

Read `eleven/AGENTS.md` and act as the CTO. The `eleven/` folder is git-ignored, so open its files by exact path.

Continue item: $ARGUMENTS

- If an item is named above, find its folder in `eleven/work/` (a number like `6` or `006` matches `006-…`) and
  continue it from its NEXT task.
- If nothing is named, look at the first table in each item's `tasks.md`. If exactly one unfinished item has a NEXT
  row, continue that one and say which. Otherwise list the unfinished items with their NEXT task and ask me which one.
- Before you act, read the item's `brief.md`, `plan.md`, `notes.md` and `tasks.md`, and the newest report.
  Answers I gave while you were away are in `brief.md` under `## Open questions`.
