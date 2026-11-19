// ui/test: drives ui/index.html in headless Chrome on the synthetic ledger in fixtures.mjs and asserts what the page computes.
// Usage: node ui/test/run.mjs            (CHROME=/path/to/chrome, UI=/path/to/index.html, SHOTS=/dir for screenshots)
//        node ui/test/run.mjs --mutants  (runs the suite on each mutant in mutants.mjs; every one must fail)
// Exit code: 0 when every check passes, 1 otherwise. Needs network for the two cdnjs scripts and Google Fonts.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import url from "node:url";
import { launch, sleep } from "./cdp.mjs";
import { ledger } from "./fixtures.mjs";
import { MUTANTS, applyMutant } from "./mutants.mjs";

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const UI = path.resolve(process.env.UI || path.join(HERE, "..", "index.html"));
const SHOTS = process.env.SHOTS ? path.resolve(process.env.SHOTS) : null;
const ui = fs.readFileSync(UI, "utf8");

// ------------------------------------------------------------ --mutants: the suite must fail on every deliberately broken copy
if (process.argv.includes("--mutants")) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eleven-ui-mutants-"));
  let survived = 0;
  for (const m of MUTANTS) {
    const f = path.join(dir, m.id + ".html");
    fs.writeFileSync(f, applyMutant(ui, m));
    const t0 = Date.now();
    const r = spawnSync(process.execPath, [url.fileURLToPath(import.meta.url)], { env: { ...process.env, UI: f, SHOTS: "" }, encoding: "utf8", maxBuffer: 1 << 28 });
    const fails = (r.stdout || "").split("\n").filter((l) => l.startsWith("FAIL"));
    const killed = r.status === 1 && fails.some((l) => !l.includes("harness error"));
    if (!killed) survived++;
    console.log(`${killed ? "KILLED  " : "SURVIVED"} ${m.id}: ${m.what}  (${fails.length} checks failed, exit ${r.status}, ${Math.round((Date.now() - t0) / 1000)} s)`);
    for (const l of fails.slice(0, 6)) console.log("          " + l.replace(/\s+/g, " ").trim());
    if (fails.length > 6) console.log(`          … ${fails.length - 6} more`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`\n${MUTANTS.length - survived} of ${MUTANTS.length} mutants killed${survived ? `, ${survived} SURVIVED (the suite is blind to them)` : ""}  (ui: ${path.relative(process.cwd(), UI) || UI})`);
  process.exit(survived ? 1 : 0);
}

