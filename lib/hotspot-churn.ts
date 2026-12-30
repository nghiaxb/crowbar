import fs from "node:fs";
import path from "node:path";
import { getGitPrefix, gitExec, isGitWorkTree, normalizeSlashes, searchRepoLines, shouldSkipRelPath } from "./git.ts";
import type { CoChangePair, DeferralHit, HotspotEntry, HotspotResult } from "./types.ts";

const FIX_RE = /\b(fix|bug|revert|hotfix|patch)\b/i;

export function parseDeferralLine(file: string, line: number, text: string): DeferralHit | null {
  const m = text.match(/crowbar-defer:\s*(.+)$/i);
  if (!m) return null;
  const payload = m[1].trim();
  const arrowMatch = payload.match(/^(.*?)\s*(?:->|=>)\s*(.+)$/);
  if (arrowMatch && arrowMatch[1].trim() && arrowMatch[2].trim()) {
    return {
      file,
      line,
      tag: "crowbar-defer",
      limit: arrowMatch[1].trim(),
      trigger: arrowMatch[2].trim(),
      hasTrigger: true,
      raw: text.trim(),
    };
  }
  return {
    file,
    line,
    tag: "crowbar-defer",
    limit: payload,
    trigger: null,
    hasTrigger: false,
    raw: text.trim(),
  };
}

export function scanDeferralsInDir(targetDir: string): DeferralHit[] {
  const hits = searchRepoLines(targetDir, ["crowbar-defer:"]);
  const out: DeferralHit[] = [];
  for (const h of hits) {
    const parsed = parseDeferralLine(h.file, h.line, h.text);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function hotspotChurn(opts: {
  scopePath?: string;
  limitCommits?: number;
  topN?: number;
  cwd?: string;
} = {}): HotspotResult {
  const baseCwd = path.resolve(opts.cwd || process.cwd());
  const rawTarget = opts.scopePath ? path.resolve(baseCwd, opts.scopePath) : baseCwd;
  const rawLimit = opts.limitCommits !== undefined && Number.isFinite(opts.limitCommits) ? opts.limitCommits : 200;
  const rawTop = opts.topN !== undefined && Number.isFinite(opts.topN) ? opts.topN : 15;
  const limitCommits = Math.max(10, Math.min(2000, rawLimit));
  const topN = Math.max(1, Math.min(100, rawTop));
  const scopeLabel = opts.scopePath ? normalizeSlashes(opts.scopePath) : ".";

  if (!fs.existsSync(rawTarget)) {
    return { scopePath: scopeLabel, commitsAnalyzed: 0, hotspots: [], coChanges: [], deferrals: [] };
  }
  const isSingleFile = fs.statSync(rawTarget).isFile();
  const targetDir = isSingleFile ? path.dirname(rawTarget) : rawTarget;
  const singleFileName = isSingleFile ? path.basename(rawTarget) : null;
  const deferrals = isSingleFile ? [] : scanDeferralsInDir(targetDir);

  if (!isGitWorkTree(targetDir)) {
    return { scopePath: scopeLabel, commitsAnalyzed: 0, hotspots: [], coChanges: [], deferrals };
  }

  let rawLog = "";
  const prefix = getGitPrefix(targetDir);
  try {
    rawLog = gitExec(targetDir, [
      "log",
      "-n",
      String(limitCommits),
      "--name-only",
      "--format=COMMIT:%H|%s",
      "--",
      singleFileName || ".",
    ]);
  } catch {
    return { scopePath: scopeLabel, commitsAnalyzed: 0, hotspots: [], coChanges: [], deferrals };
  }

  const fileCommitSets = new Map<string, Set<string>>();
  const fileFixCounts = new Map<string, number>();
  let currentSha = "";
  let currentIsFix = false;
  let commitsAnalyzed = 0;
  const seenInCurrentCommit = new Set<string>();

  for (const rawLine of rawLog.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("COMMIT:")) {
      const rest = line.slice("COMMIT:".length);
      const sep = rest.indexOf("|");
      currentSha = sep >= 0 ? rest.slice(0, sep) : rest;
      const subject = sep >= 0 ? rest.slice(sep + 1) : "";
      currentIsFix = FIX_RE.test(subject);
      commitsAnalyzed++;
      seenInCurrentCommit.clear();
      continue;
    }
    if (!currentSha) continue;

    let rel = normalizeSlashes(line);
    if (prefix) {
      if (!rel.startsWith(prefix)) continue;
      rel = rel.slice(prefix.length);
    }
    if (!rel || shouldSkipRelPath(rel) || seenInCurrentCommit.has(rel)) continue;
    if (!fs.existsSync(path.join(targetDir, rel))) continue;
    seenInCurrentCommit.add(rel);

    let set = fileCommitSets.get(rel);
    if (!set) {
      set = new Set<string>();
      fileCommitSets.set(rel, set);
    }
    set.add(currentSha);
    if (currentIsFix) {
      fileFixCounts.set(rel, (fileFixCounts.get(rel) || 0) + 1);
    }
  }

  const hotspots: HotspotEntry[] = [...fileCommitSets.entries()]
    .map(([file, set]) => ({
      file,
      commits: set.size,
      fixCommits: fileFixCounts.get(file) || 0,
    }))
    .filter((h) => h.commits >= (isSingleFile ? 1 : 2))
    .sort((a, b) => b.commits - a.commits || b.fixCommits - a.fixCommits || a.file.localeCompare(b.file))
    .slice(0, topN);

  const frequentFiles = [...fileCommitSets.entries()]
    .filter(([, set]) => set.size >= 3)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const coChanges: CoChangePair[] = [];
  for (let i = 0; i < frequentFiles.length; i++) {
    const [fileA, setA] = frequentFiles[i];
    for (let j = i + 1; j < frequentFiles.length; j++) {
      const [fileB, setB] = frequentFiles[j];
      let shared = 0;
      for (const sha of setA) {
        if (setB.has(sha)) shared++;
      }
      if (shared < 3) continue;
      const union = setA.size + setB.size - shared;
      const jaccard = Number((shared / union).toFixed(2));
      if (jaccard >= 0.5) {
        coChanges.push({ fileA, fileB, sharedCommits: shared, jaccard });
      }
    }
  }
  coChanges.sort((a, b) => b.sharedCommits - a.sharedCommits || b.jaccard - a.jaccard);

  return {
    scopePath: scopeLabel,
    commitsAnalyzed,
    hotspots,
    coChanges: coChanges.slice(0, topN),
    deferrals,
  };
}
