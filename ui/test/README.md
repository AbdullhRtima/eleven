# ui/test

Browser checks for `ui/index.html`. They run in headless Chrome against a made-up ledger.

```sh
node ui/test/run.mjs
```

The command prints one `PASS`/`FAIL` line per check and exits with code 1 if any check fails.

- **Needs:** Node 22 or newer, Google Chrome, and a network connection (the page loads marked and DOMPurify from cdnjs). There are no npm packages.
- **Chrome:** `CHROME=/path/to/chrome` from your shell, else the first standard install found (Windows Program Files or LocalAppData, macOS
  `/Applications`, Linux `google-chrome` or `chromium` in `/usr/bin`). Set `CHROME` only if yours is elsewhere.
- **Another build:** `UI=/path/to/index.html node ui/test/run.mjs` tests a different copy. Use it to confirm that a check fails without your fix.
- **Screenshots:** `SHOTS=/some/dir node ui/test/run.mjs` saves the pages it visits, including the 390 px views.
- **Mutants:** `node ui/test/run.mjs --mutants` runs the whole suite on each deliberately broken copy in `mutants.mjs` (QA's from report 08, then one per board rule)
  and exits with 1 if any of them still passes. Run it after changing a check. `node ui/test/mutants.mjs <dir>` writes the copies to look at.

## How it works
- `fixtures.mjs` holds a **synthetic** ledger. It has every status case, the different shapes of open questions, sub-folders, an `.html` file, Arabic text,
  a file name with spaces, and the XSS and attack files from QA (report 04).
  Never copy a real project's ledger in here.
- `run.mjs` writes a temporary page: the UI plus `window.__ELEVEN_TEST_FILES__`, which replaces the folder picker. The UI re-reads that object on
  every poll, so a check can change the "disk" while the page is open. The UI then writes what it computed to `#__eleven_test_out`.
- `cdp.mjs` is a small Chrome DevTools Protocol driver. It sends real mouse, wheel and key events, sets the viewport for 390 px, records network
  requests, and keeps every exception and `console.error` of the whole run (pages, clicks, live updates and the sandboxed frames, which Chrome runs
  out of process). The final C8 check fails on any of them.
- `run.mjs` also starts a logging server on 127.0.0.1. A ledger `.html` file and the CSP checks aim at it, and no request may arrive. For the connect
  flow (M3), it loads the UI with a fake folder picker.

Check ids: `C1`–`C8` match the brief's acceptance criteria. `B1`–`B8` match the bugs in QA report 04. `M1`–`M4`, `L3` and `L6` match security
report 08b, and `N1`/`N2` match QA report 08. `P1` checks every playbook in `templates/playbooks/` (item 003). It reads the folder, so a
new playbook is checked without editing the suite. `A1`–`A12` match the acceptance criteria of the board (item 007); those checks
add items, change files and set the `eleven-since:test:sample` baseline while the page is open, and remove the baseline when they finish.
`F1` matches QA finding F1 in item 007's report 06: two folders with the same name must keep separate banner baselines. It opens two
`web/eleven` folders through the real folder-picker code, using folders in the browser's origin-private file system behind a stubbed picker,
and it serves two `web` folders one after the other with a copy of `ui/serve.mjs` on one port.
`F2` matches QA finding F2 in item 007's report 06-qa-2: a folder picked while the first one is still being read must not be saved
unscanned. It holds the first folder's scan, or its id lookup, then picks a folder with no ledger.
