// eleven-kit's CLI: install, update or serve eleven in a project. Loaded by bin/eleven.mjs after the Node check.
// Mirrors install.sh / install.ps1 (same files, same messages); see the README. No npm dependencies, no shell.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

export const KIT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..");
const NPX = "npx eleven-kit@latest";
// What the kit owns inside eleven/ (install.sh's list plus commands/ and VERSION). Everything else there is the project's.
export const ITEMS = ["AGENTS.md", "README.md", "install.sh", "install.ps1", "agents", "templates", "docs", "ui", "commands", "VERSION"];
// The only files the CLI writes outside eleven/: Claude Code project commands, in .claude/commands/.
export const COMMANDS = ["eleven-new.md", "eleven-continue.md", "eleven-preview.md", "eleven-status.md"];
const NOT_GIT = "Not a git repo; add /eleven/ to your ignore file yourself if you need to.";

const USAGE = `Usage:
  ${NPX} install [dir] [--no-commands]   install eleven into dir (default: this folder); never overwrites
  ${NPX} update  [dir] [--no-commands]   refresh the kit's files to this version; your project files stay
  ${NPX} serve   [dir] [--port N]        live UI for dir's ledger at http://127.0.0.1:7411/; Ctrl+C stops it
  ${NPX} help | version

install and update also add /eleven-new, /eleven-continue, /eleven-status and /eleven-preview for Claude Code in
.claude/commands/ (--no-commands skips them). eleven/ and those commands are hidden from git via .git/info/exclude.`;

class Stop extends Error {
  constructor(code, message, usage = false) { super(message); this.code = code; this.usage = usage; }
}

export async function main(argv) {
  try {
    const a = parse(argv);
    if (a.cmd === "help") { console.log(USAGE); return 0; }
    if (a.cmd === "version") { console.log(version()); return 0; }
    if (a.cmd === "serve") return await serve(a);
    return installOrUpdate(a);
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    if (e.message) console.error(e.message);
    if (e.usage) console.error(USAGE);
    return e.code;
  }
}

// ---------- arguments ----------

function parse(argv) {
  const usage = (msg) => new Stop(1, msg, true);
  if (!argv.length) throw usage("");
  const [first, ...rest] = argv;
  if (["help", "-h", "--help"].includes(first)) return { cmd: "help" };
  if (["version", "-v", "--version"].includes(first)) {
    if (rest.length) throw usage(`Unknown ${rest[0].startsWith("-") ? "option" : "argument"}: ${rest[0]}`);
    return { cmd: "version" };
  }
  if (!["install", "update", "serve"].includes(first)) throw usage(`Unknown ${first.startsWith("-") ? "option" : "command"}: ${first}`);
  const a = { cmd: first, dir: null, commands: true, port: 7411 };
  for (let i = 0; i < rest.length; i++) {
    const s = rest[i];
    if (s === "-h" || s === "--help") return { cmd: "help" };
    if (s === "--no-commands" && first !== "serve") a.commands = false;
    else if ((s === "--port" || s.startsWith("--port=")) && first === "serve") {
      const v = s === "--port" ? rest[++i] : s.slice(7);
      a.port = v === undefined || v === "" ? NaN : Number(v);
      if (!Number.isInteger(a.port) || a.port < 0 || a.port > 65535) throw new Stop(2, "--port needs a number from 0 to 65535");
    } else if (s.startsWith("-")) throw usage(`Unknown option: ${s}`);
    else if (a.dir !== null) throw new Stop(1, `Only one project directory, got: ${a.dir} and ${s}`);
    else a.dir = s;
  }
  return a;
}

function version() {
  return JSON.parse(fs.readFileSync(path.join(KIT, "package.json"), "utf8")).version;
}

// ---------- install / update ----------

