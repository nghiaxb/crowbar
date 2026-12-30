// Generated from lib/paths.ts by scripts/build.js. Edit that file, then run the script.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The MCP server and the CLI must read the same files. The hosts give their plugin data folder only to the server, so it
// is not used: a snapshot taken through one would not be found by the other.
export function resolveDataDir(env                    = process.env, homeDir         = os.homedir())         {
  const custom = env.CROWBAR_DATA_DIR?.trim();
  return custom ? path.resolve(custom) : path.join(homeDir, ".crowbar");
}

export function findProjectRoot(cwd         = process.cwd())         {
  const start = path.resolve(cwd);
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return start;
  }
}

export function getProjectKey(cwd         = process.cwd())         {
  const root = findProjectRoot(cwd);
  return process.platform === "win32" ? root.toLowerCase() : root;
}

export function getProjectHash(cwd         = process.cwd())         {
  return crypto.createHash("sha1").update(getProjectKey(cwd)).digest("hex").slice(0, 12);
}

/** Holds the one snapshot a project can have. */
export function getCutDir(opts                                                              = {})         {
  return path.join(resolveDataDir(opts.env, opts.homeDir), "cuts", getProjectHash(opts.cwd));
}

/** A new folder name for what one revert throws away. */
export function getCutBackupDir(opts                                                              = {})         {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return path.join(resolveDataDir(opts.env, opts.homeDir), "cut-backups", `${getProjectHash(opts.cwd)}-${stamp}`);
}
