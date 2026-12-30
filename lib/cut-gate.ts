import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { GIT_MAX_BUFFER, getHeadSha, gitExec, isGitWorkTree, isTrackedInHead, normalizeSlashes } from "./git.ts";
import { findProjectRoot, getSnapshotFilePath } from "./paths.ts";
import type { CutSnapshot, CutSnapshotFileState, CutVerifyResult } from "./types.ts";

const MAX_SNAPSHOT_FILE_BYTES = 5 * 1024 * 1024;

function countLines(buf: Buffer): number {
  if (buf.length === 0) return 0;
  let lines = 0;
  for (let i = 0; i < buf.length; i++) {
    if (buf[i] === 0x0a) lines++;
  }
  if (buf[buf.length - 1] !== 0x0a) lines++;
  return lines;
}

function collectDirtyPaths(root: string): string[] {
  const out = gitExec(root, ["status", "--porcelain", "-z", "-uall"]);
  const tokens = out.split("\0").filter(Boolean);
  const paths = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const status = tok.slice(0, 2);
    const rel = normalizeSlashes(tok.slice(3));
    if (rel) paths.add(rel);
    if ((status[0] === "R" || status[0] === "C") && i + 1 < tokens.length) {
      i++;
      const oldRel = normalizeSlashes(tokens[i]);
      if (oldRel) paths.add(oldRel);
    }
  }
  return [...paths];
}

function readHeadLineCount(root: string, rel: string): number {
  try {
    const out = gitExec(root, ["show", `HEAD:${rel}`]);
    return countLines(Buffer.from(out, "utf8"));
  } catch {
    return 0;
  }
}

function computeDeltaAgainstSnapshot(root: string, snap: CutSnapshot | null): string {
  if (!isGitWorkTree(root)) return "";
  if (!snap || snap.headSha !== getHeadSha(root)) {
    try {
      return gitExec(root, ["diff", "HEAD", "--shortstat"]).trim() || "0 file(s) changed";
    } catch {
      return "";
    }
  }

  const currentDirty = collectDirtyPaths(root);
  const allPaths = new Set<string>([...currentDirty, ...Object.keys(snap.files)]);
  let changedFiles = 0;
  let netLines = 0;

  for (const rel of allPaths) {
    const full = path.join(root, rel);
    const nowExists = fs.existsSync(full) && !fs.lstatSync(full).isSymbolicLink() && fs.lstatSync(full).isFile();
    const nowBuf = nowExists ? fs.readFileSync(full) : null;
    const nowLines = nowBuf ? countLines(nowBuf) : 0;

    if (Object.prototype.hasOwnProperty.call(snap.files, rel)) {
      const prev = snap.files[rel];
      const prevB64 = prev.existed ? prev.base64 || "" : null;
      const nowB64 = nowBuf ? nowBuf.toString("base64") : null;
      if (prevB64 === nowB64) continue;
      changedFiles++;
      const prevLines = prev.lineCount ?? (prevB64 ? countLines(Buffer.from(prevB64, "base64")) : 0);
      netLines += nowLines - prevLines;
    } else {
      // File was clean in HEAD at snapshot time
      changedFiles++;
      const headLines = isTrackedInHead(root, rel) ? readHeadLineCount(root, rel) : 0;
      netLines += nowLines - headLines;
    }
  }

  if (changedFiles === 0) return "0 file(s) changed";
  const sign = netLines > 0 ? `+${netLines}` : `${netLines}`;
  const label = netLines < 0 ? `${Math.abs(netLines)} net deletion(s)` : `${netLines} net insertion(s)`;
  return `${changedFiles} file(s) changed (${sign} lines, ${label})`;
}

export function snapshotCut(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): CutSnapshot {
  const root = findProjectRoot(opts.cwd);
  const snapshotFile = getSnapshotFilePath({ cwd: root, env: opts.env, homeDir: opts.homeDir });
  const headSha = isGitWorkTree(root) ? getHeadSha(root) : null;
  const files: Record<string, CutSnapshotFileState> = {};
  let stagedPatch = "";

  if (isGitWorkTree(root)) {
    try {
      if (headSha) {
        stagedPatch = gitExec(root, ["diff", "--cached", "--binary"]);
      }
    } catch {
      stagedPatch = "";
    }

    for (const rel of collectDirtyPaths(root)) {
      const full = path.join(root, rel);
      if (fs.existsSync(full)) {
        const lst = fs.lstatSync(full);
        if (!lst.isSymbolicLink() && lst.isFile() && lst.size <= MAX_SNAPSHOT_FILE_BYTES) {
          const buf = fs.readFileSync(full);
          files[rel] = { existed: true, base64: buf.toString("base64"), lineCount: countLines(buf) };
        } else {
          // Symlinks or oversized binaries are marked without copying bytes
          files[rel] = { existed: true };
        }
      } else {
        files[rel] = { existed: false, lineCount: 0 };
      }
    }
  }

  const snap: CutSnapshot = {
    projectRoot: root,
    headSha,
    createdAt: new Date().toISOString(),
    snapshotFile,
    ...(stagedPatch ? { stagedPatch } : {}),
    files,
  };
  fs.mkdirSync(path.dirname(snapshotFile), { recursive: true });
  fs.writeFileSync(snapshotFile, JSON.stringify(snap, null, 2) + "\n", "utf8");
  return snap;
}

