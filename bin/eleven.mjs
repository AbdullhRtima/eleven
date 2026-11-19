#!/usr/bin/env node
// eleven-kit: install, update or serve eleven from npm. Usage: npx eleven-kit@latest help
// This file imports nothing, so an older Node still gets this far and can say what it needs.
var version = String(process.versions.node);
if (!(Number(version.split(".")[0]) >= 22)) {
  console.error("eleven needs Node 22 or later; you have v" + version + ".");
  process.exit(1);
}
import("./cli.mjs").then(
  function (cli) { return cli.main(process.argv.slice(2)); }
).then(
  function (code) { if (typeof code === "number") process.exitCode = code; },
  function (err) { console.error(err && err.message ? err.message : String(err)); process.exitCode = 1; }
);
