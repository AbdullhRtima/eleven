#!/usr/bin/env node
// Starts `eleven serve` (any command line), checks what the live UI answers, stops it the way Ctrl+C does, and
// checks that nothing is left running (the port is free again, and on macOS/Linux the process group is gone).
// Usage: node test/cli/serve-check.mjs <project> -- <command> [args...]      (runs in <project>)
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import url from "node:url";

const WIN = process.platform === "win32";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function request(port, { method = "GET", p = "/", host = `127.0.0.1:${port}` } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: p, headers: { Host: host } }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, type: String(res.headers["content-type"] || ""), body }));
    });
    req.on("error", reject);
    req.end();
  });
}

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  });
}

// Returns a list of problems; empty means every check passed.
export async function checkServe({ cmd, args, cwd, project, timeoutMs = 120000 }) {
  const problems = [];
  // On Windows npm/npx are .cmd files, which only start through a shell.
  const quote = (a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const child = WIN && !/\.exe$/i.test(cmd)
    ? spawn([cmd, ...args].map(quote).join(" "), { cwd, shell: true, stdio: ["ignore", "pipe", "pipe"] })
    : spawn(cmd, args, { cwd, detached: !WIN, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", exited = null;
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.on("exit", (code, signal) => (exited = { code, signal }));

  let port = null;
  for (const t0 = Date.now(); Date.now() - t0 < timeoutMs && !exited; await sleep(100)) {
    const m = /http:\/\/127\.0\.0\.1:(\d+)\//.exec(out);
    if (m) { port = Number(m[1]); break; }
  }
  if (!port) {
    stop(child);
    return [`serve printed no URL (exit: ${JSON.stringify(exited)}). Output:\n${out}`];
  }
  const expect = (what, cond) => { if (!cond) problems.push(what); };
  try {
    const home = await request(port);
    expect(`GET / gave ${home.status} ${home.type}`, home.status === 200 && home.type.startsWith("text/html") && home.body.includes('name="eleven-local"'));
    const scan = await request(port, { p: "/__eleven/scan" });
    const json = scan.status === 200 ? JSON.parse(scan.body) : {};
    expect(`scan gave ${scan.status} ${scan.body.slice(0, 200)}`, json.ledger === true && json.name === path.basename(project));
    const file = await request(port, { p: "/__eleven/file?p=project.md" });
    expect(`project.md gave ${file.status}`, file.status === 200);
    const evil = await request(port, { host: "evil.example" });
    expect(`Host: evil.example gave ${evil.status}, expected 403`, evil.status === 403);
    const post = await request(port, { method: "POST" });
    expect(`POST gave ${post.status}, expected 405`, post.status === 405);
    const up = await request(port, { p: "/__eleven/file?p=../package.json" });
    expect(`file ../package.json gave ${up.status}, expected 404`, up.status === 404);
  } catch (e) {
    problems.push(`request failed: ${e.message}`);
  }

  stop(child);
  for (const t0 = Date.now(); Date.now() - t0 < 10000 && !exited; ) await sleep(100);
  let free = false;
  for (const t0 = Date.now(); Date.now() - t0 < 10000 && !(free = await portFree(port)); ) await sleep(200);
  expect(`port ${port} still in use after stopping serve`, free);
  if (!WIN) {
    let alive = true;
    for (const t0 = Date.now(); Date.now() - t0 < 10000 && alive; await sleep(100)) {
      try { process.kill(-child.pid, 0); } catch { alive = false; }
    }
    expect("a process from serve's group is still running", !alive);
  }
  return problems;
}

// Ctrl+C: SIGINT to the whole process group on macOS/Linux; on Windows end the process tree.
function stop(child) {
  if (WIN) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  else { try { process.kill(-child.pid, "SIGINT"); } catch { /* already gone */ } }
}

if (process.argv[1] && path.resolve(process.argv[1]) === url.fileURLToPath(import.meta.url)) {
  const sep = process.argv.indexOf("--");
  const project = process.argv[2];
  if (!project || sep < 0 || sep + 1 >= process.argv.length) {
    console.error("Usage: node test/cli/serve-check.mjs <project> -- <command> [args...]");
    process.exit(2);
  }
  const [cmd, ...args] = process.argv.slice(sep + 1);
  const problems = await checkServe({ cmd, args, cwd: project, project: path.resolve(project) });
  for (const p of problems) console.error(`FAIL: ${p}`);
  if (problems.length) process.exit(1);
  console.log("serve checks passed (200 page and scan, 403 wrong host, 405 POST, 404 outside the ledger, stopped, port free)");
}