// A logging "remote" server on another origin: nothing the UI or a ledger file does may reach it (security M1, M2).
const hits = [];
const remote = http.createServer((q, r) => { hits.push(q.method + " " + q.url); r.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/plain" }); r.end("ok"); });
remote.on("upgrade", (q, sock) => { hits.push("WS " + q.url); sock.destroy(); });
await new Promise((r) => remote.listen(0, "127.0.0.1", r));
const REMOTE = `http://127.0.0.1:${remote.address().port}`;

const OUT = fs.mkdtempSync(path.join(os.tmpdir(), "eleven-ui-test-"));
// The page: the UI with an error trap and the fixture injected first in <head>. window.__x(c) records code that ran,
// __msgs every postMessage, __csp every CSP violation in the app's own document.
const TRAP = `<script>window.__xss=null;window.__x=(c)=>{window.__xss=(window.__xss||"")+c};window.__msgs=[];window.__csp=[];
addEventListener("message",(e)=>{window.__msgs.push(e.data);if(e.data&&e.data.evil)window.__evil=e.data.evil});
document.addEventListener("securitypolicyviolation",(e)=>window.__csp.push(e.violatedDirective+" "+e.blockedURI));</script>`;
const fixture = `<script>window.__ELEVEN_TEST_NAME__="sample";window.__ELEVEN_TEST_FILES__=${JSON.stringify(ledger).replace(/</g, "\\u003c").replaceAll("__REMOTE__", REMOTE)};</script>`;
const PAGE = path.join(OUT, "page.html");
fs.writeFileSync(PAGE, ui.replace("<head>", `<head>\n${TRAP}\n${fixture}`));
const at = (hash) => url.pathToFileURL(PAGE).href + "#" + hash;
// M3: the real connect flow with a fake folder picker. __touched lists every folder listed and file read.
const FAKE_PICKER = `<script>window.__touched=[];window.__pick="project";
const __file=(p,text)=>({kind:"file",name:p.split("/").pop(),async getFile(){__touched.push(p);return{lastModified:1,text:async()=>text}}});
const __dir=(p,kids)=>({kind:"directory",name:p.split("/").pop(),
  async*entries(){__touched.push(p+"/");for(const[k,v]of Object.entries(kids))yield[k,typeof v==="string"?__file(p+"/"+k,v):__dir(p+"/"+k,v)]},
  async getDirectoryHandle(n){const v=kids[n];if(!v||typeof v==="string")throw new DOMException("not found","NotFoundError");return __dir(p+"/"+n,v)},
  async queryPermission(){return"granted"},async requestPermission(){return"granted"}});
const __ELEVEN={"project.md":"# Project: Picked","work":{"001-picked":{"brief.md":"# Brief: Picked item\\n\\nStatus: approved\\n",
  "tasks.md":"| # | Task | Role | Status |\\n|---|---|---|---|\\n| 1 | Check the picker | qa | NEXT |\\n"}}};
const __TREES={project:["acme",{"src":{"secret.md":"SECRET"},"notes.md":"PROJECT-NOTES","eleven":__ELEVEN}],eleven:["eleven",__ELEVEN],none:["other",{"src":{"a.md":"x"}}]};
window.showDirectoryPicker=async()=>__dir(...__TREES[window.__pick]);</script>`;
const PICK = path.join(OUT, "pick.html");
fs.writeFileSync(PICK, ui.replace("<head>", `<head>\n${TRAP}\n${FAKE_PICKER}`));
// F1: the real folder-picker flow on real handles. The stub picker hands out folders from the origin-private file system.
const OPFS_PICKER = `<script>window.__pick="a";window.showDirectoryPicker=async()=>(await (await navigator.storage.getDirectory()).getDirectoryHandle(window.__pick)).getDirectoryHandle("web");</script>`;
const OPFS = path.join(OUT, "opfs.html");
fs.writeFileSync(OPFS, ui.replace("<head>", `<head>\n${TRAP}\n${OPFS_PICKER}`));
const BRIEF = (t) => `# Brief: ${t}\n\nStatus: approved\n`;

const results = [];
function check(id, name, ok, detail = "") {
  results.push({ id, name, ok: !!ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(3)} ${name}${ok ? "" : `\n        got: ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}`);
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const b = await launch();
await b.viewport(1280, 900);
const xssHits = [], cspHits = [];
// Before leaving a page, keep what its traps saw (ledger code that ran, CSP violations the app itself caused).
const collect = async () => {
  const r = await b.ev(`[window.__xss||null,window.__csp||[]]`).catch(() => null);
  if (r?.[0]) xssHits.push(r[0]);
  for (const v of r?.[1] || []) if (!v.includes(REMOTE)) cspHits.push(v);   // the logging server is only ever hit on purpose
};
// Ready when the UI wrote its test output, or gave up ("Paused"), so a broken build fails checks instead of stopping the run.
const READY = "!!document.getElementById('__eleven_test_out')||!!document.querySelector('#pill.paused')";
const tryGo = async (hash, ready = READY) => { await collect(); return b.go(at(hash), ready); };
const go = async (hash, ready) => { const t = await tryGo(hash, ready); if (t < 0) throw new Error("page did not load: " + hash); };
const out = () => b.ev(`JSON.parse(document.getElementById('__eleven_test_out')?.textContent||'{"items":[],"workGraph":{"items":[],"decisionsLeft":[]}}')`);
const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await b.shot(path.join(SHOTS, name + ".png")); } };
// Real mouse click on the element an expression returns (near its left edge, like a user clicking a link).
const clickEl = async (expr) => {
  const r = await b.ev(`(()=>{const e=(${expr});if(!e)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect();return [r.x+Math.min(r.width/2,20),r.y+r.height/2]})()`);
  if (r) await b.clickAt(r[0], r[1]);
  return !!r;
};
// Real mouse click at a fraction of the element's width, scrolling only if it isn't visible (keeps the graph's pan intact).
const clickAtEl = async (expr, fx = 0.5) => {
  const r = await b.ev(`(()=>{const e=(${expr});if(!e)return null;e.scrollIntoView({block:"nearest",inline:"nearest"});const r=e.getBoundingClientRect();return [r.x+r.width*${fx},r.y+r.height/2]})()`);
  if (r) await b.clickAt(r[0], r[1]);
  return !!r;
};
const node = (key, part = ".gbox") => `document.querySelector('#gNodes [data-key="${key}"] > ${part}')`;
const view = () => b.ev(`[S.view.kind==="file"?S.view.path:"home",S.graphOpen]`);
// Computed colour of a CSS token in the current theme, for comparing against what an element actually paints.
const TOK = `((v)=>{const e=document.createElement("span");e.style.color="var("+v+")";document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c})`;
const link = (text) => `[...document.querySelectorAll('#view a')].find((a)=>a.textContent.trim()===${JSON.stringify(text)})`;
// Write a file into the origin-private file system (the F1 picker checks read it through real folder handles).
const opfsWrite = (p, text) => b.ev(`(async()=>{let d=await navigator.storage.getDirectory();const s=${JSON.stringify(p)}.split("/");for(const n of s.slice(0,-1))d=await d.getDirectoryHandle(n,{create:true});
  const w=await (await d.getFileHandle(s.at(-1),{create:true})).createWritable();await w.write(${JSON.stringify(text)});await w.close()})()`);
const setFile = (p, js) => b.ev(`(()=>{const f=window.__ELEVEN_TEST_FILES__[${JSON.stringify(p)}];${js};f.mtime=Date.now()})()`);
// Elements past the right edge, ignoring boxes that scroll on their own.
const OVERFLOW = `(()=>{const W=document.documentElement.clientWidth;const over=[...document.querySelectorAll("body *")].filter((el)=>{
  if(el.closest(".tablewrap, pre, .q-body, .gwrap, .menu, iframe, [hidden]")||(el.closest("#side")&&!document.body.classList.contains("drawer")))return false;
  const r=el.getBoundingClientRect();return r.width&&r.right>W+0.5}).slice(0,5).map((el)=>el.tagName+"."+el.className);
  return {W,docSW:document.documentElement.scrollWidth,bodySW:document.body.scrollWidth,over}})()`;

try {
  // ------------------------------------------------------------ home
  await go("theme=light");
  await shot("home");
  const o = await out();
  const st = Object.fromEntries(o.items.map((i) => [i.id, [i.state, i.chip, i.sentence]]));
  const want = {
    "001-done": ["done", "Done", "All tasks done."],
    "002-working": ["working", "Working · frontend", "Build `design/mock.html` from decision 0001"],
    "003-waiting": ["waiting", "Waiting on you", "Answer the brief's open questions"],
    "004-prose-q": ["waiting", "Waiting on you", "Pick the first market"],
    "005-none-q": ["waiting", "Waiting on you", "Approve the plan"],
    "006-gate": ["waiting", "Waiting on you", "Read the brief and approve it."],
    "007-planning": ["working", "Working · CTO", "Writing the plan."],
    "008-idle": ["idle", "Waiting for the CTO", "No task is marked NEXT."],
    "009-two-next": ["working", "Working · architect", "Explore"],
    "010-arabic": ["working", "Working · writer", "Write `my notes.md` and ملف.md"],
    "011-attack": ["waiting", "Waiting on you", `<img src=x onerror="window.__x('S')"> and [js](javascript:window.__x('SL'))`],
    "012-svg": ["working", "Working · frontend", ledger["work/012-svg/tasks.md"].text.split("\n")[2].split(" | ")[1]],
    "013-closed-history": ["done", "Done", "All tasks done."],
    "014-open-failed": ["idle", "Waiting for the CTO", "No task is marked NEXT."],
    "015-cancelled-last": ["done", "Done", "All tasks done."],
    "016-sent-back": ["working", "Working · backend", "Build the parser"],
    "020-checks": ["working", "Working · qa", "Verify the cache fix"],
  };
  for (const [id, w] of Object.entries(want)) check("C1", `status of ${id}: ${w[0]} · ${w[1]}`, eq(st[id], w), st[id]);
  check("C1", "two NEXT rows warn", (o.items.find((i) => i.id === "009-two-next")?.warn || []).some((w) => /2 tasks are marked NEXT/.test(w)));
  check("C1", "016 sent back to task 2: one NEXT, no warning", eq(o.items.find((i) => i.id === "016-sent-back")?.warn, []), o.items.find((i) => i.id === "016-sent-back")?.warn);
  check("C1", "only the 17 items are listed", eq(o.items.map((i) => i.id), Object.keys(want)), o.items.map((i) => i.id));

  const files = await b.ev(`[...S.files.keys()]`);
  const hidden = ["AGENTS.md", "README.md", "agents/cto.md", "templates/brief.md", "docs/guide.md", "ui/index.html", ".hidden/x.md", "work/001-done/.secret.md"];
  check("C3", "kit files and dotfiles are not in the tree", !hidden.some((p) => files.includes(p)), hidden.filter((p) => files.includes(p)));
  check("C3", "sub-folders, decisions/archive and .html are in the tree",
    ["work/002-working/design/deep/inner.md", "decisions/archive/0002-old.md", "work/002-working/design/mock.html", "work/010-arabic/my notes.md", "work/010-arabic/ملف.md"].every((p) => files.includes(p)));

  const q = (id) => o.items.find((i) => i.id === id);
  const card = (id, expr) => b.ev(`(()=>{const c=document.querySelector('.card[data-item="${id}"]');return ${expr}})()`);
  // 007: the board card has no questions disclosure; a chip carries the count and the card opens the brief, where the questions are.
  const c2 = await card("003-waiting", `[c.querySelector('.tag.q')?.textContent,c.querySelector('.c-open')?.dataset.card,/REPORT-QUESTION/.test(c.textContent)]`);
  check("C2", "003: 15 numbered questions counted, shown as a '15 questions' chip; the card opens the brief; no report questions",
    q("003-waiting").questions === 15 && eq(c2, ["15 questions", "work/003-waiting/brief.md", false]), [q("003-waiting").questions, c2]);
  check("C2", "005: '- None.' shows no questions chip", (await card("005-none-q", `!!c.querySelector('.tag.q')`)) === false);
  const b5 = await card("004-prose-q", `[c.querySelector('.tag.q')?.textContent,c.querySelector('.c-open')?.dataset.card]`);
  check("B5", "004: prose-only questions still show, as an 'Open questions' chip without a count (the card opens the brief)", eq(b5, ["Open questions", "work/004-prose-q/brief.md"]) && q("004-prose-q").questionsShown, b5);
  const b7 = await card("001-done", `(()=>{const r=c.querySelector('.tag.round');const m=document.createElement('span');m.style.color='var(--muted)';document.body.append(m);const mc=getComputedStyle(m).color;m.remove();return [r?.textContent,r?.classList.contains('near'),getComputedStyle(r).color===mc]})()`);
  check("B7", "done card: 'Round 10 of 10' is not red", eq(b7, ["Round 10 of 10", false, true]), b7);
  const b7w = await card("009-two-next", `!!c.querySelector('.tag.round')`);
  check("B7", "(control) the round still shows on other cards", b7w === true);
  const b6t = await b.ev(`(()=>{const n=document.querySelector('#tree [data-dir="work/010-arabic"] .name');return [n?.getAttribute('dir'),n?.matches(':dir(rtl)')]})()`);
  check("B6", "tree: Arabic item label is dir=auto and renders RTL", eq(b6t, ["auto", true]), b6t);
  const b6c = await card("010-arabic", `[c.querySelector('.c-title').getAttribute('dir'),c.querySelector('.sent').getAttribute('dir')]`);
  check("B6", "cards: title and sentence are dir=auto", eq(b6c, ["auto", "auto"]), b6c);

  // B8: SRI on the cdnjs scripts, hashes match the real files, and the page still loaded them.
  const scripts = await b.ev(`[...document.querySelectorAll('script[src]')].map((s)=>({src:s.src,integrity:s.integrity,co:s.getAttribute('crossorigin')}))`);
  const cdn = scripts.filter((s) => s.src.startsWith("https://cdnjs.cloudflare.com/"));
  let sriOk = cdn.length === 2, sriWhy = [];
  for (const s of cdn) {
    const body = Buffer.from(await (await fetch(s.src)).arrayBuffer());
    const h = "sha512-" + crypto.createHash("sha512").update(body).digest("base64");
    if (s.integrity !== h || s.co !== "anonymous") { sriOk = false; sriWhy.push({ src: s.src, has: s.integrity, want: h, crossorigin: s.co }); }
  }
  check("B8", "cdnjs scripts carry the right sha512 integrity + crossorigin=anonymous", sriOk, sriWhy.length ? sriWhy : cdn);
  check("B8", "marked and DOMPurify still load with SRI", eq(await b.ev(`[typeof marked?.parse, typeof DOMPurify?.sanitize]`), ["function", "function"]));
  check("C8", "only cdnjs scripts, pinned versions", cdn.length === scripts.length && cdn.every((s) => /\/\d+\.\d+\.\d+\//.test(s.src)), scripts);

  // ------------------------------------------------------------ M4: inline SVG in a task cell can't blank or cover Home
  const m4h = await b.ev(`(()=>{const h=document.getElementById('homeH').getBoundingClientRect();const top=document.elementFromPoint(h.x+h.width/2,h.y+h.height/2);
    const c=document.querySelector('.card[data-item="012-svg"]');return {cards:document.querySelectorAll('.card').length,pill:document.querySelector('#pill .txt').textContent,
    lost:!!document.querySelector('.lostbar'),svgs:document.querySelectorAll('#board .card :is(svg,math,rect):not(.sg, .sg *)').length,
    headOnTop:top?.id==='homeH',sent:c?.querySelector('.sent').textContent.trim()}})()`);
  check("M4", "an <svg><a> + overlay <rect> in a NEXT task: Home keeps all 17 cards, 'Live', no 'Lost access', nothing painted over it",
    m4h.cards === 17 && m4h.pill === "Live" && !m4h.lost && m4h.svgs === 0 && m4h.headOnTop && /^Fix\s+x?\s*the\s+thing$/.test(m4h.sent), m4h);

  // ------------------------------------------------------------ M1: page CSP (option B: mockups keep their JS)
  const metaM = ui.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  const firstLoad = Math.min(...["<script", "<link"].map((t) => ui.indexOf(t)).filter((i) => i >= 0));
  const csp = metaM ? Object.fromEntries(metaM[1].split(";").map((d) => d.trim().split(/\s+/)).filter((a) => a[0]).map(([k, ...v]) => [k, v.sort()])) : null;
  const wantCsp = { "default-src": ["'none'"], "script-src": ["'unsafe-inline'", ...cdn.map((s) => s.src)].sort(), "style-src": ["'unsafe-inline'", "https://fonts.googleapis.com"].sort(),
    "font-src": ["https://fonts.gstatic.com"], "img-src": ["data:", "https:"], "frame-src": ["blob:"], "connect-src": ["'none'"], "base-uri": ["'none'"], "form-action": ["'none'"], "object-src": ["'none'"] };
  check("M1", "CSP meta comes before every script/link and is exactly option B (inline + the 2 pinned cdnjs files; no network; frames only blob:)",
    metaM && ui.indexOf(metaM[0]) < firstLoad && eq(csp, wantCsp), csp);
  hits.length = 0;
  const m1 = await b.ev(`(async()=>{const r={};try{await fetch(${JSON.stringify(REMOTE + "/deliberate-fetch")});r.fetch="sent"}catch(e){r.fetch="blocked"}
    const s=document.createElement("script");s.src=${JSON.stringify(REMOTE + "/deliberate-script.js")};r.script=await new Promise((res)=>{s.onload=()=>res("ran");s.onerror=()=>res("blocked");document.head.append(s)});
    const i=new Image();i.src=${JSON.stringify(REMOTE.replace("http:", "https:") + "/deliberate-img")};
    await Promise.all(["600 16px Geist","400 16px 'Geist Mono'","400 40px 'Instrument Serif'","italic 400 25px 'Instrument Serif'"].map((f)=>document.fonts.load(f)));
    r.fonts=["Geist","Geist Mono","Instrument Serif"].map((n)=>[...document.fonts].some((f)=>f.family.replace(/"/g,"")===n&&f.status==="loaded"));
    r.libs=[typeof marked?.parse,typeof DOMPurify?.sanitize];return r})()`);
  await sleep(300);
  check("M1", "the CSP blocks fetch and injected remote scripts from the app; cdnjs libraries and Google Fonts (Geist, Geist Mono, Instrument Serif) still load",
    eq(m1, { fetch: "blocked", script: "blocked", fonts: [true, true, true], libs: ["function", "function"] }) && !hits.some((h) => h.includes("/deliberate-fetch") || h.includes("/deliberate-script")), { m1, hits });

  // ------------------------------------------------------------ N1c: waiting / working / done / idle look different on every card (light + dark)
  // 007: a card sits in its state's column (whose head carries the glyph, word and colour); its accessible name carries the state words.
  const STATE_LOOK = { waiting: "--warn", working: "--accent", done: "--ok", idle: "--muted", new: "--muted" };
  const COL = { waiting: "waiting", working: "working", idle: "todo", new: "todo", done: "done" };
  const HEAD_LOOK = { waiting: ["--warn", "--warn"], working: ["--accent", "--text"], todo: ["--muted", "--text"], done: ["--ok", "--text"] };
  for (const theme of ["light", "dark"]) {
    if (theme !== "light") await go("theme=" + theme);
    const looks = await b.ev(`(()=>{const tok=${TOK};const T=Object.fromEntries(["--warn","--accent","--ok","--muted","--warn-soft","--panel","--text"].map((v)=>[v,tok(v)]));
      return {T,heads:[...document.querySelectorAll('#board .bcol')].map((s)=>({col:s.id,glyph:getComputedStyle(s.querySelector('.bhead .sg')).color,ink:getComputedStyle(s.querySelector('.bhead')).color})),
        cards:[...document.querySelectorAll('.card')].map((c)=>{const cs=getComputedStyle(c),sd=document.querySelector('#tree [data-dir="work/'+c.dataset.item+'"] .sdot');
        return {id:c.dataset.item,card:c.className,col:c.closest('.bcol')?.id,label:c.querySelector('.c-open')?.getAttribute('aria-label'),
          bl:cs.borderLeftColor+" "+cs.borderLeftWidth,bg:cs.backgroundColor,tree:sd&&[sd.className,getComputedStyle(sd).color]}})}})()`);
    const bad = [], T = looks.T;
    for (const c of looks.cards) {
      const [state, label] = want[c.id] || [];
      const ok = state && c.card === `card s-${state}` && c.col === "col-" + COL[state] && c.label?.endsWith(`, ${label}. Open`) &&
        eq(c.tree, [`sdot s-${state}`, T[STATE_LOOK[state]]]) && (state === "waiting" ? c.bg === T["--warn-soft"] && c.bl === `${T["--warn"]} 3px` : c.bg === T["--panel"]);
      if (!ok) bad.push({ want: [state, label], got: c });
    }
    const headBad = looks.heads.filter((h) => { const [g, ink] = HEAD_LOOK[h.col.slice(4)] || []; return h.glyph !== T[g] || h.ink !== T[ink]; });
    check("N1", `${theme}: every card sits in its state's column, says its state in its label, and its tree dot shows it by class and colour; the 4 column heads differ (waiting amber, working vermilion, to do grey, done green)`,
      looks.cards.length === 17 && bad.length === 0 && headBad.length === 0 && looks.heads.length === 4 && new Set(looks.heads.map((h) => h.glyph)).size === 4,
      { bad, headBad, n: looks.cards.length });
  }

  // ------------------------------------------------------------ B3: a live update keeps what the user is doing on the board (007: the filter box)
  await go("theme=light");
  await b.click("#filterIn");
  await b.send("Input.insertText", { text: "item" });
  await b.ev(`(()=>{const i=document.getElementById('filterIn');i.__mark=1;i.setSelectionRange(2,2)})()`);
  await setFile("work/002-working/tasks.md", `f.text=f.text.replace("Build \`design/mock.html\`","Build LIVE-B3-MARKER \`design/mock.html\`")`);
  const ms = await b.waitFor(`document.querySelector('.card[data-item="002-working"] .sent')?.textContent.includes('LIVE-B3-MARKER')`, 8000);
  const b3 = await b.ev(`(()=>{const i=document.getElementById('filterIn');return {same:i.__mark===1,focus:document.activeElement===i,value:i.value,caret:[i.selectionStart,i.selectionEnd],
    cards:[...document.querySelectorAll('#board .card')].map((c)=>c.dataset.item).sort()}})()`);
  check("B3", `the filter box keeps its text, focus and caret across a live update, and the board stays filtered (${ms} ms)`,
    ms >= 0 && eq(b3, { same: true, focus: true, value: "item", caret: [2, 2], cards: ["001-done", "002-working", "008-idle"] }), { ms, b3 });

  // ------------------------------------------------------------ 007 board: A1–A12 match the acceptance criteria in item 007's brief
  const SEEN = "eleven-since:test:sample";
  await b.ev(`localStorage.removeItem(${JSON.stringify(SEEN)})`);
  await go("theme=light");
  const BOARD = `[...document.querySelectorAll('#board > .bcol')].map((s)=>{const r=s.getBoundingClientRect();return {id:s.id,head:s.querySelector('.bhead').textContent.replace(/\\s+/g,' ').trim(),
    cards:[...s.querySelectorAll('.card')].map((c)=>c.dataset.item),top:Math.round(r.top),left:Math.round(r.left),w:Math.round(r.width),vis:r.width>0&&r.height>0}})`;
  const a1 = await b.ev(BOARD);
  const COLS_WANT = { "col-waiting": ["003-waiting", "004-prose-q", "005-none-q", "006-gate", "011-attack"], "col-working": ["002-working", "007-planning", "009-two-next", "010-arabic", "012-svg", "016-sent-back", "020-checks"],
    "col-todo": ["008-idle", "014-open-failed"], "col-done": ["015-cancelled-last", "013-closed-history", "001-done"] };
  const N_ITEMS = Object.keys(want).length;   // every sample item (C1's list, which C1 pins to the model): each one is a card
  check("A1", "board: columns Waiting on you / Working / To do / Done, each header with the right count, each item in its state's column (Done newest first)",
    eq(a1.map((c) => c.head), ["Waiting on you 5", "Working 7", "To do 2", "Done 3"]) && eq(Object.fromEntries(a1.map((c) => [c.id, c.cards])), COLS_WANT), a1);
  check("A1", "1280 px: the 4 columns stand side by side", a1.every((c) => c.top === a1[0].top) && a1.every((c, i) => !i || c.left > a1[i - 1].left + 100), a1.map((c) => [c.top, c.left, c.w]));
  check("A2", "Waiting on you is the first column; it holds the draft-brief gate (006) and the item whose NEXT task is the user's question (003)",
    a1[0].id === "col-waiting" && ["006-gate", "003-waiting"].every((id) => a1[0].cards.includes(id)) && (await out()).board.cols.waiting[0] === "003-waiting", a1[0]);
  const a3 = await b.ev(`S.model.items.map((it)=>{const c=document.querySelector('.card[data-item="'+it.id+'"]');return {id:it.id,state:it.state,chip:it.chip,round:it.round,title:it.title,num:it.num,
    cnum:c?.querySelector('.c-title .id')?.textContent,ctitle:c?.querySelector('.c-title')?.textContent.slice((c?.querySelector('.c-title .id')?.textContent||'').length),
    cround:c?.querySelector('.tag.round')?.textContent||null,crole:c?.querySelector('.tag.role')?.textContent||null}})`);
  const a3bad = a3.filter((x) => x.cnum !== x.num || x.ctitle !== x.title || x.cround !== (x.round ? `Round ${x.round.n} of ${x.round.max}` : null) ||
    x.crole !== (x.state === "working" ? x.chip.replace("Working · ", "") : null));
  check("A3", "every card shows its number, title, 'Round n of 10' (when it has a round) and, when working, the NEXT role, without opening it",
    a3.length === N_ITEMS && a3bad.length === 0 && a3.find((x) => x.id === "002-working").crole === "frontend" && a3.find((x) => x.id === "007-planning").crole === "CTO", a3bad);
  const a4 = await b.ev(`Object.fromEntries([...document.querySelectorAll('#col-waiting .card')].map((c)=>[c.dataset.item,c.querySelector('.tag.q')?.textContent||null]))`);
  check("A4", "waiting cards with open questions show the count as a chip (003: 15, 011: 2; prose-only 004: 'Open questions'); none without questions",
    eq(a4, { "003-waiting": "15 questions", "004-prose-q": "Open questions", "005-none-q": null, "006-gate": null, "011-attack": "2 questions" }) &&
    (await b.ev(`document.querySelectorAll('#board .card:not(.s-waiting) .tag.q').length`)) === 0, a4);
  const a5one = await b.ev(`[...document.querySelectorAll('#board .card')].every((c)=>c.querySelectorAll('button,a[href],input,[tabindex]').length===1&&c.querySelector('.c-open')?.getAttribute('aria-label')?.endsWith('. Open'))`);
  check("A5", "each card is one labelled button ('<num> <title>, <state>. Open'): one tab stop per card", a5one);

  // A8 (first visit): no baseline yet → saved silently, no banner; only states and roles are kept, on this device
  const a8first = await b.ev(`(()=>{const v=JSON.parse(localStorage.getItem(${JSON.stringify(SEEN)})||"null");return {banner:!document.getElementById('banner').hidden,
    keys:v&&Object.keys(v).sort(),n:v&&Object.keys(v.items).length,shape:v&&Object.values(v.items).every((x)=>Array.isArray(x)&&x.length===2&&x.every((s)=>typeof s==="string"))}})()`);
  check("A8", "first visit: no banner; a baseline of item states and NEXT roles (nothing else) is saved in this browser under eleven-since:<source>:<folder id>",
    eq(a8first, { banner: false, keys: ["at", "items"], n: N_ITEMS, shape: true }), a8first);

  // A5: tap / Enter opens the existing reader; Back (browser or phone) returns to the board, filter kept
  const openCard = async (id) => { await clickEl(`document.querySelector('.card[data-item="${id}"] .c-open')`); await sleep(300); return view(); };
  // Back must land on the board in this page. If it leaves the page instead (no history entry), say so (-1) and reload the board so the run goes on.
  const backHome = async () => {
    await b.ev(`setTimeout(()=>history.back(),0)`).catch(() => {});
    await sleep(300);
    const ms = await b.waitFor(`typeof S!=="undefined"&&S.view.kind==="home"&&!!document.querySelector('#board .card')`, 4000).catch(() => -1);
    if (ms < 0) await go("theme=light");
    return ms;
  };
  const a5 = [];
  for (const [id, path] of [["002-working", "work/002-working/tasks.md"], ["003-waiting", "work/003-waiting/brief.md"], ["006-gate", "work/006-gate/brief.md"]]) {
    const v = await openCard(id);
    const reader = await b.ev(`!!document.querySelector('#view article.doc')&&!document.querySelector('#board')`).catch(() => false);
    const back = await backHome();
    a5.push({ id, v, reader, back, pass: eq(v, [path, false]) && reader && back >= 0 });
  }
  check("A5", "a tap on a card opens the item in the reader (tasks.md; the brief when it waits on questions or has no tasks); Back returns to the board", a5.every((x) => x.pass), a5);
  await b.ev(`document.querySelector('.card[data-item="008-idle"] .c-open').focus()`);
  for (const type of ["keyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" ? { text: "\r" } : {}) });
  await sleep(300);
  const a5k = await view();
  const a5back = await backHome();
  check("A5", "Enter on a focused card opens it; Back returns to the board", eq(a5k, ["work/008-idle/tasks.md", false]) && a5back >= 0, { a5k, a5back });
  await b.click("#filterIn");
  await b.send("Input.insertText", { text: "idle" });
  await openCard("008-idle");
  const a5f = [await backHome(), await b.ev(`[document.getElementById('filterIn').value,[...document.querySelectorAll('#board .card')].map((c)=>c.dataset.item)]`)];
  check("A5", "Back returns to the board as it was: the filter text and the filtered cards are kept", a5f[0] >= 0 && eq(a5f[1], ["idle", ["008-idle"]]), a5f);

  // A9: the filter (number, title, role), its status line, Clear and Esc
  const typeFilter = async (text) => {
    await b.ev(`(()=>{const i=document.getElementById('filterIn');i.value='';i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await b.click("#filterIn"); await b.send("Input.insertText", { text }); await sleep(150);
    return b.ev(`({cards:[...document.querySelectorAll('#board .card')].filter((c)=>c.offsetParent).map((c)=>c.dataset.item).sort(),
      stat:document.getElementById('fstat').hidden?null:document.getElementById('fstat').textContent,nomatch:!document.getElementById('nomatch').hidden,board:!document.getElementById('board').hidden})`);
  };
  const a9 = {};
  for (const [q, w] of [["009", ["009-two-next"]], ["IDLE", ["008-idle"]], ["front", ["002-working", "012-svg"]], ["ceo", ["004-prose-q"]], ["writer", ["010-arabic"]]]) {
    const r = await typeFilter(q);
    a9[q] = r;
    r.pass = eq(r.cards, w) && r.stat === `Showing ${w.length} of ${N_ITEMS} items` && !r.nomatch && r.board;
  }
  const a9heads = await b.ev(`[...document.querySelectorAll('#board .bhead .cnt')].map((c)=>c.textContent)`);
  check("A9", `typing part of a number, a title (any case) or a NEXT role leaves only the matching cards and says 'Showing n of ${N_ITEMS} items'; headers say 'n of m'`,
    Object.values(a9).every((r) => r.pass) && eq(a9heads, ["0 of 5", "1 of 7", "0 of 2", "0 of 3"]), { a9, a9heads });
  await b.click("#filterClr"); await sleep(150);
  const a9clr = await b.ev(`[document.getElementById('filterIn').value,document.querySelectorAll('#board .card').length,document.getElementById('fstat').hidden,document.activeElement?.id]`);
  await typeFilter("zzz-none");
  const a9none = await b.ev(`[!document.getElementById('nomatch').hidden,document.getElementById('nomatch').textContent.trim(),document.getElementById('board').hidden]`);
  await b.key("Escape"); await sleep(150);
  const a9esc = await b.ev(`[document.getElementById('filterIn').value,document.querySelectorAll('#board .card').length,document.getElementById('nomatch').hidden]`);
  check("A9", `Clear (and Esc) empties the box and brings back all ${N_ITEMS} cards; no match says so`,
    eq(a9clr, ["", N_ITEMS, true, "filterIn"]) && eq(a9none, [true, "No item matches “zzz-none”. Clear filter", true]) && eq(a9esc, ["", N_ITEMS, true]), { a9clr, a9none, a9esc });

  // A6: the waiting badge on every view; it takes you to the Waiting column
  const badge = `(()=>{const w=document.getElementById('waitBtn');const r=w.getBoundingClientRect();return {shown:!w.hidden&&r.width>0,n:w.querySelector('.n')?.textContent,label:w.getAttribute('aria-label'),
    inTop:!!w.closest('header.top')}})()`;
  const a6 = { home: await b.ev(badge) };
  await go("theme=light&file=" + encodeURIComponent("work/002-working/notes.md"));
  a6.reader = await b.ev(badge);
  await b.click("#waitBtn"); await sleep(300);
  a6.fromReader = await b.ev(`[S.view.kind,document.activeElement?.closest('.card')?.dataset.item,document.activeElement?.closest('.bcol')?.id]`);
  await go("theme=light&graph");
  a6.graph = await b.ev(badge);
  await b.click("#waitBtn"); await sleep(300);
  a6.fromGraph = await b.ev(`[S.view.kind,S.graphOpen,document.activeElement?.closest('.card')?.dataset.item]`);
  await b.click("#filterIn"); await b.send("Input.insertText", { text: "frontend" }); await sleep(150);
  await b.click("#waitBtn"); await sleep(300);
  a6.filtered = await b.ev(`[document.getElementById('filterIn').value,document.activeElement?.closest('.card')?.dataset.item]`);
  const B5 = { shown: true, n: "5", label: "5 items wait on you. Show them", inTop: true };
  check("A6", "the top bar shows '5' waiting on the board, the reader and the graph; tapping it goes to the Waiting column (focus on its first card), clearing a filter that hid it",
    eq(a6.home, B5) && eq(a6.reader, B5) && eq(a6.graph, B5) && eq(a6.fromReader, ["home", "003-waiting", "col-waiting"]) && eq(a6.fromGraph, ["home", false, "003-waiting"]) &&
    eq(a6.filtered, ["", "003-waiting"]), a6);

  // A7: nothing waits → badge hidden, calm empty state in the Waiting column
  await go("theme=light");
  await b.ev(`for(const k of Object.keys(window.__ELEVEN_TEST_FILES__))if(/^work\\/(003|004|005|006|011)-/.test(k))delete window.__ELEVEN_TEST_FILES__[k]`);
  await b.waitFor(`!document.querySelector('.card[data-item="003-waiting"]')`, 8000);
  const a7 = await b.ev(`({badge:!document.getElementById('waitBtn').hidden,h1:document.getElementById('homeH').textContent,head:document.querySelector('#bh-waiting').textContent.replace(/\\s+/g,' ').trim(),
    empty:document.querySelector('#col-waiting .bempty')?.textContent,cards:document.querySelectorAll('#col-waiting .card').length,first:document.querySelector('#board > .bcol')?.id})`);
  check("A7", "nothing waits: the badge is hidden; the Waiting column stays first with '0' and 'Nothing waits on you. The team is working.'",
    eq(a7, { badge: false, h1: "Nothing waits on you", head: "Waiting on you 0", empty: "Nothing waits on you.The team is working.", cards: 0, first: "col-waiting" }), a7);

  // A8: the ledger changes while the UI is open → one banner line per change at the next refresh, waiting first; Got it dismisses it
  await go("theme=light");
  await setFile("work/009-two-next/tasks.md", `f.text=f.text.replace("| Explore | architect |  | NEXT |","| Explore | architect |  | done |")`);
  await setFile("work/008-idle/tasks.md", `f.text=f.text.replace("| todo |","| done |")`);
  await setFile("work/002-working/tasks.md", `f.text=f.text.replace("| NEXT |","| done |").replace("todo (next after 2)","NEXT")`);
  await b.ev(`Object.assign(window.__ELEVEN_TEST_FILES__,{"work/016-new/brief.md":{text:"# Brief: New item\\n\\nStatus: approved\\n",mtime:Date.now()}})`);
  const a8ms = await b.waitFor(`!document.getElementById('banner').hidden&&JSON.parse(document.getElementById('__eleven_test_out').textContent).board.banner.length===4`, 8000);
  const a8 = await b.ev(`({lines:JSON.parse(document.getElementById('__eleven_test_out').textContent).board.banner,role:document.getElementById('banner').getAttribute('role'),
    text:document.querySelector('#banner .b-txt').textContent.replace(/\\s+/g,' ').trim(),inBars:!!document.getElementById('banner').closest('.bars')})`);
  check("A8", `a live change shows one line per change at the next refresh, waiting first, then Done, at most 3 + 'and n more' (${a8ms} ms)`,
    a8ms >= 0 && eq(a8.lines, ["009 waits on you", "008 moved to Done", "002 is now with qa", "016 is new"]) && a8.role === "status" && a8.inBars &&
    /^Since you last looked \(\d\d:\d\d\): 009 waits on you · 008 moved to Done · 002 is now with qa and 1 more$/.test(a8.text), a8);
  await b.click("#bannerOk"); await sleep(200);
  const a8ok = await b.ev(`[document.getElementById('banner').hidden,JSON.parse(localStorage.getItem(${JSON.stringify(SEEN)})||"null")?.items?.["009-two-next"]?.[0],document.activeElement?.id]`);
  check("A8", "'Got it' hides the banner and makes the current states the new baseline", eq(a8ok, [true, "waiting", "homeH"]), a8ok);
  // survives a reload: a stored baseline from "earlier" (001 was with qa; 002 was with the architect), built on the fresh fixture
  await go("theme=light");
  await b.ev(`(()=>{const v={at:Date.now()-3600e3,items:{}};for(const it of S.model.items)v.items[it.id]=[it.state,it.state==="working"?it.chip.replace("Working · ",""):""];
    v.items["001-done"]=["working","qa"];v.items["002-working"]=["working","architect"];localStorage.setItem(${JSON.stringify(SEEN)},JSON.stringify(v))})()`);
  const bannerNow = async () => b.ev(`document.getElementById('banner').hidden?null:document.querySelector('#banner .b-txt').textContent.replace(/\\s+/g,' ').replace(/\\(.*?\\)/,'(t)').trim()`);
  const a8r = [];
  await go("theme=light"); a8r.push(await bannerNow());
  await go("theme=light&file=" + encodeURIComponent("work/002-working/notes.md")); a8r.push(await bannerNow());
  await go("theme=light"); a8r.push(await bannerNow());
  await b.click("#bannerOk"); await sleep(200);
  await go("theme=light"); a8r.push(await bannerNow());
  check("A8", "the banner survives a reload until 'Got it' (it shows on the board only); after 'Got it' a reload shows none",
    eq(a8r, ["Since you last looked (t): 001 moved to Done · 002 is now with frontend", null, "Since you last looked (t): 001 moved to Done · 002 is now with frontend", null]), a8r);

  // A1 (Done): the last 3 by number + "Show all n done"; the header always shows the full count
  await b.ev(`Object.assign(window.__ELEVEN_TEST_FILES__,{"work/016-done/tasks.md":{text:"| # | Task | Role | Status |\\n|---|---|---|---|\\n| 1 | X | qa | done |\\n",mtime:Date.now()},
    "work/017-done/tasks.md":{text:"| # | Task | Role | Status |\\n|---|---|---|---|\\n| 1 | Y | qa | done |\\n",mtime:Date.now()}})`);
  await b.waitFor(`!!document.querySelector('#col-done [data-doneall]')`, 8000);
  const doneCol = `[document.querySelector('#bh-done').textContent.replace(/\\s+/g,' ').trim(),[...document.querySelectorAll('#col-done .card')].map((c)=>c.dataset.item),document.querySelector('#col-done .showall')?.textContent||null]`;
  const d1 = await b.ev(doneCol);
  await b.click("#col-done [data-doneall]"); await sleep(200);
  const d2 = await b.ev(doneCol);
  await b.click("#col-done [data-doneall]"); await sleep(200);
  const d3 = await b.ev(doneCol);
  check("A1", "Done: 5 done items show the 3 highest numbers and 'Show all 5 done' (header 'Done 5'); Show all lists 5, 'Show the last 3' folds back",
    eq(d1, ["Done 5", ["017-done", "016-done", "015-cancelled-last"], "Show all 5 done"]) &&
    eq(d2, ["Done 5", ["017-done", "016-done", "015-cancelled-last", "013-closed-history", "001-done"], "Show the last 3"]) && eq(d3, d1), { d1, d2, d3 });

  // A11: WCAG AA (4.5:1) for every new text on the board, banner, badge and filter, light and dark; state colours stay distinct
  const CONTRAST = `(()=>{const P=(c)=>{let m=c.match(/rgba?\\(([^)]+)\\)/);if(m){const p=m[1].split(/[\\s,\\/]+/).filter(Boolean).map(Number);return [p[0],p[1],p[2],p[3]??1]}
      m=c.match(/color\\(srgb ([^)]+)\\)/);if(m){const p=m[1].split(/[\\s\\/]+/).filter(Boolean).map(Number);return [p[0]*255,p[1]*255,p[2]*255,p[3]??1]}return null};
    const bg=(el)=>{const L=[];for(let e=el;e;e=e.parentElement){const c=P(getComputedStyle(e).backgroundColor);if(c&&c[3]>0){L.push(c);if(c[3]>=1)break}}
      let r=[255,255,255];for(const c of L.reverse())r=r.map((v,i)=>c[i]*c[3]+v*(1-c[3]));return r};
    const lum=(c)=>{const f=(v)=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(c[0])+.7152*f(c[1])+.0722*f(c[2])};
    const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
    const sel='#board .bhead span, #board .c-title, #board .c-title .id, #board .sent, #board .tag, #board .bempty, #board .bempty b, #board .showall, #board .warnline, #fstat, #nomatch, #waitBtn, #banner .b-txt, #banner .b-more, #banner .btn, .jump button, #filterIn';
    return [...document.querySelectorAll(sel)].filter((e)=>e.getClientRects().length&&e.textContent.trim()!==''||e.id==='filterIn').map((e)=>{const c=P(getComputedStyle(e).color);
      return {el:e.tagName+'.'+(e.className.baseVal??e.className)+(e.closest('.card')?'@'+e.closest('.card').dataset.item:''),r:Math.round(ratio(c,bg(e))*100)/100}})})()`;
  const a11 = {};
  for (const theme of ["light", "dark"]) {
    for (const [w, h, m] of [[1280, 900, false], [390, 844, true]]) {
      await b.viewport(w, h, m);
      await b.ev(`(()=>{const v=JSON.parse(localStorage.getItem(${JSON.stringify(SEEN)})||"null");if(!v)return;v.items["001-done"]=["working","qa"];localStorage.setItem(${JSON.stringify(SEEN)},JSON.stringify(v))})()`);
      await go("theme=" + theme);
      await b.ev(`Object.assign(window.__ELEVEN_TEST_FILES__,${JSON.stringify(Object.fromEntries(["016", "017", "018", "019"].map((n) => [`work/${n}-done/tasks.md`, { text: "| # | Task | Role | Status |\n|---|---|---|---|\n| 1 | X | qa | done |\n", mtime: 1 }])))})`);
      await b.waitFor(`!!document.querySelector('#col-done .showall')&&!document.getElementById('banner').hidden`, 8000);
      const all = await b.ev(CONTRAST);
      for (const q of ["zz-nomatch", "front"]) { await typeFilter(q); all.push(...await b.ev(CONTRAST)); }   // no match; "No match here." columns
      await typeFilter("");
      await b.ev(`for(const k of Object.keys(window.__ELEVEN_TEST_FILES__))if(/^work\\/(003|004|005|006|011)-/.test(k))delete window.__ELEVEN_TEST_FILES__[k]`);
      await b.waitFor(`!!document.querySelector('#col-waiting .bempty b')`, 8000);
      all.push(...await b.ev(CONTRAST));   // "Nothing waits on you."
      a11[`${theme} ${w}`] = { n: all.length, low: all.filter((x) => !(x.r >= 4.5)), min: Math.min(...all.map((x) => x.r)) };
    }
  }
  await b.viewport(1280, 900);
  check("A11", `every board, badge, banner, filter and jump-strip text meets 4.5:1 against what it is painted on, light and dark, at 1280 and 390 px (lowest: ${Object.entries(a11).map(([k, x]) => k + " " + x.min).join(", ")})`,
    Object.values(a11).every((x) => x.n > 40 && x.low.length === 0), a11);

  // A10: 390 px: stacked columns in order, every card reachable, a jump strip of 44 px count chips, badge in the top bar
  await b.viewport(390, 844, true);
  await go("theme=light");
  const a10 = await b.ev(`(()=>{const cols=${BOARD};const j=[...document.querySelectorAll('#jump button')];const w=document.getElementById('waitBtn').getBoundingClientRect();
    const clip=[...document.querySelectorAll('#board .tag, #board .bhead, #jump button, #waitBtn, #banner .btn')].filter((e)=>e.getClientRects().length&&e.scrollWidth>e.clientWidth+1).map((e)=>e.textContent);
    return {cols,jump:j.map((b)=>[b.textContent.replace(/\\s+/g,' ').trim(),Math.round(b.getBoundingClientRect().height)>=44]),jumpShown:!!j[0]?.offsetParent,
      badge:[Math.round(w.height),document.querySelector('#waitBtn .n').textContent,w.right<=390],clip,cardsShown:[...document.querySelectorAll('#board .card')].filter((c)=>c.getBoundingClientRect().width>300).length}})()`);
  await shot("phone-board");
  const colAt = (k) => `(()=>{const p=document.getElementById('pane'),c=document.getElementById('col-${k}').getBoundingClientRect(),pr=p.getBoundingClientRect();return [Math.round(c.top-pr.top),Math.round(c.bottom-pr.top),Math.round(p.clientHeight),p.scrollTop>0]})()`;
  await b.click('#jump [data-jump="working"]'); await sleep(300);
  const jt = await b.ev(colAt("working"));
  await b.click('#jump [data-jump="done"]'); await sleep(300);
  const jd = await b.ev(colAt("done"));
  const a10j = jt[0] >= 0 && jt[0] < 40 && jt[3] && jd[0] >= 0 && jd[1] <= jd[2] && jd[3];   // a middle column scrolls to the top; the last one fully into view
  check("A10", `390 px: the 4 columns stack in order (Waiting first), all ${N_ITEMS} cards full width, no text clipped in tags, heads, strip or badge`,
    eq(a10.cols.map((c) => c.id), ["col-waiting", "col-working", "col-todo", "col-done"]) && a10.cols.every((c, i) => c.vis && c.left === a10.cols[0].left && (!i || c.top > a10.cols[i - 1].top)) &&
    a10.cardsShown === N_ITEMS && a10.clip.length === 0, a10);
  check("A10", "390 px: a jump strip of 4 count chips (≥ 44 px tall) scrolls to its column; the badge is a 44 px '5' in the top bar",
    a10.jumpShown && eq(a10.jump, [["Waiting on you 5", true], ["Working 7", true], ["To do 2", true], ["Done 3", true]]) && a10j && eq(a10.badge, [44, "5", true]), { a10, jt, jd });
  await b.viewport(1280, 900);

  // A12: read-only. No control can write to the ledger; the only browser storage is this device's settings and the banner baseline.
  const a12 = { writes: [...ui.matchAll(/createWritable|removeEntry|showSaveFilePicker|mode:\s*["']readwrite["']/g)].map((m) => m[0]),
    pickers: [...ui.matchAll(/(?:showDirectoryPicker|requestPermission|queryPermission)\(\{[^}]*mode:\s*"(\w+)"/g)].map((m) => m[1]),
    storage: await b.ev(`Object.keys(localStorage).filter((k)=>!/^eleven-(theme|open|since:(test|fsa|local):.+)$/.test(k))`) };
  check("A12", "read-only: no file-writing API anywhere in the UI, every folder permission asks for 'read', and localStorage holds only eleven-theme / eleven-open / eleven-since:<source>:<folder id>",
    a12.writes.length === 0 && a12.pickers.length >= 3 && a12.pickers.every((m) => m === "read") && a12.storage.length === 0, a12);
  await b.ev(`localStorage.removeItem(${JSON.stringify(SEEN)})`);

  // ------------------------------------------------------------ B3: live update keeps a text selection in the reader
  await go("theme=light&file=" + encodeURIComponent("work/002-working/notes.md"));
  await b.ev(`(()=>{const p=[...document.querySelectorAll('.doc p')].find((p)=>p.textContent.includes('SELECT-ME'));const r=document.createRange();r.selectNodeContents(p);getSelection().removeAllRanges();getSelection().addRange(r)})()`);
  await b.ev(`document.getElementById('pane').scrollTop=0`);
  await setFile("work/002-working/notes.md", `f.text+="\\n\\nLIVE-END-MARKER\\n"`);
  const ms2 = await b.waitFor(`document.querySelector('.doc')?.textContent.includes('LIVE-END-MARKER')`, 8000);
  const sel = await b.ev(`getSelection().toString()`);
  check("B3", `reader keeps the text selection when the open file changes (${ms2} ms)`, ms2 >= 0 && sel.includes("SELECT-ME"), { ms2, sel });

  // ------------------------------------------------------------ B1: hostile Markdown
  await go("theme=light&file=" + encodeURIComponent("work/011-attack/notes.md"));
  await b.waitFor(`document.body.textContent.includes('AFTER-ATTACK-MARKER')`);
  await sleep(1200);
  await shot("attack-notes");
  const b1 = await b.ev(`(()=>{const v=document.getElementById('view');const m=[...v.querySelectorAll('div')].find((d)=>d.textContent.trim()==='CLASS-ID-STYLE-MARKER');return {
    forbidden:[...v.querySelectorAll('.doc :is(style,link,form,input:not([type=checkbox][disabled]),textarea,select,button:not(.imgoff),iframe,object,embed,video,audio,source,image,svg,math)')].map((e)=>e.tagName),
    topBg:getComputedStyle(document.querySelector('.top')).backgroundColor,
    markerAttrs:m?[...m.attributes].map((a)=>a.name):'missing',
    bgAttr:[...v.querySelectorAll('[background],[poster],[srcset],[style]')].length,
    pixelBtn:!!v.querySelector('button.imgoff[data-src="https://example.com/eleven-test-pixel.png"]'),
    imgs:[...v.querySelectorAll('img')].map((i)=>i.getAttribute('src')),
    handlers:[...v.querySelectorAll('*')].filter((e)=>[...e.attributes].some((a)=>/^on/i.test(a.name))).length,
    jsHrefs:[...v.querySelectorAll('a')].filter((a)=>/javascript:/i.test(a.getAttribute('href')||'')).length,
    paneOk:document.getElementById('pane').id==='pane'&&document.querySelectorAll('#pane').length===1}})()`);
  check("B1", "no style/form/input/button/iframe/object/embed/media left in the doc", b1.forbidden.length === 0, b1.forbidden);
  check("B1", "a <style> in a ledger file can't restyle the UI", b1.topBg !== "rgb(255, 0, 0)", b1.topBg);
  check("B1", "class/id/style/data-* from a ledger file are stripped", eq(b1.markerAttrs, []) && b1.bgAttr === 0 && b1.paneOk, b1);
  check("B1", "remote image becomes a click-to-load button; no <img> with a src", b1.pixelBtn && b1.imgs.length === 0, b1);
  const remote = b.requests().filter((u) => u.includes("eleven-test-"));
  check("B1", "no request to any remote resource named in the file", remote.length === 0, remote);
  check("C7", "no on* handlers or javascript: links survive", b1.handlers === 0 && b1.jsHrefs === 0, b1);

  // ------------------------------------------------------------ B2: links never navigate the app
  const LINKS = "theme=light&file=" + encodeURIComponent("work/011-attack/links.md");
  await go(LINKS);
  const startUrl = await b.ev(`location.href`);
  for (const [text, msg] of [["missing", "missing.md isn't in this folder."], ["mail", "This link can't be opened here."], ["file", "This link can't be opened here."]]) {
    await b.ev(`document.getElementById('toast')&&(document.getElementById('toast').hidden=true)`);
    const clicked = await clickEl(link(text));
    await sleep(700);
    const r = await b.ev(`({url:location.href,toast:document.getElementById('toast')&&!document.getElementById('toast').hidden?document.getElementById('toast').textContent:null})`).catch((e) => ({ url: "error: " + e.message }));
    check("B2", `click on '${text}' link: app stays, notice shown`, clicked && r.url === startUrl && r.toast === msg, { clicked, ...r });
    if (r.url !== startUrl) await go(LINKS);
  }
  const ext = await b.ev(`(()=>{const a=${link("external")};return a&&{href:a.getAttribute('href'),target:a.target,rel:a.rel}})()`);
  await clickEl(link("external"));
  let newTab = false;
  for (let i = 0; i < 30 && !newTab; i++) { newTab = (await b.tabs()).some((t) => t.url.includes("eleven-test-external")); if (!newTab) await sleep(100); }
  const urlAfterExt = await b.ev(`location.href`);
  check("B2", "external https link opens a new tab (noopener), app stays",
    ext && ext.target === "_blank" && /noopener/.test(ext.rel) && newTab && urlAfterExt === startUrl, { ext, newTab, urlAfterExt });
  await b.closeOtherTabs();
  await clickEl(link("ledger"));
  await sleep(400);
  const led = await b.ev(`[S.view.path,location.href.split('#')[0]===${JSON.stringify(startUrl.split("#")[0])}]`).catch((e) => String(e));
  check("B2", "link to a ledger file opens it in the reader", eq(led, ["work/002-working/notes.md", true]), led);

  // ------------------------------------------------------------ C5: .html files in a sandbox
  await go("theme=light&file=" + encodeURIComponent("work/002-working/design/mock.html"));
  const fr = await b.ev(`(()=>{const f=document.querySelector('#framebox iframe');return f&&[f.getAttribute('sandbox'),f.src.slice(0,5)]})()`);
  check("C5", ".html opens in <iframe sandbox=\"allow-scripts\"> from a blob", eq(fr, ["allow-scripts", "blob:"]), fr);
  await go("theme=light&file=" + encodeURIComponent("work/011-attack/evil.html"));
  await b.waitFor(`!!window.__evil`, 4000);
  const evil = await b.ev(`[window.__evil,window.__xss]`);
  check("C5", "hostile .html runs but can't reach the UI", evil[0]?.ran === true && evil[0]?.parentDoc === "blocked" && evil[0]?.ls === "blocked" && evil[1] === null, evil);

  // ------------------------------------------------------------ M1 option B: a ledger .html mockup keeps its JavaScript
  await go("theme=light&file=" + encodeURIComponent("work/002-working/design/mock.html"));
  const ifr = await b.ev(`(()=>{const f=document.querySelector('#framebox iframe');const r=f.getBoundingClientRect();return {csp:f.getAttribute('csp'),sandbox:f.getAttribute('sandbox'),x:r.x+1,y:r.y+1}})()`);
  const btn = (await b.evFrame(`(()=>{const r=document.getElementById('b').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`))?.value;
  if (btn) await b.clickAt(ifr.x + btn[0], ifr.y + btn[1]);
  const clicked = await b.waitFor(`window.__msgs.some((m)=>m&&m.mock==="clicked")`, 3000);
  const inFrame = (await b.evFrame(`[document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content,document.compatMode,document.getElementById('b')?.textContent]`))?.value;
  const FRAME_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:";
  check("M1", "a ledger .html mockup keeps its JavaScript (CEO option B): a real click inside the frame runs its handler", clicked >= 0 && inFrame?.[2] === "pressed", { btn, clicked, inFrame });
  check("M2", "iframe csp attribute = the no-network policy, and the same policy is written at the top of the blob (standards mode kept)",
    ifr.csp === FRAME_CSP && ifr.sandbox === "allow-scripts" && eq(inFrame?.slice(0, 2), [FRAME_CSP, "CSS1Compat"]), { ifr, inFrame });

  // ------------------------------------------------------------ M2: a hostile ledger .html gets no network
  hits.length = 0;
  await go("theme=light&file=" + encodeURIComponent("work/011-attack/net.html"));
  const ran = await b.waitFor(`window.__msgs.some((m)=>m&&m.net==="ran")`, 5000);
  const left = await b.waitFor(`!!document.getElementById('frameLeft')`, 4000);   // it tries to navigate itself away after 300 ms
  await sleep(1200);   // give every other attempt time to land
  const frames = await b.frames();
  check("M2", "hostile .html: its script runs, but no request reaches the network (fetch, POST, beacon, WebSocket, XHR, img, CSS, font, script, sub-frame, self-navigation)",
    ran >= 0 && hits.length === 0, { ran, hits });
  check("M2", "its self-navigation is stopped and explained ('This file tried to open a web page.'); no remote frame ever loads",
    left >= 0 && !frames.some((u) => u.startsWith(REMOTE)), { left, frames });
  await shot("net-html");

  // ------------------------------------------------------------ B6: RTL + paths with spaces / non-ASCII
  await go("theme=light&file=" + encodeURIComponent("work/010-arabic/notes.md"));
  await shot("arabic-notes");
  const b6 = await b.ev(`(()=>{const ps=[...document.querySelectorAll('.doc p')];const ar=ps.find((p)=>/[\\u0600-\\u06FF]{4}/.test(p.textContent)&&!/English/.test(p.textContent)),en=ps.find((p)=>/English/.test(p.textContent));
    const refs=(p)=>[...document.querySelectorAll('.doc a.ref')].filter((a)=>a.dataset.path===p).length;
    return {ar:[ar?.getAttribute('dir'),ar?.matches(':dir(rtl)')],en:en?.matches(':dir(ltr)'),h1:document.querySelector('.doc h1')?.matches(':dir(rtl)'),spaces:refs('work/010-arabic/my notes.md'),arabic:refs('work/010-arabic/ملف.md')}})()`);
  check("B6", "Arabic paragraph and heading render RTL (dir=auto), English stays LTR", eq(b6.ar, ["auto", true]) && b6.en && b6.h1, b6);
  check("B6", "'my notes.md' (link + code span) and 'ملف.md' (code + prose) become reader links", b6.spaces >= 2 && b6.arabic >= 2, b6);

  // ------------------------------------------------------------ C4: work graph
  await go("theme=light&graph");
  await shot("graph");
  const g = (await out()).workGraph;
  const gi = (id) => g.items.find((i) => i.id === id);
  const g002 = ["#1 architect [done] -> 01 · architect, notes-a", "#2 frontend [working] -> mock.html, 0001 · sample", "#3 qa [todo] -> -"];
  check("C4", "graph: 002 tasks, colours and outputs", eq(gi("002-working")?.tasks, g002), gi("002-working")?.tasks);
  check("C4", "graph: 003 user NEXT is 'waiting', report 01 belongs to task 1",
    eq(gi("003-waiting")?.tasks, ["#1 product [done] -> 01 · product", "#2 user [waiting] -> -"]), gi("003-waiting")?.tasks);
  check("C4", "graph: brief/tasks/notes and unclaimed files are item files", eq(gi("002-working")?.itemFiles, ["brief", "tasks", "notes", "inner"]), gi("002-working")?.itemFiles);
  check("C4", "graph: 016 sent back to task 2: task 1 done, 2 working, 3 and 4 to do, each first report still on its task",
    eq(gi("016-sent-back")?.tasks, ["#1 architect [done] -> 01 · architect", "#2 backend [working] -> 02 · backend", "#3 qa [todo] -> 03 · qa", "#4 user [todo] -> -"]), gi("016-sent-back")?.tasks);
  check("C4", "graph: decision nobody names is listed", eq(g.decisionsLeft, ["decisions/archive/0002-old.md"]), g.decisionsLeft);
  check("B6", "graph: 'my notes.md' and 'ملف.md' named in a row are task outputs", eq(gi("010-arabic")?.tasks, ["#1 writer [working] -> ملف, my notes"]), gi("010-arabic")?.tasks);
  const drawn = await b.ev(`[document.querySelectorAll('#gNodes .k-task').length,!!document.querySelector('#gNodes [data-key="t:002-working:2"].k-working'),!!document.querySelector('#gNodes [data-key="t:003-waiting:2"].k-waiting')]`);
  check("C4", "graph: task nodes drawn with status classes", drawn[0] > 0 && drawn[1] && drawn[2], drawn);

  // ------------------------------------------------------------ N1c: every graph node shows its status by class, label and colour (light + dark)
  const KIND_LOOK = { waiting: ["--warn", "--warn", "--warn-soft"], working: ["--accent", "--accent", "--accent-soft"], todo: ["--muted", "--border", "--panel"],
    done: ["--ok", null, "--panel"], progress: ["--accent", "--accent", "--panel"], blocked: ["--danger", "--danger", "--panel"] };
  const ITEM_LOOK = { waiting: ["--warn", "Waiting on you"], working: ["--accent-ink", "Working"], done: ["--ok-ink", "Done"], idle: ["--muted", "Waiting for the CTO"], new: ["--muted", "Not started"] };
  const ITEM_BAR = { waiting: "--warn", working: "--accent", done: "--ok", idle: "--muted", new: "--muted" };
  for (const theme of ["light", "dark"]) {
    if (theme !== "light") await go("theme=dark&graph");
    const gl = await b.ev(`(()=>{const tok=${TOK};const T=Object.fromEntries(["--warn","--warn-soft","--accent","--accent-soft","--accent-ink","--muted","--border","--panel","--ok","--ok-ink","--danger"].map((v)=>[v,tok(v)]));
      const kinds=Object.fromEntries(workModel().items.flatMap((x)=>x.tasks.map((t)=>[t.key,t.kind])));
      return {T,kinds,tasks:[...document.querySelectorAll('#gNodes .k-task')].map((g)=>({key:g.dataset.key,cls:g.getAttribute('class'),dot:getComputedStyle(g.querySelector('.gdot')).color,
          stroke:getComputedStyle(g.querySelector('.gbox')).stroke,fill:getComputedStyle(g.querySelector('.gbox')).fill})),
        items:[...document.querySelectorAll('#gNodes .k-item')].map((g)=>({key:g.dataset.key,cls:g.getAttribute('class'),label:g.querySelector('.gt.st')?.textContent,
          bar:getComputedStyle(g.querySelector('.gsbar')).fill,ink:getComputedStyle(g.querySelector('.gt.st')).fill}))}})()`);
    const bad = [];
    const T = gl.T;
    for (const t of gl.tasks) {
      const k = gl.kinds[t.key], [d, st, fi] = KIND_LOOK[k] || [];
      if (!k || t.cls !== `gnode k-task k-${k}` || (d && t.dot !== T[d]) || (st && t.stroke !== T[st]) || (fi && t.fill !== T[fi])) bad.push({ want: [k, T[d], T[st], T[fi]], got: t });
    }
    for (const n of gl.items) {
      const st = want[n.key.slice(2)]?.[0], [inkV, label] = ITEM_LOOK[st] || [];
      if (!st || n.cls !== `gnode k-item s-${st}` || !n.label?.startsWith(label) || n.bar !== T[ITEM_BAR[st]] || n.ink !== T[inkV]) bad.push({ want: [st, label, T[ITEM_BAR[st]]], got: n });
    }
    const fixed = { "t:002-working:1": "done", "t:002-working:2": "working", "t:002-working:3": "todo", "t:003-waiting:2": "waiting", "t:004-prose-q:1": "waiting", "t:009-two-next:1": "working" };
    const wrongKind = Object.entries(fixed).filter(([key, k]) => !gl.tasks.some((t) => t.key === key && t.cls.endsWith(" k-" + k)));
    const dots = ["waiting", "working", "todo"].map((k) => gl.tasks.find((t) => t.cls.endsWith(" k-" + k))?.dot);
    check("N1", `${theme}: every task and item node in the graph shows its status by class, label and colour; waiting, working and to-do differ`,
      gl.tasks.length >= 10 && gl.items.length === 17 && bad.length === 0 && wrongKind.length === 0 && new Set(dots).size === 3 && !dots.includes(undefined), { bad, wrongKind, dots, n: [gl.tasks.length, gl.items.length] });
  }

  // ------------------------------------------------------------ S1 (003 B1): status is never colour only. Every status draws its own glyph,
  // the same shape on Home cards, tree dots, graph task nodes and the legend; no two statuses share one; glyphs are aria-hidden, ≥ 10 px,
  // and the status word is in text or an accessible label. Task kinds the fixture lacks (in progress, blocked) are drawn with the real drawNode.
  const LEGEND_KINDS = ["done", "working", "waiting", "progress", "todo", "blocked"];
  const GLYPH_OF = { done: "done", working: "working", waiting: "waiting", progress: "progress", todo: "todo", blocked: "blocked", idle: "progress", new: "todo" };
  const SIG = `((svg)=>{if(!svg)return null;const r=svg.getBoundingClientRect();let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
    for(const c of svg.children){try{const q=c.getBBox();if(q.width||q.height){x0=Math.min(x0,q.x);y0=Math.min(y0,q.y);x1=Math.max(x1,q.x+q.width);y1=Math.max(y1,q.y+q.height)}}catch(e){}}
    return {glyph:svg.getAttribute("data-glyph"),shape:svg.innerHTML.replace(/\\s+/g," ").trim(),hidden:svg.getAttribute("aria-hidden"),px:Math.min(r.width,r.height),
      units:+svg.getAttribute("width")||null,ink:x1>x0?Math.max(x1-x0,y1-y0):0}})`;
  await go("theme=light");
  // 007: on the board the state glyph sits on each column head (and on the To do tags, which name idle vs not started)
  const s1home = await b.ev(`(()=>{const sig=${SIG};return {
    cards:[...document.querySelectorAll('#board .bhead')].map((h)=>({st:h.closest('.bcol').id.slice(4),word:h.textContent.trim(),...sig(h.querySelector('svg'))}))
      .concat([...document.querySelectorAll('#board .tag.status')].map((t)=>({st:t.closest('.card').className.match(/s-(\\w+)/)?.[1],word:t.textContent.trim(),...sig(t.querySelector('svg'))}))),
    tree:[...document.querySelectorAll('#tree .sdot')].map((d)=>({st:d.className.match(/s-(\\w+)/)?.[1],word:d.getAttribute('role')==='img'?d.getAttribute('aria-label'):'',...sig(d.querySelector('svg'))}))}})()`);
  await go("theme=light&graph");
  const s1graph = await b.ev(`(()=>{const sig=${SIG};const kinds=${JSON.stringify(LEGEND_KINDS)};
    const legend=[...document.querySelectorAll('#legend .lk')].map((s)=>({st:s.className.match(/lk-(\\w+)/)?.[1],word:s.textContent.trim(),...sig(s.querySelector('svg'))}));
    const task=(g)=>({st:g.getAttribute('class').match(/k-task k-(\\w+)/)?.[1],word:g.getAttribute('aria-label')||'',tip:g.querySelector('title')?.textContent||'',...sig(g.querySelector('.gdot'))});
    const real=[...document.querySelectorAll('#gNodes .k-task')].map(task);
    const tmp=document.createElementNS("http://www.w3.org/2000/svg","g");document.getElementById('gNodes').append(tmp);
    kinds.forEach((k,i)=>drawNode({kind:"task",key:"t:s1:"+k,x:0,y:i*60,w:240,h:46,t:{n:String(i+1),role:"qa",text:"Glyph check",status:"",kind:k}},tmp));
    const synth=[...tmp.querySelectorAll('.k-task')].map(task);tmp.remove();
    return {legend,real,synth}})()`);
  const WORD = { done: "Done", working: "Working", waiting: "Waiting on you", progress: "In progress", todo: "To do", blocked: "Blocked" };
  const s1all = [...s1home.cards.map((x) => ["card", x]), ...s1home.tree.map((x) => ["tree", x]), ...s1graph.legend.map((x) => ["legend", x]),
    ...s1graph.real.map((x) => ["graph", x]), ...s1graph.synth.map((x) => ["graph-synth", x])];
  const s1bad = s1all.filter(([where, x]) => {
    const g = GLYPH_OF[x.st];
    const sizeOk = where.startsWith("graph") ? x.units >= 10 : x.px >= 10;
    const wordOk = where.startsWith("graph") ? x.word.endsWith("Status: " + WORD[x.st]) && x.tip.includes("Status: " + WORD[x.st]) : !!x.word;
    return !g || x.glyph !== g || x.hidden !== "true" || !x.shape || x.ink < 5 || !sizeOk || !wordOk;
  });
  const shapeOf = {};
  for (const [, x] of s1all) if (x.glyph) (shapeOf[x.glyph] ||= new Set()).add(x.shape);
  const mixed = Object.entries(shapeOf).filter(([, v]) => v.size !== 1).map(([k]) => k);
  const shapes = LEGEND_KINDS.map((k) => [...(shapeOf[k] || [])][0]);
  const covered = (list) => [...new Set(list.map((x) => x.st))].sort().join(",");
  check("S1", "every status has its own glyph (check, ringed dot, !, half circle, hollow circle, ×) on board column heads and To do tags, tree, graph tasks and legend; no two statuses share one; aria-hidden, ≥ 10 px, status word in text or label",
    s1bad.length === 0 && mixed.length === 0 && new Set(shapes).size === 6 && !shapes.includes(undefined) && !shapes.includes("") &&
      covered(s1home.cards) === "done,idle,todo,waiting,working" && covered(s1home.tree) === "done,idle,waiting,working" &&
      covered(s1graph.legend) === [...LEGEND_KINDS].sort().join(",") && covered(s1graph.synth) === covered(s1graph.legend) && s1graph.real.length >= 10,
    { bad: s1bad.slice(0, 6), mixed, distinct: new Set(shapes).size, cards: covered(s1home.cards), legend: covered(s1graph.legend), synth: covered(s1graph.synth), real: s1graph.real.length });

  // ------------------------------------------------------------ N1b: real graph interactions (1280 px: left-to-right, pan/zoom, Fit, collapse, clicks)
  await go("theme=light&graph");
  const tf = () => b.ev(`document.getElementById('gvp').getAttribute('transform')`);
  const box = await b.ev(`(()=>{const r=document.getElementById('gsvg').getBoundingClientRect();return [G.mode,r.x+r.width/2,r.y+r.height/2]})()`);
  const t0 = await tf();
  await b.wheel(box[1], box[2], 0, 120);
  await b.wheel(box[1], box[2], 0, -250, 2);   // ctrl+wheel = zoom
  await b.drag(box[1] - 200, box[2] + 150, box[1] - 120, box[2] + 100);
  await sleep(150);
  const t1 = await tf();
  await b.click("#gFit");
  await sleep(250);
  const t2 = await tf();
  check("N1", "graph: wheel, ctrl+wheel and drag move the view; Fit puts it back exactly", box[0] === "ltr" && t0 && t1 !== t0 && t2 === t0, { mode: box[0], t0, t1, t2 });

  const taskCount = () => b.ev(`document.querySelectorAll('#gNodes .k-task').length`);
  const n0 = await taskCount();
  await clickAtEl(`document.querySelector('#gNodes [data-toggle="002-working"] .gchevbg')`);
  await sleep(300);
  const col = await b.ev(`[document.querySelectorAll('#gNodes .k-task').length,document.querySelector('#gNodes [data-toggle="002-working"]')?.getAttribute('aria-expanded'),document.querySelector('#gNodes [data-key="i:002-working"] .gt.st')?.textContent,!!document.querySelector('#gNodes [data-key^="t:002-working:"]')]`);
  await clickAtEl(`document.querySelector('#gNodes [data-toggle="002-working"] .gchevbg')`);
  await sleep(300);
  const exp = await b.ev(`[document.querySelectorAll('#gNodes .k-task').length,document.querySelector('#gNodes [data-toggle="002-working"]')?.getAttribute('aria-expanded')]`);
  const doneLabel = await b.ev(`document.querySelector('#gNodes [data-key="i:001-done"] .gt.st')?.textContent`);
  check("N1", "graph: the chevron collapses an item (3 tasks hidden, aria-expanded=false, '· 3 tasks') and expands it again; done items start collapsed",
    eq(col, [n0 - 3, "false", "Working · 3 tasks", false]) && eq(exp, [n0, "true"]) && doneLabel === "Done · 6 tasks", { n0, col, exp, doneLabel });

  const clicks = [];
  for (const [key, fx, wantPath] of [["t:002-working:1", 0.5, "work/002-working/reports/01-architect.md"], ["t:002-working:3", 0.5, "work/002-working/tasks.md"],
    ["i:002-working", 0.75, "work/002-working/brief.md"], ["p", 0.6, "project.md"], ["f:decisions/0001-sample.md", 0.5, "decisions/0001-sample.md"],
    ["f:work/002-working/design/deep/inner.md", 0.5, "work/002-working/design/deep/inner.md"]]) {
    const ok = await clickAtEl(node(key), fx);
    await sleep(350);
    const [p, open] = await view();
    const ringed = await b.ev(`!!document.querySelector('#gNodes [data-key="${key}"].sel')`);
    clicks.push({ key, ok, p, open, ringed, pass: ok && p === wantPath && open && ringed });
  }
  check("N1", "graph: clicking a task opens its report (or tasks.md), an item its brief, the project project.md, a file itself; graph stays open and rings it",
    clicks.every((c) => c.pass), clicks.filter((c) => !c.pass));
  await b.ev(`document.querySelector('#gNodes [data-key="t:003-waiting:1"]').focus()`);
  await b.key("Enter");
  await sleep(300);
  check("N1", "graph: Enter on a focused task opens its report", (await view())[0] === "work/003-waiting/reports/01-product.md", await view());

  await b.viewport(1920, 1000);
  await go("theme=light&graph&file=" + encodeURIComponent("work/002-working/brief.md"));
  const split = await b.ev(`(()=>{const w=document.querySelector('.gwrap').getBoundingClientRect();const off=[...document.querySelectorAll('#gNodes [data-key]')].filter((g)=>{const r=g.getBoundingClientRect();
    return r.left<w.left-1||r.right>w.right+1||r.top<w.top-1||r.bottom>w.bottom+1}).map((g)=>g.dataset.key);return [document.getElementById('main').classList.contains('split'),G.mode,document.querySelectorAll('#gNodes [data-key]').length,off]})()`);
  await shot("graph-split-1920");
  check("N1", "1920 px split: reader + left-to-right graph, every node inside the graph box", split[0] && split[1] === "ltr" && split[2] > 20 && split[3].length === 0, split);
  await b.viewport(1280, 900);

  // ------------------------------------------------------------ M4: no inline SVG/MathML in docs
  await go("theme=light&file=" + encodeURIComponent("work/011-attack/svg.md"));
  const m4d = await b.ev(`(()=>{const c=document.querySelector('.crumbs').getBoundingClientRect();const top=document.elementFromPoint(c.x+10,c.y+c.height/2);const d=document.querySelector('.doc');
    return {doc:!!d,svg:d?d.querySelectorAll('svg,math,rect,text,mi').length:-1,marker:d?.textContent.includes('AFTER-SVG-MARKER'),crumbsOnTop:!!top?.closest('.crumbs'),
      err:!!document.querySelector('#view .state'),sw:[document.getElementById('pane').scrollWidth,document.getElementById('pane').clientWidth]}})()`);
  check("M4", "svg/math are removed from docs: nothing covers the breadcrumb, nothing is wider than the reader, the rest of the doc renders",
    m4d.doc && m4d.svg === 0 && m4d.marker && m4d.crumbsOnTop && !m4d.err && m4d.sw[0] <= m4d.sw[1], m4d);
  await go("theme=light&file=" + encodeURIComponent("work/011-attack/math.md"));
  const n4 = await b.ev(`(()=>{const d=document.querySelector('.doc');return [!!d&&d.textContent.includes('BEFORE-MATH'),!!d&&d.textContent.includes('AFTER-MATH-MARKER'),d?d.querySelectorAll('math,style,img').length:-1]})()`);
  check("M4", "an unclosed <style> inside <math> stays inert: no math/style/img left, text before it kept (what follows is still lost: QA N4, open)", eq(n4.filter((_, i) => i !== 1), [true, 0]), n4);

  // A render error is shown where it happened (the card), never as "Lost access" / "Paused" (M4 part 3).
  await go("theme=light");
  await b.ev(`(()=>{const o=mdInline;window.mdInline=(t)=>{if(/BOOM-MARKER/.test(t))throw new Error("test: render error");return o(t)}})()`);
  await setFile("work/002-working/tasks.md", `f.text=f.text.replace("Build \`design/mock.html\`","Build BOOM-MARKER \`design/mock.html\`")`);
  const boom = await b.waitFor(`document.querySelector('.card[data-item="002-working"]')?.textContent.includes('BOOM-MARKER')`, 8000);
  await sleep(2300);   // one more poll: the error must not flip the status either
  const m4e = await b.ev(`(()=>{const c=document.querySelector('.card[data-item="002-working"]');return {col:c?.closest('.bcol')?.id,role:c?.querySelector('.tag.role')?.textContent.trim(),warn:c?.querySelector('.warnline')?.textContent,
    sent:c?.querySelector('.sent').textContent,pill:document.querySelector('#pill .txt').textContent,lost:!!document.querySelector('.lostbar'),cards:document.querySelectorAll('.card').length}})()`);
  check("M4", "a render error in one card: that card shows its status (Working column, 'frontend') + a plain-text warning; the pill stays 'Live', no 'Lost access'",
    boom >= 0 && m4e.col === "col-working" && m4e.role === "frontend" && /Couldn't show this item's Markdown/.test(m4e.warn || "") && m4e.sent.includes("BOOM-MARKER") && m4e.pill === "Live" && !m4e.lost && m4e.cards === 17, m4e);

  // ------------------------------------------------------------ L3: heading ids can't clash with the UI's ids; anchors still work
  const IDS = "theme=light&file=" + encodeURIComponent("work/011-attack/ids.md");
  await go(IDS);
  const l3 = await b.ev(`["toast","gsvg","gvp","legend","pane","view","tree"].map((i)=>{const e=document.getElementById(i);return e?e.tagName+(e.closest('.doc')?"@doc":""):null}).concat([[...document.querySelectorAll('.doc :is(h1,h2)')].every((h)=>h.id.startsWith('h-'))])`);
  check("L3", "headings named toast/gsvg/gvp/legend/pane/view/tree don't take over the UI's ids (doc ids are h-…)", eq(l3, ["DIV", "svg", "g", "DIV", "DIV", "DIV", "DIV", true]), l3);
  await clickEl(link("missing"));
  await sleep(300);
  const l3t = await b.ev(`(()=>{const t=document.querySelector('.toast');return [t?.id,t&&!t.hidden,t?.textContent]})()`);
  check("L3", "the toast still works on that page", eq(l3t, ["toast", true, "missing.md isn't in this folder."]), l3t);
  const farTop = `(()=>{const h=document.getElementById('h-far-heading');return h?Math.round(h.getBoundingClientRect().top-document.getElementById('pane').getBoundingClientRect().top):null})()`;
  const before3 = await b.ev(farTop);
  await clickEl(link("jump"));
  await sleep(300);
  const after3 = await b.ev(farTop);
  await clickEl(link("bad anchor"));
  await sleep(200);
  check("L3", "an in-doc #anchor link still scrolls to its (prefixed) heading; a malformed #anchor does nothing", before3 > 900 && after3 >= 0 && after3 < 60 && (await view())[0] === "work/011-attack/ids.md", { before3, after3 });
  await go(IDS + "&at=far-heading");
  await sleep(200);
  const deep = await b.ev(farTop);
  await clickEl(link("cross"));
  await sleep(300);
  check("L3", "#at=<heading> deep links still land on the heading; file.md#anchor links still open the file", deep >= 0 && deep < 60 && (await view())[0] === "work/011-attack/links.md", { deep, view: await view() });

  // ------------------------------------------------------------ N2: task-list checkboxes
  await go("theme=light&file=" + encodeURIComponent("work/011-attack/checks.md"));
  await shot("checks");
  const n2 = await b.ev(`(()=>{const d=document.querySelector('.doc');const box=(i)=>[i.type,i.checked,i.disabled,[...i.attributes].map((a)=>a.name).sort().join(","),i.offsetWidth>0&&getComputedStyle(i).visibility==="visible"];
    return {list:[...d.querySelectorAll('li > input')].map(box),li:[...d.querySelectorAll('li')].map((l)=>[l.textContent.trim(),getComputedStyle(l).listStyleType]),
      others:[...d.querySelectorAll('input')].filter((i)=>!i.closest('li')).map(box),text:d.innerHTML.includes('TEXT-INPUT')}})()`);
  await clickAtEl(`document.querySelector('.doc li > input')`);
  await sleep(150);
  const stillChecked = await b.ev(`[...document.querySelectorAll('.doc li > input')].map((i)=>i.checked)`);
  check("N2", "'- [x]' and '- [ ]' render as disabled checkboxes, checked vs unchecked, no bullet; a click can't change them",
    eq(n2.list, [["checkbox", true, true, "checked,disabled,type", true], ["checkbox", false, true, "disabled,type", true]]) && eq(n2.li, [["CHECKED-ITEM", "none"], ["OPEN-ITEM", "none"]]) && eq(stillChecked, [true, false]), { n2, stillChecked });
  check("N2", "any other <input> is dropped; a raw checkbox keeps only type/disabled (no handlers, name, form or style)",
    !n2.text && eq(n2.others, [["checkbox", false, true, "disabled,type", true]]), n2);

  // ------------------------------------------------------------ M3: persist only the eleven/ folder handle
  const pickGo = async () => { await collect(); const t = await b.go(url.pathToFileURL(PICK).href + "#theme=light", "!!document.getElementById('cOpen')"); if (t < 0) throw new Error("connect screen did not load"); };
  const SPY = `window.saveHandle=(r)=>{window.__saved=r&&r.h?{h:r.h.name,name:r.name}:{bare:r&&r.name}}`;
  await pickGo();
  const copy = await b.ev(`[document.getElementById('cOpen').textContent.trim(),document.querySelector('.connect p').textContent.trim()]`);
  check("M3", "connect screen copy: 'Open the eleven folder'", eq(copy, ["Open the eleven folder", "Open the eleven folder in your project. Only that folder is read."]), copy);
  await b.ev(SPY);
  await b.click("#cOpen");
  await b.waitFor(`!!window.__saved`, 5000);
  const m3a = await b.ev(`({saved:window.__saved||null,folder:document.getElementById('folderBtn').textContent,cards:document.querySelectorAll('.card').length,
    outside:__touched.filter((p)=>!p.startsWith("acme/eleven/"))})`);
  check("M3", "picking the project folder: reads and saves only its eleven/ sub-folder (the project's other files are never listed or read)",
    eq(m3a, { saved: { h: "eleven", name: "acme" }, folder: "acme", cards: 1, outside: [] }), m3a);
  await pickGo();
  await b.ev(SPY + `;window.__pick="eleven"`);
  await b.click("#cOpen");
  await b.waitFor(`!!window.__saved`, 5000);
  check("M3", "picking the eleven folder itself: that folder is saved", eq(await b.ev(`window.__saved`), { h: "eleven", name: "eleven" }), await b.ev(`window.__saved`));
  await pickGo();
  await b.ev(SPY + `;window.__pick="none"`);
  await b.click("#cOpen");
  await b.waitFor(`!!document.getElementById('nlOpen')`, 5000);
  await sleep(300);
  const m3c = await b.ev(`[window.__saved||null,document.querySelector('.connect h1')?.textContent,document.getElementById('nlOpen')?.textContent]`);
  check("M3", "picking a folder with no ledger: nothing is saved; 'No eleven folder here.'", eq(m3c, [null, "No eleven folder here.", "Open the eleven folder"]), m3c);
  // F2 (QA reports/06-qa-2.md): a folder picked while the first one is still being read, or its id looked up, is never saved unscanned.
  // A gate holds the first folder's scan (or folderId) until the no-ledger folder is open, so the race is the same on every run.
  const HOLD_SCAN = `(()=>{const f=fsaSource;window.fsaSource=(...a)=>{window.fsaSource=f;const s=f(...a),sc=s.scan;s.scan=async()=>{const r=await sc.call(s);await new Promise((g)=>{window.__release=g});return r};return s}})()`;
  const HOLD_ID = `(()=>{const f=folderId;window.folderId=async(h)=>{window.folderId=f;await new Promise((g)=>{window.__release=g});return f(h)}})()`;
  const quickSwitch = async (hold) => {
    await pickGo();
    await b.ev(SPY + `;window.__pick="project";` + hold);
    await b.click("#cOpen");
    if ((await b.waitFor(`!!window.__release`, 5000)) < 0) return "the first folder was never held";
    await b.ev(`window.__pick="none";openFolder()`);
    await b.waitFor(`document.getElementById('folderBtn').textContent==="other"`, 5000);
    await b.ev(`window.__release()`);
    await b.waitFor(`!!document.getElementById('nlOpen')`, 5000);
    await sleep(300);
    return b.ev(`[window.__saved||null,document.querySelector('.connect h1')?.textContent||null,document.getElementById('folderBtn').textContent]`);
  };
  const f2scan = await quickSwitch(HOLD_SCAN), f2id = await quickSwitch(HOLD_ID);
  check("F2", "a folder with no ledger, picked while the first folder is still being read: nothing is saved; 'No eleven folder here.'",
    eq(f2scan, [null, "No eleven folder here.", "other"]), f2scan);
  check("F2", "a folder with no ledger, picked while the first folder's id is looked up: nothing is saved; 'No eleven folder here.'",
    eq(f2id, [null, "No eleven folder here.", "other"]), f2id);
  const wf = fs.readFileSync(path.join(HERE, "..", "..", ".github", "workflows", "pages.yml"), "utf8");
  const uses = [...wf.matchAll(/^\s*-?\s*uses:\s*(.+)$/gm)].map((m) => m[1].trim());
  check("M3", "Pages workflow: every action is pinned to a full commit SHA, with its tag in a comment", uses.length >= 4 && uses.every((u) => /^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+(\.\d+)*$/.test(u)), uses);

  // ------------------------------------------------------------ F1 (QA report 06): the banner baseline is per folder, not per folder name
  // Folder picker: real handles (the origin-private file system) behind a stubbed picker, two folders that are both web/eleven.
  await collect();
  await b.go(url.pathToFileURL(OPFS).href + "#theme=light", "!!document.getElementById('cOpen')");
  await b.ev(`(async()=>{const r=await navigator.storage.getDirectory();for await(const k of r.keys())await r.removeEntry(k,{recursive:true})})()`);
  for (const [p, t] of [["a/web/eleven/work/001-alpha/brief.md", BRIEF("Alpha")], ["b/web/eleven/work/001-gamma/brief.md", BRIEF("Gamma")]]) await opfsWrite(p, t);
  // an old per-name baseline (the first build of task 5) must never be read again
  await b.ev(`localStorage.setItem("eleven-seen:web",JSON.stringify({at:Date.now()-3600e3,items:{"009-old":["done",""]}}))`);
  const pickOpfs = async (which, item) => {
    await b.ev(`window.__pick=${JSON.stringify(which)}`);
    if (await b.ev(`!!document.getElementById('cOpen')`)) await b.click("#cOpen");
    else { await b.click("#folderBtn"); await b.click("#changeFolder"); }
    const ms = await b.waitFor(`document.getElementById('folderBtn').textContent==="web"&&!!document.querySelector('.card[data-item="${item}"]')`, 8000);
    await sleep(300);
    return ms < 0 ? "not loaded" : bannerNow();
  };
  const f1 = [await pickOpfs("a", "001-alpha"), await pickOpfs("b", "001-gamma")];
  if (await b.ev(`!document.getElementById('banner').hidden`)) { await b.click("#bannerOk"); await sleep(200); }   // in the old build, B's "Got it" wiped A's baseline
  await opfsWrite("a/web/eleven/work/002-new/brief.md", BRIEF("New"));
  f1.push(await pickOpfs("a", "002-new"));
  await collect();
  await b.go(url.pathToFileURL(OPFS).href + "#theme=light", `!!document.querySelector('.card[data-item="002-new"]')`);
  await sleep(300);
  f1.push(await bannerNow());
  const f1store = await b.ev(`(async()=>{const db=await idb();const l=await new Promise((r)=>{const q=db.transaction("h").objectStore("h").get("seen");q.onsuccess=()=>r(q.result||[])});
    return {ids:new Set(l.map((e)=>e.id)).size,names:l.map((e)=>e.h.name),keys:Object.keys(localStorage).filter((k)=>k.startsWith("eleven-since:fsa:")).length}})()`).catch((e) => String(e));
  check("F1", "folder picker: an old eleven-seen:<name> baseline never shows a banner", f1[0] === null, f1);
  check("F1", "folder picker: two folders both picked as web/eleven keep separate baselines (B shows nothing new; after 'Got it' in B, A shows only its own change)",
    eq(f1.slice(1, 3), [null, "Since you last looked (t): 002 is new"]), f1);
  check("F1", "folder picker: after a reload the saved folder finds its own baseline again; each folder has its own id",
    f1[3] === "Since you last looked (t): 002 is new" && eq(f1store, { ids: 2, names: ["eleven", "eleven"], keys: 2 }), { f1, f1store });
  await b.ev(`(async()=>{clearInterval(S.timer);for(const k of Object.keys(localStorage))if(/^eleven-s(een|ince):/.test(k))localStorage.removeItem(k);const r=await navigator.storage.getDirectory();
    for await(const k of r.keys())await r.removeEntry(k,{recursive:true});(await idb()).close();await new Promise((r)=>{const q=indexedDB.deleteDatabase("eleven-live");q.onsuccess=q.onerror=q.onblocked=r})})()`).catch(() => {});

  // ui/serve.mjs: two project folders both named web, served one after the other on the same port (one origin)
  const SRV = path.join(OUT, "srv");
  fs.mkdirSync(SRV);
  fs.copyFileSync(path.join(HERE, "..", "serve.mjs"), path.join(SRV, "serve.mjs"));
  fs.writeFileSync(path.join(SRV, "index.html"), ui);
  const put = (p, t) => { fs.mkdirSync(path.dirname(path.join(OUT, p)), { recursive: true }); fs.writeFileSync(path.join(OUT, p), t); };
  put("sa/web/eleven/work/001-alpha/brief.md", BRIEF("Alpha"));
  put("sb/web/eleven/work/001-gamma/brief.md", BRIEF("Gamma"));
  let srvPort = 0;
  const serveOnce = async (dir, item) => {
    let proc = null, log = "";
    for (let i = 0; i < 20 && !proc; i++) {   // the port can stay busy for a moment after the last server stopped
      log = "";
      const p = spawn(process.execPath, [path.join(SRV, "serve.mjs"), path.join(OUT, dir), "--port", String(srvPort)], { stdio: ["ignore", "pipe", "pipe"] });
      p.stdout.on("data", (d) => { log += d; }); p.stderr.on("data", (d) => { log += d; });
      const up = await new Promise((r) => { const t = setInterval(() => { if (/127\.0\.0\.1:\d+\//.test(log)) { clearInterval(t); r(true); } else if (p.exitCode !== null) { clearInterval(t); r(false); } }, 50); });
      if (up) proc = p; else await sleep(250);
    }
    if (!proc) throw new Error("serve.mjs did not start: " + log);
    srvPort = Number(log.match(/127\.0\.0\.1:(\d+)\//)[1]);
    try {
      const t = await b.go(`http://127.0.0.1:${srvPort}/#theme=light`, `!!document.querySelector('.card[data-item="${item}"]')`);
      return t < 0 ? "not loaded" : await bannerNow();
    } finally {
      if (await b.ev(`!document.getElementById('banner').hidden`).catch(() => false)) { await b.click("#bannerOk"); await sleep(200); }
      await b.send("Page.navigate", { url: "about:blank" }); await sleep(100);
      await new Promise((r) => { proc.once("exit", r); proc.kill(); });
    }
  };
  const f1s = [await serveOnce("sa/web", "001-alpha"), await serveOnce("sb/web", "001-gamma")];
  put("sa/web/eleven/work/002-new/brief.md", BRIEF("New"));
  f1s.push(await serveOnce("sa/web", "002-new"));
  check("F1", "serve.mjs: two folders both named web on one port keep separate baselines (B shows nothing new; after 'Got it' in B, A shows only its own change)",
    eq(f1s, [null, null, "Since you last looked (t): 002 is new"]), f1s);

  // Snapshot: a list of files names no folder, so two snapshots of web/ can't be told apart. No banner and no baseline there.
  await go("theme=light");
  const snap = (items) => b.ev(`(async()=>{startSource(snapshotSource(${JSON.stringify(items)}.map((p)=>({webkitRelativePath:"web/eleven/work/"+p+"/brief.md",lastModified:1,text:async()=>${JSON.stringify(BRIEF("S"))}}))));
    await new Promise((r)=>setTimeout(r,600));return [S.source.kind,document.querySelectorAll('#board .card').length,document.getElementById('banner').hidden,Object.keys(localStorage).filter((k)=>/^eleven-s(een|ince):/.test(k)&&k!==${JSON.stringify(SEEN)})]})()`);
  const f1n = [await snap(["001-alpha"]), await snap(["001-alpha", "002-new"])];
  check("F1", "snapshot: never shows a banner and never saves a baseline (it can't tell two folders named web apart)",
    eq(f1n, [["snapshot", 1, true, []], ["snapshot", 2, true, []]]), f1n);

  // ------------------------------------------------------------ K1–K7 (item 002): checks decide done. QA's recorded exit code per task, shown as a dot + words
  // on the board, the graph and the reader. Fixture 020-checks (notes.md); the rules are ledger-core's, tested here in Node and in the page.
  const kSrc = ui.slice(ui.indexOf("/* @ledger-core:start */"), ui.indexOf("/* @ledger-core:end */"));
  const K = new Function(kSrc + "\nreturn { parseTasks, checkCmd, normCmd, checkLines, reportRole, taskChecks };")();
  const kCmd = ["`npm test`", "``a `b` c``", "`a` and `b`", "`a \\| b`", "", "-", "—", "none", "N/A", " `node t.mjs` "].map((c) => K.checkCmd(c));
  const kNorm = ["CHROME=/x  node   t.mjs", 'A="x y" B=1 npm test', "npm test || true", "node t.mjs CHROME=/x", "npm  test"].map(K.normCmd);
  const kLines = K.checkLines("# Report: task 6, qa\n\n## Result\nTask 1: `a` exited 0\n\n## Check\n<QA only: Task <n>: `<the row's Check>` exited <code>>\nTask 2: `b` exited 1\n" +
    "- **Task 3:** ``c `d` `` exited with code 0\n`e` exited 2\nTask 4: `f` exited <code>\nTask 5: `g` not run (timeout)\n### Detail\nTask #7b: `h` exited -1073741819\n```\nTask 8: `i` exited 0\n```\n" +
    "## Evidence\nTask 9: `j` exited 0\n");
  const kRole = [["reports/06-qa.md", "# Report: task 6, frontend\n"], ["reports/06-qa.md", "no heading"], ["reports/07-qa-2.md", ""], ["reports/08-QA.md", "# Report: task 8, QA\n"]].map(([p, t]) => K.reportRole(p, t));
  const kRows = K.parseTasks("| # | Task | Role | Done condition | Check | Status |\n|---|---|---|---|---|---|\n| 1 | A | backend | | `npm test` | done |\n| 2 | B | backend | | `npm test` | todo |\n" +
    "| 3 | C | backend | | `npm test` | done |\n| 4 | Verify | qa | | | done |\n| 5 | Verify again | qa | | | NEXT |\n");
  const kRun = (reps) => Object.fromEntries([...K.taskChecks(kRows, reps.map(([path, text]) => ({ path: "work/x/reports/" + path, text })))].map(([n, c]) => [n, c.state + (c.from ? " " + c.from.split("/").pop() : "")]));
  const kRep = (task, lines) => `# Report: task ${task}, qa\n\n## Check\n${lines}\n`;
  const kTc = {
    ownTask: kRun([["01-qa.md", "# Report: task 1, qa\n\n## Check\n`npm test` exited 0\n"]]),   // no "Task N:" prefix: the report's own task (a QA row would be odd, but the rule holds)
    tie: kRun([["04-qa-a.md", kRep(4, "Task 2: `npm test` exited 1")], ["04-qa-b.md", kRep(4, "Task 2: `npm test` exited 0")]]),
    laterWrongCmd: kRun([["04-qa.md", kRep(4, "Task 3: `npm test` exited 0")], ["05-qa.md", kRep(5, "Task 3: `npm test -- --bail` exited 0")]]),
    notQa: kRun([["04-qa.md", "# Report: task 4, backend\n\n## Check\nTask 1: `npm test` exited 0\n"]]),
  };
  const old = K.parseTasks(ledger["work/002-working/tasks.md"].text);
  check("K2", "ledger-core: a Check cell drops one wrapping code span and unescapes \\|; blank, -, —, none and n/a mean no check",
    eq(kCmd, ["npm test", "a `b` c", "`a` and `b`", "a | b", null, null, null, null, null, "node t.mjs"]), kCmd);
  check("K2", "ledger-core: commands match after collapsing spaces and dropping leading NAME=value words, nothing else (`npm test || true` is another command)",
    eq(kNorm, ["node t.mjs", "npm test", "npm test || true", "node t.mjs CHROME=/x", "npm test"]), kNorm);
  check("K2", "ledger-core: only '## Check' lines outside fences count; the template placeholder, 'exited <code>', 'not run', ## Result and ## Evidence lines are ignored",
    eq(kLines, [{ task: "2", cmd: "b", code: 1 }, { task: "3", cmd: "c `d`", code: 0 }, { task: null, cmd: "e", code: 2 }, { task: "7b", cmd: "h", code: -1073741819 }]), kLines);
  check("K2", "ledger-core: a report's role comes from its '# Report: task n, role' heading, else its file name",
    eq(kRole, ["frontend", "qa", "qa-2", "qa"]), kRole);
  check("K2", "ledger-core: a line with no 'Task N:' counts for the report's own task; a tie goes to the last file name; a later QA report that ran another command leaves no green; a non-QA report never counts",
    eq(kTc, { ownTask: { 1: "pass 01-qa.md", 2: "pending", 3: "pending" }, tie: { 1: "pending", 2: "pass 04-qa-b.md", 3: "pending" },
      laterWrongCmd: { 1: "pending", 2: "pending", 3: "pending" }, notQa: { 1: "pending", 2: "pending", 3: "pending" } }), kTc);
  check("K2", "ledger-core: an old 5-column table still parses (no Check column, so no check)", old?.length === 3 && old.every((r) => r.check === "") && K.taskChecks(old, []).size === 0, old);

  await b.viewport(1280, 900);
  await go("theme=light");
  const ko = await out();
  const kIt = (id) => ko.items.find((i) => i.id === id);
  const K_WANT = ["#1 pass", "#2 fail 1 mismatch", "#3 pending", "#4 pending", "#5 fail -1073741819", "#6 pass", "#7 pending unproven"];
  const K_WARN = ["Task 2 is marked done, but its check exited 1.", "Task 7 is marked done, but no check result is recorded."];
  check("K1", "020: QA's exit 0 → pass (a leading CHROME=/x is ignored), exit 1 → fail, a crash code → fail, 0 and non-zero → fail; an engineer's 'exited 0' or QA's `npm test || true` stay pending; the later QA row wins even though its file is older; rows 8 and 9 have no check",
    eq(kIt("020-checks")?.checks, K_WANT), kIt("020-checks")?.checks);
  check("K1", "020: a done row whose check exited 1, and a done row with no result, each get a warning; a failed row with a red check (history) does not",
    eq(kIt("020-checks")?.warn, K_WARN), kIt("020-checks")?.warn);
  check("K1", "every item without a Check column (old 5-column tables) has no check and no new warning", ko.items.filter((i) => i.id !== "020-checks").every((i) => eq(i.checks, [])) &&
    eq(ko.items.filter((i) => i.warn.some((w) => /check/.test(w))).map((i) => i.id), ["020-checks"]), ko.items.map((i) => [i.id, i.checks]));

  // K4: the board card chip (task 7b, CTO): never green over a red task. Any recorded red → "N check(s) failed", all 0 → "check passed", none → no chip.
  // Dot + words, never colour alone; the warnings stay warn lines. Text only, never markup.
  const kCard = `(()=>{const tok=${TOK};const c=document.querySelector('.card[data-item="020-checks"]');const t=c?.querySelector('.tag.chk');const d=t?.querySelector('.ckdot');
    return {card:!!c,chip:t?[t.className,t.textContent.trim(),d.getAttribute('aria-hidden'),getComputedStyle(d).backgroundColor===tok(t.classList.contains('ck-pass')?'--ok':'--danger')]:null,title:t?.getAttribute('title')??null,
      warn:c?[...c.querySelectorAll('.warnline')].map((w)=>w.textContent):null,others:document.querySelectorAll('#board .tag.chk').length,imgs:c?c.querySelectorAll('img').length:0}})()`;
  const k4 = await b.ev(kCard);
  check("K4", "board: 020 has a green last row (task 6) but red tasks 2 and 5, so its chip says '2 checks failed' with a red dot (aria-hidden), never 'check passed'; its title names each red task, command and report; both warnings show; no other card has a chip",
    eq(k4.chip, ["tag chk ck-fail", "2 checks failed", "true", true]) && k4.title === "Task 2: Check failed (exit 1), as QA recorded in 08-qa.md. Marked done, but the check failed. Command: npm run export-test\n" +
      "Task 5: Check failed (exit -1073741819), as QA recorded in 08-qa.md. Command: node build.mjs" && eq(k4.warn, K_WARN.map((w) => "⚠ " + w)) && k4.others === 1 && k4.imgs === 0, k4);
  const kQa = "work/020-checks/reports/08-qa.md", kRm = (from, to = "") => `f.text=f.text.replace(${JSON.stringify(from)},${JSON.stringify(to)})`;
  const kWait = (cond) => b.waitFor(`(()=>{const c=document.querySelector('.card[data-item="020-checks"]');const t=c?.querySelector('.tag.chk');return !!c&&(${cond})})()`, 8000);
  await setFile(kQa, kRm("Task 5: `node build.mjs` exited -1073741819\n"));   // task 5 turns green; task 2 is still red
  const k4one = [await kWait(`t?.textContent.trim()==='1 check failed'`), await b.ev(kCard)];
  await setFile(kQa, kRm("export-test` exited 1", "export-test` exited 0"));   // now every recorded check exited 0
  const k4pass = [await kWait(`t?.textContent.trim()==='check passed'`), await b.ev(kCard)];
  for (const r of ["08-qa.md", "09-qa.md"]) await setFile("work/020-checks/reports/" + r, `f.text=${JSON.stringify(`# Report: task ${r.slice(0, 2) * 1}, qa\n\n## Result\ndone\n`)}`);   // no QA result left
  const k4none = [await kWait("!t"), await b.ev(kCard)];
  check("K4", "board, live: one red task left → '1 check failed' (red); every recorded check exited 0 → 'check passed' (green dot, title lists tasks 1, 2, 5, 6); no recorded result → no chip",
    k4one[0] >= 0 && eq(k4one[1].chip, ["tag chk ck-fail", "1 check failed", "true", true]) && /^Task 2: Check failed \(exit 1\)/.test(k4one[1].title) && !k4one[1].title.includes("\n") &&
    k4pass[0] >= 0 && eq(k4pass[1].chip, ["tag chk ck-pass", "check passed", "true", true]) &&
    eq(k4pass[1].title.split("\n").map((l) => /^Task (\d+): Check passed \(exit 0\)/.exec(l)?.[1]), ["1", "2", "5", "6"]) &&
    k4none[0] >= 0 && k4none[1].chip === null && k4none[1].others === 0 && k4none[1].imgs === 0, { k4one, k4pass, k4none });

  // K3: the graph. A badge per task with a check: dot + "exit 0" / "exit 1" / "not run", "!" when marked done but red; inside the node, clear of its header.
  const K_BADGE = { 1: ["pass", "exit 0"], 2: ["fail ck-mismatch", "exit 1 !"], 3: ["pending", "not run"], 4: ["pending", "not run"], 5: ["fail", "exit -107…"], 6: ["pass", "exit 0"], 7: ["pending", "not run"] };
  const kGraph = `(()=>{const tok=${TOK};const T={ok:tok('--ok'),danger:tok('--danger'),muted:tok('--muted')};
    return {T,nodes:[...document.querySelectorAll('#gNodes .k-task[data-key^="t:020-checks:"]')].map((g)=>{const k=g.querySelector('.gcheck'),box=g.querySelector('.gbox').getBoundingClientRect(),
      head=g.querySelector('.gt.b').getBoundingClientRect(),kb=k?.getBoundingClientRect(),dot=k?.querySelector('.gck-dot');
      return {n:g.dataset.key.split(':')[2],cls:k?.getAttribute('class')||null,text:k?.textContent||null,hidden:k?.getAttribute('aria-hidden')||null,label:g.getAttribute('aria-label'),tip:g.querySelector('title').textContent,
        dot:dot&&[getComputedStyle(dot).fill,getComputedStyle(dot).stroke],inside:!kb||(kb.left>=box.left&&kb.right<=box.right+0.5&&kb.top>=box.top&&kb.bottom<=box.bottom),clear:!kb||head.right<=kb.left-2}}),
      imgs:document.querySelectorAll('#gNodes img, #gNodes foreignObject').length}})()`;
  const kDotOk = (n, T, state) => state === "pass" ? eq(n.dot, [T.ok, T.ok]) : state.startsWith("fail") ? eq(n.dot, [T.danger, T.danger]) : n.dot?.[0] === "none" && n.dot?.[1] === T.muted && T.muted !== T.ok;
  for (const [theme, w, h] of [["light", 1280, 900], ["dark", 1280, 900], ["light", 390, 844], ["dark", 390, 844]]) {
    await b.viewport(w, h, w < 760);
    await go(`theme=${theme}&graph`);
    const kg = await b.ev(kGraph);
    const bad = kg.nodes.filter((n) => {
      const want = K_BADGE[n.n];
      if (!want) return n.cls !== null;
      return n.cls !== `gcheck ck-${want[0]}` || n.text !== want[1] || n.hidden !== "true" || !n.inside || !n.clear || !kDotOk(n, kg.T, want[0]) ||
        !/^(Check passed \(exit 0\)|Check failed \(exit -?\d+\)|Check not run yet)/.test(n.tip.split("\n").pop()) || !n.label.includes(n.tip.split("\n").pop()) || !/\. Status: [A-Z]/.test(n.label);
    });
    check("K3", `graph ${w} px ${theme}: tasks 1–7 of 020 carry a check badge (green dot 'exit 0', red 'exit 1', hollow grey 'not run', '!' when done but red), inside the node and clear of its header; the label and tooltip say it in words; QA rows have none`,
      kg.nodes.length === 9 && bad.length === 0 && kg.imgs === 0, { bad, n: kg.nodes.length, T: kg.T });
  }
  await b.viewport(1280, 900);

  // K5: the reader. tasks.md's Check cells get the same badge; a 5-column tasks.md gets none; a new QA report repaints it live, with the card and graph.
  const kReader = `(()=>{const t=document.querySelector('#view .doc table');return {badges:[...t.querySelectorAll('tbody tr')].map((tr)=>{const b=tr.children[4].querySelector('.ckb');
    return b?[tr.children[0].textContent.trim(),b.className,b.textContent,b.getAttribute('role'),b.getAttribute('aria-label')===b.title&&b.title.startsWith('Check '),tr.children[4].querySelector('code')?.textContent]:null}).filter(Boolean),
    imgs:document.querySelectorAll('#view .doc img, #view .doc .imgoff').length}})()`;
  await go("theme=light&graph&file=" + encodeURIComponent("work/020-checks/tasks.md"));
  const k5 = await b.ev(kReader);
  const CK_CMD = `node x.mjs "<img src=x onerror=window.__x('CK')>"`;
  check("K5", "reader: in 020's tasks.md each Check cell starts with its badge (dot + words, labelled), the command stays code text, the crash code is shown in full",
    eq(k5.badges, [["1", "ckb ck-pass", "exit 0", "img", true, CK_CMD], ["2", "ckb ck-fail ck-mismatch", "exit 1 !", "img", true, "npm run export-test"], ["3", "ckb ck-pending", "not run", "img", true, "npm run lint"],
      ["4", "ckb ck-pending", "not run", "img", true, "npm test"], ["5", "ckb ck-fail", "exit -1073741819", "img", true, "node build.mjs"], ["6", "ckb ck-pass", "exit 0", "img", true, "npm test"],
      ["7", "ckb ck-pending", "not run", "img", true, "node docs/check.mjs"]]) && k5.imgs === 0, k5);
  await setFile("work/020-checks/reports/09-qa.md", "f.text=f.text.replace('exited 0','exited 3')");
  const k5ms = await b.waitFor(`document.querySelector('#view .doc tbody tr:nth-child(6) .ckb')?.textContent==='exit 3 !'`, 8000);
  const k5live = await b.ev(`[document.querySelector('#view .doc tbody tr:nth-child(6) .ckb')?.className,document.querySelector('#gNodes [data-key="t:020-checks:6"] .gcheck')?.textContent,S.model.byId.get('020-checks').warn]`);
  check("K5", `live: QA's report for task 6 changes to 'exited 3', and the open reader, the graph and the item's warnings follow without a reload (${k5ms} ms)`,
    k5ms >= 0 && eq(k5live, ["ckb ck-fail ck-mismatch", "exit 3 !", [K_WARN[0], "Task 6 is marked done, but its check exited 3.", K_WARN[1]]]), { k5ms, k5live });
  await go("theme=light&file=" + encodeURIComponent("work/002-working/tasks.md"));
  check("K5", "reader: a 5-column tasks.md (no Check column) gets no badge", (await b.ev(`[!!document.querySelector('#view .doc table'),document.querySelectorAll('#view .ckb').length]`)).join() === "true,0");

  // K6 (security M3): command text with markup and quotes reaches the page only as text, everywhere it shows.
  await go("theme=light&graph&file=" + encodeURIComponent("work/020-checks/tasks.md"));
  const k6 = await b.ev(`(()=>{const has=(s)=>s.includes(${JSON.stringify(CK_CMD)});return {xss:window.__xss,imgs:document.querySelectorAll('#board img, #gNodes img, #view .doc img, .ckb img, .gcheck img').length,
    reader:has(document.querySelector('#view .doc tbody tr .ckb').title)&&has(document.querySelector('#view .doc tbody tr code').textContent),
    graph:has(document.querySelector('#gNodes [data-key="t:020-checks:1"]').getAttribute('aria-label'))&&has(document.querySelector('#gNodes [data-key="t:020-checks:1"] > title').textContent)}})()`);
  check("K6", "security M3: row 1's Check and QA line hold <img src=x onerror=…> and quotes; the reader badge, code cell and graph label show them as text, no element is added, nothing runs",
    eq(k6, { xss: null, imgs: 0, reader: true, graph: true }), k6);

  // ------------------------------------------------------------ 390 px
  await b.viewport(390, 844, true);
  for (const [name, hash] of [["home", "theme=light"], ["home dark", "theme=dark"], ["attack notes", "theme=light&file=" + encodeURIComponent("work/011-attack/notes.md")],
    ["svg notes", "theme=light&file=" + encodeURIComponent("work/011-attack/svg.md")], ["checkboxes", "theme=light&file=" + encodeURIComponent("work/011-attack/checks.md")],
    ["arabic notes", "theme=light&file=" + encodeURIComponent("work/010-arabic/notes.md")], ["check badges", "theme=light&file=" + encodeURIComponent("work/020-checks/tasks.md")],
    ["graph", "theme=light&graph"]]) {
    await go(hash);
    const ov = await b.ev(OVERFLOW);
    await shot("phone-" + name.replace(/\s+/g, "-"));
    check("C7", `390 px, ${name}: no horizontal overflow`, ov.W === 390 && ov.docSW <= 390 && ov.bodySW <= 390 && ov.over.length === 0, ov);
  }
  // still on the phone graph: tap a task
  const td = await b.ev(`G.mode`);
  await clickAtEl(node("t:002-working:1"));
  await sleep(400);
  const tapped = await view();
  check("N1", "390 px graph (top-down): tapping a task opens its report and closes the graph", td === "td" && eq(tapped, ["work/002-working/reports/01-architect.md", false]) && (await b.ev(`document.getElementById('graphPane').hidden`)), { td, tapped });
  await b.viewport(1280, 900);

  // ------------------------------------------------------------ T1: theme button, same key, values and labels as the site (003)
  await go("theme=light");
  await b.ev(`localStorage.removeItem("eleven-theme")`);
  await go("t1");
  const thm = async () => b.ev(`[document.documentElement.dataset.theme||null,localStorage.getItem("eleven-theme"),document.getElementById("themeBtn").getAttribute("aria-label"),
    getComputedStyle(document.body).backgroundColor===${TOK}("--bg")&&!!document.querySelector("#themeBtn svg")]`);
  const cyc = [await thm()];
  for (let i = 0; i < 3; i++) { await b.click("#themeBtn"); await sleep(100); cyc.push(await thm()); }
  await b.click("#themeBtn"); await go("t1-reload"); cyc.push(await thm());
  const t1paint = await b.ev(`(()=>{const h=document.head.innerHTML;const i=h.search(/<script>[^<]*eleven-theme/);return i>h.indexOf("Content-Security-Policy")&&i<h.indexOf("<style>")})()`);
  await b.ev(`localStorage.removeItem("eleven-theme")`);
  const AUTO = "Theme: auto (follows your system). Switch to light", LIGHT = "Theme: light. Switch to dark", DARK = "Theme: dark. Switch to auto";
  check("T1", "theme button cycles Auto → Light → Dark → Auto on eleven-theme (absent = auto) with the site's labels; a reload keeps it; the no-flash script sits after the CSP",
    eq(cyc, [[null, null, AUTO, true], ["light", "light", LIGHT, true], ["dark", "dark", DARK, true], [null, null, AUTO, true], ["light", "light", LIGHT, true]]) && t1paint, { cyc, t1paint });

  // ------------------------------------------------------------ L6: a malformed #file= hash
  const l6 = await tryGo("theme=light&file=%E0%A4%A&at=%E0");
  const l6v = l6 >= 0 ? await b.ev(`[S.view.kind,document.querySelectorAll('.card').length,document.getElementById('homeH').textContent]`) : null;
  check("L6", "#file=%E0%A4%A (malformed) is ignored: Home shows, no exception", l6 >= 0 && eq(l6v, ["home", 17, "5 items wait on you"]), { l6, l6v });

  // ------------------------------------------------------------ P1 (item 003): every kit playbook in templates/playbooks/ copies unchanged into a tasks.md
  // and parses with the UI's own ledger-core: one NEXT, no warnings, `Round: 0 / 10`, a `Playbook:` line, the template's header, known roles.
  // The list is read from disk, so a new playbook is covered without touching this file.
  const KIT = path.join(HERE, "..", "..");
  const PB_DIR = path.join(KIT, "templates", "playbooks");
  const pbs = fs.existsSync(PB_DIR) ? fs.readdirSync(PB_DIR).filter((n) => n.endsWith(".md")).sort() : [];
  check("P1", "templates/playbooks/ has playbooks to check", pbs.length > 0, pbs);
  const coreSrc = ui.slice(ui.indexOf("/* @ledger-core:start */"), ui.indexOf("/* @ledger-core:end */"));
  const core = new Function(coreSrc + "\nreturn { parseTasks, statusKind, itemModel };")();
  const tmplHead = fs.readFileSync(path.join(KIT, "templates", "tasks.md"), "utf8").split(/\r?\n/).find((l) => l.trim().startsWith("|"));
  const TMPL_COLS = ["#", "Task", "Role", "Done condition", "Check", "Status"]; // item 002: the Check column sits before Status
  check("P1", "templates/tasks.md: the task table header is " + TMPL_COLS.join(" | "), eq(tmplHead?.split("|").slice(1, -1).map((s) => s.trim()), TMPL_COLS), tmplHead);
  const ROLES = new Set(fs.readdirSync(path.join(KIT, "agents")).filter((n) => n.endsWith(".md")).map((n) => n.slice(0, -3).toLowerCase()));
  const pbText = Object.fromEntries(pbs.map((n) => [n, fs.readFileSync(path.join(PB_DIR, n), "utf8")]));
  const pbRows = {};
  for (const n of pbs) {
    const text = pbText[n], lines = text.split(/\r?\n/), name = n.slice(0, -3);
    const rows = core.parseTasks(text) || [];
    pbRows[n] = rows;
    const kinds = rows.map((r) => core.statusKind(r.status));
    const m = core.itemModel("900-playbook", new Map([["work/900-playbook/tasks.md", { text }]]));
    const got = { rows: rows.length, kinds, state: m.state, round: m.round, warn: m.warn };
    check("P1", `${n}: parses; row 1 is the only NEXT, the rest todo; no warnings; working or waiting; round 0 of 10`,
      rows.length > 0 && kinds[0] === "next" && kinds.slice(1).every((k) => k === "todo") && m.warn.length === 0 &&
      ["working", "waiting"].includes(m.state) && eq(m.round, { n: 0, max: 10 }), got);
    check("P1", `${n}: has the line 'Round: 0 / 10' and the line 'Playbook: ${name}'`,
      lines.includes("Round: 0 / 10") && lines.some((l) => l.startsWith("Playbook:") && l.slice(9).trim() === name),
      lines.filter((l) => /^(Round|Playbook):/.test(l)));
    const head = lines.find((l) => l.trim().startsWith("|"));
    check("P1", `${n}: its first table line is the header of templates/tasks.md`, !!tmplHead && head === tmplHead, { head, tmplHead });
    const bad = rows.map((r) => r.role.trim()).filter((r) => r !== "CEO" && !ROLES.has(r.toLowerCase()));
    check("P1", `${n}: every role is CEO or a file in agents/`, rows.length > 0 && bad.length === 0, bad);
  }
  // The same files as items in the live UI: listed with no warning, and the reader shows the task table with one NEXT and hides the guidance comment.
  const pbId = (n, i) => `${900 + i}-playbook-${n.slice(0, -3)}`;
  const pbLedger = { "project.md": { text: "# Project: Playbooks\n", mtime: 1 } };
  pbs.forEach((n, i) => { pbLedger[`work/${pbId(n, i)}/tasks.md`] = { text: pbText[n], mtime: 1 }; });
  const PB_PAGE = path.join(OUT, "playbooks.html");
  fs.writeFileSync(PB_PAGE, ui.replace("<head>", `<head>\n${TRAP}\n<script>window.__ELEVEN_TEST_NAME__="playbooks";window.__ELEVEN_TEST_FILES__=${JSON.stringify(pbLedger).replace(/</g, "\\u003c")};</script>`));
  const pbGo = async (hash) => { await collect(); const t = await b.go(url.pathToFileURL(PB_PAGE).href + "#" + hash, READY); if (t < 0) throw new Error("playbook page did not load: " + hash); };
  await pbGo("theme=light");
  const pbOut = await out();
  for (const [i, n] of pbs.entries()) {
    const it = pbOut.items.find((x) => x.id === pbId(n, i));
    check("P1", `${n} in the live UI: listed, working or waiting, no warnings`, !!it && ["working", "waiting"].includes(it.state) && it.warn.length === 0, it || pbOut.items.map((x) => x.id));
    await pbGo("theme=light&file=" + encodeURIComponent(`work/${pbId(n, i)}/tasks.md`));
    await b.waitFor(`!!document.querySelector('#view .doc table')`, 8000);
    const comment = (pbText[n].match(/<!--([\s\S]*?)-->/)?.[1] || "").replace(/\s+/g, " ").trim();
    const rd = await b.ev(`(()=>{const d=document.querySelector('#view .doc');const t=d?.querySelector('table');return t&&{
      head:[...t.querySelectorAll('thead th')].map((c)=>c.textContent.trim()),rows:t.querySelectorAll('tbody tr').length,
      nexts:[...t.querySelectorAll('tbody td')].filter((c)=>c.textContent.trim()==="NEXT").length,
      commentShown:d.textContent.replace(/\\s+/g," ").includes(${JSON.stringify(comment.slice(-40))})}})()`);
    check("P1", `${n} in the reader: the task table with every row, one NEXT; the guidance is an HTML comment the reader hides`,
      rd && eq(rd.head, TMPL_COLS) && rd.rows === pbRows[n].length && rd.nexts === 1 && comment.length >= 40 && rd.commentShown === false,
      { ...rd, comment: comment.slice(-40) });
  }

  // ------------------------------------------------------------ across every page
  await collect();
  check("C7", "no script from the ledger ran on any page", xssHits.length === 0, xssHits);
  check("M1", "the app itself never trips its CSP (no violation on any page)", cspHits.length === 0, [...new Set(cspHits)]);
  check("C8", "no uncaught exception or console.error anywhere in the run (all pages, clicks, live updates, frames)", b.errors.length === 0, b.errors);
} catch (e) {
  check("!!", "harness error", false, e.stack || String(e));
} finally {
  await b.close();
  remote.close();
  fs.rmSync(OUT, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed  (ui: ${path.relative(process.cwd(), UI) || UI})`);
process.exit(failed.length ? 1 : 0);
