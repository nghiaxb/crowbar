import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

import { resolveDataDir, findProjectRoot, getProjectKey, getSessionFilePath } from "../lib/paths.ts";
import { isGitWorkTree, isTrackedInHead, searchRepoLines } from "../lib/git.ts";
import { expandIdentifierVariants, formatSweep, sweepAudit, variantMatcher } from "../lib/sweep-audit.ts";
import { chestertonFence } from "../lib/chesterton-fence.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
import { recordDecision, getLedger, buildCompactAnchor } from "../lib/ledger.ts";
import { finishCut, revertCut, snapshotCut } from "../lib/cut.ts";
import { checkOutcome } from "../lib/check-command.ts";
import { evaluatePreToolGuard, recordPostToolAndCheckSpiral, consumePendingSpiralNotice } from "../lib/guards.ts";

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
    // The CLI never gets the host's plugin folder, so nobody uses it.
    assert.equal(resolveDataDir({ CLAUDE_PLUGIN_DATA: "/claude/data", PLUGIN_DATA: "/agy/data" }, fx.dir), path.join(fx.dir, ".crowbar"));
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
    "oauth2ClientID",
  ]);
  assert.deepEqual(expandIdentifierVariants("HTTPHeaderURL"), [
    "httpHeaderUrl",
    "HttpHeaderUrl",
    "http_header_url",
    "HTTP_HEADER_URL",
    "http-header-url",
    "http.header.url",
    "HTTPHeaderURL",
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

test("Task 2: hotspotChurn ranks churn/fix commits, detects co-change coupling, and works in subfolders", () => {
  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, "src", "writer.ts"), "export const w = 1;\n");
    fs.writeFileSync(path.join(fx.dir, "src", "reader.ts"), "export const r = 1;\n");
    fs.writeFileSync(path.join(fx.dir, "src", "tiếng-việt.ts"), "export const v = 1;\n");

    execFileSync("git", ["init", "-q"], { cwd: fx.dir });
    execFileSync("git", ["add", "-A"], { cwd: fx.dir });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "feat: init"], { cwd: fx.dir });

    for (let i = 2; i <= 3; i++) {
      fs.writeFileSync(path.join(fx.dir, "src", "writer.ts"), `export const w = ${i};\n`);
      fs.writeFileSync(path.join(fx.dir, "src", "reader.ts"), `export const r = ${i};\n`);
      execFileSync("git", ["add", "-A"], { cwd: fx.dir });
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", `fix: sync writer and reader ${i}`], { cwd: fx.dir });
    }

    const res = hotspotChurn({ scopePath: "src", cwd: fx.dir });
    assert.ok(res.hotspots.some((h) => h.file === "writer.ts" && h.commits === 3 && h.fixCommits === 2));
    assert.ok(res.coChanges.some((c) => c.fileA === "reader.ts" && c.fileB === "writer.ts" && c.sharedCommits === 3 && c.jaccard === 1));
  } finally {
    fx.cleanup();
  }
});

test("Task 3: ledger upserts decisions in place, and the anchor carries them with a pointer to the data map", () => {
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

    const anchor = buildCompactAnchor({ cwd: repo, homeDir: home, env: {} });
    assert.ok(anchor && anchor.includes("<crowbar-anchor>"));
    assert.ok(anchor.includes("Store integer cents everywhere"));
    // The map itself stays in its file: a cut-off copy would hide what it left out.
    assert.match(anchor, /\.crowbar\/contracts\.md maps this project's data/);
    assert.ok(!anchor.includes("Order.total_cents"));
    assert.ok(anchor.length <= 1500);

  } finally {
    fx.cleanup();
  }
});

function makeRepo(root: string, files: Record<string, string>): { home: string; repo: string; opts: { cwd: string; homeDir: string; env: NodeJS.ProcessEnv } } {
  const home = path.join(root, "home");
  const repo = path.join(root, "repo");
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    fs.writeFileSync(path.join(repo, rel), text);
  }
  git(repo, "init", "-q");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "init");
  return { home, repo, opts: { cwd: repo, homeDir: home, env: {} } };
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", ...args], { cwd, encoding: "utf8" });
}

test("cut: a revert touches only the named files, keeps later work of the user, and backs up what it drops", () => {
  const fx = makeTempDir();
  try {
    const { repo, home, opts } = makeRepo(fx.dir, { "src/dirty.ts": "one\n", "src/target.ts": "a\nlegacy\nb\n", "src/other.ts": "x\n" });
    const read = (rel: string) => fs.readFileSync(path.join(repo, rel), "utf8");
    fs.writeFileSync(path.join(repo, "src/dirty.ts"), "user work\n");
    snapshotCut(opts);

    fs.writeFileSync(path.join(repo, "src/target.ts"), "broken\n");
    fs.writeFileSync(path.join(repo, "src/extra.ts"), "helper of the cut\n");
    // The user goes on working while the agent cuts.
    fs.writeFileSync(path.join(repo, "src/other.ts"), "typed by the user\n");
    fs.writeFileSync(path.join(repo, "src/feature.ts"), "new file of the user\n");

    const res = revertCut({ ...opts, files: ["src/target.ts", "src/extra.ts", "src/dirty.ts", "../outside.ts"] });
    assert.deepEqual(res.reverted, ["src/target.ts", "src/extra.ts"]);
    assert.equal(read("src/target.ts").replace(/\r/g, ""), "a\nlegacy\nb\n");
    assert.equal(fs.existsSync(path.join(repo, "src/extra.ts")), false);
    assert.equal(read("src/dirty.ts"), "user work\n");
    assert.equal(read("src/other.ts"), "typed by the user\n");
    assert.equal(read("src/feature.ts"), "new file of the user\n");
    assert.deepEqual(res.notReverted, ["src/feature.ts", "src/other.ts"]);
    assert.deepEqual(res.kept.map((k) => k.file), ["src/dirty.ts", "../outside.ts"]);
    assert.ok(res.backupDir!.startsWith(path.join(home, ".crowbar", "cut-backups")));
    assert.equal(fs.readFileSync(path.join(res.backupDir!, "src/target.ts"), "utf8"), "broken\n");
    assert.equal(fs.readFileSync(path.join(res.backupDir!, "src/extra.ts"), "utf8"), "helper of the cut\n");

    // A file that had changes before the cut goes back to those changes, not to HEAD.
    fs.writeFileSync(path.join(repo, "src/dirty.ts"), "overwritten by the cut\n");
    revertCut({ ...opts, files: ["src/dirty.ts"] });
    assert.equal(read("src/dirty.ts"), "user work\n");
  } finally {
    fx.cleanup();
  }
});

