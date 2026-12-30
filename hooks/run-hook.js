// Starts run-hook.ts where Node can run TypeScript, and does nothing where it cannot: a hook that fails would
// show an error on every edit. `node hooks/mode.js` says when the guards are off for this reason.
const path = require("path");
const { pathToFileURL } = require("url");
const { canRunTypeScript } = require("./state");

if (!canRunTypeScript()) {
  process.stdout.write("{}\n");
} else {
  require("module").enableCompileCache?.();
  // Node 22 warns that type stripping is experimental.
  process.removeAllListeners("warning");
  import(pathToFileURL(path.join(__dirname, "run-hook.ts")).href);
}