function installOrUpdate({ cmd, dir, commands }) {
  const update = cmd === "update";
  const arg = dir ?? ".";
  let project;
  try {
    project = fs.realpathSync.native(path.resolve(arg));
    if (!fs.statSync(project).isDirectory()) throw new Error();
  } catch {
    throw new Stop(1, `Project folder not found: ${arg}`);
  }
  const dest = path.join(project, "eleven");
  if (samePath(dest, fs.realpathSync.native(KIT))) {
    throw new Stop(1, `This is the kit itself. Run it against a project: ${NPX} install /path/to/project`);
  }

  // Nothing is written until every path we would write or delete has been checked (security review M4).
  preflight(project, dest, commands);

  const ver = version();
  const old = readIf(path.join(dest, "VERSION"))?.toString("utf8").trim() || null;
  if (update && old && compareVersions(old, ver) > 0) {
    throw new Stop(1, `This project has eleven ${old}, which is newer than this package (${ver}). Run: ${NPX} update`);
  }
  // The kit's previous copy of each command, to tell an untouched command from one the user edited.
  const oldCommands = Object.fromEntries(COMMANDS.map((c) => [c, readIf(path.join(dest, "commands", c))]));

  try {
    fs.mkdirSync(path.join(dest, "work"), { recursive: true });
    fs.mkdirSync(path.join(dest, "decisions"), { recursive: true });
    for (const item of ITEMS) {
      if (update) removeInside(path.join(dest, item), dest);
      copyMissing(path.join(KIT, item), path.join(dest, item));
    }
    removeInside(path.join(dest, "ui", "test"), dest); // the UI test suite is for kit development only
    if (!exists(path.join(dest, "project.md"))) {
      fs.copyFileSync(path.join(KIT, "templates", "project.md"), path.join(dest, "project.md"), fs.constants.COPYFILE_EXCL);
    }

    const out = [];
    const git = gitInfo(project);
    if (git) {
      const add = [`/${git.prefix}eleven/`];
      if (commands) add.push(`/${git.prefix}.claude/commands/eleven-*.md`);
      addLines(git.exclude, add);
      out.push(`Hidden from git via ${git.exclude}`);
    } else {
      out.push(NOT_GIT);
    }
    if (commands) out.push(...installCommands(project, update, oldCommands));

    out.push(update ? `Updated eleven in ${dest} (${old ?? "unknown version"} → ${ver})` : `Installed eleven in ${dest}`);
    out.push("", `Start your agent in ${project} and say:`,
      "  Read eleven/AGENTS.md and act as the CTO. Fill eleven/project.md from the codebase.");
    if (commands) out.push("Or type /eleven-new <idea> in Claude Code.");
    const here = samePath(project, fs.realpathSync.native(process.cwd()));
    out.push(`Watch it work: ${NPX} serve${here ? "" : " " + quote(project)}`);
    console.log(out.join("\n"));
    return 0;
  } catch (e) {
    if (e instanceof Stop) throw e;
    throw new Stop(1, `Could not ${cmd} eleven in ${dest}: ${e.message}`);
  }
}

// Refuse a symlink or junction anywhere we would write or delete: eleven/, every path of every kit item that already
// exists in it, eleven/ui/test, eleven/project.md (as install.sh checks it), and (with commands) .claude,
// .claude/commands and the three command files.
function preflight(project, dest, commands) {
  const refuse = (p) => {
    throw new Stop(1, `Refusing to write through the symlink or junction at ${p}; make it a real folder or file and run again.`);
  };
  const check = (p) => {
    let st;
    try { st = fs.lstatSync(p); } catch { return false; }
    if (st.isSymbolicLink()) refuse(p);
    return st.isDirectory();
  };
  // Walk the kit's tree and look at the same path in the project, as deep as the project has it.
  const walk = (src, dst) => {
    if (!check(dst)) return;
    if (!fs.statSync(src).isDirectory()) return;
    for (const name of fs.readdirSync(src)) if (path.join(src, name) !== path.join(KIT, "ui", "test")) walk(path.join(src, name), path.join(dst, name));
  };
  if (check(dest)) {
    for (const item of ITEMS) walk(path.join(KIT, item), path.join(dest, item));
    check(path.join(dest, "ui", "test"));
    check(path.join(dest, "project.md"));
  }
  if (commands) {
    const claude = path.join(project, ".claude"), dir = path.join(claude, "commands");
    if (check(claude) && check(dir)) for (const c of COMMANDS) check(path.join(dir, c));
  }
}

// Copy src to dst, file by file, skipping files that exist (cp -Rn). Never copies the kit's ui/test.
function copyMissing(src, dst) {
  if (src === path.join(KIT, "ui", "test")) return;
  if (fs.statSync(src).isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const name of fs.readdirSync(src)) copyMissing(path.join(src, name), path.join(dst, name));
  } else if (!exists(dst)) {
    fs.copyFileSync(src, dst, fs.constants.COPYFILE_EXCL);
  }
}

// rm -rf p, but only when p really is inside root (never follows a link out of the project).
function removeInside(p, root) {
  if (!exists(p)) return;
  const real = fs.realpathSync.native(p), base = fs.realpathSync.native(root);
  if (!real.startsWith(base + path.sep)) throw new Stop(1, `Refusing to delete ${p}: it resolves to ${real}, outside ${base}.`);
  fs.rmSync(p, { recursive: true, force: true });
}

