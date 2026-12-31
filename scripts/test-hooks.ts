import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { onEvent, saveReport, storePath } from "../lib/answers.ts";

// The hooks are tested as the hosts run them: built.
const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const root = path.dirname(dist);
const modeScript = path.join(dist, "mode.mjs");
const injectScript = path.join(dist, "inject-rules.mjs");

function makeSandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crowbar-hooks-"));
  const home = path.join(dir, "home");
  const repoA = path.join(dir, "repo-a");
  const repoB = path.join(dir, "repo-b");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(repoA, { recursive: true });
  fs.mkdirSync(repoB, { recursive: true });
  return {
    dir,
    home,
    repoA,
    repoB,
    cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

function runScript(script: string, args: string[], { cwd, home, extraEnv = {} }: { cwd: string; home: string; extraEnv?: NodeJS.ProcessEnv }): string {
  const env: NodeJS.ProcessEnv = { ...process.env, HOME: home, USERPROFILE: home, ...extraEnv };
  if (!("CROWBAR_RULES" in extraEnv)) delete env.CROWBAR_RULES;
  return execFileSync(process.execPath, [script, ...args], {
    cwd,
    env,
    encoding: "utf8",
  });
}

test("default mode is ON for SessionStart and SubagentStart with status banner", () => {
  const sb = makeSandbox();
  try {
    const status = runScript(modeScript, ["status"], { cwd: sb.repoA, home: sb.home });
    assert.match(status, /Crowbar always-on rules: ON/);
    assert.match(status, /Active source: default/);

    const session = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoA, home: sb.home }));
    assert.equal(session.systemMessage, undefined);
    assert.equal(session.hookSpecificOutput.hookEventName, "SessionStart");
    assert.match(session.hookSpecificOutput.additionalContext, /# Crowbar/);

    const sub = JSON.parse(runScript(injectScript, ["SubagentStart"], { cwd: sb.repoA, home: sb.home }));
    assert.equal(sub.systemMessage, undefined);
    assert.equal(sub.hookSpecificOutput.hookEventName, "SubagentStart");
    assert.match(sub.hookSpecificOutput.additionalContext, /# Crowbar/);
  } finally {
    sb.cleanup();
  }
});

test("global off suppresses rules everywhere and shows OFF banner on SessionStart", () => {
  const sb = makeSandbox();
  try {
    const out = runScript(modeScript, ["off"], { cwd: sb.repoA, home: sb.home });
    assert.match(out, /Crowbar always-on rules: OFF/);
    assert.match(out, /Active source: global/);

    const session = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoA, home: sb.home }));
    assert.match(session.systemMessage, /Crowbar rules: OFF \(global\) — run \/crowbar:mode on to re-enable/);
    assert.equal(session.hookSpecificOutput, undefined);

    const sub = runScript(injectScript, ["SubagentStart"], { cwd: sb.repoA, home: sb.home });
    assert.equal(sub, "");

    runScript(modeScript, ["on"], { cwd: sb.repoA, home: sb.home });
    assert.equal(fs.existsSync(path.join(sb.home, ".crowbar", "state.json")), false);
  } finally {
    sb.cleanup();
  }
});

test("main mode injects on SessionStart only and skips SubagentStart", () => {
  const sb = makeSandbox();
  try {
    runScript(modeScript, ["main"], { cwd: sb.repoA, home: sb.home });

    const session = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoA, home: sb.home }));
    assert.match(session.systemMessage, /Crowbar rules: MAIN only \(global\)/);
    assert.match(session.hookSpecificOutput.additionalContext, /# Crowbar/);

    const sub = runScript(injectScript, ["SubagentStart"], { cwd: sb.repoA, home: sb.home });
    assert.equal(sub, "");
  } finally {
    sb.cleanup();
  }
});

test("per-project override isolates one repo and reset restores inheritance", () => {
  const sb = makeSandbox();
  try {
    runScript(modeScript, ["off", "--project"], { cwd: sb.repoA, home: sb.home });

    const sessionA = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoA, home: sb.home }));
    assert.match(sessionA.systemMessage, /Crowbar rules: OFF \(project\) — run \/crowbar:mode reset --project to re-enable/);
    assert.equal(sessionA.hookSpecificOutput, undefined);

    const sessionB = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoB, home: sb.home }));
    assert.equal(sessionB.systemMessage, undefined);
    assert.match(sessionB.hookSpecificOutput.additionalContext, /# Crowbar/);

    // Resetting project A clears state cleanly and leaves no dotfiles in repoA.
    runScript(modeScript, ["reset", "--project"], { cwd: sb.repoA, home: sb.home });
    assert.deepEqual(fs.readdirSync(sb.repoA), []);
    assert.equal(fs.existsSync(path.join(sb.home, ".crowbar", "state.json")), false);
  } finally {
    sb.cleanup();
  }
});