test("cut: refuses without a snapshot, without file names, and after HEAD moved", () => {
  const fx = makeTempDir();
  try {
    const { repo, opts } = makeRepo(fx.dir, { "a.ts": "1\n" });
    fs.writeFileSync(path.join(repo, "a.ts"), "2\n");
    assert.throws(() => revertCut({ ...opts, files: ["a.ts"] }), /No snapshot/);
    snapshotCut(opts);
    fs.writeFileSync(path.join(repo, "a.ts"), "3\n");
    assert.throws(() => revertCut({ ...opts, files: [] }), /Name the files/);
    git(repo, "commit", "-qam", "later");
    assert.throws(() => revertCut({ ...opts, files: ["a.ts"] }), /HEAD moved/);
    assert.equal(fs.readFileSync(path.join(repo, "a.ts"), "utf8"), "3\n");
  } finally {
    fx.cleanup();
  }
});

test("cut: undoes git add and git mv of its files, keeps what the user had staged, and measures only the cut", () => {
  const fx = makeTempDir();
  try {
    const { repo, opts } = makeRepo(fx.dir, { "root.ts": "r\n", "sub/a.ts": "a\ndead\n" });
    fs.writeFileSync(path.join(repo, "root.ts"), "r\n1\n2\n3\n");
    git(repo, "add", "root.ts");
    snapshotCut(opts);
    fs.writeFileSync(path.join(repo, "sub/staged.ts"), "s\n");
    git(repo, "add", "sub/staged.ts");
    git(repo, "mv", "sub/a.ts", "sub/renamed.ts");
    // Names given from a subfolder work too.
    revertCut({ ...opts, cwd: path.join(repo, "sub"), files: ["staged.ts", "a.ts", "renamed.ts"] });
    assert.equal(git(repo, "status", "--short").trim(), "M  root.ts");

    snapshotCut(opts);
    fs.writeFileSync(path.join(repo, "sub/a.ts"), "a\n");
    assert.deepEqual(finishCut(opts), { files: ["sub/a.ts"], netLines: -1 });
  } finally {
    fx.cleanup();
  }
});

test("cut: the CLI and the MCP tool run no command and never print what files hold", () => {
  const fx = makeTempDir();
  try {
    const { repo, home } = makeRepo(fx.dir, { "a.ts": "1\n" });
    fs.writeFileSync(path.join(repo, "settings.local.txt"), "KEY=do-not-show\n");
    const env = { ...process.env, CROWBAR_DATA_DIR: path.join(home, ".crowbar") };
    const cli = (...args: string[]) => execFileSync(process.execPath, [path.resolve("cli", "crowbar.js"), ...args], { cwd: repo, env, encoding: "utf8" });
    const snapshot = cli("cut", "snapshot", "--json");
    assert.match(snapshot, /settings\.local\.txt/);
    assert.doesNotMatch(snapshot + "", /do-not-show|ZG8tbm90/);
    assert.equal(JSON.parse(cli("sweep-audit", "a", "--json")).term, "a");

    const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "crowbar_cut", arguments: { action: "snapshot", cwd: repo } } };
    const list = { jsonrpc: "2.0", id: 2, method: "tools/list" };
    const out = execFileSync(process.execPath, [path.resolve("mcp", "crowbar-server.js")], { env, encoding: "utf8", input: `${JSON.stringify(call)}\n${JSON.stringify(list)}\n` });
    assert.match(out, /settings\.local\.txt/);
    assert.doesNotMatch(out, /do-not-show|ZG8tbm90|base64|command to run|checkCommand/i);
    // No host that draws MCP Apps announced itself.
    assert.doesNotMatch(out, /crowbar_ui_/);
  } finally {
    fx.cleanup();
  }
});

test("checkOutcome: only a check's own exit code counts", () => {
  const passed = ["npm test", "npm run test:unit", "pnpm lint", "npx vitest run", "vendor/bin/phpunit", "php artisan test", "php vendor/bin/pest", "python -m pytest -q", "cd api && composer test", "docker compose exec app php artisan test", "CI=1 yarn build", "node --test && git add -A", "go test ./...", "npm test 2>&1", "./gradlew test", "make check"];
  for (const cmd of passed) assert.equal(checkOutcome(cmd, false), "passed", cmd);
  for (const cmd of passed.filter((c) => !c.includes("git add"))) assert.equal(checkOutcome(cmd, true), "failed", cmd);
  const silent = ["cat test/a.test.js", "grep -rn oldName test/", "ls tests", 'git commit -m "fix test && npm test"', "git diff --exit-code", "rg jest", "vim lint.js", "npm install", "echo test", "git checkout -b test", ""];
  for (const cmd of silent) for (const failed of [true, false]) assert.equal(checkOutcome(cmd, failed), null, `${cmd} ${failed}`);
  // Green or not, these end with another command's exit code.
  for (const cmd of ["npm test | tail -5", "npm test; echo done", "npm test || true"]) assert.equal(checkOutcome(cmd, false), null, cmd);
  assert.equal(checkOutcome("npm test && ./deploy.sh", true), null);
});

