import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

import { resolveDataDir, findProjectRoot, getProjectKey, getSessionFilePath } from "../lib/paths.ts";
import { isGitWorkTree, isTrackedInHead, searchRepoLines } from "../lib/git.ts";
import { expandIdentifierVariants, sweepAudit } from "../lib/sweep-audit.ts";
import { chestertonFence } from "../lib/chesterton-fence.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
import { recordDecision, getLedger, buildCompactAnchor, auditDeferrals } from "../lib/ledger.ts";
import { snapshotCut, verifyCut } from "../lib/cut-gate.ts";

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

test("Task 2: expandIdentifierVariants preserves acronyms/digits and sweepAudit separates internal vs external contracts", () => {
  assert.deepEqual(expandIdentifierVariants("oauth2ClientID"), [
    "oauth2ClientId",
    "Oauth2ClientId",
    "oauth2_client_id",
    "OAUTH2_CLIENT_ID",
    "oauth2-client-id",
    "oauth2.client.id",
  ]);
  assert.deepEqual(expandIdentifierVariants("HTTPHeaderURL"), [
    "httpHeaderUrl",
    "HttpHeaderUrl",
    "http_header_url",
    "HTTP_HEADER_URL",
    "http-header-url",
    "http.header.url",
  ]);

  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.mkdirSync(path.join(fx.dir, "migrations"), { recursive: true });
    fs.mkdirSync(path.join(fx.dir, "docs"), { recursive: true });

    fs.writeFileSync(path.join(fx.dir, "src", "auth.ts"), "export function login(oauth2ClientId: string) { return oauth2ClientId; }\n");
    fs.writeFileSync(path.join(fx.dir, "docs", "guide.md"), "Pass `oauth2-client-id` in configuration.\n");
    fs.writeFileSync(path.join(fx.dir, "migrations", "001_init.sql"), "CREATE TABLE clients (oauth2_client_id TEXT);\n");
    fs.writeFileSync(path.join(fx.dir, ".env.example"), "OAUTH2_CLIENT_ID=secret\n");
    fs.writeFileSync(path.join(fx.dir, "src", "cli.ts"), "const flag = '--oauth2-client-id';\n");
    fs.writeFileSync(path.join(fx.dir, "src", "server.ts"), "const hdr = req.headers['x-oauth2-client-id'];\n");

    const res = sweepAudit({ term: "oauth2ClientID", cwd: fx.dir });
    assert.deepEqual(res.internal.map((h) => h.file), ["src/auth.ts"]);
    assert.deepEqual(res.docsAndConfig.map((h) => h.file), ["docs/guide.md"]);
    const contractFiles = res.externalContracts.map((h) => h.file).sort();
    assert.deepEqual(contractFiles, [".env.example", "migrations/001_init.sql", "src/cli.ts", "src/server.ts"]);
  } finally {
    fx.cleanup();
  }
});

test("Task 2: chestertonFence traces git line-range and symbol history with co-committed tests", () => {
  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.mkdirSync(path.join(fx.dir, "tests"), { recursive: true });
    fs.writeFileSync(
      path.join(fx.dir, "src", "csv.ts"),
      "export function parseRate(raw: string): number {\n  return Number(raw);\n}\n"
    );
    execFileSync("git", ["init", "-q"], { cwd: fx.dir });
    execFileSync("git", ["add", "-A"], { cwd: fx.dir });
    execFileSync("git", ["-c", "user.name=Alice", "-c", "user.email=a@e.com", "commit", "-qm", "feat: initial csv parser"], { cwd: fx.dir });

    fs.writeFileSync(
      path.join(fx.dir, "src", "csv.ts"),
      "export function parseRate(raw: string): number {\n  if (raw === 'N/A') return 0;\n  return Number(raw);\n}\n"
    );
    fs.writeFileSync(
      path.join(fx.dir, "tests", "csv.test.ts"),
      "import { parseRate } from '../src/csv.ts';\nconsole.log(parseRate('N/A'));\n"
    );
    execFileSync("git", ["add", "-A"], { cwd: fx.dir });
    execFileSync(
      "git",
      ["-c", "user.name=Bob", "-c", "user.email=b@e.com", "commit", "-qm", "fix: guard legacy N/A sentinel in csv rate"],
      { cwd: fx.dir }
    );

    const lineRes = chestertonFence({ path: "src/csv.ts", startLine: 2, endLine: 2, cwd: fx.dir });
    assert.ok(lineRes.commits.length >= 1);
    assert.match(lineRes.commits[0].subject, /guard legacy N\/A sentinel/);
    assert.deepEqual(lineRes.commits[0].relatedTests, ["tests/csv.test.ts"]);

    const symRes = chestertonFence({ symbol: "N/A", cwd: fx.dir });
    assert.ok(symRes.commits.some((c) => c.subject.includes("guard legacy N/A sentinel")));
  } finally {
    fx.cleanup();
  }
});

