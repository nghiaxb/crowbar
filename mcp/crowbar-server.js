// Starts crowbar-server.ts, or says plainly why it cannot.
const path = require("path");
const { pathToFileURL } = require("url");
const { canRunTypeScript } = require("../hooks/state");

if (!canRunTypeScript()) {
  console.error(`Crowbar's MCP tools need Node 22.18 or newer (this is ${process.version}). The rules and skills work without them.`);
  process.exit(1);
}
process.removeAllListeners("warning");
import(pathToFileURL(path.join(__dirname, "crowbar-server.ts")).href);
