// Injects the core rules into the main session and subagents according to Crowbar's mode, and points the main
// session to the project's data map.
// Usage: node dist/inject-rules.mjs <SessionStart|SubagentStart>. The event comes as an argument
// because reading stdin can hang on Windows.
import { mapPointer } from "../lib/data-map.ts";
import { rules } from "../lib/rules.ts";
import { resolveMode } from "../lib/state.ts";
import type { ModeInfo } from "../lib/state.ts";

const event = process.argv[2] || "SessionStart";
const info = resolveMode();

// The command that turns the rules back on depends on which setting turned them off.
const REENABLE = {
  default: "run /crowbar:mode on",
  project: "run /crowbar:mode reset --project",
  env: "unset CROWBAR_RULES",
  global: "run /crowbar:mode on",
};

// Shown only when the rules are not fully on, or something is wrong, so a quiet start means ON.
function sessionBanner(info: ModeInfo): string | null {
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

const payload: { systemMessage?: string; hookSpecificOutput?: object } = {};
const banner = sessionBanner(info);
if (banner) payload.systemMessage = banner;
if (info.mode === "on" || info.mode === "main") {
  const context = [rules(), mapPointer(process.cwd())].filter(Boolean).join("\n\n");
  payload.hookSpecificOutput = { hookEventName: event, additionalContext: context };
}
process.stdout.write(JSON.stringify(payload));
