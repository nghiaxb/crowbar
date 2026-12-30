// Points a session to the project's data map, when it has one (the crowbar `contracts` skill writes it).
// Claude Code gets this through inject-rules.js. Antigravity and Cursor run this file at session start:
//   node data-map.js --harness=<antigravity|cursor>
const fs = require("fs");
const path = require("path");
const { projectRoot, resolveMode } = require("./state");

const MAP = ".crowbar/contracts.md";

function mapPointer(cwd) {
  if (!fs.existsSync(path.join(projectRoot(cwd), MAP))) return null;
  return (
    `${MAP} maps this project's data: units, who writes and reads each value, what outside systems depend on. ` +
    "Read what it says on the data you are about to touch, and correct a line that your change makes false."
  );
}

function reply(raw, harness) {
  let input = {};
  try {
    input = JSON.parse(raw) || {};
  } catch {
    // No payload: use the folder the hook runs in.
  }
  const cwd = input.cwd || (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || process.cwd();
  const text = resolveMode({ cwd }).mode === "off" ? null : mapPointer(cwd);
  if (!text) return {};
  return harness === "cursor" ? { additional_context: text } : { injectSteps: [{ systemMessage: { systemMessage: text } }] };
}

if (require.main === module) {
  let raw = "";
  const finish = () => {
    process.stdout.write(JSON.stringify(reply(raw, process.argv.includes("--harness=cursor") ? "cursor" : "antigravity")) + "\n", () => process.exit(0));
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => (raw += chunk));
  process.stdin.once("end", finish);
  // On Windows a host may never close the pipe.
  setTimeout(finish, 500);
}

module.exports = { mapPointer };
