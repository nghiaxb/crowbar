import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { scanDeferralsInDir } from "./hotspot-churn.ts";
import { findProjectRoot, getLedgerFilePath } from "./paths.ts";
import type { DecisionRecord, DeferralHit, LedgerState } from "./types.ts";

const requireCjs = createRequire(import.meta.url);
const anchorHelper = requireCjs("../hooks/anchor.js") as {
  readContractsExcerpt: (root: string, maxChars?: number) => string | null;
  readFreshDecisions: (file: string, nowMs?: number) => DecisionRecord[];
  buildCompactAnchor: (opts?: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string }) => string | null;
  clearDecisions: (opts?: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string }) => void;
  pruneStale: (opts?: { env?: NodeJS.ProcessEnv; homeDir?: string }) => void;
};

function readRawLedger(file: string, projectRoot: string): LedgerState {
  const decisions = anchorHelper.readFreshDecisions(file);
  return { projectRoot, decisions };
}

function writeRawLedger(file: string, state: LedgerState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state, null, 2) + "\n", "utf8");
}

export function readContractsExcerpt(projectRoot: string, maxChars = 700): string | null {
  return anchorHelper.readContractsExcerpt(projectRoot, maxChars);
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
  anchorHelper.clearDecisions(opts);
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
    contractsExcerpt: anchorHelper.readContractsExcerpt(projectRoot),
  };
}

export function buildCompactAnchor(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string | null {
  return anchorHelper.buildCompactAnchor(opts);
}

export function auditDeferrals(opts: { cwd?: string } = {}): DeferralHit[] {
  const root = findProjectRoot(opts.cwd);
  return scanDeferralsInDir(root);
}

export function pruneStale(opts: { env?: NodeJS.ProcessEnv; homeDir?: string } = {}): void {
  anchorHelper.pruneStale(opts);
}
