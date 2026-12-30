<p align="center">
  <img src="assets/logo.png" width="240" alt="Crowbar: a developer prying a rotten board out with a crowbar">
</p>

<h1 align="center">Crowbar</h1>

<p align="center">
  <em>Doesn't nail another board over the rot. Pries it off.</em>
</p>

Every team has one: the person who, while everyone else adds another patch,
picks up the crowbar and pulls out the rotten part. Mine is a nickname:
Nghĩa xà beng, "Nghĩa the crowbar". This plugin puts that crowbar in your coding agent.

Coding agents patch instead of fixing. A bug or a new requirement gets another
if/else, try/catch or wrapper on top; the old code stays; each review finds new
bugs in the last patch; a reversed decision becomes a second memory instead of
an edit to the first. The code grows, and so do the bugs.

With Crowbar, the agent works like one:

- **Pry at the right point**: fix where the flow goes wrong, by changing or
  deleting the logic there, not by layering a guard, flag or wrapper on top.
  When the fix changes what gets written, the agent names the data already
  written the old way.
- **Open the box, ignore the label** (trace): judge data by where it is written
  and read, not by its name.
- **Pull every nail** (sweep): change every form of a name (casing variants,
  string keys, config, docs, memory) and delete the old thing at its source,
  until a search finds zero leftovers. What others depend on (a public API,
  stored data, a CLI flag) is a contract: the agent names it and asks you how
  to migrate.
- **Stop nailing boards on**: when fixes keep coming, stop patching and bring
  the root cause to you.
- **Knock before you call it solid** (verify): check against the requirement,
  the old system or real data, and say plainly what was not checked.
- **Use what's in the toolbox** (YAGNI): build only what the task needs, and
  reach for existing code, the standard library or an installed package before
  writing new code.
- **Say it straight**: the answer first, in your language, in short plain
  sentences, with code, paths and numbers kept exact.

## What's inside

- [`skills/crowbar/SKILL.md`](skills/crowbar/SKILL.md) holds every rule. In Claude Code a hook injects it into each session and every subagent, so the rules are always on, like a global `CLAUDE.md`. It is the single source: edit it, then run `node scripts/sync-rules.js` to regenerate the copies other agents read (`rules/crowbar.md`, `.cursor/rules/crowbar.mdc`). CI fails if a copy is out of date.
- [`/crowbar:review`](skills/review/SKILL.md) reviews a change for bugs and patches: a guard laid over wrong logic, a deleted check nothing replaces, names left behind after a rename, a writer and reader that disagree, data written before the fix, a call per row that breaks at real load, code nobody asked for or that the repo already has, logic copied instead of shared, risky logic with no test. Findings come numbered by severity with a `Ready:` verdict and a `Cleanup:` line naming what to delete, merge or split, so you can answer "fix 2 and 5". Report only; when the agent reviews a large change (over about 200 lines) it wrote itself, a fresh subagent does the review. It also gives every requirement a verdict and walks every changed screen beside the mock and as its user would, with empty and incomplete data. A large change over several screens is split into two subagents (code, screens), which finds far more and costs about twice as much. What it reviews depends on what you say:

  | You say | It reviews |
  |---|---|
  | `/crowbar:review` on a feature branch | the whole branch against the default branch, uncommitted work included |
  | `/crowbar:review` on the default branch | uncommitted work, or the last commit when there is none |
  | "review what you just did" | the work done in this session |
  | "review commit abc123", "the last 3 commits" | those commits |
  | "only the uncommitted changes" | uncommitted and untracked files |
  | "review PR #12", "review branch x" | that PR or branch, without touching your checkout |