test("circuit breaker: reading tests changes nothing, phpunit counts, and a stopped command does not", () => {
  const fx = makeTempDir();
  try {
    const { repo, home } = makeRepo(fx.dir, { "src/a.php": "1\n" });
    const opts = { homeDir: home, env: {} };
    const edit = (sessionId: string) => recordPostToolAndCheckSpiral({ harness: "claude", event: "PostToolUse", cwd: repo, sessionId, toolName: "Edit", targetFile: "src/a.php" }, opts);
    const run = (sessionId: string, commandLine: string, failed: boolean, interrupted = false) =>
      recordPostToolAndCheckSpiral({ harness: "claude", event: "PostToolUse", cwd: repo, sessionId, toolName: "Bash", commandLine, failed, interrupted }, opts).tripped;
    run("a", "vendor/bin/phpunit", true);
    edit("a"); run("a", "vendor/bin/phpunit", true);
    run("a", "cat tests/ATest.php", false);
    edit("a");
    assert.equal(run("a", "vendor/bin/phpunit", true), true);
    run("b", "npm test", true); edit("b"); run("b", "npm test", true); edit("b");
    assert.equal(run("b", "grep -rn x test/", true), false);
    assert.equal(run("b", "grep -rn y test/", true), false);
    assert.equal(run("b", "npm test", true, true), false);
    assert.equal(run("b", "npm test", true, true), false);
  } finally {
    fx.cleanup();
  }
});

test("generated-file guard: a header blocks, a mention does not", () => {
  const fx = makeTempDir();
  try {
    const { repo, home } = makeRepo(fx.dir, { "x.ts": "1\n" });
    const action = (text: string) => {
      fs.writeFileSync(path.join(repo, "x.ts"), text);
      return evaluatePreToolGuard({ harness: "claude", event: "PreToolUse", cwd: repo, sessionId: "g", toolName: "Edit", targetFile: "x.ts" }, { homeDir: home, env: {} }).action;
    };
    for (const head of ["// Code generated by protoc-gen-go. DO NOT EDIT.", "/* @generated */", " * @generated by relay", "<!-- Generated from skills/x.md -->", "# This file is auto-generated from the current state of the database.", "# DO NOT EDIT"]) assert.equal(action(`${head}\ncode\n`), "deny", head);
    for (const head of ["// Lists the files marked DO NOT EDIT so the build can skip them.", 'const MARK = "@generated";', "# Generated by Django 5.1 on 2026-01-01", "// Finds code generated by the old tool"]) assert.equal(action(`${head}\ncode\n`), "allow", head);
  } finally {
    fx.cleanup();
  }
});

test("sweep: matches whole words of an identifier and keeps the answer short", () => {
  const hit = (variant: string, text: string) => variantMatcher(variant).test(text);
  for (const text of ["cart", "cartItems", "carts", "my_cart", "cart-id"]) assert.ok(hit("cart", text), text);
  for (const text of ["cartoon", "discarted", "shoppingcartel"]) assert.ok(!hit("cart", text), text);
  assert.ok(hit("Cart", "shoppingCart"));
  assert.ok(hit("userId", "userIds") && !hit("userId", "userIdentity"));
  assert.ok(hit("USER_ID", "MAX_USER_ID") && hit("CART", "CARTS") && !hit("CART", "CARTOON"));
  const fx = makeTempDir();
  try {
    const { repo } = makeRepo(fx.dir, { "a.js": "const cart = 1; // x\n".repeat(300), "b.js": "cart();\ncartoon();\n" });
    const res = sweepAudit({ term: "cart", cwd: repo });
    assert.equal(res.internal.length, 301);
    const text = formatSweep(res);
    assert.ok(text.length < 6000, String(text.length));
    assert.match(text, /more: a\.js \(260\), b\.js \(1\)/);
  } finally {
    fx.cleanup();
  }
});

test("Task 4: non-blocking stdin never hangs on idle Windows pipe", async () => {
  const runHookPath = path.resolve("hooks", "run-hook.js");
  const start = Date.now();
  const out = await new Promise<string>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [runHookPath, "PreInvocation", "--harness=antigravity"],
      { stdio: ["pipe", "pipe", "pipe"] }
    );
    // Deliberately DO NOT call child.stdin.end() to simulate an open idle pipe on Windows!
    let stdout = "";
    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", () => resolve(stdout));
  });
  const elapsed = Date.now() - start;
  assert.ok(elapsed < 1500, `Expected non-blocking stdin exit <1500ms, took ${elapsed}ms`);
  assert.deepEqual(JSON.parse(out), {});
});

