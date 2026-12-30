// Claude Code's Stop hook: when the reply that just ended is a review or scan report, a script turns it into a page
// (lib/report-page.ts), names it to the user, and opens it when the list is long. The model has no part in it, so it
// costs no tokens. Any other reply, and any failure, ends in silence: the report is already in the chat.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { canRunTypeScript } = require("./state");

const OPEN_FROM = 10;
// "2. [HIGH]": most replies have none, and stop here before the TypeScript is loaded.
const MAYBE_CLAIM = /^[ #*]*\d{1,4}[.)][ *]*`?\[[^\]\n]+\]/m;

async function main(input) {
  const reply = JSON.parse(input).last_assistant_message;
  if (typeof reply !== "string" || !MAYBE_CLAIM.test(reply) || !canRunTypeScript()) return;
  process.removeAllListeners("warning");
  const { isReport, openPage, writeReportPage } = await import(pathToFileURL(path.join(__dirname, "..", "lib", "report-page.ts")).href);
  if (!isReport(reply)) return;
  // A folder of its own, which on a shared machine only this user can read.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "crowbar-report-")), "report.md");
  fs.writeFileSync(file, reply);
  const page = writeReportPage(file);
  // `claude -p` has nobody in front of the screen.
  const scripted = /^sdk/.test(process.env.CLAUDE_CODE_ENTRYPOINT || "");
  if (page.claims.length >= OPEN_FROM && !scripted) openPage(page.htmlPath);
  const systemMessage = `Report page, to filter the claims and tick the ones to fix: ${page.htmlPath}`;
  await new Promise((resolve) => process.stdout.write(JSON.stringify({ systemMessage }), resolve));
}

// On Windows a host may never close the pipe, so the event is read as soon as it is whole.
let input = "";
let started = false;
const exit = () => process.exit(0);
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  input += chunk;
  try {
    JSON.parse(input);
  } catch {
    return;
  }
  if (started) return;
  started = true;
  main(input).then(exit, exit);
});
process.stdin.on("end", () => started || exit());
setTimeout(() => started || exit(), 2000);