test("project override set at the repo root applies in its subfolders", () => {
  const sb = makeSandbox();
  try {
    fs.mkdirSync(path.join(sb.repoA, ".git"));
    const sub = path.join(sb.repoA, "src", "lib");
    fs.mkdirSync(sub, { recursive: true });
    runScript(modeScript, ["off", "--project"], { cwd: sb.repoA, home: sb.home });

    const session = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sub, home: sb.home }));
    assert.match(session.systemMessage, /Crowbar rules: OFF \(project\)/);
    assert.equal(session.hookSpecificOutput, undefined);
  } finally {
    sb.cleanup();
  }
});

test("CROWBAR_RULES env overrides persisted state and malformed state.json fails open safely", () => {
  const sb = makeSandbox();
  try {
    const stateFile = path.join(sb.home, ".crowbar", "state.json");
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.writeFileSync(stateFile, "{bad json", "utf8");

    const degraded = JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoA, home: sb.home }));
    assert.match(degraded.systemMessage, /Crowbar rules: ON \[warning: invalid JSON/);
    assert.match(degraded.hookSpecificOutput.additionalContext, /# Crowbar/);

    const envOff = JSON.parse(
      runScript(injectScript, ["SessionStart"], {
        cwd: sb.repoA,
        home: sb.home,
        extraEnv: { CROWBAR_RULES: "off" },
      })
    );
    assert.match(envOff.systemMessage, /Crowbar rules: OFF \(env\) — unset CROWBAR_RULES to re-enable/);
    assert.equal(envOff.hookSpecificOutput, undefined);
  } finally {
    sb.cleanup();
  }
});

test("a state.json that cannot be read is left as it is, and the change is refused", () => {
  const sb = makeSandbox();
  try {
    const stateFile = path.join(sb.home, ".crowbar", "state.json");
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const text = '{ "projects": { "/work/shop": "off", } }';
    fs.writeFileSync(stateFile, text);
    for (const args of [["off"], ["on"], ["reset"], ["main", "--project"]]) {
      assert.throws(() => runScript(modeScript, args, { cwd: sb.repoA, home: sb.home }), /invalid JSON in .*state\.json.*Fix or delete/s);
      assert.equal(fs.readFileSync(stateFile, "utf8"), text);
    }
  } finally {
    sb.cleanup();
  }
});

test("invalid mode exits non-zero", () => {
  const sb = makeSandbox();
  try {
    assert.throws(
      () => runScript(modeScript, ["bogus"], { cwd: sb.repoA, home: sb.home }),
      /Invalid mode "bogus"/
    );
  } finally {
    sb.cleanup();
  }
});

test("a repo with a data map gets a pointer to it on every host, and none when the rules are off", () => {
  const sb = makeSandbox();
  try {
    const context = () => JSON.parse(runScript(injectScript, ["SessionStart"], { cwd: sb.repoA, home: sb.home })).hookSpecificOutput.additionalContext;
    // Antigravity and Cursor start the hook in the plugin's folder and name the project in the payload.
    const host = (payload: object, env: NodeJS.ProcessEnv = {}) =>
      JSON.parse(
        execFileSync(process.execPath, [path.join(dist, "point-to-map.mjs")], {
          cwd: root,
          env: { ...process.env, HOME: sb.home, USERPROFILE: sb.home, ...env },
          input: JSON.stringify(payload),
          encoding: "utf8",
        })
      );
    assert.doesNotMatch(context(), /contracts\.md maps/);
    assert.deepEqual(host({ workspacePaths: [sb.repoA] }), {});

    fs.mkdirSync(path.join(sb.repoA, ".crowbar"), { recursive: true });
    fs.writeFileSync(path.join(sb.repoA, ".crowbar", "contracts.md"), "- Invoice.amount_cents: integer >= 0\n");
    const pointer = /^\.crowbar\/contracts\.md maps this project's data/m;
    assert.match(context(), pointer);
    assert.doesNotMatch(context(), /amount_cents/);
    assert.match(host({ workspacePaths: [sb.repoA] }).injectSteps[0].systemMessage.systemMessage, pointer);
    assert.deepEqual(host({ cwd: sb.repoA }, { CROWBAR_RULES: "off" }), {});
  } finally {
    sb.cleanup();
  }
});