test("Task 4: Contract & Generated-File Guard blocks @generated, prompts on committed migrations/contracts, allows new migrations", () => {
  const fx = makeTempDir();
  try {
    const home = path.join(fx.dir, "home");
    const repo = path.join(fx.dir, "repo");
    fs.mkdirSync(path.join(repo, "migrations"), { recursive: true });
    fs.mkdirSync(path.join(repo, "rules"), { recursive: true });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });

    fs.writeFileSync(path.join(repo, "rules", "crowbar.md"), "<!-- Generated from skills/crowbar/SKILL.md -->\n# Rules\n");
    fs.writeFileSync(path.join(repo, "src", "gen.ts"), "// @generated by codegen - DO NOT EDIT\nexport const x = 1;\n");
    fs.writeFileSync(path.join(repo, "migrations", "001_init.sql"), "CREATE TABLE users (id INT);\n");
    fs.writeFileSync(path.join(repo, "openapi.yaml"), "openapi: 3.1.0\n");
    fs.writeFileSync(path.join(repo, "package-lock.json"), "{}\n");
    fs.writeFileSync(path.join(repo, "src", "app.ts"), "export const ok = true;\n");

    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "init"], { cwd: repo });

    // Uncommitted new migration
    fs.writeFileSync(path.join(repo, "migrations", "002_new.sql"), "ALTER TABLE users ADD COLUMN name TEXT;\n");

    const mkEvt = (targetFile: string) => ({
      harness: "claude" as const,
      event: "PreToolUse",
      cwd: repo,
      sessionId: "s1",
      toolName: "Edit",
      targetFile,
    });

    assert.equal(evaluatePreToolGuard(mkEvt("rules/crowbar.md"), { homeDir: home, env: {} }).action, "deny");
    assert.equal(evaluatePreToolGuard(mkEvt("src/gen.ts"), { homeDir: home, env: {} }).action, "deny");
    assert.equal(evaluatePreToolGuard(mkEvt("package-lock.json"), { homeDir: home, env: {} }).action, "ask");
    assert.equal(evaluatePreToolGuard(mkEvt("migrations/001_init.sql"), { homeDir: home, env: {} }).action, "ask");
    assert.equal(evaluatePreToolGuard(mkEvt("openapi.yaml"), { homeDir: home, env: {} }).action, "ask");

    // Brand-new uncommitted migration & normal source file are allowed!
    assert.equal(evaluatePreToolGuard(mkEvt("migrations/002_new.sql"), { homeDir: home, env: {} }).action, "allow");
    assert.equal(evaluatePreToolGuard(mkEvt("src/app.ts"), { homeDir: home, env: {} }).action, "allow");
  } finally {
    fx.cleanup();
  }
});

test("Task 4: Patch-Spiral Circuit Breaker trips when a second fix fails, resets on green test, and emits strict Antigravity protojson", () => {
  const fx = makeTempDir();
  try {
    const home = path.join(fx.dir, "home");
    const repo = path.join(fx.dir, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.writeFileSync(path.join(repo, "src", "gen.ts"), "// @generated\n");

    const opts = { homeDir: home, env: {} };
    const editEvt = {
      harness: "antigravity" as const,
      event: "PostToolUse",
      cwd: repo,
      sessionId: "spiral-1",
      toolName: "edit_file",
      targetFile: "src/billing.ts",
    };
    const failCmd = {
      harness: "antigravity" as const,
      event: "PostToolUse",
      cwd: repo,
      sessionId: "spiral-1",
      toolName: "run_command",
      commandLine: "npm test",
      failed: true,
      errorText: "exit status 1",
    };
    const passCmd = {
      ...failCmd,
      failed: false,
      errorText: undefined,
    };

    recordPostToolAndCheckSpiral(failCmd, opts);
    recordPostToolAndCheckSpiral(editEvt, opts);
    assert.equal(recordPostToolAndCheckSpiral(failCmd, opts).tripped, false);
    recordPostToolAndCheckSpiral(editEvt, opts);
    const trip = recordPostToolAndCheckSpiral(failCmd, opts);
    assert.equal(trip.tripped, true);
    assert.match(trip.message || "", /\[CROWBAR CIRCUIT BREAKER\]/);

    // Antigravity pending notice is delivered once via consumePendingSpiralNotice
    const notice1 = consumePendingSpiralNotice({ cwd: repo, sessionId: "spiral-1", ...opts });
    assert.match(notice1 || "", /\[CROWBAR CIRCUIT BREAKER\]/);
    assert.equal(consumePendingSpiralNotice({ cwd: repo, sessionId: "spiral-1", ...opts }), null);

    // Passing test resets spiral counters
    recordPostToolAndCheckSpiral(editEvt, opts);
    recordPostToolAndCheckSpiral(failCmd, opts);
    recordPostToolAndCheckSpiral(editEvt, opts);
    recordPostToolAndCheckSpiral(passCmd, opts);
    recordPostToolAndCheckSpiral(editEvt, opts);
    assert.equal(recordPostToolAndCheckSpiral(failCmd, opts).tripped, false);

    // Subprocess end-to-end strict protojson check on hooks/run-hook.js for Antigravity
    const runHookPath = path.resolve("hooks", "run-hook.js");
    const hookEnv = { ...process.env, HOME: home, USERPROFILE: home, CROWBAR_DATA_DIR: path.join(home, ".crowbar") };

    const preOut = JSON.parse(
      execFileSync(
        process.execPath,
        [runHookPath, "PreToolUse", "--harness=antigravity"],
        {
          cwd: repo,
          env: hookEnv,
          encoding: "utf8",
          input: JSON.stringify({
            conversationId: "conv-agy",
            cwd: repo,
            hookEventName: "PreToolUse",
            toolCall: { id: "t1", name: "edit_file", args: { Path: path.join(repo, "src", "gen.ts") } },
          }),
        }
      )
    );
    assert.deepEqual(Object.keys(preOut).sort(), ["decision", "reason"]);
    assert.equal(preOut.decision, "deny");

    // PostToolUse on Antigravity NEVER emits overwriteResult (returns {})
    // As a live session sends it: `error` stays empty, the exit code is in the text of `result`.
    const post = (name: string, args: Record<string, string>, result = "Created file.") =>
      JSON.parse(
        execFileSync(process.execPath, [runHookPath, "PostToolUse", "--harness=antigravity"], {
          cwd: repo,
          env: hookEnv,
          encoding: "utf8",
          input: JSON.stringify({ conversationId: "conv-agy", cwd: repo, hookEventName: "PostToolUse", error: "", result, toolCall: { id: "t", name, args } }),
        })
      );
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(post("run_command", { CommandLine: "npm test" }, "Command exited with code 1.\n\nCommand output:\n# fail 1\n"), {});
      if (i < 2) assert.deepEqual(post("edit_file", { Path: "src/pay.ts" }), {});
    }

    // Next PreInvocation delivers strict protojson injectSteps ONCE, then {}
    const preInv1 = JSON.parse(
      execFileSync(
        process.execPath,
        [runHookPath, "PreInvocation", "--harness=antigravity"],
        {
          cwd: repo,
          env: hookEnv,
          encoding: "utf8",
          input: JSON.stringify({ conversationId: "conv-agy", cwd: repo, hookEventName: "PreInvocation", invocationNum: 1 }),
        }
      )
    );
    assert.deepEqual(Object.keys(preInv1), ["injectSteps"]);
    assert.match(preInv1.injectSteps[0].systemMessage.systemMessage, /\[CROWBAR CIRCUIT BREAKER\]/);

    const preInv2 = JSON.parse(
      execFileSync(
        process.execPath,
        [runHookPath, "PreInvocation", "--harness=antigravity"],
        {
          cwd: repo,
          env: hookEnv,
          encoding: "utf8",
          input: JSON.stringify({ conversationId: "conv-agy", cwd: repo, hookEventName: "PreInvocation", invocationNum: 2 }),
        }
      )
    );
    assert.deepEqual(preInv2, {});
  } finally {
    fx.cleanup();
  }
});

