import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

import { resolveDataDir, findProjectRoot, getProjectKey } from "../lib/paths.ts";
import { isGitWorkTree, isTrackedInHead } from "../lib/git.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
import { openPage, opensAlone, isReport, renderReport, writeReportPage } from "../lib/report-page.ts";
import { finishCut, revertCut, snapshotCut } from "../lib/cut.ts";

function makeTempDir(prefix = "crowbar-ng-"): { dir: string; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return {
    dir,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

test("Task 1: resolveDataDir and findProjectRoot follow precedence", () => {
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
  } finally {
    fx.cleanup();
  }
});

test("Task 1: isGitWorkTree and isTrackedInHead work in git and non-git folders", () => {
  const fx = makeTempDir();
  try {
    fs.mkdirSync(path.join(fx.dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(fx.dir, "src", "order.ts"), "export const totalCents = 500;\n");

    assert.equal(isGitWorkTree(fx.dir), false);
    assert.equal(isTrackedInHead(fx.dir, "src/order.ts"), false);

    execFileSync("git", ["init", "-q"], { cwd: fx.dir });
    execFileSync("git", ["add", "src/order.ts"], { cwd: fx.dir });
    // Staged but not yet in HEAD
    assert.equal(isTrackedInHead(fx.dir, "src/order.ts"), false);

    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@e.com", "commit", "-qm", "init"], { cwd: fx.dir });
    assert.equal(isGitWorkTree(fx.dir), true);
    assert.equal(isTrackedInHead(fx.dir, "src/order.ts"), true);

    fs.writeFileSync(path.join(fx.dir, "src", "untracked.ts"), "export const totalCents = 100;\n");
    assert.equal(isTrackedInHead(fx.dir, "src/untracked.ts"), false);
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

    const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "crowbar_cut", arguments: { action: "snapshot", cwd: repo } } };
    const list = { jsonrpc: "2.0", id: 2, method: "tools/list" };
    const out = execFileSync(process.execPath, [path.resolve("mcp", "crowbar-server.js")], { env, encoding: "utf8", input: `${JSON.stringify(call)}\n${JSON.stringify(list)}\n` });
    assert.match(out, /settings\.local\.txt/);
    assert.doesNotMatch(out, /do-not-show|ZG8tbm90|base64|command to run|checkCommand/i);
  } finally {
    fx.cleanup();
  }
});

test("Task 5: MCP stdio server handles split/coalesced UTF-8 Content-Length frames, newline JSON-RPC, and lists its two tools", async () => {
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
          if (msgs.length === 4) {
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
          name: "đơn vị tiền tệ (VNĐ / xu)",
          arguments: {},
        },
      });
      const cut = Math.floor(f3.length / 2);
      child.stdin.write(f3.subarray(0, cut));
      setTimeout(() => {
        child.stdin.write(f3.subarray(cut));
        child.stdin.write(frame({ jsonrpc: "2.0", id: 4, method: "resources/list" }));
      }, 25);
    });

    assert.equal(responses.length, 4);
    const toolsList = (responses[1].result as { tools: Array<{ name: string }> }).tools;
    assert.deepEqual(toolsList.map((t) => t.name), ["crowbar_hotspot_churn", "crowbar_cut"]);
    const unknown = responses[2].result as { isError?: boolean; content: Array<{ text: string }> };
    assert.equal(unknown.isError, true);
    assert.equal(unknown.content[0].text, "Unknown tool: đơn vị tiền tệ (VNĐ / xu)");
    assert.equal((responses[3].error as { code: number }).code, -32601);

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
          params: { name: "crowbar_hotspot_churn", arguments: { cwd: fx.dir } },
        }) + "\n"
      );
    });
    const churn = nlOut.result as { content: Array<{ text: string }> };
    assert.match(churn.content[0].text, /^Hotspots in \. \(0 commits\)/);
  } finally {
    fx.cleanup();
  }
});

