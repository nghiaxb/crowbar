import fs from "node:fs";
import path from "node:path";
import { getHeadSha, gitExec, isGitWorkTree, isTrackedInHead, normalizeSlashes } from "./git.ts";
import { findProjectRoot, getCutBackupDir, getCutDir } from "./paths.ts";
import type { CutDone, CutFileState, CutRevert, CutSnapshot } from "./types.ts";

// A larger file is not copied, and so never reverted.
const MAX_COPY_BYTES = 5 * 1024 * 1024;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

interface CutOpts {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}

function countLines(buf: Buffer): number {
  if (buf.length === 0) return 0;
  let lines = 0;
  for (const byte of buf) if (byte === 0x0a) lines++;
  return buf[buf.length - 1] === 0x0a ? lines : lines + 1;
}

function collectDirtyPaths(root: string): string[] {
  const tokens = gitExec(root, ["status", "--porcelain", "-z", "-uall"]).split("\0").filter(Boolean);
  const paths = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const status = tokens[i].slice(0, 2);
    paths.add(normalizeSlashes(tokens[i].slice(3)));
    // A rename or copy lists its old path as the next token.
    if (/[RC]/.test(status) && i + 1 < tokens.length) paths.add(normalizeSlashes(tokens[++i]));
  }
  return [...paths].filter(Boolean);
}

function readPlainFile(full: string): Buffer | null {
  const st = fs.lstatSync(full, { throwIfNoEntry: false });
  return st?.isFile() ? fs.readFileSync(full) : null;
}

function requireGitRoot(cwd?: string): string {
  const root = findProjectRoot(cwd);
  if (!isGitWorkTree(root)) throw new Error("A cut snapshot needs a git repository.");
  return root;
}

function loadSnapshot(dir: string): CutSnapshot | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "snapshot.json"), "utf8")) as CutSnapshot;
  } catch {
    return null;
  }
}

// Content of a file as the snapshot saw it; null when it did not exist, undefined when it was not copied.
function contentAtSnapshot(root: string, dir: string, snap: CutSnapshot, rel: string): Buffer | null | undefined {
  const state = snap.files[rel];
  if (state) {
    if (!state.existed) return null;
    return state.copy ? fs.readFileSync(path.join(dir, state.copy)) : undefined;
  }
  // Clean at snapshot time: what HEAD holds.
  return isTrackedInHead(root, rel) ? Buffer.from(gitExec(root, ["show", `HEAD:${rel}`]), "utf8") : null;
}

function changedSince(root: string, dir: string, snap: CutSnapshot): string[] {
  const out: string[] = [];
  for (const rel of new Set([...collectDirtyPaths(root), ...Object.keys(snap.files)])) {
    if (!snap.files[rel]) {
      out.push(rel);
      continue;
    }
    const before = contentAtSnapshot(root, dir, snap, rel);
    const now = readPlainFile(path.join(root, rel));
    if (before === undefined) continue;
    if (before === null || now === null ? before !== now : !before.equals(now)) out.push(rel);
  }
  return out.sort();
}

// Drops snapshots and backups, of any project, that nobody touched for a week.
function pruneStale(opts: CutOpts): void {
  for (const folder of [path.dirname(getCutDir(opts)), path.dirname(getCutBackupDir(opts))]) {
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      const full = path.join(folder, name);
      try {
        if (Date.now() - fs.statSync(full).mtimeMs > KEEP_MS) fs.rmSync(full, { recursive: true, force: true });
      } catch {
        // Another session removed it first.
      }
    }
  }
}

export function snapshotCut(opts: CutOpts = {}): CutSnapshot {
  const root = requireGitRoot(opts.cwd);
  const dir = getCutDir({ ...opts, cwd: root });
  pruneStale({ ...opts, cwd: root });
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  const files: Record<string, CutFileState> = {};
  let n = 0;
  for (const rel of collectDirtyPaths(root)) {
    const full = path.join(root, rel);
    const st = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!st) {
      files[rel] = { existed: false };
    } else if (!st.isFile() || st.size > MAX_COPY_BYTES) {
      files[rel] = { existed: true };
    } else {
      const copy = `${++n}.copy`;
      fs.copyFileSync(full, path.join(dir, copy));
      files[rel] = { existed: true, copy };
    }
  }

  let indexTree: string | null = null;
  try {
    indexTree = gitExec(root, ["write-tree"]).trim() || null;
  } catch {
    // An index with unmerged entries has no tree: a revert then leaves the index alone.
  }

  const snap: CutSnapshot = { projectRoot: root, headSha: getHeadSha(root), indexTree, createdAt: new Date().toISOString(), files };
  fs.writeFileSync(path.join(dir, "snapshot.json"), JSON.stringify(snap, null, 2) + "\n", "utf8");
  return snap;
}