test("Task 5: MCP stdio server handles split/coalesced UTF-8 Content-Length frames, newline JSON-RPC, SEP-1865 UI resource, and empty aux_pane launch", async () => {
  const serverPath = path.resolve("mcp", "crowbar-server.js");
  assert.equal(fs.existsSync(serverPath), true, "mcp/crowbar-server.js must exist");

  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, "src", "pay.ts"), "export const totalAmount = 1000;\n");

    const frame = (obj: unknown): Buffer => {
      const body = Buffer.from(JSON.stringify(obj), "utf8");
      const hdr = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "utf8");
      return Buffer.concat([hdr, body]);
    };

    // 1. Content-Length mode with multibyte Vietnamese UTF-8 split mid-character + two frames coalesced
    const responses = await new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [serverPath, `--data-dir=${path.join(fx.dir, ".cb")}`],
        { cwd: fx.dir, stdio: ["pipe", "pipe", "pipe"] }
      );
      let buf = Buffer.alloc(0);
      const msgs: Array<Record<string, unknown>> = [];

      const tryParse = (): void => {
        while (true) {
          const idx = buf.indexOf("\r\n\r\n");
          if (idx < 0) return;
          const hdr = buf.subarray(0, idx).toString("utf8");
          const m = hdr.match(/Content-Length:\s*(\d+)/i);
          if (!m) return;
          const len = Number(m[1]);
          const start = idx + 4;
          if (buf.length < start + len) return;
          const jsonStr = buf.subarray(start, start + len).toString("utf8");
          buf = buf.subarray(start + len);
          msgs.push(JSON.parse(jsonStr) as Record<string, unknown>);
          if (msgs.length === 5) {
            child.on("close", () => resolve(msgs));
            child.stdin.end();
            return;
          }
        }
      };

      child.stdout.on("data", (chunk: Buffer) => {
        buf = Buffer.concat([buf, chunk]);
        tryParse();
      });
      child.on("error", reject);

      // Coalesce initialize + tools/list in one write
      const f1 = frame({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "antigravity", version: "1.0" } } });
      const f2 = frame({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
      child.stdin.write(Buffer.concat([f1, f2]));

      // Multibyte Vietnamese payload split across two chunks mid-frame
      const f3 = frame({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "crowbar_ui_grill",
          arguments: {
            title: "Kiểm tra đơn vị tiền tệ (VNĐ / xu)",
            round: 1,
            questions: [
              {
                id: "q1",
                tag: "MEANING",
                title: "Đơn vị lưu giá",
                prompt: "Lưu bằng số nguyên xu hay số thực?",
                recommended: "Số nguyên xu (integer cents)",
                reason: "Tránh sai số dấu phẩy động khi cộng tổng đơn hàng",
              },
            ],
          },
        },
      });
      const cut = Math.floor(f3.length / 2);
      child.stdin.write(f3.subarray(0, cut));
      setTimeout(() => {
        child.stdin.write(f3.subarray(cut));
        // Empty `{}` aux_pane entrypoint launch + resources/read for ui://crowbar/app.html
        const f4 = frame({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "crowbar_ui_triage", arguments: {} } });
        const f5 = frame({ jsonrpc: "2.0", id: 5, method: "resources/read", params: { uri: "ui://crowbar/app.html" } });
        child.stdin.write(Buffer.concat([f4, f5]));
      }, 25);
    });

    assert.equal(responses.length, 5);
    const toolsList = (responses[1].result as { tools: Array<{ name: string; _meta?: Record<string, unknown> }> }).tools;
    const toolNames = toolsList.map((t) => t.name);
    for (const expected of [
      "crowbar_sweep_audit",
      "crowbar_chesterton_fence",
      "crowbar_hotspot_churn",
      "crowbar_cut",
      "crowbar_ledger",
      "crowbar_ui_grill",
      "crowbar_ui_triage",
    ]) {
      assert.ok(toolNames.includes(expected), `Missing tool ${expected}`);
    }

    const grillResult = responses[2].result as { content: Array<{ text: string }>; structuredContent: { view: string; title: string } };
    assert.equal(grillResult.structuredContent.view, "grill");
    assert.equal(grillResult.structuredContent.title, "Kiểm tra đơn vị tiền tệ (VNĐ / xu)");
    assert.match(grillResult.content[0].text, /MEANING/);

    const emptyTriage = responses[3].result as { isError?: boolean; structuredContent: { view: string; findings: unknown[] } };
    assert.notEqual(emptyTriage.isError, true);
    assert.equal(emptyTriage.structuredContent.view, "triage");
    assert.deepEqual(emptyTriage.structuredContent.findings, []);

    const uiResource = (responses[4].result as { contents: Array<{ uri: string; mimeType: string; text: string }> }).contents[0];
    assert.equal(uiResource.uri, "ui://crowbar/app.html");
    assert.equal(uiResource.mimeType, "text/html;profile=mcp-app");
    assert.ok(Buffer.byteLength(uiResource.text, "utf8") < 45 * 1024, "UI HTML must stay under 45 KB");
    assert.match(uiResource.text, /ui\/initialize/);
    assert.match(uiResource.text, /ui\/notifications\/initialized/);
    assert.match(uiResource.text, /ui\/message/);
    assert.match(uiResource.text, /com\.google\.antigravity\/toggle-aux-pane/);
    assert.match(uiResource.text, /--color-background-primary/);
    assert.doesNotMatch(uiResource.text, /<(?:script|link)\b[^>]+(?:src|href)=["']https?:/i);

    // 2. Newline-delimited JSON-RPC mode
    const nlOut = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [serverPath],
        { cwd: fx.dir, stdio: ["pipe", "pipe", "pipe"] }
      );
      let text = "";
      child.stdout.on("data", (c: Buffer) => {
        text += c.toString("utf8");
        const lines = text.split(/\r?\n/).filter(Boolean);
        if (lines.length >= 2) {
          const parsed = JSON.parse(lines[1]) as Record<string, unknown>;
          child.on("close", () => resolve(parsed));
          child.stdin.end();
        }
      });
      child.on("error", reject);
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }) + "\n");
      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: { name: "crowbar_sweep_audit", arguments: { term: "totalAmount", cwd: fx.dir } },
        }) + "\n"
      );
    });
    const sweepRes = nlOut.result as { content: Array<{ text: string }> };
    assert.match(sweepRes.content[0].text, /: 1 hits/);
  } finally {
    fx.cleanup();
  }
});