test("Task 2: hotspotChurn ranks churn/fix commits, detects co-change coupling, works in subfolders, and collects deferrals", () => {
  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, "src", "writer.ts"), "// crowbar-defer: single-process lock -> move to Redis at >1 worker\nexport const w = 1;\n");
    fs.writeFileSync(path.join(fx.dir, "src", "reader.ts"), "export const r = 1;\n");
    fs.writeFileSync(path.join(fx.dir, "src", "tiếng-việt.ts"), "export const v = 1;\n");

    execFileSync("git", ["init", "-q"], { cwd: fx.dir });
    execFileSync("git", ["add", "-A"], { cwd: fx.dir });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "feat: init"], { cwd: fx.dir });

    for (let i = 2; i <= 3; i++) {
      fs.writeFileSync(path.join(fx.dir, "src", "writer.ts"), `// crowbar-defer: single-process lock -> move to Redis at >1 worker\nexport const w = ${i};\n`);
      fs.writeFileSync(path.join(fx.dir, "src", "reader.ts"), `export const r = ${i};\n`);
      execFileSync("git", ["add", "-A"], { cwd: fx.dir });
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", `fix: sync writer and reader ${i}`], { cwd: fx.dir });
    }

    const res = hotspotChurn({ scopePath: "src", cwd: fx.dir });
    assert.ok(res.hotspots.some((h) => h.file === "writer.ts" && h.commits === 3 && h.fixCommits === 2));
    assert.ok(res.coChanges.some((c) => c.fileA === "reader.ts" && c.fileB === "writer.ts" && c.sharedCommits === 3 && c.jaccard === 1));
    assert.equal(res.deferrals.length, 1);
    assert.equal(res.deferrals[0].hasTrigger, true);
    assert.equal(res.deferrals[0].file, "writer.ts");
  } finally {
    fx.cleanup();
  }
});

test("Task 3: ledger upserts decisions in place, builds <crowbar-anchor>, and audits triggerless deferrals", () => {
  const fx = makeTempDir();
  try {
    const home = path.join(fx.dir, "home");
    const repo = path.join(fx.dir, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repo, ".crowbar"), { recursive: true });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });

    fs.writeFileSync(
      path.join(repo, ".crowbar", "contracts.md"),
      "# System Contracts\n- Order.total_cents: integer >= 0 (never float dollars)\n"
    );
    fs.writeFileSync(
      path.join(repo, "src", "cache.ts"),
      "// crowbar-defer: in-memory cache only\n// crowbar-defer: single SQLite writer -> switch to Postgres at >50 rps\n"
    );

    recordDecision({
      topic: "Money unit",
      category: "MEANING",
      decision: "Use float dollars",
      reason: "initial draft",
      cwd: repo,
      homeDir: home,
      env: {},
    });
    // Upsert same topic in place (case-insensitive)
    recordDecision({
      topic: "money unit",
      category: "MEANING",
      decision: "Store integer cents everywhere",
      reason: "prevent rounding drift",
      cwd: repo,
      homeDir: home,
      env: {},
    });

    const state = getLedger({ cwd: repo, homeDir: home, env: {} });
    assert.equal(state.decisions.length, 1);
    assert.equal(state.decisions[0].decision, "Store integer cents everywhere");
    assert.match(state.contractsExcerpt || "", /Order\.total_cents/);

    const anchor = buildCompactAnchor({ cwd: repo, homeDir: home, env: {} });
    assert.ok(anchor && anchor.includes("<crowbar-anchor>"));
    assert.ok(anchor.includes("Store integer cents everywhere"));
    assert.ok(anchor.includes("Order.total_cents"));
    assert.ok(anchor.length <= 1500);

    const deferrals = auditDeferrals({ cwd: repo });
    assert.equal(deferrals.length, 2);
    assert.equal(deferrals[0].hasTrigger, false);
    assert.equal(deferrals[1].hasTrigger, true);
  } finally {
    fx.cleanup();
  }
});

