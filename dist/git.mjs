// Generated from lib/git.ts by scripts/build.js. Edit that file, then run the script.
import { execFileSync } from "node:child_process";
import path from "node:path";

const GIT_MAX_BUFFER = 64 * 1024 * 1024;

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".venv",
  "venv",
  "__pycache__",
  "dist",
  "build",
  "target",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  "vendor",
]);

const LOCKFILES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "uv.lock",
  "poetry.lock",
  "pipfile.lock",
  "cargo.lock",
  "composer.lock",
  "gemfile.lock",
  "go.sum",
  "flake.lock",
]);

export function normalizeSlashes(p        )         {
  return p.replace(/\\/g, "/");
}

export function gitExec(cwd        , args          )         {
  return execFileSync("git", ["-c", "core.quotepath=false", ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: GIT_MAX_BUFFER,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function isGitWorkTree(cwd        )          {
  try {
    return gitExec(cwd, ["rev-parse", "--is-inside-work-tree"]).trim() === "true";
  } catch {
    return false;
  }
}

export function getGitPrefix(cwd        )         {
  try {
    return normalizeSlashes(gitExec(cwd, ["rev-parse", "--show-prefix"]).trim());
  } catch {
    return "";
  }
}

export function getHeadSha(cwd        )                {
  try {
    return gitExec(cwd, ["rev-parse", "--verify", "HEAD"]).trim() || null;
  } catch {
    return null;
  }
}

export function isTrackedInHead(cwd        , filePath        )          {
  if (!isGitWorkTree(cwd) || !getHeadSha(cwd)) return false;
  const rel = path.isAbsolute(filePath)
    ? normalizeSlashes(path.relative(cwd, filePath))
    : normalizeSlashes(filePath);
  if (!rel || rel.startsWith("..")) return false;
  try {
    const out = gitExec(cwd, ["ls-tree", "--name-only", "HEAD", "--", rel]).trim();
    if (out.length > 0) return true;
    if (process.platform === "win32") {
      const targetLower = rel.toLowerCase();
      const all = gitExec(cwd, ["ls-tree", "-r", "--name-only", "HEAD"]);
      return all.split(/\r?\n/).some((line) => normalizeSlashes(line.trim()).toLowerCase() === targetLower);
    }
    return false;
  } catch {
    return false;
  }
}

export function shouldSkipRelPath(rel        )          {
  const norm = normalizeSlashes(rel);
  const parts = norm.split("/");
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  const base = parts[parts.length - 1].toLowerCase();
  if (LOCKFILES.has(base)) return true;
  return false;
}
