// QA's deliberate breakages (report 08-qa.md, N1; m6 from 003 reports/03-qa.md, B1). `node ui/test/run.mjs --mutants` applies each one to a copy of the UI
// and runs the whole suite on it: every mutant must make at least one check FAIL. A suite that still passes is blind.
// Standalone: `node ui/test/mutants.mjs <out-dir> [ui.html]` writes the mutated copies, one file per mutant.
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

export const MUTANTS = [
  { id: "m1-waiting-looks-todo", what: "a waiting task is drawn like a to-do task",
    find: `.k-waiting .gdot { color: var(--warn); } .k-waiting > .gbox { fill: var(--warn-soft); stroke: var(--warn); stroke-width: 1.8px; }`,
    replace: `.k-waiting .gdot { color: var(--muted); }` },
  { id: "m2-graph-clicks-dead", what: "clicking a graph node does nothing",
    find: `function activate(target) {`, replace: `function activate(target) { return;` },
  { id: "m3-collapse-dead", what: "the collapse chevron does nothing",
    find: `function toggleItem(id) {`, replace: `function toggleItem(id) { return;` },
  { id: "m4-fit-dead", what: "Fit does nothing",
    find: `$("#gFit").onclick = fitGraph;`, replace: `$("#gFit").onclick = () => {};` },
  { id: "m5-late-exception", what: "every click throws later, from a timer",
    find: `"use strict";\n`, replace: `"use strict";\ndocument.addEventListener("click", () => setTimeout(() => { throw new Error("QA8-LATE-EXCEPTION"); }));\n` },
  { id: "m6-status-glyphs-gone", what: "status glyphs are removed, so status is shown by colour alone again (003 QA B1)",
    find: `const GLYPH = {`, replace: `const GLYPH = {}, GLYPH_GONE = {` },
  { id: "m7-history-keeps-item-open", what: "an item counts as done only when every row is done, so old failed or cancelled rows keep it open (010)",
    find: `["done", "cancelled"].includes(statusKind(rows[rows.length - 1].status))`, replace: `rows.every((r) => statusKind(r.status) === "done")` },
  // 007 board (task 5)
  { id: "m8-waiting-not-first", what: "the board puts Working before Waiting on you",
    find: `const BOARD_COLS = [["waiting", "Waiting on you", "waiting"], ["working", "Working", "working"],`,
    replace: `const BOARD_COLS = [["working", "Working", "working"], ["waiting", "Waiting on you", "waiting"],` },
  { id: "m9-done-count-shown-only", what: "a column header counts only the cards shown, so Done says 3 when 5 are done",
    find: `String(all.length)`, replace: `String(show.length)` },
  { id: "m10-diff-ignores-state", what: "the 'since you last looked' banner ignores a change of state",
    find: `else if (b[0] !== it.state) {`, replace: `else if (false) {` },
  { id: "m11-filter-ignores-role", what: "the filter no longer matches the NEXT role",
    find: `[it.num, it.title, it.nextRole, it.chip]`, replace: `[it.num, it.title, it.chip]` },
  { id: "m12-badge-home-only", what: "the waiting badge is drawn only on the board, not on the reader or graph",
    find: `  renderBadge();`, replace: `  if (S.view.kind === "home" && !S.graphOpen) renderBadge();` },
  { id: "m13-got-it-forgets", what: "'Got it' only hides the banner and never saves the new baseline, so it comes back on reload",
    find: `saveSeen();\n  renderBanner();\n  testOut();`, replace: `$("#banner").hidden = true;\n  testOut();` },
  { id: "m14-board-rebuilt-each-poll", what: "the home is rebuilt on every refresh, so the filter box loses focus and caret",
    find: `if (!view.querySelector(".home")) {`, replace: `if (true) {` },
  { id: "m15-done-shows-all", what: "Done shows every done item instead of the last 3",
    find: `const DONE_SHOWN = 3;`, replace: `const DONE_SHOWN = 99;` },
  { id: "m16-back-leaves-app", what: "opening a card replaces the history entry, so Back leaves the board",
    find: `push ? history.pushState(null, "", u) : history.replaceState(null, "", u)`, replace: `history.replaceState(null, "", u)` },
  // 007 QA F1 (reports/06-qa.md): the banner baseline is per folder, not per folder name
  { id: "m17-baseline-per-name", what: "the banner baseline is keyed by the folder's name again, so two folders named web share it",
    find: `SEEN_PREFIX + S.source.kind + ":" + S.source.seenId`, replace: `SEEN_PREFIX + S.source.kind + ":" + S.source.name` },
  { id: "m18-picked-folder-forgotten", what: "a picked folder is never found again in the seen list, so it gets a new id and loses its baseline",
    find: `if (await list[j].h.isSameEntry(h)) i = j;`, replace: `if (false) i = j;` },
  // 007 QA F2 (reports/06-qa-2.md): a refresh run whose folder was replaced while it awaited is dropped
  { id: "m19-stale-refresh-kept", what: "a refresh run carries on after another folder was picked, so it saves and shows a folder it never scanned",
    find: `stale = S.source !== src;   // F2`, replace: `stale = false;   // F2` },
  // 002 checks decide done (notes.md "UI build")
  { id: "m20-one-green-line-is-enough", what: "a check passes when any of its lines exited 0, so 'exited 0' then 'exited 1' shows green",
    find: `hit.every((l) => l.code === 0)`, replace: `hit.some((l) => l.code === 0)` },
  { id: "m21-command-not-compared", what: "any command QA ran counts, so `npm test || true` exited 0 turns `npm test` green",
    find: `normCmd(l.cmd) === want`, replace: `true` },
  { id: "m22-any-role-counts", what: "a non-QA report counts, so an engineer's own 'exited 0' turns the dot green",
    find: `reports.filter((r) => /^qa\\b/.test(reportRole(r.path, r.text)))`, replace: `reports.filter(() => true)` },
  { id: "m23-mismatch-hidden", what: "a task marked done whose check exited non-zero gets no warning and no '!'",
    find: `mismatch: done && state === "fail"`, replace: `mismatch: false` },
  { id: "m24-pending-looks-green", what: "a check not run yet is painted like a passed one",
    find: `.ck-pending { --ck: var(--muted); --ck-ink: var(--muted); }`, replace: `.ck-pending { --ck: var(--ok); --ck-ink: var(--ok-ink); }` },
  { id: "m25-oldest-report-wins", what: "the first QA report with a line for the task wins, so a later green re-run never replaces the red",
    find: `if (ls.length) latest = { q, ls };`, replace: `if (ls.length && !latest) latest = { q, ls };` },
  { id: "m26-reader-badges-stale", what: "the open tasks.md keeps its old badges when a QA report changes",
    find: `const key = path + "@" + f.mtime + checkSig(path);`, replace: `const key = path + "@" + f.mtime;` },
  // 002 task 7b (CTO): the card chip is never green over a red task
  { id: "m27-card-chip-last-row-only", what: "the card chip looks only at the last recorded row, so a green last row hides an earlier red one",
    find: `const red = rec.filter(([, c]) => c.state === "fail");`, replace: `const red = rec.slice(-1).filter(([, c]) => c.state === "fail");` },
];

// Throws if the code a mutant targets is gone, so a refactor can't silently turn a mutant into a no-op.
export function applyMutant(src, m) {
  const n = src.split(m.find).length - 1;
  if (n !== 1) throw new Error(`mutant ${m.id}: expected its target exactly once in the UI, found ${n}`);
  return src.replace(m.find, () => m.replace);
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const [outDir, uiPath = path.join(path.dirname(url.fileURLToPath(import.meta.url)), "..", "index.html")] = process.argv.slice(2);
  if (!outDir) { console.error("usage: node ui/test/mutants.mjs <out-dir> [ui.html]"); process.exit(2); }
  const src = fs.readFileSync(uiPath, "utf8");
  fs.mkdirSync(outDir, { recursive: true });
  for (const m of MUTANTS) { const f = path.join(outDir, m.id + ".html"); fs.writeFileSync(f, applyMutant(src, m)); console.log(f); }
}