test("Task 3: cut-gate snapshotCut + verifyCut preserves pre-existing dirty edits on rollback and bin/crowbar.ts works via CLI", () => {
  const fx = makeTempDir();
  try {
    const home = path.join(fx.dir, "home");
    const repo = path.join(fx.dir, "repo");
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.writeFileSync(path.join(repo, "src", "dirty.ts"), "export const a = 1;\n");
    fs.writeFileSync(path.join(repo, "src", "target.ts"), "export function calc() {\n  const legacy = 99;\n  return 42;\n}\n");

    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "init"], { cwd: repo });

    // Pre-existing uncommitted edit BEFORE snapshotCut
    fs.writeFileSync(path.join(repo, "src", "dirty.ts"), "export const a = 2; // user work in progress\n");

    // 1. Failing cut WITHOUT snapshot refuses blind revert
    fs.writeFileSync(path.join(repo, "src", "target.ts"), "BROKEN\n");
    const noSnap = verifyCut({
      checkCommand: `${JSON.stringify(process.execPath)} -e "process.exit(1)"`,
      revertOnFail: true,
      cwd: repo,
      homeDir: home,
      env: {},
    });
    assert.equal(noSnap.passed, false);
    assert.equal(noSnap.reverted, false);
    // Restore target.ts before snapshotting
    fs.writeFileSync(path.join(repo, "src", "target.ts"), "export function calc() {\n  const legacy = 99;\n  return 42;\n}\n");

    // 2. Snapshot with dirty.ts modified, then make bad cut to target.ts + untracked extra.ts -> auto-revert preserves dirty.ts!
    snapshotCut({ cwd: repo, homeDir: home, env: {} });
    fs.writeFileSync(path.join(repo, "src", "target.ts"), "export function calc() { throw new Error('broken'); }\n");
    fs.writeFileSync(path.join(repo, "src", "extra.ts"), "export const stray = true;\n");

    const badCut = verifyCut({
      checkCommand: `${JSON.stringify(process.execPath)} -e "process.exit(2)"`,
      revertOnFail: true,
      cwd: repo,
      homeDir: home,
      env: {},
    });
    assert.equal(badCut.passed, false);
    assert.equal(badCut.reverted, true);
    assert.equal(fs.existsSync(path.join(repo, "src", "extra.ts")), false);
    assert.match(fs.readFileSync(path.join(repo, "src", "target.ts"), "utf8"), /const legacy = 99/);
    assert.match(fs.readFileSync(path.join(repo, "src", "dirty.ts"), "utf8"), /user work in progress/);

    // 3. Good cut removes dead line and passes check
    snapshotCut({ cwd: repo, homeDir: home, env: {} });
    fs.writeFileSync(path.join(repo, "src", "target.ts"), "export function calc() {\n  return 42;\n}\n");
    const goodCut = verifyCut({
      checkCommand: `${JSON.stringify(process.execPath)} -e "process.exit(0)"`,
      revertOnFail: true,
      cwd: repo,
      homeDir: home,
      env: {},
    });
    assert.equal(goodCut.passed, true);
    assert.equal(goodCut.reverted, false);
    assert.match(goodCut.netStat, /deletion/);

    // 4. CLI fallback bin/crowbar.ts
    const cliPath = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..", "bin", "crowbar.ts");
    const cliOut = execFileSync(
      process.execPath,
      ["--no-warnings", "--experimental-strip-types", cliPath, "sweep-audit", "calc", "--json"],
      { cwd: repo, encoding: "utf8" }
    );
    const parsedCli = JSON.parse(cliOut);
    assert.equal(parsedCli.term, "calc");
    assert.ok(parsedCli.totalHits >= 1);
  } finally {
    fx.cleanup();
  }
});
