import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { findProjectRoot, getLedgerFilePath } from "./paths.ts";
import type { DecisionRecord, LedgerState } from "./types.ts";

const requireCjs = createRequire(import.meta.url);
const anchorHelper = requireCjs("../hooks/anchor.js") as {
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
} = {}): LedgerState {
  const projectRoot = findProjectRoot(opts.cwd);
  const file = getLedgerFilePath({ cwd: projectRoot, env: opts.env, homeDir: opts.homeDir });
  return readRawLedger(file, projectRoot);
}

export function buildCompactAnchor(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string | null {
  return anchorHelper.buildCompactAnchor(opts);
}

export function pruneStale(opts: { env?: NodeJS.ProcessEnv; homeDir?: string } = {}): void {
  anchorHelper.pruneStale(opts);
}