test("answers: a finding the user called not a bug is named to later reviews until its code changes", () => {
  const sb = makeSandbox();
  try {
    const code = ["function a() {", "  return 1;", "}", "", "function load(month) {", "  return db.all(month);", "}", "", "function b() {", "  return 2;", "}"];
    const file = path.join(sb.repoA, "src", "monthly.js");
    const write = (lines: string[]) => fs.writeFileSync(file, lines.join("\n"));
    fs.mkdirSync(path.dirname(file));
    execFileSync("git", ["init", "-q", sb.repoA]);
    write(code);
    execFileSync("git", ["-C", sb.repoA, "add", "-A"]);
    const claims = [
      { number: 1, tag: "HIGH", title: "Any month (src/monthly.js:2)", place: "src/monthly.js:2" },
      { number: 2, tag: "MEDIUM", title: "No paging (monthly.js:6)", place: "monthly.js:6" },
      { number: 3, tag: "LOW", title: "No place", place: "" },
      { number: 4, tag: "LOW", title: "Outside", place: "../../secret.js:1" },
    ];
    const send = (prompt: string, session_id = "s1") =>
      onEvent({ hook_event_name: "UserPromptSubmit", prompt, session_id, cwd: sb.repoA }, sb.home)?.hookSpecificOutput.additionalContext ?? "";
    const review = () => send("/crowbar:review", "s2");

    saveReport({ session_id: "s1", cwd: sb.repoA }, claims, sb.home);
    assert.equal(review(), "");
    // Numbers belong to the session that saw the report, and a sentence is not an answer.
    assert.equal(send("Not a bug 2: 300 rows at most", "s9"), "");
    assert.equal(send("is this not a bug 2 really"), "");

    const told = send("Fix 1\nNot a bug 2: 300 rows at most\nNot a bug 3, 4");
    assert.match(told, /not a bug: 2\./);
    assert.match(told, /Not remembered: 3, 4,/);
    assert.match(review(), /- \[MEDIUM\] No paging \(monthly\.js:6\) \(src\/monthly\.js\)\. The user's reason: 300 rows at most/);
    assert.doesNotMatch(review(), /Any month/);
    // The same list when the agent loads the skill itself, and nothing for another skill or project.
    const skill = (name: string, cwd: string) => onEvent({ hook_event_name: "PostToolUse", tool_name: "Skill", tool_input: { skill: name }, cwd }, sb.home);
    assert.match(skill("crowbar:review", path.join(sb.repoA, "src"))?.hookSpecificOutput.additionalContext ?? "", /No paging/);
    assert.equal(skill("crowbar:grill", sb.repoA), null);
    assert.equal(skill("crowbar:review", sb.repoB), null);

    write(["// moved", "", ...code]);
    assert.match(review(), /No paging/);
    write(code.map((l) => l.replace("db.all(month)", "db.all()")));
    assert.equal(review(), "");
    write(code);
    send("Fix 2");
    assert.equal(review(), "");

    // An answer that another session gives while a report is being saved is kept.
    const during = { ...claims[0], get title() { send("Not a bug 2: said meanwhile"); return "Any month"; } };
    saveReport({ session_id: "s3", cwd: sb.repoA }, [during], sb.home);
    assert.match(review(), /No paging.*said meanwhile/);

    fs.writeFileSync(storePath(sb.repoA, sb.home), "{bad json");
    assert.equal(review(), "");
  } finally {
    sb.cleanup();
  }
});

test("the hooks that Claude Code and Antigravity are told to run do their job", () => {
  const sb = makeSandbox();
  try {
    const config = (file: string) => JSON.parse(fs.readFileSync(path.join(root, file), "utf8"));
    // Runs the command as the config has it: node, a quoted script, arguments.
    const start = (command: string, input: object, cwd = sb.repoA) => {
      const [, script, args] = /^node "([^"]+)" ?(.*)$/.exec(command.replace("${CLAUDE_PLUGIN_ROOT}", root)) ?? [];
      const env = { ...process.env, HOME: sb.home, USERPROFILE: sb.home, TEMP: sb.dir, TMP: sb.dir, TMPDIR: sb.dir, CROWBAR_NO_OPEN: "1", CROWBAR_RULES: "on" };
      return execFileSync(process.execPath, [script, ...args.split(" ").filter(Boolean)], { cwd, env, input: JSON.stringify(input), encoding: "utf8" });
    };
    const claude = config("hooks/claude-hooks.json").hooks;
    const fire = (event: string, input: object = {}) =>
      start(claude[event][0].hooks[0].command, { hook_event_name: event, session_id: "s1", cwd: sb.repoA, ...input });

    fs.writeFileSync(path.join(sb.repoA, "a.js"), "one\ntwo\nthree\n");
    assert.match(fire("SessionStart"), /"SessionStart".*# Crowbar/);
    assert.match(fire("SubagentStart"), /"SubagentStart".*# Crowbar/);
    assert.match(fire("Stop", { last_assistant_message: "# Review\n\n1. [HIGH] **Wrong total** (`a.js:2`)\n   - **Fix:** x\n" }), /Report page.*report\.html/);
    assert.match(fire("UserPromptSubmit", { prompt: "Not a bug 1: agreed" }), /remembered as not a bug: 1\./);
    assert.match(fire("PostToolUse", { tool_name: "Skill", tool_input: { skill: "crowbar:review" } }), /Wrong total.*agreed/);
    assert.deepEqual(Object.keys(claude).sort(), ["PostToolUse", "SessionStart", "Stop", "SubagentStart", "UserPromptSubmit"]);

    fs.mkdirSync(path.join(sb.repoA, ".crowbar"));
    fs.writeFileSync(path.join(sb.repoA, ".crowbar", "contracts.md"), "- x\n");
    // Antigravity starts it in the plugin's folder.
    assert.match(start(config("hooks.json").crowbar.SessionStart[0].command, { workspacePaths: [sb.repoA] }, root), /contracts\.md maps/);
  } finally {
    sb.cleanup();
  }
});

test("each switch of the plugin's form turns off its own part only", () => {
  const settings = JSON.parse(fs.readFileSync(path.join(root, ".claude-plugin", "plugin.json"), "utf8")).userConfig;
  const report = "# Review\n\n1. [HIGH] **Wrong total** (`a.js:2`)\n   - **Fix:** x\n";
  // What a session does with a report, an answer to it and the next review: makes a page, remembers.
  const session = (off: string[]) => {
    const sb = makeSandbox();
    try {
      fs.writeFileSync(path.join(sb.repoA, "a.js"), "one\ntwo\nthree\n");
      const env: NodeJS.ProcessEnv = { ...process.env, HOME: sb.home, USERPROFILE: sb.home, TEMP: sb.dir, TMP: sb.dir, TMPDIR: sb.dir, CROWBAR_NO_OPEN: "1" };
      for (const key of Object.keys(settings)) env[`CLAUDE_PLUGIN_OPTION_${key.toUpperCase()}`] = String(!off.includes(key));
      const run = (script: string, input: object) =>
        execFileSync(process.execPath, [path.join(dist, script)], { cwd: sb.repoA, env, input: JSON.stringify({ session_id: "s1", cwd: sb.repoA, ...input }), encoding: "utf8" });
      const said = run("stop-report.mjs", { last_assistant_message: report });
      run("remember-answers.mjs", { hook_event_name: "UserPromptSubmit", prompt: "Not a bug 1" });
      const next = run("remember-answers.mjs", { hook_event_name: "UserPromptSubmit", prompt: "/crowbar:review" });
      const pages = fs.readdirSync(sb.dir).filter((f) => f.startsWith("crowbar-report-")).length;
      return { page: pages === 1 && said.includes("Report page"), remembers: next.includes("Wrong total"), stored: fs.existsSync(path.join(sb.home, ".crowbar")) };
    } finally {
      sb.cleanup();
    }
  };
  assert.deepEqual(Object.values(settings).map((s) => (s as { default: boolean }).default), [true, true, true]);
  assert.deepEqual(session([]), { page: true, remembers: true, stored: true });
  assert.deepEqual(session(["open_page"]), { page: true, remembers: true, stored: true });
  assert.deepEqual(session(["report_page"]), { page: false, remembers: true, stored: true });
  assert.deepEqual(session(["remember_answers"]), { page: true, remembers: false, stored: false });
  assert.deepEqual(session(["report_page", "remember_answers"]), { page: false, remembers: false, stored: false });
});
