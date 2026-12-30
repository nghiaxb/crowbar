// CLI to inspect or toggle Crowbar's always-on rules mode and mechanical guards.
// Usage:
//   node hooks/mode.js [status]
//   node hooks/mode.js <on|main|off|reset> [--project]
//   node hooks/mode.js guards <on|off|reset> [--project]
const { canRunTypeScript, resolveMode, setMode, setGuards } = require("./state");

const DESCRIPTIONS = {
  on: "ON (main session + subagents)",
  main: "MAIN only (main session; subagents skipped)",
  off: "OFF (always-on rules disabled; skills still work)",
};

const GUARD_DESCRIPTIONS = {
  on: "ON (Patch-Spiral Circuit Breaker + Contract/Generated-File Guard)",
  off: "OFF (mechanical guards disabled)",
};

function formatStatus(info) {
  const lines = [
    `Crowbar always-on rules: ${DESCRIPTIONS[info.mode]}`,
    `Active source: ${info.source} (global: ${info.globalMode}, project: ${info.projectMode || "inherit"})`,
    canRunTypeScript()
      ? `Crowbar mechanical guards: ${GUARD_DESCRIPTIONS[info.guards]} [${info.guardsSource}]`
      : `Crowbar mechanical guards: OFF (they need Node 22.18 or newer, this is ${process.version})`,
    `Project: ${info.project}`,
    `State file: ${info.stateFile}${info.stateExists ? "" : " (default, not created)"}`,
  ];
  for (const w of info.warnings) lines.push(`Warning: ${w}`);
  return lines.join("\n");
}

function main(argv = process.argv.slice(2)) {
  const args = [];
  let project = false;
  for (const arg of argv) {
    if (arg === "--project") {
      project = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log("Usage: node hooks/mode.js [status | on | main | off | reset | guards <on|off|reset>] [--project]");
      process.exit(0);
    } else {
      args.push(arg);
    }
  }

  const cmd = (args[0] || "status").toLowerCase();
  if (cmd === "guards") {
    const sub = (args[1] || "").toLowerCase();
    if (!sub || args.length > 2) {
      console.error("Usage: node hooks/mode.js guards <on|off|reset> [--project]");
      process.exit(1);
    }
    try {
      setGuards(sub, { project });
    } catch (err) {
      console.error(err.message);
      process.exit(1);
    }
  } else {
    if (args.length > 1) {
      console.error("Too many arguments. Usage: node hooks/mode.js [status | on | main | off | reset] [--project]");
      process.exit(1);
    }
    if (cmd !== "status") {
      try {
        setMode(cmd, { project });
      } catch (err) {
        console.error(err.message);
        process.exit(1);
      }
    }
  }

  const info = resolveMode();
  console.log(formatStatus(info));
  if (cmd !== "status") {
    console.log("Note: applies to guards and new subagents immediately, and to main-session rules after /clear, /compact, or restart.");
  }
}

main();
