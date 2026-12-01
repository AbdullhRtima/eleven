# Preview eleven with Plannotator (optional)

[Plannotator](https://plannotator.ai) is a free, third-party review tool. It opens a folder of Markdown in your
browser. You select a line, add a comment, and press **Send Feedback**. The comments print in your terminal, and
your agent reads them from there. eleven works without it.

This page was tested with Plannotator **v0.29.11** on macOS on 2026-12-01. Plannotator changes often. If a step
differs for you, check [docs.plannotator.ai](https://docs.plannotator.ai).

## 1. Install it (once)

Plannotator's own installer puts one command, `plannotator`, on your computer. The `--minimal` option adds
nothing else: no hooks, skills or agent settings.

**macOS, Linux or WSL**

```bash
curl -fsSL https://plannotator.ai/install.sh | bash -s -- --minimal --version v0.29.11
```

**Windows (PowerShell)**

```powershell
& ([scriptblock]::Create((irm https://plannotator.ai/install.ps1))) -Minimal -Version v0.29.11
```

Prefer to read the script first? Download it, read it, then run it. Add `--verify-attestation` (or
`-VerifyAttestation`) to check the release's build provenance. That option needs the GitHub CLI (`gh`). We haven't
tested it.

Check the install:

```bash
plannotator --version
```

It should print `plannotator 0.29.11`.

## 2. Preview the eleven folder

From your project folder (the one that has `eleven/`):

```bash
plannotator annotate eleven/
```

- The browser lists eleven's Markdown files. Open `work/<item>/brief.md`, select a line, and add a comment.
- Press **Send Feedback**. The terminal prints each comment with its file, its line and the quoted text.
- Your agent reads that output. Ask it to act on the comments you want.

Plannotator closes after **Send Feedback**, and the terminal command ends. To review again, run the command again.
Add all your comments before you press Send. Plannotator saves your drafts while the session is open, so a browser
interruption can restore them.

To keep the finished page open in the browser after you send, go to Plannotator's **Settings**, then **General**,
and set **Auto-close Tab** to **Off**. The server still stops, so the page can't take new comments.

## 3. Use it with your agent

Ask your agent: *"Open eleven/ in Plannotator and wait for my feedback."* The agent runs the command above in its
terminal and reads what you send.

- **Claude Code:** `/eleven-preview` runs the same command. It comes with the CLI's install. From a clone of the kit,
  run `node <kit>/bin/eleven.mjs install <project>` (we tested this). After the npm release, `npx eleven-kit@latest
  install` does the same.
- **Cursor:** tested. The agent ran the command in the terminal, and the feedback came back through the terminal.
- **Other agents:** the agent needs to run a terminal command. We have not tested them.

## 4. What it does with your files

- Folder mode **does not change your files**. Plannotator reads them and sends your comments to the terminal.
- Plannotator keeps a copy of each file you annotate, for version history, in its own folder
  (`~/.plannotator`). To stop the copies, set `PLANNOTATOR_ANNOTATE_HISTORY=0` before you start. Existing copies
  stay until you delete them.
- It checks GitHub for new Plannotator releases. You can't turn that check off.
- To hide the **Share** button, set `PLANNOTATOR_SHARE=disabled`.
- It skips files over 2 MiB, and it lists up to 5,000 files in a folder.

## 5. Plannotator Inbox (optional)

The Plannotator Inbox is a local window, one per computer, where your agents can leave you messages: questions,
files to read and annotate, and reviews of their work. You start it. Run this once:

```bash
plannotator inbox --open
```

After that, an agent that has the Inbox connected can send you messages there. You answer when you can.

The Inbox listens on `127.0.0.1` only, on this computer. Connecting an agent means adding a `plannotator-inbox` MCP
entry to that agent's config (for Cursor, `~/.cursor/mcp.json`). That entry runs the local Plannotator binary with
`inbox mcp`. Check it there, and remove it to disconnect.

What we tested: the agent sent a message and a question card from Cursor, on macOS, with v0.29.11. What we did
not test: your replies reaching the agent. Cursor doesn't wake on a reply, so the agent reads the thread when it
next checks. We also didn't test the phone app, or Claude Code.
