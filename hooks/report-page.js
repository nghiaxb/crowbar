// Claude Code's Stop hook: when the reply that just ended is a review or scan report, a script turns it into a page
// (lib/report-page.ts), names it to the user, and opens it when the list is long or the host hides that line. It also
// keeps what answers.js needs to remember the user's answers. The model has no part in it, so it costs no tokens. Any
// other reply, and any failure, ends in silence: the report is already in the chat.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { saveReport } = require("./answers");
const { canRunTypeScript } = require("./state");
const { onInput } = require("./stdin");

// "2. [HIGH]" or a table row "| 2 | HIGH |": most replies have none, and stop here before the TypeScript is loaded.
const MAYBE_CLAIM = /^[ #*]*\d{1,4}[.)][ *]*`?\[[^\]\n]+\]|^\s*\|[ *]*\d{1,4}[.) *]*\|/m;

async function main(input) {
  const event = JSON.parse(input);
  const reply = event.last_assistant_message;
  if (typeof reply !== "string" || !MAYBE_CLAIM.test(reply) || !canRunTypeScript()) return;
  process.removeAllListeners("warning");
  const { isReport, openPage, opensAlone, writeReportPage } = await import(pathToFileURL(path.join(__dirname, "..", "lib", "report-page.ts")).href);
  if (!isReport(reply)) return;
  // A folder of its own, which on a shared machine only this user can read.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "crowbar-report-")), "report.md");
  fs.writeFileSync(file, reply);
  const page = writeReportPage(file);
  try {
    saveReport(event, page.claims);
  } catch {
    // The page does not depend on it.
  }
  if (opensAlone(page.claims.length, process.env.CLAUDE_CODE_ENTRYPOINT)) openPage(page.htmlPath);
  const systemMessage = `Report page, to filter the claims and tick the ones to fix: ${page.htmlPath}`;
  return JSON.stringify({ systemMessage });
}

onInput(main);
