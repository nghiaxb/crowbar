import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { resolveDataDir, findProjectRoot, getProjectKey, getSessionFilePath } from "../lib/paths.ts";
import { isGitWorkTree, isTrackedInHead, searchRepoLines } from "../lib/git.ts";

function makeTempDir(prefix = "crowbar-ng-"): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("Task 1: resolveDataDir, findProjectRoot, and getSessionFilePath follow precedence", () => {
  const fx = makeTempDir();
  try {
    assert.equal(
      resolveDataDir({ CROWBAR_DATA_DIR: "/custom/cb", CLAUDE_PLUGIN_DATA: "/claude/data" }, fx.dir),
      path.resolve("/custom/cb")
    );
    assert.equal(
      resolveDataDir({ CLAUDE_PLUGIN_DATA: "/claude/data", PLUGIN_DATA: "/agy/data" }, fx.dir),
      path.resolve("/claude/data")
    );
    assert.equal(resolveDataDir({ PLUGIN_DATA: "/agy/data" }, fx.dir), path.resolve("/agy/data"));
    assert.equal(resolveDataDir({}, fx.dir), path.join(fx.dir, ".crowbar"));

    const sub = path.join(fx.dir, "packages", "api", "src");
    fs.mkdirSync(sub, { recursive: true });
    fs.mkdirSync(path.join(fx.dir, ".git"), { recursive: true });

    assert.equal(findProjectRoot(sub), fx.dir);
    assert.equal(getProjectKey(sub), getProjectKey(fx.dir));

    const sf = getSessionFilePath({ cwd: sub, sessionId: "sess-1", env: {}, homeDir: fx.dir });
    assert.ok(sf.startsWith(path.join(fx.dir, ".crowbar", "sessions")));
  } finally {
    fx.cleanup();
  }
});

test("Task 1: isGitWorkTree, isTrackedInHead, and searchRepoLines work in git and non-git folders", () => {
  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.mkdirSync(path.join(fx.dir, "node_modules", "pkg"), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, "src", "order.ts"), "export const totalCents = 500;\n");
    fs.writeFileSync(path.join(fx.dir, "node_modules", "pkg", "index.js"), "const totalCents = 999;\n");
    fs.writeFileSync(path.join(fx.dir, "package-lock.json"), '{"totalCents": 1}\n');

    assert.equal(isGitWorkTree(fx.dir), false);
    assert.equal(isTrackedInHead(fx.dir, "src/order.ts"), false);

    // Works even before git init (fs fallback / rg)
    const plainHits = searchRepoLines(fx.dir, ["totalCents"]);
    assert.equal(plainHits.length, 1);
    assert.equal(plainHits[0].file, "src/order.ts");
    assert.equal(plainHits[0].line, 1);

    execFileSync("git", ["init", "-q"], { cwd: fx.dir });
    execFileSync("git", ["add", "src/order.ts"], { cwd: fx.dir });
    // Staged but not yet in HEAD
    assert.equal(isTrackedInHead(fx.dir, "src/order.ts"), false);

    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "init"], { cwd: fx.dir });
    assert.equal(isGitWorkTree(fx.dir), true);
    assert.equal(isTrackedInHead(fx.dir, "src/order.ts"), true);

    fs.writeFileSync(path.join(fx.dir, "src", "untracked.ts"), "export const totalCents = 100;\n");
    assert.equal(isTrackedInHead(fx.dir, "src/untracked.ts"), false);

    const gitHits = searchRepoLines(fx.dir, ["totalCents"]);
    assert.deepEqual(gitHits.map((h) => h.file).sort(), ["src/order.ts", "src/untracked.ts"]);
  } finally {
    fx.cleanup();
  }
});
