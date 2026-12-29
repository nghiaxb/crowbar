import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function resolveDataDir(env: NodeJS.ProcessEnv = process.env, homeDir: string = os.homedir()): string {
  const candidate = env.CROWBAR_DATA_DIR || env.CLAUDE_PLUGIN_DATA || env.PLUGIN_DATA;
  if (candidate && candidate.trim()) {
    return path.resolve(candidate.trim());
  }
  return path.join(homeDir, ".crowbar");
}

export function findProjectRoot(cwd: string = process.cwd()): string {
  const start = path.resolve(cwd);
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return start;
  }
}

export function getProjectKey(cwd: string = process.cwd()): string {
  const root = findProjectRoot(cwd);
  return process.platform === "win32" ? root.toLowerCase() : root;
}

export function getProjectHash(cwd: string = process.cwd()): string {
  return crypto.createHash("sha1").update(getProjectKey(cwd)).digest("hex").slice(0, 12);
}

export function getSessionFilePath(opts: {
  cwd?: string;
  sessionId?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string {
  const dataDir = resolveDataDir(opts.env, opts.homeDir);
  const projHash = getProjectHash(opts.cwd);
  const sessRaw = (opts.sessionId || "default").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 36);
  return path.join(dataDir, "sessions", `${projHash}-${sessRaw}.json`);
}

export function getLedgerFilePath(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string {
  const dataDir = resolveDataDir(opts.env, opts.homeDir);
  const projHash = getProjectHash(opts.cwd);
  return path.join(dataDir, "ledgers", `${projHash}.json`);
}

export function getSnapshotFilePath(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): string {
  const dataDir = resolveDataDir(opts.env, opts.homeDir);
  const projHash = getProjectHash(opts.cwd);
  return path.join(dataDir, "cut-snapshots", `${projHash}.json`);
}
