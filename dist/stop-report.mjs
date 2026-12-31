// Generated from hooks/stop-report.ts by scripts/build.js. Edit that file, then run the script.
// Claude Code's Stop hook: when the reply that just ended is a review or scan report, a script turns it into a page
// (lib/report-page.ts), names it to the user, and opens it when the list is long or the host hides that line. It also
// keeps what lib/answers.ts needs to remember the user's answers. The model has no part in it, so it costs no tokens. Any
// other reply, and any failure, ends in silence: the report is already in the chat.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { saveReport } from "./answers.mjs";

import { isOn } from "./settings.mjs";
import { onInput } from "./stdin.mjs";

// "2. [HIGH]" or a table row "| 2 | HIGH |": most replies have none, and stop here before the page builder is loaded.
const MAYBE_CLAIM = /^[ #*]*\d{1,4}[.)][ *]*`?\[[^\]\n]+\]|^\s*\|[ *]*\d{1,4}[.) *]*\|/m;

async function main(input        )                              {
  const event            = JSON.parse(input);
  const reply = event.last_assistant_message;
  if (typeof reply !== "string" || !MAYBE_CLAIM.test(reply)) return;
  const { isReport, openPage, opensAlone, renderReport, writeReportPage } = await import("./report-page.mjs");
  if (!isReport(reply)) return;
  if (isOn("remember_answers")) {
    try {
      saveReport(event, renderReport(reply).claims);
    } catch {
      // The page does not depend on it.
    }
  }
  if (!isOn("report_page")) return;
  // A folder of its own, which on a shared machine only this user can read.
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "crowbar-report-")), "report.md");
  fs.writeFileSync(file, reply);
  const page = writeReportPage(file);
  if (opensAlone(page.claims.length)) openPage(page.htmlPath);
  const systemMessage = `Report page, to filter the claims and tick the ones to fix: ${page.htmlPath}`;
  return JSON.stringify({ systemMessage });
}

onInput(main);
