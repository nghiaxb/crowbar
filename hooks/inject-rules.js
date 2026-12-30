// Injects the core rules (plus active settled-decisions/contracts anchor) into the main session
// and subagents according to Crowbar's mode.
// Usage: node inject-rules.js <SessionStart|SubagentStart>. The event comes as an argument
// because reading stdin can hang on Windows.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const rules = require("./rules");
const { resolveMode, projectRoot, projectKey } = require("./state");

const event = process.argv[2] || "SessionStart";
const info = resolveMode();

// The command that turns the rules back on depends on which setting turned them off.
const REENABLE = {
  project: "run /crowbar:mode reset --project",
  env: "unset CROWBAR_RULES",
  global: "run /crowbar:mode on",
};

function resolveDataDir(env = process.env, homeDir = os.homedir()) {
  const candidate = env.CROWBAR_DATA_DIR || env.CLAUDE_PLUGIN_DATA || env.PLUGIN_DATA;
  return candidate && candidate.trim() ? path.resolve(candidate.trim()) : path.join(homeDir, ".crowbar");
}

function loadCompactAnchor(cwd = process.cwd()) {
  const root = projectRoot(cwd);
  const hash = crypto.createHash("sha1").update(projectKey(root)).digest("hex").slice(0, 12);
  const ledgerFile = path.join(resolveDataDir(), "ledgers", `${hash}.json`);
  let decisions = [];
  if (fs.existsSync(ledgerFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(ledgerFile, "utf8"));
      if (Array.isArray(parsed.decisions)) decisions = parsed.decisions;
    } catch {
      // Ignore malformed ledger
    }
  }
  let contracts = null;
  for (const rel of [".crowbar/contracts.md", "docs/CONTRACTS.md", "CONTRACTS.md"]) {
    const p = path.join(root, rel);
    if (fs.existsSync(p)) {
      try {
        const text = fs.readFileSync(p, "utf8").trim();
        if (text) {
          contracts = text.length > 700 ? text.slice(0, 700) + "\n..." : text;
          break;
        }
      } catch {
        // Ignore unreadable contracts file
      }
    }
  }
  if (decisions.length === 0 && !contracts) return null;
  const lines = ["<crowbar-anchor>", "Active settled decisions and data contracts (preserved across compaction):"];
  if (decisions.length > 0) {
    lines.push("## Settled Decisions");
    for (const d of decisions.slice(-10)) {
      lines.push(`- [${d.category || "PLAN"}] ${d.topic}: ${d.decision} (${d.reason || ""})`);
    }
  }
  if (contracts) {
    lines.push("## Data & External Contracts");
    lines.push(contracts);
  }
  lines.push("</crowbar-anchor>");
  const joined = lines.join("\n");
  return joined.length > 1500 ? joined.slice(0, 1475) + "\n...\n</crowbar-anchor>" : joined;
}

// Shown only when the rules are not fully on, or something is wrong, so a quiet start means ON.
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

const payload = {};
const banner = sessionBanner(info);
if (banner) payload.systemMessage = banner;
if (info.mode === "on" || info.mode === "main") {
  const anchor = loadCompactAnchor();
  const context = anchor ? `${rules()}\n\n${anchor}` : rules();
  payload.hookSpecificOutput = { hookEventName: event, additionalContext: context };
}
process.stdout.write(JSON.stringify(payload));
