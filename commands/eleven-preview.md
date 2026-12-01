---
description: Open the eleven folder in Plannotator so you can comment on its files. Your comments come back here.
allowed-tools: Bash(plannotator annotate eleven/)
disable-model-invocation: true
---

Open this project's `eleven/` folder in Plannotator, for the user to read and comment on. Run exactly this command, and
no other:

plannotator annotate eleven/

Add no flags, no other paths and no `..`. It opens a browser window and waits until the user presses Send Feedback or closes the window. Then:

- If the output says there is no feedback, say so and stop.
- Otherwise, quote each comment with its file and line, and ask the user which ones to act on. Make no change to any file
  until they answer.
- If the command stops early (a timeout or an error), say what the output shows and how to run it again. Don't guess what
  the user meant.
