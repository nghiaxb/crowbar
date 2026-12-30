// Injects the core rules (plus active settled-decisions/contracts anchor) into the main session
// and subagents according to Crowbar's mode.
// Usage: node inject-rules.js <SessionStart|SubagentStart> [clear]. The event and its source come as
// arguments because reading stdin can hang on Windows.
const rules = require("./rules");
const { resolveMode } = require("./state");
const { buildCompactAnchor, clearDecisions, pruneStale } = require("./anchor");

const event = process.argv[2] || "SessionStart";
const info = resolveMode();

const REENABLE = {
  project: "run /crowbar:mode reset --project",
  env: "unset CROWBAR_RULES",
  global: "run /crowbar:mode on",
};

function sessionBanner(info) {
  const suffix = info.source === "default" ? "" : ` (${info.source})`;
  const warn = info.warnings.length ? ` [warning: ${info.warnings.join("; ")}]` : "";
  if (info.mode === "on") return warn ? `Crowbar rules: ON${suffix}${warn}` : null;
  if (info.mode === "main") return `Crowbar rules: MAIN only${suffix} — subagents skipped${warn}`;
  return `Crowbar rules: OFF${suffix} — ${REENABLE[info.source]} to re-enable${warn}`;
}

if (event === "SubagentStart") {
  if (info.mode !== "on") process.exit(0);
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: event, additionalContext: rules() },
    })
  );
  process.exit(0);
}

// After /clear the settled decisions belong to a finished conversation.
if (process.argv[3] === "clear") clearDecisions();
pruneStale();

const payload = {};
const banner = sessionBanner(info);
if (banner) payload.systemMessage = banner;
if (info.mode === "on" || info.mode === "main") {
  const anchor = buildCompactAnchor();
  const context = anchor ? `${rules()}\n\n${anchor}` : rules();
  payload.hookSpecificOutput = { hookEventName: event, additionalContext: context };
}
process.stdout.write(JSON.stringify(payload));
