// Writes dist/*.mjs, the JavaScript that the hooks, the CLI and the MCP server run, from the TypeScript in lib/, hooks/,
// cli/ and mcp/: the same code without its types, so that it runs on Node 18. Plugins are installed as a copy of the repo with
// no build step, so dist/ is committed.
//   node scripts/build.js          write it (needs Node 22.13 or newer)
//   node scripts/build.js --check  exit 1 if it is out of date (CI)
const fs = require("fs");
const path = require("path");
const { stripTypeScriptTypes } = require("module");

if (!stripTypeScriptTypes) {
  console.error(`Building needs Node 22.13 or newer (this is ${process.version}). Running crowbar does not.`);
  process.exit(1);
}
process.removeAllListeners("warning");

const root = path.join(__dirname, "..");
const dist = path.join(root, "dist");

function build(rel) {
  const source = fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/g, "\n");
  // Types leave blanks behind, and a trailing space of the source could be part of a string.
  if (/[ \t]$/m.test(source)) throw new Error(`${rel} has a line that ends in a space`);
  const code = stripTypeScriptTypes(source)
    .replace(/[ \t]+$/gm, "")
    // dist/ is flat: "../lib/cut.ts" and "./cut.ts" are both "./cut.mjs" there.
    .replace(/(\bfrom |\bimport\()"\.{1,2}\/(?:lib\/)?([\w-]+)\.ts"/g, '$1"./$2.mjs"')
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // A hook that cannot load ends in silence, so an import the line above does not know must fail here.
  const missed = /["'`]\.{1,2}\/[^"'`\n]*\.ts["'`]/.exec(code);
  if (missed) throw new Error(`${rel}: ${missed[0]} would not load from dist/`);
  return code && `// Generated from ${rel} by scripts/build.js. Edit that file, then run the script.\n${code}\n`;
}

const files = new Map();
for (const dir of ["lib", "hooks", "cli", "mcp"]) {
  for (const name of fs.readdirSync(path.join(root, dir))) {
    if (!name.endsWith(".ts") || name.endsWith(".d.ts")) continue;
    const out = name.replace(/\.ts$/, ".mjs");
    if (files.has(out)) throw new Error(`two sources build dist/${out}`);
    const code = build(`${dir}/${name}`);
    // A file of types alone leaves nothing to run.
    if (code.replace(/^\/\/.*$/gm, "").replace(/export \{\};?/g, "").trim()) files.set(out, code);
  }
}

const check = process.argv.includes("--check");
const present = fs.existsSync(dist) ? fs.readdirSync(dist) : [];
let stale = 0;
for (const name of new Set([...files.keys(), ...present])) {
  const file = path.join(dist, name);
  const current = present.includes(name) ? fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n") : undefined;
  if (current === files.get(name)) continue;
  stale++;
  if (check) console.error(`dist/${name} is out of date: run node scripts/build.js`);
  else if (files.has(name)) {
    fs.mkdirSync(dist, { recursive: true });
    fs.writeFileSync(file, files.get(name));
    console.log(`wrote dist/${name}`);
  } else {
    fs.rmSync(file);
    console.log(`removed dist/${name}`);
  }
}
process.exit(check && stale ? 1 : 0);
