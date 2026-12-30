// Unified cross-harness mechanical hook runner for Crowbar.
// Usage: node --no-warnings --experimental-strip-types hooks/run-hook.ts <Event> [--harness=claude|antigravity|cursor]
import os from "node:os";
import { createRequire } from "node:module";
import { consumePendingSpiralNotice, evaluatePreToolGuard, recordPostToolAndCheckSpiral } from "../lib/guards.ts";
import { buildCompactAnchor } from "../lib/ledger.ts";
import {
  detectHarness,
  formatPostToolOutput,
  formatPreInvocationOutput,
  formatPreToolOutput,
  formatSessionAnchorOutput,
  normalizeHookInput,
} from "./adapter.ts";
import { readHookStdin } from "./stdin.ts";

const requireCjs = createRequire(import.meta.url);
const { resolveMode } = requireCjs("./state.js") as {
  resolveMode: (opts?: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string }) => {
    mode: string;
    guards: string;
  };
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cliEvent = argv.find((a) => !a.startsWith("-")) || "PostToolUse";
  const payload = await readHookStdin();
  const harness = detectHarness(argv, process.env, payload);
  const input = normalizeHookInput(harness, cliEvent, payload, process.cwd());
  const homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir();
  const modeInfo = resolveMode({ cwd: input.cwd, env: process.env, homeDir });

  // Respect `/crowbar:mode guards off` or `CROWBAR_GUARDS=off`
  if (modeInfo.guards === "off") {
    process.stdout.write("{}\n");
    return;
  }

  if (cliEvent === "PreToolUse") {
    const decision = evaluatePreToolGuard(input, { cwd: input.cwd, sessionId: input.sessionId, env: process.env, homeDir });
    process.stdout.write(JSON.stringify(formatPreToolOutput(harness, decision)) + "\n");
    return;
  }

  if (cliEvent === "PostToolUse" || cliEvent === "PostToolUseFailure" || cliEvent === "afterFileEdit") {
    const res = recordPostToolAndCheckSpiral(input, {
      cwd: input.cwd,
      sessionId: input.sessionId,
      env: process.env,
      homeDir,
    });
    process.stdout.write(JSON.stringify(formatPostToolOutput(harness, cliEvent, res.message)) + "\n");
    return;
  }

  if (cliEvent === "PreInvocation") {
    const pending = consumePendingSpiralNotice({
      cwd: input.cwd,
      sessionId: input.sessionId,
      env: process.env,
      homeDir,
    });
    process.stdout.write(JSON.stringify(formatPreInvocationOutput(harness, pending)) + "\n");
    return;
  }

  if (cliEvent === "SessionStart" || cliEvent === "sessionStart") {
    // On Antigravity & Cursor, core rules come from rules/crowbar.md / .cursor/rules/crowbar.mdc;
    // inject only the active settled-decisions/contracts anchor if present.
    if (modeInfo.mode === "off") {
      process.stdout.write("{}\n");
      return;
    }
    const anchor = buildCompactAnchor({ cwd: input.cwd, env: process.env, homeDir });
    process.stdout.write(JSON.stringify(formatSessionAnchorOutput(harness, anchor)) + "\n");
    return;
  }

  if (cliEvent === "PreCompact") {
    // Ledger & contracts already live on disk; return clean empty object.
    process.stdout.write("{}\n");
    return;
  }

  process.stdout.write("{}\n");
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch(() => {
    process.stdout.write("{}\n");
    process.exit(0);
  });
