import path from "node:path";
import { gitExec, isGitWorkTree, normalizeSlashes } from "./git.ts";
import type { FenceCommit, FenceResult } from "./types.ts";

function isTestPath(rel: string): boolean {
  const norm = normalizeSlashes(rel);
  return (
    /(^|\/)(tests?|__tests__|spec|specs)\//i.test(norm) ||
    /\.(test|spec)\.[^./]+$/i.test(norm) ||
    /(^|\/)test[-_][^/]+\.[^./]+$/i.test(norm)
  );
}

function getCommitTests(cwd: string, sha: string): string[] {
  try {
    const out = gitExec(cwd, ["show", "--name-only", "--format=", sha]);
    return out
      .split(/\r?\n/)
      .map((s) => normalizeSlashes(s.trim()))
      .filter((s) => Boolean(s) && isTestPath(s))
      .sort();
  } catch {
    return [];
  }
}

export function chestertonFence(opts: {
  path?: string;
  startLine?: number;
  endLine?: number;
  symbol?: string;
  limit?: number;
  cwd?: string;
}): FenceResult {
  const cwd = path.resolve(opts.cwd || process.cwd());
  const rawLimit = opts.limit !== undefined && Number.isFinite(opts.limit) ? opts.limit : 5;
  const limit = Math.max(1, Math.min(20, rawLimit));
  const query = {
    ...(opts.path ? { path: normalizeSlashes(opts.path) } : {}),
    ...(opts.startLine !== undefined ? { startLine: opts.startLine } : {}),
    ...(opts.endLine !== undefined ? { endLine: opts.endLine } : {}),
    ...(opts.symbol ? { symbol: opts.symbol } : {}),
  };

  if (!isGitWorkTree(cwd)) {
    return { query, commits: [] };
  }

  const fmt = "%x1e%H%x1f%ad%x1f%an%x1f%s%x1f%b%x1d";
  let rawOut = "";
  try {
    if (opts.path && opts.startLine !== undefined) {
      const start = Math.max(1, opts.startLine);
      const end = Math.max(start, opts.endLine ?? start + 10);
      const rel = normalizeSlashes(opts.path);
      rawOut = gitExec(cwd, ["log", `-n`, String(limit), "--date=short", `--format=${fmt}`, `-L`, `${start},${end}:${rel}`]);
    } else if (opts.symbol) {
      const args = ["log", `-n`, String(limit), "--date=short", `--format=${fmt}`, `-S`, opts.symbol, "-p"];
      if (opts.path) args.push("--", normalizeSlashes(opts.path));
      rawOut = gitExec(cwd, args);
    } else if (opts.path) {
      rawOut = gitExec(cwd, ["log", `-n`, String(limit), "--date=short", `--format=${fmt}`, "-p", "--", normalizeSlashes(opts.path)]);
    }
  } catch {
    return { query, commits: [] };
  }

  const commits: FenceCommit[] = [];
  for (const chunk of rawOut.split("\x1e")) {
    if (!chunk.trim()) continue;
    const splitIdx = chunk.indexOf("\x1d");
    const header = splitIdx >= 0 ? chunk.slice(0, splitIdx) : chunk;
    const patchRaw = splitIdx >= 0 ? chunk.slice(splitIdx + 1).trim() : "";
    const [sha = "", date = "", author = "", subject = "", body = ""] = header.split("\x1f");
    if (!sha.trim()) continue;
    const patchLines = patchRaw ? patchRaw.split(/\r?\n/).slice(0, 25).join("\n") : undefined;
    commits.push({
      sha: sha.trim(),
      date: date.trim(),
      author: author.trim(),
      subject: subject.trim(),
      body: body.trim(),
      relatedTests: getCommitTests(cwd, sha.trim()),
      ...(patchLines ? { patchExcerpt: patchLines } : {}),
    });
  }

  return { query, commits };
}
