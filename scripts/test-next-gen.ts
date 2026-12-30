import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

import { resolveDataDir, findProjectRoot, getProjectKey } from "../lib/paths.ts";
import { isGitWorkTree, isTrackedInHead } from "../lib/git.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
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
    // No host that draws MCP Apps announced itself.
    assert.doesNotMatch(out, /crowbar_ui_/);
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
      "crowbar_hotspot_churn",
      "crowbar_cut",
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

test("Review Regression D: MCP server handles batch arrays, missing UI errors without hanging, and UI cwd/URI encoding", async () => {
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
        if (arr.length >= 2) {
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
    });

    const batchResp = JSON.parse(lines[0]);
    assert.ok(Array.isArray(batchResp) || batchResp.result || batchResp.error);

    const grillResp = JSON.parse(lines[1]);
    assert.equal(grillResp.result.structuredContent.workspaceRoot, targetRepo);

    const uiHtml = fs.readFileSync(path.resolve("mcp", "ui", "crowbar-app.html"), "utf8");
    assert.match(uiHtml, /ev\.source\s*!==\s*window\.parent/);
    assert.match(uiHtml, /encodeURIComponent/);
  } finally {
    fx.cleanup();
  }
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