test("Task 6: bundled subagents, contracts and pry skills, and README hand-off diagram are complete and concise", () => {
  const reviewer = fs.readFileSync(path.resolve("agents", "crowbar-reviewer.md"), "utf8");
  assert.match(reviewer, /^---\r?\n[\s\S]*disallowedTools:.*Write.*Edit/m);

  for (const agent of ["crowbar-reviewer.md", "crowbar-screen-walker.md"]) {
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

test("hotspotChurn handles a NaN limit and a single file", () => {
  const fx = makeTempDir();
  try {
    const { repo } = makeRepo(fx.dir, { "src/f.ts": "1\n" });
    fs.writeFileSync(path.join(repo, "src", "f.ts"), "2\n");
    git(repo, "commit", "-qam", "fix: c2");
    const res = hotspotChurn({ limitCommits: Number.NaN, scopePath: "src/f.ts", cwd: repo });
    assert.equal(res.commitsAnalyzed, 2);
    assert.equal(res.hotspots.length, 1);
  } finally {
    fx.cleanup();
  }
});

test("cut: a snapshot drops week-old snapshots and backups and keeps newer ones", () => {
  const fx = makeTempDir();
  try {
    const { home, opts } = makeRepo(fx.dir, { "a.ts": "1\n" });
    const longAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    const folder = (kind: string, name: string) => path.join(home, ".crowbar", kind, name);
    for (const kind of ["cuts", "cut-backups"]) {
      fs.mkdirSync(folder(kind, "old"), { recursive: true });
      fs.mkdirSync(folder(kind, "new"), { recursive: true });
      fs.utimesSync(folder(kind, "old"), longAgo, longAgo);
    }
    snapshotCut(opts);
    for (const kind of ["cuts", "cut-backups"]) {
      assert.equal(fs.existsSync(folder(kind, "old")), false);
      assert.equal(fs.existsSync(folder(kind, "new")), true);
    }
  } finally {
    fx.cleanup();
  }
});

test("MCP server answers a batch array and goes on reading", () => {
  const input = [[{ jsonrpc: "2.0", id: 10, method: "ping" }], { jsonrpc: "2.0", id: 11, method: "ping" }].map((m) => JSON.stringify(m) + "\n").join("");
  const out = execFileSync(process.execPath, [path.resolve("mcp", "crowbar-server.js")], { input, encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n").map((l) => JSON.parse(l)), [[{ jsonrpc: "2.0", id: 10, result: {} }], { jsonrpc: "2.0", id: 11, result: {} }]);
});

test("Codex: the server starts in the plugin folder, and asks for the project instead of reading its own", () => {
  const server = JSON.parse(fs.readFileSync(".codex-plugin/mcp.json", "utf8")).mcpServers.crowbar;
  assert.equal(server.cwd, ".");
  const call = (args: Record<string, unknown>) => {
    const input = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "crowbar_hotspot_churn", arguments: args } }) + "\n";
    return JSON.parse(execFileSync(process.execPath, server.args, { cwd: server.cwd, input, encoding: "utf8" })).result;
  };
  assert.equal(call({}).isError, true);
  assert.match(call({}).content[0].text, /Pass `cwd`/);
  assert.ok(!call({ cwd: path.resolve("lib") }).isError);
});

const REPORT = [
  "# Review",
  "",
  "1. [HIGH] **Total is `NaN`** (`src/a.ts:3`)",
  "   - **Trigger:** `<script>alert(1)</script>`",
  "   - **Fix:** use | here",
  "",
  "   ```",
  "   2. [HIGH] not a claim, a quoted line",
  "   ```",
  "",
  "**2. [LOW] Wrong label** (`src/b.ts:9`)",
  "",
  "### 3. [CAO] Tên hiển thị sai",
  "",
  "Shown to everyone.",
  "",
  "## Verdict",
  "",
  "- **Ready:** after 1 [x](javascript:alert(1)) [docs](https://example.com/?a=1&b=2)",
  "",
  "| a | b |",
  "|---|---|",
  "| 1 | <img src=x onerror=alert(1)> |",
  "",
  "1. [HIGH] Total is NaN: src/a.ts:3",
].join("\r\n");

test("report page: each claim is one card, and nothing from the report runs", () => {
  const { html, claims } = renderReport(REPORT);
  assert.deepEqual(claims.map((c) => [c.number, c.tag, c.title]), [
    [1, "HIGH", "Total is NaN (src/a.ts:3)"],
    [2, "LOW", "Wrong label (src/b.ts:9)"],
    [3, "CAO", "Tên hiển thị sai"],
  ]);
  assert.equal(html.match(/<script>/g)?.length, 1);
  assert.doesNotMatch(html, /<img (?!src="data:image\/png;base64,[\w+/=]+" alt="">)|href="javascript/);
  assert.equal(html.match(/<img /g)?.length, 1);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /href="https:\/\/example\.com\/\?a=1&#38;b=2"/);
  assert.match(html, /not a claim, a quoted line/);
  // The section after a claim stays outside its card.
  assert.match(html, /Shown to everyone\.<\/p><\/article>\n<h2>Verdict/);
});

test("report page: bullets that are not indented stay with their claim, and those of the next section do not", () => {
  const bold = "**1. [HIGH] A** (`a.ts:1`)\n- **Fix:** one\n- **Test:** two\n\n**2. [LOW] B** (`b.ts:2`)\n\n- **Fix:** three\n\n## Verdict\n\n- after";
  const cards = (md: string) => renderReport(md).html.match(/<article[\s\S]*?<\/article>/g) ?? [];
  assert.deepEqual(cards(bold).map((c) => c.match(/one|two|three|after/g)), [["one", "two"], ["three"]]);
  const table = "**1. [HIGH] A** (`a.ts:1`)\n- **Evidence:** ran it\n\n  | a |\n  |---|\n  | 1 |\n\n- **Fix:** one";
  assert.deepEqual(cards(table).map((c) => /one/.test(c)), [true]);
  assert.deepEqual(cards("1. [HIGH] A: `a.ts:1`\n- **Fix:** x\n\n- **Ready:** no").map((c) => /Ready/.test(c)), [false]);
  assert.deepEqual(cards("1. [HIGH] A: `a.ts:1`\n\n- **Ready:** no").map((c) => /Ready/.test(c)), [false]);
});

test("report page: a report without claims is still a page, with nothing to tick", () => {
  const { html, claims } = renderReport("No problems found.\n\n1. Checked the totals\n2. Checked the dates\n");
  assert.deepEqual(claims, []);
  assert.doesNotMatch(html, /id="bar"|<aside|<footer|<script|class="list"/);
  assert.match(html, /<ol><li value="1">/);
});

test("report page: the CLI writes beside the report, overwrites only its own page, and opens nothing when told so", () => {
  const fx = makeTempDir();
  try {
    const file = path.join(fx.dir, "báo cáo.md");
    fs.writeFileSync(file, REPORT);
    const run = () => execFileSync(process.execPath, [path.resolve("cli", "crowbar.js"), "report", file], { encoding: "utf8", env: { ...process.env, CROWBAR_NO_OPEN: "1" } });
    assert.match(run(), /^Wrote .+\.html \(3 claims to tick\)\.\n$/);
    run();
    fs.writeFileSync(path.join(fx.dir, "mine.md"), REPORT);
    fs.writeFileSync(path.join(fx.dir, "mine.html"), "<p>mine</p>");
    assert.throws(() => writeReportPage(path.join(fx.dir, "mine.md")), /not a report page/);
    assert.throws(() => writeReportPage(path.join(fx.dir, "mine.html")), /Markdown report/);
    assert.equal(fs.readFileSync(path.join(fx.dir, "mine.html"), "utf8"), "<p>mine</p>");
    assert.equal(openPage("x.html", { SSH_CONNECTION: "1" }, "win32"), false);
    assert.equal(openPage("x.html", {}, "linux"), false);
  } finally {
    fx.cleanup();
  }
});

test("report page: the Stop hook makes a page of a report, and stays silent for every other reply", () => {
  const fx = makeTempDir();
  try {
    const env = { ...process.env, CROWBAR_NO_OPEN: "1", TMPDIR: fx.dir, TEMP: fx.dir, TMP: fx.dir };
    const hook = (input: string) => execFileSync(process.execPath, [path.resolve("dist", "stop-report.mjs")], { input, encoding: "utf8", env });
    const reply = (text: string) => hook(JSON.stringify({ hook_event_name: "Stop", last_assistant_message: text }));

    const page = JSON.parse(reply(REPORT)).systemMessage.split(": ").slice(1).join(": ");
    assert.ok(page.startsWith(fx.dir));
    assert.match(fs.readFileSync(page, "utf8"), /id="claim-3"/);

    // An index alone, a task list, plain text and broken input.
    for (const text of ["1. [HIGH] Total is NaN: `src/a.ts:3`\n2. [LOW] Wrong label: `src/b.ts:9`", "1. [x] done\n   - in one step\n2. [ ] next", "Fixed 1 and 3."]) {
      assert.equal(reply(text), "");
    }
    assert.equal(hook("not json"), "");
    assert.equal(hook("{}"), "");
    assert.equal(fs.readdirSync(fx.dir).length, 1);
  } finally {
    fx.cleanup();
  }
});

test("report page: a number listed before its claim, places without an extension, and links to local files", () => {
  const { claims } = renderReport("1. [API] refunds\n\n## Claims\n\n1. [BLOCKER] **B** (`a.ts:1`)\n   - x");
  assert.deepEqual(claims.map((c) => c.tag), ["BLOCKER"]);
  for (const claim of ["[HIGH] A (`.gitignore:1`)", "[CAO] A (`Dockerfile:12`)", "[CAO] A ([a](src/a.ts#L12), `a.ts:12`)", "[Clean up] A (`logo.png`)"]) {
    assert.equal(isReport(`1. ${claim}\n   - x`), true, claim);
  }
  assert.equal(isReport("1. [x] done\n   - x"), false);
  assert.match(renderReport("see [cut.ts](file:///C:/a/cut.ts#L62)").html, /<p>see cut\.ts<\/p>/);
});

test("report page: a long report opens with a list of its claims, its index leads to them, and one level is one filter", () => {
  const claim = (n: number, tag: string) => `${n}. [${tag}] Title ${n} ([a](https://example.com), \`a.ts:${n}\`)\n   - why`;
  const long = `Intro\n\n# Report\n\nVerdict\n\n## Scope\n\nx\n\n${[claim(1, "HIGH"), claim(2, "High"), claim(3, "LOW"), claim(4, "LOW")].join("\n\n")}`;
  const { html } = renderReport(`${long}\n\n## Index\n\n1. [HIGH] Short: \`a.ts:1\`\n2. [LOW] Another list`);
  assert.match(html, /<p>Verdict<\/p>\n<ol class="list"/);
  assert.equal(html.match(/<li class="\w+" data-tag="\w+"><input type="checkbox" aria-label="\d"><a href="#claim-\d"><span/g)?.length, 4);
  // The place is apart, so that the sidebar can leave it out; a link in the title is not nested in the entry's own.
  assert.match(html, /<span class="title">Title 1<span class="place"> \(a, <code>a\.ts:1<\/code>\)<\/span><\/span><\/a><\/li>/);
  assert.match(html, /data-filter="high" aria-pressed="false">HIGH 2</);
  assert.match(html, /<li value="1"><a href="#claim-1">\[HIGH\] Short/);
  assert.match(html, /<li value="2"><p>\[LOW\] Another list/);
  assert.doesNotMatch(renderReport(REPORT).html, /class="list"/);

  // An index of every claim repeats the list: it goes, with its heading unless something else is under it.
  const index = [1, 2, 3, 4].map((n) => `${n}. [${n < 3 ? "HIGH" : "LOW"}] Short ${n}: \`a.ts:${n}\``).join("\n");
  assert.doesNotMatch(renderReport(`${long}\n\n## Index\n\n${index}`).html, /Short|Index/);
  const kept = renderReport(`${long}\n\n## Verdict\n\n${index}\n\nNot ready`).html;
  assert.doesNotMatch(kept, /Short/);
  assert.match(kept, /<h2>Verdict<\/h2>\n<p>Not ready/);
});

test("report page: a ticked claim can be answered with a choice and a note", () => {
  const { html } = renderReport(REPORT);
  assert.equal(html.match(/<div class="reply" lang="en" hidden><select aria-label="Answer to claim \d"><option>Fix<\/option><option>Explain<\/option><option>Not a bug<\/option><\/select><input type="text"/g)?.length, 3);

  // The page's own script, on stand-ins for its elements.
  const source = /\n(const message=[\s\S]*?)\nfunction update/.exec(html)?.[1];
  const say = (...claims: [boolean, string, string][]) =>
    new Function("boxes", "replies", `${source};return message()`)(
      claims.map(([checked], i) => ({ checked, value: String(i + 1) })),
      claims.map(([, answer, note]) => ({ firstChild: { value: answer }, lastChild: { value: note } })),
    );
  assert.equal(say([true, "Fix", ""], [false, "Explain", "left over"], [true, "Fix", " "]), "Fix 1, 3");
  assert.equal(say([true, "Not a bug", "by design"], [true, "Explain", ""], [true, "Fix", "use v-model"], [true, "Fix", ""]), "Fix 4\nFix 3: use v-model\nExplain 2\nNot a bug 1: by design");
  assert.equal(say([false, "Fix", ""]), "");
});

test("report page: claims in a table are cards too, and other tables stay tables", () => {
  const head = "## Claims\n\n**1. [HIGH] Refund** (`a.py:3`)\n- **Fix:** cap it\n\n**2. [MEDIUM] Log** (`b.py:4`)\n- **Fix:** log it\n\n";
  const low = "**LOW and INFO**\n\n| # | Claim | Evidence | Fix |\n|---|---|---|---|\n| 3 | Old hint | `c.py:5` | Drop `a \\| b` |\n| 4 | INFO: Two constants | `d.py:6` | Share |\n\n";
  const index = "## Verdict\n\n- **Ready:** no\n\n**HIGH and MEDIUM:**\n1. [HIGH] Refund: `a.py:3`\n2. [MEDIUM] Log: `b.py:4`\n\nShall I fix 1?\n";
  const { html, claims } = renderReport(head + low + index);
  assert.deepEqual(claims.map((c) => [c.number, c.tag, c.title]), [[1, "HIGH", "Refund (a.py:3)"], [2, "MEDIUM", "Log (b.py:4)"], [3, "LOW", "Old hint"], [4, "INFO", "Two constants"]]);
  assert.match(html, /<strong>Fix:<\/strong> Drop <code>a \| b<\/code>/);
  assert.doesNotMatch(html, /<table>/);
  // The sidebar lists all four, so the report's index of the first two goes, with its label.
  assert.doesNotMatch(html, /HIGH and MEDIUM:/);
  assert.deepEqual(renderReport("| # | Level | Claim |\n|--|--|--|\n| 1 | High | A |\n| 2 | **Low** | B |").claims.map((c) => [c.tag, c.title]), [["High", "A"], ["Low", "B"]]);

  const count = (table: string) => renderReport(head + table).claims.length;
  assert.equal(count("## Checked\n\n| # | Requirement | Verdict |\n|--|--|--|\n| 3 | Export | met |"), 2);
  assert.equal(count("## High-level view\n\n| # | Part |\n|--|--|\n| 3 | API |"), 2);
  assert.equal(count("## Summary\n\n| # | Level | Claim |\n|--|--|--|\n| 1 | HIGH | Refund |\n| 2 | MEDIUM | Log |"), 2);
  assert.equal(isReport("**LOW**\n\n| # | Claim | Fix |\n|--|--|--|\n| 1 | A | x |"), false);
  // A verification answers with a table alone: a few rows with a level and a place make it a report.
  const verified = (n: number) => "| # | Level | Result | Starts at |\n|--|--|--|--|\n" + Array.from({ length: n }, (_, i) => `| ${i + 1} | ${i ? "LOW" : "**MEDIUM**"} | Loops | \`a.py:${i + 1}\` |`).join("\n");
  assert.deepEqual([isReport(verified(4)), isReport(verified(3)), isReport(verified(4).replaceAll(".py:", " "))], [true, false, false]);
  assert.deepEqual(renderReport(verified(4)).claims.map((c) => [c.tag, c.place])[0], ["MEDIUM", "a.py:1"]);
});

test("report page: a long report opens by itself, and in VS Code any report does", () => {
  assert.deepEqual([9, 10].map((n) => opensAlone(n, { CLAUDE_CODE_ENTRYPOINT: "cli" })), [false, true]);
  assert.deepEqual([0, 1].map((n) => opensAlone(n, { CLAUDE_CODE_ENTRYPOINT: "claude-vscode" })), [false, true]);
  assert.deepEqual(["false", "true"].map((v) => opensAlone(50, { CLAUDE_PLUGIN_OPTION_OPEN_PAGE: v })), [false, true]);
  assert.deepEqual([opensAlone(10, {}), opensAlone(50, { CLAUDE_CODE_ENTRYPOINT: "sdk-cli" })], [true, false]);
});

test("report page: the page names the language of its prose", () => {
  const lang = (md: string) => /<html(?: lang="(\w+)")?>/.exec(renderReport(md).html)?.[1];
  assert.equal(lang("Chọn gym khác nhưng vẫn ra gym của mình"), "vi");
  assert.equal(lang("合計が表示されません。`total` を確認してください"), "ja");
  assert.equal(lang("The total is wrong when `名前を表示する` is empty"), "en");
  assert.equal(lang("Le total est erroné après la mise à jour"), undefined);
});

test("report page: the Stop hook answers and exits although the host keeps the pipe open", async () => {
  const fx = makeTempDir();
  try {
    const env = { ...process.env, CROWBAR_NO_OPEN: "1", TMPDIR: fx.dir, TEMP: fx.dir, TMP: fx.dir };
    const child = spawn(process.execPath, [path.resolve("dist", "stop-report.mjs")], { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
    const closed = new Promise((resolve) => child.on("close", resolve));
    child.stdin.write(JSON.stringify({ last_assistant_message: REPORT }));
    assert.equal(await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve("still open"), 8000))]), 0);
    assert.match(JSON.parse(out).systemMessage, /report\.html$/);
  } finally {
    fx.cleanup();
  }
});

