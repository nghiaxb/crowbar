import fs from "node:fs";
import path from "node:path";
import { scanDeferralsInDir } from "./hotspot-churn.ts";
import { findProjectRoot, getLedgerFilePath } from "./paths.ts";
import type { DecisionRecord, DeferralHit, LedgerState } from "./types.ts";

const MAX_ANCHOR_CHARS = 1500;

function readRawLedger(file: string, projectRoot: string): LedgerState {
  if (!fs.existsSync(file)) {
    return { projectRoot, decisions: [] };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<LedgerState>;
    const decisions = Array.isArray(parsed.decisions) ? parsed.decisions : [];
    return { projectRoot, decisions };
  } catch {
    return { projectRoot, decisions: [] };
  }
}

function writeRawLedger(file: string, state: LedgerState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export function readContractsExcerpt(projectRoot: string, maxChars = 700): string | null {
  const candidates = [
    path.join(projectRoot, ".crowbar", "contracts.md"),
    path.join(projectRoot, "docs", "CONTRACTS.md"),
    path.join(projectRoot, "CONTRACTS.md"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      try {
        const raw = fs.readFileSync(candidate, "utf8").trim();
        if (!raw) continue;
        return raw.length > maxChars ? raw.slice(0, maxChars) + "\n..." : raw;
      } catch {
        // Ignore unreadable candidate
      }
    }
  }
  return null;
}

export function recordDecision(opts: {
  topic: string;
  category: string;
  decision: string;
  reason: string;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}): LedgerState {
  const projectRoot = findProjectRoot(opts.cwd);
  const file = getLedgerFilePath({ cwd: projectRoot, env: opts.env, homeDir: opts.homeDir });
  const state = readRawLedger(file, projectRoot);
  const normTopic = opts.topic.trim().toLowerCase();
  const entry: DecisionRecord = {
    topic: opts.topic.trim(),
    category: (opts.category || "PLAN").trim().toUpperCase(),
    decision: opts.decision.trim(),
    reason: opts.reason.trim(),
    updatedAt: new Date().toISOString(),
  };

  const existingIdx = state.decisions.findIndex((d) => d.topic.trim().toLowerCase() === normTopic);
  if (existingIdx >= 0) {
    state.decisions[existingIdx] = entry;
  } else {
    state.decisions.push(entry);
  }
  // Cap to most recent 25 active decisions so ledger never bloats
  if (state.decisions.length > 25) {
    state.decisions = state.decisions.slice(state.decisions.length - 25);
  }
  writeRawLedger(file, state);
  return state;
}

export function clearLedger(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): void {
  const projectRoot = findProjectRoot(opts.cwd);
  const file = getLedgerFilePath({ cwd: projectRoot, env: opts.env, homeDir: opts.homeDir });
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

export function getLedger(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): LedgerState & { contractsExcerpt: string | null } {
  const projectRoot = findProjectRoot(opts.cwd);
  const file = getLedgerFilePath({ cwd: projectRoot, env: opts.env, homeDir: opts.homeDir });
  const state = readRawLedger(file, projectRoot);
  return {
    ...state,
    contractsExcerpt: readContractsExcerpt(projectRoot),
  };
}

export function buildCompactAnchor(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string | null {
  const { decisions, contractsExcerpt } = getLedger(opts);
  if (decisions.length === 0 && !contractsExcerpt) return null;

  const lines: string[] = ["<crowbar-anchor>", "Active settled decisions and data contracts (preserved across compaction):"];
  if (decisions.length > 0) {
    lines.push("## Settled Decisions");
    for (const d of decisions.slice(-10)) {
      lines.push(`- [${d.category}] ${d.topic}: ${d.decision} (${d.reason})`);
    }
  }
  if (contractsExcerpt) {
    lines.push("## Data & External Contracts");
    lines.push(contractsExcerpt);
  }
  lines.push("</crowbar-anchor>");

  let joined = lines.join("\n");
  if (joined.length > MAX_ANCHOR_CHARS) {
    const budget = MAX_ANCHOR_CHARS - "\n...\n</crowbar-anchor>".length;
    joined = joined.slice(0, budget) + "\n...\n</crowbar-anchor>";
  }
  return joined;
}

export function auditDeferrals(opts: { cwd?: string } = {}): DeferralHit[] {
  const root = findProjectRoot(opts.cwd);
  return scanDeferralsInDir(root);
}
