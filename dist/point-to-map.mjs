// Generated from hooks/point-to-map.ts by scripts/build.js. Edit that file, then run the script.
// Antigravity's session start hook: points the session to the project's data map. Claude Code gets the same line through
// inject-rules.ts.
import { mapPointer } from "./data-map.mjs";
import { resolveMode } from "./state.mjs";

function reply(raw        )         {
  let input                                              = {};
  try {
    input = JSON.parse(raw) || {};
  } catch {
    // No payload: use the folder the hook runs in.
  }
  const cwd = input.cwd || (Array.isArray(input.workspacePaths) && input.workspacePaths[0]) || process.cwd();
  const text = resolveMode({ cwd }).mode === "off" ? null : mapPointer(cwd);
  if (!text) return {};
  return { injectSteps: [{ systemMessage: { systemMessage: text } }] };
}

let raw = "";
let done = false;
const finish = () => {
  if (done) return;
  done = true;
  process.stdout.write(JSON.stringify(reply(raw)) + "\n", () => process.exit(0));
};
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  raw += chunk;
  try {
    JSON.parse(raw);
  } catch {
    return;
  }
  finish();
});
process.stdin.once("end", finish);
// On Windows a host may never close the pipe, or send nothing.
setTimeout(finish, 500);