test("Task 6: bundled subagents, contracts and pry skills, and README hand-off diagram are complete and concise", () => {
  const reviewer = fs.readFileSync(path.resolve("agents", "crowbar-reviewer.md"), "utf8");
  assert.match(reviewer, /^---\r?\n[\s\S]*disallowedTools:.*Write.*Edit/m);

  for (const agent of ["crowbar-reviewer.md", "crowbar-screen-walker.md", "crowbar-tracer.md"]) {
    const p = path.resolve("agents", agent);
    assert.equal(fs.existsSync(p), true, `agents/${agent} must exist`);
  }

  for (const skill of ["contracts", "pry"]) {
    const p = path.resolve("skills", skill, "SKILL.md");
    assert.equal(fs.existsSync(p), true, `skills/${skill}/SKILL.md must exist`);
    const content = fs.readFileSync(p, "utf8").replace(/\r\n/g, "\n");
    assert.ok(content.length < 4500, `skills/${skill}/SKILL.md should stay under 4500 chars (got ${content.length})`);
  }

  const readme = fs.readFileSync(path.resolve("README.md"), "utf8");
  assert.match(readme, /\/crowbar:contracts/);
  assert.match(readme, /\/crowbar:pry/);
  assert.match(readme, /pry.*review/s);
});

test("Review Regression A: sweepAudit keeps exact input casing/OAuth, classifies src/memory/*.ts as internal, nested package.json exports as contract, and ignores prefix-x-*", () => {
  const vars = expandIdentifierVariants("oauth2ClientID");
  assert.ok(vars.includes("oauth2ClientID"), "must preserve caller's exact input term");
  const oauthVars = expandIdentifierVariants("OAuthToken");
  assert.ok(oauthVars.includes("oauth_token"), `Expected oauth_token in ${JSON.stringify(oauthVars)}`);

  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src", "memory"), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, "src", "memory", "store.ts"), "export const oauth2ClientID = 'abc';\nconst cls = 'prefix-x-user-id';\n");
    fs.writeFileSync(
      path.join(fx.dir, "package.json"),
      JSON.stringify({ name: "pkg", exports: { "./legacy": "./dist/user-id.js" } }, null, 2) + "\n"
    );

    const r1 = sweepAudit({ term: "oauth2ClientID", cwd: fx.dir });
    assert.equal(r1.totalHits, 1);
    assert.equal(r1.internal.length, 1);

    const r2 = sweepAudit({ term: "userId", cwd: fx.dir });
    assert.deepEqual(r2.internal.map((h) => h.file), ["src/memory/store.ts"]);
    assert.deepEqual(r2.externalContracts.map((h) => h.file), ["package.json"]);
  } finally {
    fx.cleanup();
  }
});