function restoreSnapshot(root: string, snap: CutSnapshot): boolean {
  if (!isGitWorkTree(root)) return false;
  const currentHead = getHeadSha(root);
  if (snap.headSha !== currentHead) return false;

  // Collect all dirty/staged/renamed paths BEFORE resetting index
  const beforeResetDirty = collectDirtyPaths(root);
  if (currentHead) {
    try {
      gitExec(root, ["reset", "-q", "HEAD"]);
    } catch {
      // Ignore reset errors on unborn HEAD
    }
  }
  const afterResetDirty = collectDirtyPaths(root);
  const allPaths = new Set<string>([...beforeResetDirty, ...afterResetDirty, ...Object.keys(snap.files)]);

  for (const rel of allPaths) {
    const full = path.join(root, rel);
    if (Object.prototype.hasOwnProperty.call(snap.files, rel)) {
      const prev = snap.files[rel];
      if (prev.existed && prev.base64 !== undefined) {
        if (fs.existsSync(full) && fs.lstatSync(full).isSymbolicLink()) continue;
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, Buffer.from(prev.base64, "base64"));
      } else if (!prev.existed && fs.existsSync(full)) {
        fs.rmSync(full, { recursive: true, force: true });
      }
    } else if (isTrackedInHead(root, rel)) {
      gitExec(root, ["checkout", "HEAD", "--", rel]);
    } else if (fs.existsSync(full)) {
      fs.rmSync(full, { recursive: true, force: true });
    }
  }

  if (snap.stagedPatch) {
    try {
      execFileSync("git", ["apply", "--cached", "--whitespace=nowarn"], {
        cwd: root,
        input: snap.stagedPatch,
        maxBuffer: GIT_MAX_BUFFER,
        stdio: ["pipe", "pipe", "pipe"],
      });
    } catch {
      // Best-effort index restoration if pre-snapshot had staged hunks
    }
  }

  return true;
}

export function verifyCut(opts: {
  checkCommand: string;
  description?: string;
  revertOnFail?: boolean;
  timeoutMs?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
}): CutVerifyResult {
  const execCwd = path.resolve(opts.cwd || process.cwd());
  const root = findProjectRoot(execCwd);
  const snapshotFile = getSnapshotFilePath({ cwd: root, env: opts.env, homeDir: opts.homeDir });
  const revertOnFail = opts.revertOnFail !== false;
  const timeout = Math.max(1000, opts.timeoutMs ?? 120_000);

  let loadedSnap: CutSnapshot | null = null;
  if (fs.existsSync(snapshotFile)) {
    try {
      loadedSnap = JSON.parse(fs.readFileSync(snapshotFile, "utf8")) as CutSnapshot;
    } catch {
      loadedSnap = null;
    }
  }

  const run = spawnSync(opts.checkCommand, {
    cwd: execCwd,
    encoding: "utf8",
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    shell: true,
  });

  const exitCode = run.status ?? 1;
  const combined = `${run.stdout || ""}\n${run.stderr || ""}`.trim();
  const outputTail = combined.length > 1200 ? "...\n" + combined.slice(-1200) : combined;

  if (exitCode === 0) {
    const netStat = computeDeltaAgainstSnapshot(root, loadedSnap);
    if (fs.existsSync(snapshotFile)) fs.unlinkSync(snapshotFile);
    return {
      passed: true,
      exitCode: 0,
      reverted: false,
      netStat,
      outputTail,
      ...(opts.description ? { description: opts.description } : {}),
    };
  }

  let reverted = false;
  if (fs.existsSync(snapshotFile)) {
    if (loadedSnap && loadedSnap.headSha !== (isGitWorkTree(root) ? getHeadSha(root) : null)) {
      // Stale snapshot from an older HEAD — unlink so it never leaks on disk
      fs.unlinkSync(snapshotFile);
    } else if (revertOnFail && loadedSnap) {
      try {
        reverted = restoreSnapshot(root, loadedSnap);
        if (reverted && fs.existsSync(snapshotFile)) fs.unlinkSync(snapshotFile);
      } catch {
        reverted = false;
      }
    }
  }

  const netStat = computeDeltaAgainstSnapshot(root, null);

  return {
    passed: false,
    exitCode,
    reverted,
    netStat,
    outputTail,
    ...(opts.description ? { description: opts.description } : {}),
  };
}
