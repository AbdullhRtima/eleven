#!/usr/bin/env node
// Checks on the npm package, before anything is published (security review, item 006):
//   H1  the packed file list is exactly test/cli/pack-list.txt (an allowlist leak or a stray file fails)
//   L3  package.json has no dependencies of any kind and no scripts (nothing runs at install time)
//   M2  no bare `npx eleven` (a stranger's package) and no `eleven-cli` in the docs, commands or CLI
//   M3  the slash commands' frontmatter grants no tools beyond the reviewed ones
//   L5  ...and holds only the reviewed keys (no hooks:, model:, context:), and no command runs a !`cmd` or ```! line
// Usage: npm pack --dry-run --json --ignore-scripts > pack.json && node test/cli/pack.mjs pack.json
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

export const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), "..", "..");

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// H1: the exact, sorted list of paths in the tarball. Returns a list of problems (empty = fine).
export function checkPackList(paths, expected = read("test/cli/pack-list.txt").split(/\r?\n/).filter(Boolean)) {
  const got = [...new Set(paths)].sort(), want = [...new Set(expected)].sort();
  return [
    ...got.filter((p) => !want.includes(p)).map((p) => `packed but not expected: ${p}`),
    ...want.filter((p) => !got.includes(p)).map((p) => `expected but not packed: ${p}`),
  ];
}

// L3: nothing that installs other code or runs at install time.
const FORBIDDEN = ["scripts", "dependencies", "devDependencies", "optionalDependencies", "peerDependencies",
  "bundleDependencies", "bundledDependencies", "gypfile"];
export function checkPackageJson(pkg) {
  const problems = FORBIDDEN.filter((k) => k in pkg).map((k) => `package.json has "${k}"`);
  if (fs.existsSync(path.join(ROOT, "binding.gyp"))) problems.push("binding.gyp exists (npm would build it at install)");
  if (pkg.name !== "eleven-kit") problems.push(`package name is ${pkg.name}, expected eleven-kit`);
  if (JSON.stringify(pkg.bin) !== JSON.stringify({ eleven: "bin/eleven.mjs" })) problems.push("bin must be exactly { eleven: bin/eleven.mjs }");
  if (!Array.isArray(pkg.files) || !pkg.files.length) problems.push("package.json has no files allowlist");
  const version = read("VERSION").trim();
  if (version !== pkg.version) problems.push(`VERSION (${version}) differs from package.json version (${pkg.version})`);
  return problems;
}