test("Review Regression C: guards ignore non-test command failures, match Windows path casing, keep SessionStart anchor when guards=off, prune 7-day sessions, and sanitize NaN hotspot limits", () => {
  const fx = makeTempDir();
  try {
    const home = path.join(fx.dir, "home");
    const repo = path.join(fx.dir, "repo");
    fs.mkdirSync(path.join(repo, "migrations"), { recursive: true });
    fs.mkdirSync(path.join(repo, ".crowbar"), { recursive: true });
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.writeFileSync(path.join(repo, "migrations", "001_init.sql"), "CREATE TABLE t (id INT);\n");
    fs.writeFileSync(path.join(repo, ".crowbar", "contracts.md"), "- Price: integer cents\n");
    fs.writeFileSync(path.join(repo, "src", "f.ts"), "export const f = 1;\n");

    execFileSync("git", ["init", "-q"], { cwd: repo });
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "c1"], { cwd: repo });
    fs.writeFileSync(path.join(repo, "src", "f.ts"), "export const f = 2;\n");
    execFileSync("git", ["add", "-A"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "fix: c2"], { cwd: repo });

    // 1. Non-test failing commands do NOT trip Circuit Breaker
    const opts = { homeDir: home, env: {} };
    for (let i = 0; i < 3; i++) {
      recordPostToolAndCheckSpiral(
        { harness: "claude", event: "PostToolUse", cwd: repo, sessionId: "s-nt", toolName: "Edit", targetFile: "src/f.ts" },
        opts
      );
    }
    assert.equal(
      recordPostToolAndCheckSpiral(
        { harness: "claude", event: "PostToolUseFailure", cwd: repo, sessionId: "s-nt", toolName: "Bash", commandLine: "rg nonexistent", failed: true },
        opts
      ).tripped,
      false
    );
    assert.equal(
      recordPostToolAndCheckSpiral(
        { harness: "claude", event: "PostToolUseFailure", cwd: repo, sessionId: "s-nt", toolName: "Bash", commandLine: "git diff --exit-code", failed: true },
        opts
      ).tripped,
      false
    );

    // 2. Windows case-insensitive committed migration check
    if (process.platform === "win32") {
      const dec = evaluatePreToolGuard(
        { harness: "claude", event: "PreToolUse", cwd: repo, sessionId: "s-win", toolName: "Edit", targetFile: "Migrations/001_init.sql" },
        opts
      );
      assert.equal(dec.action, "ask");
    }

    // 3. CROWBAR_GUARDS=off still injects <crowbar-anchor> on Antigravity SessionStart & prunes >7d sessions
    const sessionsDir = path.join(home, ".crowbar", "sessions");
    fs.mkdirSync(sessionsDir, { recursive: true });
    const oldSession = path.join(sessionsDir, "stale-old.json");
    fs.writeFileSync(oldSession, "{}");
    const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    fs.utimesSync(oldSession, eightDaysAgo, eightDaysAgo);

    const runHookPath = path.resolve("hooks", "run-hook.js");
    const startOut = JSON.parse(
      execFileSync(
        process.execPath,
        [runHookPath, "SessionStart", "--harness=antigravity"],
        {
          cwd: repo,
          env: { ...process.env, HOME: home, USERPROFILE: home, CROWBAR_DATA_DIR: path.join(home, ".crowbar"), CROWBAR_GUARDS: "off" },
          encoding: "utf8",
          input: JSON.stringify({ conversationId: "c1", cwd: repo, hookEventName: "SessionStart" }),
        }
      )
    );
    assert.ok(Array.isArray(startOut.injectSteps));
    assert.match(startOut.injectSteps[0].systemMessage.systemMessage, /<crowbar-anchor>/);
    assert.equal(fs.existsSync(oldSession), false);

    // 4. hotspotChurn & chestertonFence handle NaN limits and single-file scopePath
    const hsNan = hotspotChurn({ limitCommits: Number.NaN, scopePath: "src/f.ts", cwd: repo });
    assert.equal(hsNan.commitsAnalyzed, 2);
    assert.equal(hsNan.hotspots.length, 1);
    const cfNan = chestertonFence({ path: "src/f.ts", limit: Number.NaN, cwd: repo });
    assert.equal(cfNan.commits.length, 2);
  } finally {
    fx.cleanup();
  }
});

test("Review Regression D: MCP server handles batch arrays, missing UI errors without hanging, accurate record_batch count, and UI cwd/URI encoding", async () => {
  const serverPath = path.resolve("mcp", "crowbar-server.js");
  const fx = makeTempDir();
  try {
    const serverStartDir = path.join(fx.dir, "server-cwd");
    const targetRepo = path.join(fx.dir, "target-repo");
    fs.mkdirSync(serverStartDir, { recursive: true });
    fs.mkdirSync(path.join(targetRepo, ".git"), { recursive: true });

    const lines = await new Promise<string[]>((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [serverPath, `--data-dir=${path.join(fx.dir, ".cb")}`],
        { cwd: serverStartDir, stdio: ["pipe", "pipe", "pipe"] }
      );
      let out = "";
      child.stdout.on("data", (c: Buffer) => {
        out += c.toString("utf8");
        const arr = out.split(/\r?\n/).filter(Boolean);
        if (arr.length >= 3) {
          child.on("close", () => resolve(arr));
          child.stdin.end();
        }
      });
      child.on("error", reject);

      // 1. JSON-RPC batch array does not stall drainBuffer
      child.stdin.write(JSON.stringify([{ jsonrpc: "2.0", id: 10, method: "ping" }]) + "\n");
      // 2. crowbar_ui_grill accepts explicit `cwd` different from serverStartDir
      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 11,
          method: "tools/call",
          params: {
            name: "crowbar_ui_grill",
            arguments: { title: "T", cwd: targetRepo, questions: [{ id: "1", title: "Q", prompt: "P", recommended: "Yes" }] },
          },
        }) + "\n"
      );
      // 3. record_batch counts only valid items
      child.stdin.write(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 12,
          method: "tools/call",
          params: {
            name: "crowbar_ledger",
            arguments: {
              action: "record_batch",
              cwd: targetRepo,
              decisions: [
                { topic: "Valid", decision: "Use cents" },
                { topic: "", decision: "" },
              ],
            },
          },
        }) + "\n"
      );
    });

    const batchResp = JSON.parse(lines[0]);
    assert.ok(Array.isArray(batchResp) || batchResp.result || batchResp.error);

    const grillResp = JSON.parse(lines[1]);
    assert.equal(grillResp.result.structuredContent.workspaceRoot, targetRepo);

    const batchLedgerResp = JSON.parse(lines[2]);
    assert.match(batchLedgerResp.result.content[0].text, /Recorded 1 settled decision/);

    const uiHtml = fs.readFileSync(path.resolve("mcp", "ui", "crowbar-app.html"), "utf8");
    assert.match(uiHtml, /ev\.source\s*!==\s*window\.parent/);
    assert.match(uiHtml, /encodeURIComponent/);
    assert.match(uiHtml, /cwd:\s*state\.data\s*&&\s*state\.data\.workspaceRoot/);
  } finally {
    fx.cleanup();
  }
});

