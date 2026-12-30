// Unified cross-harness mechanical hook runner for Crowbar.
// Usage: node --no-warnings --experimental-strip-types hooks/run-hook.ts <Event> [--harness=claude|antigravity|cursor]
import { createRequire } from "node:module";
import {
  consumePendingSpiralNotice,
  evaluatePreToolGuard,
  pruneStaleSessions,
  recordPostToolAndCheckSpiral,
} from "../lib/guards.ts";
import { buildCompactAnchor, clearLedger } from "../lib/ledger.ts";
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
const { resolveMode, resolveHomeDir } = requireCjs("./state.js") as {
  resolveMode: (opts?: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string }) => {
    mode: string;
    guards: string;
  };
  resolveHomeDir: (env?: NodeJS.ProcessEnv) => string;
};

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cliEvent = argv.find((a) => !a.startsWith("-")) || "PostToolUse";
  const payload = await readHookStdin();
  const harness = detectHarness(argv, process.env, payload);
  const input = normalizeHookInput(harness, cliEvent, payload, process.cwd());
  const homeDir = resolveHomeDir(process.env);
  const modeInfo = resolveMode({ cwd: input.cwd, env: process.env, homeDir });

  // SessionStart runs before guards check so `CROWBAR_GUARDS=off` never strips `<crowbar-anchor>`
  if (cliEvent === "SessionStart" || cliEvent === "sessionStart") {
    pruneStaleSessions({ cwd: input.cwd, env: process.env, homeDir });
    if (input.source === "clear") {
      clearLedger({ cwd: input.cwd, env: process.env, homeDir });
    }
    if (modeInfo.mode === "off") {
      process.stdout.write("{}\n");
      return;
    }
    const anchor = buildCompactAnchor({ cwd: input.cwd, env: process.env, homeDir });
    process.stdout.write(JSON.stringify(formatSessionAnchorOutput(harness, anchor)) + "\n");
    return;
  }

  // Respect `/crowbar:mode guards off` or `CROWBAR_GUARDS=off` for mechanical guards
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