/**
 * Puts the named files back as the snapshot saw them. Nothing else is touched, since other changes may be the
 * user's, and what is thrown away is copied to a backup folder first.
 */
export function revertCut(opts: CutOpts & { files: string[] }): CutRevert {
  const root = requireGitRoot(opts.cwd);
  const dir = getCutDir({ ...opts, cwd: root });
  const snap = loadSnapshot(dir);
  if (!snap) throw new Error("No snapshot to go back to: nothing was changed.");
  if (snap.headSha !== getHeadSha(root)) throw new Error("HEAD moved since the snapshot: nothing was changed. Use git to undo the cut.");
  if (opts.files.length === 0) throw new Error("Name the files of the cut to revert: nothing was changed.");

  const base = path.resolve(opts.cwd || process.cwd());
  const backupDir = getCutBackupDir({ ...opts, cwd: root });
  const changed = new Set(changedSince(root, dir, snap));
  const reverted: string[] = [];
  const kept: Array<{ file: string; reason: string }> = [];
  let backedUp = false;

  for (const file of new Set(opts.files)) {
    // A path is read from the caller's folder first, then from the repo root.
    const candidates = [path.resolve(base, file), path.resolve(root, file)].map((full) => normalizeSlashes(path.relative(root, full)));
    const rel = candidates.find((c) => changed.has(c)) ?? candidates[0];
    const full = path.join(root, rel);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
      kept.push({ file, reason: "outside the repository" });
      continue;
    }
    if (!changed.has(rel)) {
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      kept.push({ file: rel, reason: st?.isDirectory() ? "a folder: name its files" : "no change seen since the snapshot (or git ignores it)" });
      continue;
    }
    const st = fs.lstatSync(full, { throwIfNoEntry: false });
    if (st && !st.isFile()) {
      kept.push({ file: rel, reason: "not a regular file" });
      continue;
    }

    if (st) {
      const backup = path.join(backupDir, rel);
      fs.mkdirSync(path.dirname(backup), { recursive: true });
      fs.copyFileSync(full, backup);
      backedUp = true;
    }
    const state = snap.files[rel];
    if (state?.copy) {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.copyFileSync(path.join(dir, state.copy), full);
    } else if (!state && isTrackedInHead(root, rel)) {
      // Index and file together: restored alone, a file with converted line endings still shows as modified.
      const from = snap.indexTree ? [`--source=${snap.indexTree}`, "--staged"] : ["--source=HEAD"];
      gitExec(root, ["restore", ...from, "--worktree", "--", rel]);
      reverted.push(rel);
      continue;
    } else if (st) {
      fs.unlinkSync(full);
    }
    if (snap.indexTree) {
      try {
        gitExec(root, ["reset", "-q", snap.indexTree, "--", rel]);
      } catch {
        // In neither the index nor the tree: nothing was staged for it.
      }
    }
    reverted.push(rel);
  }

  return { reverted, kept, notReverted: changedSince(root, dir, snap), backupDir: backedUp ? backupDir : null };
}

export function formatRevert(res: CutRevert): string {
  return [
    `Reverted: ${res.reverted.join(", ") || "nothing"}.`,
    ...(res.backupDir ? [`What it dropped is kept for at least 7 days in ${res.backupDir}`] : []),
    ...res.kept.map((k) => `Left as it is: ${k.file} (${k.reason})`),
    ...(res.notReverted.length ? [`Also changed since the snapshot, not named and so not touched: ${res.notReverted.slice(0, 20).join(", ")}`] : []),
  ].join("\n");
}

/** Ends a cut that holds: reports its net size and drops the snapshot. */
export function finishCut(opts: CutOpts = {}): CutDone {
  const root = requireGitRoot(opts.cwd);
  const dir = getCutDir({ ...opts, cwd: root });
  const snap = loadSnapshot(dir);
  if (!snap) throw new Error("No snapshot to compare with.");
  if (snap.headSha !== getHeadSha(root)) throw new Error("HEAD moved since the snapshot: read the size of the cut from git.");
  const files = changedSince(root, dir, snap);
  let netLines = 0;
  for (const rel of files) {
    const before = contentAtSnapshot(root, dir, snap, rel);
    const now = readPlainFile(path.join(root, rel));
    netLines += (now ? countLines(now) : 0) - (before ? countLines(before) : 0);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  return { files, netLines };
}