// Commands: install writes missing ones only. Update also replaces a command that still equals the kit's old copy,
// and keeps (and reports) one the user edited.
function installCommands(project, update, oldCommands) {
  const dir = path.join(project, ".claude", "commands");
  fs.mkdirSync(dir, { recursive: true });
  const out = [];
  for (const c of COMMANDS) {
    const target = path.join(dir, c), rel = path.join(".claude", "commands", c);
    const fresh = fs.readFileSync(path.join(KIT, "commands", c));
    const current = readIf(target);
    if (current === null) {
      fs.writeFileSync(target, fresh, { flag: "wx" });
      if (update) out.push(`Added ${rel}`);
    } else if (update && !current.equals(fresh)) {
      if (oldCommands[c] && current.equals(oldCommands[c])) {
        fs.writeFileSync(target, fresh);
        out.push(`Updated ${rel}`);
      } else {
        out.push(`Kept your edited ${rel}; the new version is in ${path.join("eleven", "commands", c)}`);
      }
    }
  }
  return out;
}

// ---------- git ----------

// { prefix, exclude } for a project inside a git work tree, or null (not a repo, or no git on PATH).
function gitInfo(project) {
  const exe = findGit();
  if (!exe) return null;
  const git = (...args) => execFileSync(exe, ["-C", project, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true })
    .replace(/\r?\n$/, "");
  try {
    git("rev-parse", "--git-dir");
    // exclude patterns are read from the top of the work tree, so a sub-folder install needs its own prefix.
    return { prefix: git("rev-parse", "--show-prefix"), exclude: git("rev-parse", "--path-format=absolute", "--git-path", "info/exclude") };
  } catch {
    return null;
  }
}

// git's absolute path, from absolute PATH entries only: never the current folder (security review L1).
export function findGit(pathVar = process.env.PATH ?? process.env.Path ?? "", platform = process.platform) {
  const name = platform === "win32" ? "git.exe" : "git";
  for (let dir of pathVar.split(platform === "win32" ? ";" : ":")) {
    dir = dir.replace(/^"(.*)"$/, "$1");
    if (!dir || !path.isAbsolute(dir)) continue;
    const p = path.join(dir, name);
    try {
      if (!fs.statSync(p).isFile()) continue;
      if (platform !== "win32") fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch { /* not here */ }
  }
  return null;
}

// Append each missing line; start on a new line if the file doesn't end with one.
function addLines(file, wanted) {
  const text = readIf(file)?.toString("utf8") ?? "";
  const have = new Set(text.split(/\r?\n/));
  const add = wanted.filter((l) => !have.has(l));
  if (!add.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, (text && !text.endsWith("\n") ? "\n" : "") + add.join("\n") + "\n");
}

// ---------- serve ----------

// Runs the package's own ui/serve.mjs in this process (never JavaScript from the project folder).
async function serve({ dir, port }) {
  const project = path.resolve(dir ?? ".");
  if (!isDir(project)) throw new Stop(2, `No such folder: ${project}`);
  if (!isDir(path.join(project, "eleven"))) throw new Stop(1, `eleven isn't installed in ${project}. Run: ${NPX} install`);
  const script = new URL("../ui/serve.mjs", import.meta.url);
  process.argv = [process.argv[0], url.fileURLToPath(script), project, "--port", String(port)];
  await import(script.href);
  return null; // the server keeps the process alive until Ctrl+C
}

// ---------- helpers ----------

function exists(p) { try { fs.lstatSync(p); return true; } catch { return false; } }
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch { return false; } }
function readIf(p) { try { return fs.readFileSync(p); } catch { return null; } }
function samePath(a, b) {
  return process.platform === "win32" ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase() : path.resolve(a) === path.resolve(b);
}
function quote(p) { return /[\s"'$`&|;<>()]/.test(p) ? `"${p}"` : p; }
export function compareVersions(a, b) {
  const pa = /^(\d+)\.(\d+)\.(\d+)/.exec(a), pb = /^(\d+)\.(\d+)\.(\d+)/.exec(b);
  if (!pa || !pb) return 0;
  for (let i = 1; i <= 3; i++) if (Number(pa[i]) !== Number(pb[i])) return Number(pa[i]) - Number(pb[i]);
  return 0;
}