test("CLI: a switch before the file does not swallow it", () => {
  const fx = makeTempDir();
  try {
    const file = path.join(fx.dir, "r.md");
    fs.writeFileSync(file, REPORT);
    const out = execFileSync(process.execPath, [path.resolve("cli", "crowbar.js"), "report", "--no-open", "--json", file], { encoding: "utf8" });
    assert.equal(JSON.parse(out).claims.length, 3);
  } finally {
    fx.cleanup();
  }
});

test("hotspots: a merge commit is not counted", () => {
  const fx = makeTempDir();
  try {
    const { repo } = makeRepo(fx.dir, { "a.ts": "0\n" });
    const main = git(repo, "branch", "--show-current").trim();
    for (let i = 1; i <= 2; i++) {
      git(repo, "checkout", "-q", "-b", `side${i}`);
      fs.writeFileSync(path.join(repo, "a.ts"), `${i}\n`);
      git(repo, "commit", "-q", "-am", `fix: ${i}`);
      git(repo, "checkout", "-q", main);
      fs.writeFileSync(path.join(repo, `main${i}.ts`), "x\n");
      git(repo, "add", ".");
      git(repo, "commit", "-q", "-m", `main ${i}`);
      git(repo, "merge", "-q", "--no-ff", "--no-edit", `side${i}`);
    }
    // Seven commits, two of them merges.
    const res = hotspotChurn({ cwd: repo });
    assert.equal(res.commitsAnalyzed, 5);
    assert.deepEqual(res.hotspots, [{ file: "a.ts", commits: 3, fixCommits: 2 }]);
  } finally {
    fx.cleanup();
  }
});
