import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getHeadSha, gitExec, isGitWorkTree, isTrackedInHead, normalizeSlashes } from "./git.ts";
import { findProjectRoot, getSnapshotFilePath } from "./paths.ts";
import type { CutSnapshot, CutSnapshotFileState, CutVerifyResult } from "./types.ts";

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

export function snapshotCut(opts: {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
} = {}): CutSnapshot {
  const root = findProjectRoot(opts.cwd);
  const snapshotFile = getSnapshotFilePath({ cwd: root, env: opts.env, homeDir: opts.homeDir });
  const headSha = isGitWorkTree(root) ? getHeadSha(root) : null;
  const files: Record<string, CutSnapshotFileState> = {};

  if (isGitWorkTree(root)) {
    for (const rel of collectDirtyPaths(root)) {
      const full = path.join(root, rel);
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        files[rel] = { existed: true, base64: fs.readFileSync(full).toString("base64") };
      } else {
        files[rel] = { existed: false };
      }
    }
  }

  const snap: CutSnapshot = {
    projectRoot: root,
    headSha,
    createdAt: new Date().toISOString(),
    snapshotFile,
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

  const currentDirty = collectDirtyPaths(root);
  const allPaths = new Set<string>([...currentDirty, ...Object.keys(snap.files)]);

  for (const rel of allPaths) {
    const full = path.join(root, rel);
    if (Object.prototype.hasOwnProperty.call(snap.files, rel)) {
      const prev = snap.files[rel];
      if (prev.existed && prev.base64 !== undefined) {
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, Buffer.from(prev.base64, "base64"));
      } else if (fs.existsSync(full)) {
        fs.rmSync(full, { recursive: true, force: true });
      }
    } else if (isTrackedInHead(root, rel)) {
      gitExec(root, ["checkout", "HEAD", "--", rel]);
    } else if (fs.existsSync(full)) {
      fs.rmSync(full, { recursive: true, force: true });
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
  const root = findProjectRoot(opts.cwd);
  const snapshotFile = getSnapshotFilePath({ cwd: root, env: opts.env, homeDir: opts.homeDir });
  const revertOnFail = opts.revertOnFail !== false;
  const timeout = Math.max(1000, opts.timeoutMs ?? 120_000);

  const run = spawnSync(opts.checkCommand, {
    cwd: root,
    encoding: "utf8",
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    shell: true,
  });

  const exitCode = run.status ?? 1;
  const combined = `${run.stdout || ""}\n${run.stderr || ""}`.trim();
  const outputTail = combined.length > 1200 ? "...\n" + combined.slice(-1200) : combined;

  if (exitCode === 0) {
    let netStat = "";
    if (isGitWorkTree(root)) {
      try {
        netStat = gitExec(root, ["diff", "HEAD", "--shortstat"]).trim() || "0 files changed";
      } catch {
        netStat = "";
      }
    }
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
  if (revertOnFail && fs.existsSync(snapshotFile)) {
    try {
      const snap = JSON.parse(fs.readFileSync(snapshotFile, "utf8")) as CutSnapshot;
      reverted = restoreSnapshot(root, snap);
      if (reverted) fs.unlinkSync(snapshotFile);
    } catch {
      reverted = false;
    }
  }

  let netStat = "";
  if (isGitWorkTree(root)) {
    try {
      netStat = gitExec(root, ["diff", "HEAD", "--shortstat"]).trim();
    } catch {
      netStat = "";
    }
  }

  return {
    passed: false,
    exitCode,
    reverted,
    netStat,
    outputTail,
    ...(opts.description ? { description: opts.description } : {}),
  };
}
