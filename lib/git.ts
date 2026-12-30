import { execFileSync, spawnSync } from "node:child_process";
import fs, { type Dirent } from "node:fs";
import path from "node:path";

export const GIT_MAX_BUFFER = 64 * 1024 * 1024;

export const SKIP_DIRS = new Set([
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

export const LOCKFILES = new Set([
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

const MAX_SCAN_FILE_BYTES = 512 * 1024;

let cachedRg: boolean | null = null;

export function hasRipgrep(): boolean {
  if (cachedRg !== null) return cachedRg;
  try {
    const res = spawnSync("rg", ["--version"], { encoding: "utf8", timeout: 2000 });
    cachedRg = res.status === 0;
  } catch {
    cachedRg = false;
  }
  return cachedRg;
}

export function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, "/");
}

export function gitExec(cwd: string, args: string[]): string {
  return execFileSync("git", ["-c", "core.quotepath=false", ...args], {
    cwd,
    encoding: "utf8",
    maxBuffer: GIT_MAX_BUFFER,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function isGitWorkTree(cwd: string): boolean {
  try {
    return gitExec(cwd, ["rev-parse", "--is-inside-work-tree"]).trim() === "true";
  } catch {
    return false;
  }
}

export function getGitPrefix(cwd: string): string {
  try {
    return normalizeSlashes(gitExec(cwd, ["rev-parse", "--show-prefix"]).trim());
  } catch {
    return "";
  }
}

export function getHeadSha(cwd: string): string | null {
  try {
    return gitExec(cwd, ["rev-parse", "--verify", "HEAD"]).trim() || null;
  } catch {
    return null;
  }
}

export function isTrackedInHead(cwd: string, filePath: string): boolean {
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

export function shouldSkipRelPath(rel: string): boolean {
  const norm = normalizeSlashes(rel);
  const parts = norm.split("/");
  if (parts.some((p) => SKIP_DIRS.has(p))) return true;
  const base = parts[parts.length - 1].toLowerCase();
  if (LOCKFILES.has(base)) return true;
  return false;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function walkSearchFs(root: string, patterns: string[]): Array<{ file: string; line: number; text: string }> {
  const hits: Array<{ file: string; line: number; text: string }> = [];
  const valid = patterns.filter(Boolean);
  if (valid.length === 0) return hits;
  const unionRe = new RegExp(valid.map(escapeRegex).join("|"));

  function walk(dir: string): void {
    let entries: Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name)) walk(path.join(dir, ent.name));
      } else if (ent.isFile()) {
        if (LOCKFILES.has(ent.name.toLowerCase())) continue;
        const full = path.join(dir, ent.name);
        const rel = normalizeSlashes(path.relative(root, full));
        try {
          const st = fs.statSync(full);
          if (st.size === 0 || st.size > MAX_SCAN_FILE_BYTES) continue;
          const buf = fs.readFileSync(full);
          const checkLen = Math.min(buf.length, 2048);
          let binary = false;
          for (let i = 0; i < checkLen; i++) {
            if (buf[i] === 0) {
              binary = true;
              break;
            }
          }
          if (binary) continue;
          const text = buf.toString("utf8");
          if (!valid.some((p) => text.includes(p))) continue;
          const lines = text.split(/\r?\n/);
          for (let idx = 0; idx < lines.length; idx++) {
            if (unionRe.test(lines[idx])) {
              hits.push({ file: rel, line: idx + 1, text: lines[idx] });
            }
          }
        } catch {
          // Skip unreadable file
        }
      }
    }
  }

  walk(root);
  return hits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

export function searchRepoLines(
  cwd: string,
  patterns: string[]
): Array<{ file: string; line: number; text: string }> {
  const root = path.resolve(cwd);
  const unique = [...new Set(patterns.filter(Boolean))];
  if (unique.length === 0) return [];

  if (hasRipgrep()) {
    const args: string[] = ["--line-number", "--no-heading", "--color=never", "--fixed-strings"];
    for (const skip of SKIP_DIRS) args.push("-g", `!${skip}/**`);
    for (const lock of LOCKFILES) args.push("-g", `!${lock}`);
    for (const p of unique) args.push("-e", p);
    args.push(".");
    const res = spawnSync("rg", args, { cwd: root, encoding: "utf8", maxBuffer: GIT_MAX_BUFFER });
    if (res.status === 0 || res.status === 1) {
      const out: Array<{ file: string; line: number; text: string }> = [];
      for (const raw of (res.stdout || "").split(/\r?\n/)) {
        if (!raw) continue;
        const m = raw.match(/^(.+?):(\d+):(.*)$/);
        if (!m) continue;
        const rel = normalizeSlashes(m[1]).replace(/^\.\//, "");
        if (shouldSkipRelPath(rel)) continue;
        out.push({ file: rel, line: Number(m[2]), text: m[3] });
      }
      return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
    }
  }

  if (isGitWorkTree(root)) {
    try {
      const eArgs: string[] = ["grep", "-nI", "--untracked", "-F"];
      for (const p of unique) eArgs.push("-e", p);
      const rawOut = gitExec(root, eArgs);
      const out: Array<{ file: string; line: number; text: string }> = [];
      for (const raw of rawOut.split(/\r?\n/)) {
        if (!raw) continue;
        const m = raw.match(/^(.+?):(\d+):(.*)$/);
        if (!m) continue;
        const rel = normalizeSlashes(m[1]);
        if (shouldSkipRelPath(rel)) continue;
        out.push({ file: rel, line: Number(m[2]), text: m[3] });
      }
      return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
    } catch (err: unknown) {
      // git grep exits with status 1 when zero matches found
      const status = (err as { status?: number })?.status;
      if (status === 1) return [];
    }
  }

  return walkSearchFs(root, unique);
}