// M3, L5: the only frontmatter keys each command may have, and every one is required. A string is the exact value;
// ANY is any one-line text. Anything else fails: hooks:, model:, context:, agent:, a key twice, an indented line, a
// comment. Keep this in step with commands/*.md.
// L6: new and continue start the CTO loop (which writes code), so Claude may not start them by itself. status may
// pre-approve reads in eleven/ only (`ls` is a built-in read-only command already), and can't write or delegate.
const ANY = Symbol("any one-line text");
export const COMMAND_FRONTMATTER = {
  "eleven-new.md": { description: ANY, "argument-hint": ANY, "disable-model-invocation": "true" },
  "eleven-continue.md": { description: ANY, "argument-hint": ANY, "disable-model-invocation": "true" },
  "eleven-status.md": { description: ANY, "allowed-tools": "Read(./eleven/**)", "disallowed-tools": "Write, Edit, NotebookEdit, Agent" },
  // preview runs one command, exactly, and only when typed (018: the owner's narrow grant, no other shell).
  "eleven-preview.md": { description: ANY, "allowed-tools": "Bash(plannotator annotate eleven/)", "disable-model-invocation": "true" },
};
const frontmatterLines = (text) => {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  return m ? m[1].split(/\r?\n/) : null;
};
export function frontmatter(text) {
  const lines = frontmatterLines(text);
  if (!lines) return null;
  const out = {};
  for (const line of lines) {
    const kv = /^([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (kv) out[kv[1]] = kv[2].trim();
  }
  return out;
}
// L5: what Claude Code runs in a shell before the prompt: !`cmd` (refused anywhere, which is stricter than Claude
// Code's "at the start of a line or after whitespace") and a ```! fence (and ~~~!, to be safe).
const SHELL_LINE = /!`|^\s*(?:`{3,}|~{3,})\s*!/;
export function checkCommands(dir = path.join(ROOT, "commands")) {
  const problems = [];
  const names = fs.readdirSync(dir).sort();
  if (JSON.stringify(names) !== JSON.stringify(Object.keys(COMMAND_FRONTMATTER).sort())) problems.push(`commands/ holds ${names.join(", ")}`);
  for (const [name, spec] of Object.entries(COMMAND_FRONTMATTER)) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, "utf8");
    text.split(/\r?\n/).forEach((l, i) => { if (SHELL_LINE.test(l)) problems.push(`${name}:${i + 1}: runs a shell command: ${l.trim()}`); });
    const lines = frontmatterLines(text);
    if (!lines) { problems.push(`${name}: no frontmatter`); continue; }
    const seen = new Set();
    for (const line of lines) {
      const kv = /^([A-Za-z_][\w-]*):(?: (.*))?$/.exec(line);
      if (!kv) { problems.push(`${name}: frontmatter line is not "key: value": ${JSON.stringify(line)}`); continue; }
      const key = kv[1], value = (kv[2] ?? "").trim();
      if (seen.has(key)) problems.push(`${name}: frontmatter key ${key} appears twice`);
      seen.add(key);
      if (!Object.hasOwn(spec, key)) problems.push(`${name}: frontmatter key ${key} is not allowed`);
      else if (!value) problems.push(`${name}: ${key} has no one-line value`);
      else if (spec[key] !== ANY && value !== spec[key]) problems.push(`${name}: ${key} is ${JSON.stringify(value)}, expected ${JSON.stringify(spec[key])}`);
    }
    for (const key of Object.keys(spec)) if (!seen.has(key)) problems.push(`${name}: frontmatter has no ${key}`);
  }
  return problems;
}

// M2: `npx eleven` (someone else's package), `npx eleven-kit` without @ (stale cache), `eleven-cli` (a stranger's).
const BARE = /npx\s+(?:(?:-y|--yes)\s+)?eleven(?!-kit@)|eleven-cli/;
export function bareNpx(text) {
  return text.split(/\r?\n/).map((l, i) => [i + 1, l]).filter(([, l]) => BARE.test(l));
}
export function checkNoBareNpx(roots = ["README.md", "AGENTS.md", "docs", "site", "commands", "bin", "templates", "agents"]) {
  const problems = [];
  const visit = (rel) => {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return;
    if (fs.statSync(abs).isDirectory()) return fs.readdirSync(abs).forEach((n) => visit(path.join(rel, n)));
    if (!/\.(md|mjs|js|html|txt|json)$/i.test(rel)) return;
    for (const [n, l] of bareNpx(fs.readFileSync(abs, "utf8"))) problems.push(`${rel.split(path.sep).join("/")}:${n}: ${l.trim()}`);
  };
  roots.forEach(visit);
  return problems;
}

// Every check above, given the parsed output of `npm pack --dry-run --json`.
export function checkAll(packJson) {
  const files = packJson[0].files.map((f) => f.path.replace(/\\/g, "/"));
  return [
    ...checkPackList(files),
    ...checkPackageJson(JSON.parse(read("package.json"))),
    ...checkCommands(),
    ...checkNoBareNpx(),
  ];
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const src = process.argv[2];
  if (!src) { console.error("Usage: node test/cli/pack.mjs <npm-pack-dry-run.json>"); process.exit(2); }
  const json = JSON.parse(fs.readFileSync(src, "utf8"));
  console.log(`${json[0].files.length} files in ${json[0].filename}`);
  const problems = checkAll(json);
  for (const p of problems) console.error(`FAIL: ${p}`);
  if (problems.length) process.exit(1);
  console.log("package checks passed (exact file list, no deps or scripts, VERSION, command frontmatter, no bare npx)");
}
