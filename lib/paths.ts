import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Hooks, the MCP server and the CLI must read the same files. The hosts give their plugin data folder only to the
// first two, so it is not used: a decision recorded through the CLI would never reach the hook.
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env, homeDir: string = os.homedir()): string {
  const custom = env.CROWBAR_DATA_DIR?.trim();
  return custom ? path.resolve(custom) : path.join(homeDir, ".crowbar");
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

/** Holds the one snapshot a project can have. */
export function getCutDir(opts: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string } = {}): string {
  return path.join(resolveDataDir(opts.env, opts.homeDir), "cuts", getProjectHash(opts.cwd));
}

/** A new folder name for what one revert throws away. */
export function getCutBackupDir(opts: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string } = {}): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(resolveDataDir(opts.env, opts.homeDir), "cut-backups", `${getProjectHash(opts.cwd)}-${stamp}`);
}