test("checkOutcome: reads the summary when a pipe hides the exit code", () => {
  const out = (cmd: string, text: string, failed = false) => checkOutcome(cmd, failed, text);
  assert.equal(out("npm test 2>&1 | tail -20", "# pass 3\n# fail 1"), "failed");
  assert.equal(out("npm test 2>&1 | tail -20", "ℹ pass 4\nℹ fail 0"), "passed");
  assert.equal(out("docker exec app php artisan test | tail", "  Tests:    2 failed, 30 passed (90 assertions)"), "failed");
  assert.equal(out("docker exec app php artisan test | tail", "  Tests:    32 passed (90 assertions)"), "passed");
  assert.equal(out("vendor/bin/phpunit | tail -5", "FAILURES!\nTests: 4, Assertions: 9, Failures: 1."), "failed");
  assert.equal(out("vendor/bin/phpunit | tail -5", "OK (4 tests, 9 assertions)"), "passed");
  assert.equal(out("uv run pytest -q 2>&1 | tail -3", "1 failed, 20 passed in 1.20s"), "failed");
  assert.equal(out("uv run pytest -q 2>&1 | tail -3; echo done", "20 passed in 1.20s\ndone"), "passed");
  assert.equal(out("npx vitest run | tail", " Test Files  1 failed | 3 passed (4)\n      Tests  1 failed | 9 passed (10)"), "failed");
  assert.equal(out("npx vitest run | tail", " Test Files  4 passed (4)\n      Tests  \u001b[32m10 passed\u001b[39m (10)"), "passed");
  assert.equal(out("npx jest | tail", "Tests:       1 failed, 2 passed, 3 total"), "failed");
  assert.equal(out('npx tsc --noEmit | head; echo "exit=$?"', "src/a.ts(3,1): error TS2304: Cannot find name 'x'."), "failed");
  assert.equal(out("npx eslint src | tail", "✖ 3 problems (2 errors, 1 warning)"), "failed");
  assert.equal(out("cargo test | tail", "test result: ok. 3 passed; 0 failed; 0 ignored"), "passed");
  assert.equal(out("go test ./... | tail", "--- FAIL: TestX (0.00s)\nFAIL\tpkg/x\t0.1s"), "failed");
  // No summary, or a command that runs no check, says nothing.
  assert.equal(out("npm test | tail -1", "done"), null);
  assert.equal(out("cat test.log | tail", "Tests: 2 failed, 3 passed"), null);
  assert.equal(out("cat > notes.md <<'EOF'\nnpm test\nEOF\ncat old.log", "1 failed, 20 passed in 1.20s"), null);
});

test("circuit breaker: ordinary work never trips it, a piped spiral does", () => {
  const fx = makeTempDir();
  try {
    const { repo, home } = makeRepo(fx.dir, { "src/a.js": "1\n" });
    const opts = { homeDir: home, env: {} };
    const at = (sessionId: string) => ({ harness: "claude" as const, event: "PostToolUse", cwd: repo, sessionId });
    const edit = (s: string, targetFile = "src/a.js") => recordPostToolAndCheckSpiral({ ...at(s), toolName: "Edit", targetFile }, opts);
    const red = (s: string, n: number) =>
      recordPostToolAndCheckSpiral({ ...at(s), toolName: "Bash", commandLine: "npm test 2>&1 | tail -5", output: `# pass 1\n# fail ${n}` }, opts).tripped;
    // Many edits, then two failures with no edit between them.
    for (let i = 0; i < 9; i++) edit("many");
    assert.deepEqual([red("many", 2), red("many", 2), red("many", 2)], [false, false, false]);
    // Each fix brings the failures down.
    red("fewer", 5); edit("fewer");
    assert.equal(red("fewer", 3), false); edit("fewer");
    assert.equal(red("fewer", 1), false);
    // A different file each time, a document, a file outside the repo.
    for (const f of ["src/b.js", "src/c.js", "src/d.js"]) { red("files", 1); edit("files", f); }
    assert.equal(red("files", 1), false);
    for (const f of ["CLAUDE.md", path.join(fx.dir, "notes.js")]) {
      red("prose", 1); edit("prose", f); red("prose", 1); edit("prose", f);
      assert.equal(red("prose", 1), false, f);
    }
    red("spiral", 1); edit("spiral"); assert.equal(red("spiral", 1), false); edit("spiral"); assert.equal(red("spiral", 1), true);
  } finally {
    fx.cleanup();
  }
});

test("Codex: the server starts in the plugin folder, and asks for the project instead of reading its own", () => {
  const server = JSON.parse(fs.readFileSync(".codex-plugin/mcp.json", "utf8")).mcpServers.crowbar;
  assert.equal(server.cwd, ".");
  const call = (args: Record<string, unknown>) => {
    const input = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "crowbar_sweep_audit", arguments: args } }) + "\n";
    return JSON.parse(execFileSync(process.execPath, server.args, { cwd: server.cwd, input, encoding: "utf8" })).result;
  };
  assert.equal(call({ term: "guards" }).isError, true);
  assert.match(call({ term: "guards" }).content[0].text, /Pass `cwd`/);
  assert.ok(!call({ term: "guards", cwd: path.resolve("lib") }).isError);
});