- [`/crowbar:grill`](skills/grill/SKILL.md) interviews you about a plan before it is built, round by round, each question with a recommended answer. Beyond the plan's own decisions it asks where the change belongs, what it deletes, everything it reaches, and how it will be proven, then writes the settled plan.
- [`/crowbar:diagnose`](skills/diagnose/SKILL.md) runs a hard bug down: a loop that reproduces it, a trace back to where it starts, a fix there with a test, and cleanup.
- [`/crowbar:scan`](skills/scan/SKILL.md) audits a repo or module end to end (bugs, security, load, missing tests, patches, dead code, duplicated logic, unused dependencies and orphaned assets) with the repo's own linters and Crowbar's git churn/co-change analysis, then verifies every hit as a claim. Report only by default; when you ask it to fix selected findings, it cuts them one at a time, runs the repo's check after each cut and reverts any cut that breaks it.
- [`/crowbar:contracts`](skills/contracts/SKILL.md) maintains a single living 1-page truth map at `.crowbar/contracts.md` (under 150 lines, updated in place): entities and units/invariants, critical `Writers → Readers` flows, untouchable external contracts, and active `crowbar-defer:` shortcuts—keeping fast vibe-coding and long brownfield sessions aligned across context compactions.
- [`/crowbar:pry`](skills/pry/SKILL.md) untangles stacked patches, shims and duplicated seams safely: checks Chesterton's Fence history first, pins outer-boundary behaviour with a characterization test, pries one seam at a time (a cut that breaks the check is undone, only in its own files and with a backup, instead of patched over), and sweeps internal leftovers to zero.
- [`/crowbar:ship`](skills/ship/SKILL.md) runs a pre-ship reality gate before opening a PR or deploying: old-data and rolling-deploy rollback safety (one-way vs two-way door), env/config/lockfile parity, and a real build + live smoke loop instead of mocked unit tests alone.
- [`/crowbar:mode`](skills/mode/SKILL.md) checks or toggles Crowbar's always-on rules (`status`, `on`, `main`, `off`, `reset`) and mechanical lifecycle guards (`guards on|off|reset`, globally or with `--project`).
- **Mechanical Hooks, Bundled Subagents & Zero-Dep MCP Tools + Interactive UI** (requires Node.js 22.18+):
  - **Lifecycle Guards** (`hooks.json`, `hooks/claude-hooks.json`, `hooks/cursor-hooks.json`): a **Patch-Spiral Circuit Breaker** (trips on Claude Code and Antigravity when the same file is edited 3+ times across consecutive failing test, build or lint runs), a **Contract & Generated-File Guard** (blocks edits to `@generated`/synced copies and prompts before touching committed migrations or public API/DB schemas on Claude Code and Antigravity), and a **Compaction Anchor** (`<crowbar-anchor>` preserving settled `grill` decisions and `.crowbar/contracts.md` across Claude Code, Antigravity, and Cursor).
  - **Bundled Subagents** (`agents/`): `crowbar-reviewer` (fresh-eyes code reviewer without edit tools), `crowbar-screen-walker` (UI mock, empty/partial state & cross-screen walker), and `crowbar-tracer` (fast `Writers → Storage → Readers` mapper).
  - **Zero-Dep MCP Server & `SEP-1865` Interactive App** (`mcp/crowbar-server.js`, `cli/crowbar.js`, `mcp/ui/crowbar-app.html`): deterministic tools (`crowbar_sweep_audit`, `crowbar_chesterton_fence`, `crowbar_hotspot_churn`, `crowbar_cut`, `crowbar_ledger`) plus, in hosts that draw MCP Apps, a 1-click **Grill Decision Deck** (`crowbar_ui_grill`) and **Review/Scan Triage Board** (`crowbar_ui_triage`).

The skills form a closed loop, as suggestions you choose to run:

```
              ┌──────────────────── contracts (living 1-page truth map) ───────────────────┐
              ▼                                                                            ▼
scan ──► grill ──settled plan──► pry (untangle rot) / build ──► review ──ready──► ship
           ▲                                                       │
           │ second fix failed                                     │ cause unclear
           └────────────────────── diagnose ◄──────────────────────┘
```

## Install

### Claude Code

```
/plugin marketplace add nghiaxb/crowbar
/plugin install crowbar@crowbar
```

From a local folder, give its path instead of `nghiaxb/crowbar`. The rules hook needs `node` on `PATH`. The lifecycle guards and the MCP tools need Node 22.18 or newer and `git`: on an older Node the guards stay off, which `/crowbar:mode` says, and the rest works. There is no `npm install` step. If you already keep similar rules in `~/.claude/CLAUDE.md`, remove them there so the agent does not read them twice.

To check or toggle always-on rules or mechanical guards without uninstalling the plugin (keeping `review`, `grill`, `diagnose`, `scan`, `contracts`, `pry`, and `ship` available), run `/crowbar:mode status|on|main|off|reset` or `/crowbar:mode guards on|off|reset` (add `--project` for the current repo only), or set `CROWBAR_RULES=on|main|off` / `CROWBAR_GUARDS=on|off`. State is stored in `~/.crowbar/state.json` outside your repos.

### Other agents

| Agent | Install | What you get |
|---|---|---|
| Antigravity CLI | `agy plugin install https://github.com/nghiaxb/crowbar` | Skills, bundled subagents, lifecycle guard hooks, MCP tools + interactive `SEP-1865` UI cards, and always-on rules. Verified with Antigravity CLI 1.5.21. |
| Gemini CLI | `gemini extensions install https://github.com/nghiaxb/crowbar` | Always-on rules from `skills/crowbar/SKILL.md`, skills, and Crowbar MCP tools. |
| Codex | `codex plugin marketplace add nghiaxb/crowbar`, then `codex plugin add crowbar@crowbar` | Skills and Crowbar MCP tools. For the always-on rules, copy the body of [`skills/crowbar/SKILL.md`](skills/crowbar/SKILL.md) (below the frontmatter) into `~/.codex/AGENTS.md` or your project's `AGENTS.md`. |
| Cursor | Copy [`.cursor/rules/crowbar.mdc`](.cursor/rules/crowbar.mdc) into `.cursor/rules/` (and optionally connect `mcp/crowbar-server.js` in `.cursor/mcp.json`) | Always-applied rules (plus MCP tools when configured). |
| Any agent that reads `AGENTS.md` (Copilot CLI, Zed, Amp, Jules, OpenCode…) | Copy the body of [`skills/crowbar/SKILL.md`](skills/crowbar/SKILL.md) (below the frontmatter) into your project's `AGENTS.md` | The rules. |

## Evals

The test cases for the rules and skills live in
[crowbar-evals](https://github.com/nghiaxb/crowbar-evals), so that installing the
plugin does not download them.
