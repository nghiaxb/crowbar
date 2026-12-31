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

- **Go for the clean wall** (the bar): it aims for the result that looks out of
  reach, such as half of the bloated code gone and nothing broken, and says what
  stopped it when it settles for less.
- **Pry at the right point**: a bug is fixed where it starts, along with every
  sibling of it, not by layering a guard, flag or wrapper on top.
- **Pull every nail**: a rename or a removal leaves no trace in code, config,
  docs or comments. What others depend on (a public API, stored data, a CLI
  flag) stays as it is: the agent asks you how to migrate.
- **Use what's in the toolbox**: the branch's own patterns and helpers first, then
  the standard library, then an installed package, new code last.
- **Stop nailing boards on**: after a second failed fix, it brings you the root
  cause and the design change it needs, not a third patch.
- **Leave the other rooms alone** (the limits): the bar is how well, not how
  much. Every changed line traces to your request, and a bigger win outside it
  comes to you as a suggestion.
- **Knock before you call it solid**: it tries to break its own work, checks it
  against the requirement, the old behaviour or real data, and says plainly what
  it did not prove.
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
- [`/crowbar:contracts`](skills/contracts/SKILL.md) keeps one map of the project's data in `.crowbar/contracts.md` (at most 150 lines, corrected in place): what each value means and in which unit, where it is written and read, and what outside systems depend on. Later sessions are pointed to it.
- [`/crowbar:pry`](skills/pry/SKILL.md) untangles stacked patches, shims and duplicated seams safely: checks in git history why the old code exists, pins the behaviour at the outer boundary with a test (or a temporary check in a repo that keeps no tests), pries one seam at a time (a cut that breaks the check is undone, only in its own files and with a backup, instead of patched over), and sweeps internal leftovers to zero.
- [`/crowbar:mode`](skills/mode/SKILL.md) checks or toggles Crowbar's always-on rules in Claude Code (`status`, `on`, `main`, `off`, `reset`, globally or with `--project`). When the rules are off or limited to the main session, every `SessionStart` prints a short banner saying so.
- **Subagents** (`agents/`), which `review` hands work to: `crowbar-reviewer` reviews with fresh eyes and no edit tools, `crowbar-screen-walker` walks the changed screens.
- **MCP tools** (`mcp/crowbar-server.js`, also as `cli/crowbar.js`; no dependencies): `crowbar_hotspot_churn` finds the files changed and fixed most, and `crowbar_cut` undoes one refactoring step, only in the files you name and with a backup.

- **Report page** (Claude Code): when a `review` or `scan` report ends, or a list of its claims was verified, a hook turns it into an HTML page in your temp folder and shows its path; with 10 claims or more, or in VS Code, which does not show the path, it also opens it. Its sidebar lists the claims: filter by level, tick the ones to answer, choose Fix, Explain or Not a bug with a note if you like, and paste the copied text ("Fix 1, 3") into the chat. A script builds the page from the report in the chat, so it costs no tokens, and the page loads nothing from the network. To have no page, or one that does not open by itself, see [settings](#settings). In other agents, save the report to a file and run `node cli/crowbar.js report FILE.md`.
- **Remembered answers** (Claude Code): paste "Not a bug 2: the reason" after a report, and later reviews and scans of the project do not raise that claim again. It holds while the code at that line stays the same; once it changes, the claim can come back. Kept on your machine in `~/.crowbar/answers/`, never in the repo; "Fix 2" in the same session takes it back.

The skills point to each other, as suggestions you choose to run (`contracts` stands apart: its map serves them all):

```
scan ──structural refactor──► grill ──settled plan──► build ──► review
                                ▲ │                               │
              second fix failed │ └──patched code──► pry ──►──────┤
                                │                                 │ cause unclear
                                └────────── diagnose ◄────────────┘
```

## Install

### Claude Code

```
/plugin marketplace add nghiaxb/crowbar
/plugin install crowbar@crowbar
```

From a local folder, give its path instead of `nghiaxb/crowbar`. The hooks and the MCP tools need `node` 18 or newer on `PATH`, and the MCP tools `git`; without them the skills still work. There is no `npm install` or build step. If you already keep similar rules in `~/.claude/CLAUDE.md`, remove them there so the agent does not read them twice.

To check or toggle always-on rules without uninstalling the plugin (keeping `review`, `grill`, `diagnose`, `scan`, `contracts` and `pry` available), run `/crowbar:mode status|on|main|off|reset` (add `--project` for the current repo only), or set `CROWBAR_RULES=on|main|off` in your shell or `.claude/settings.json`. State is stored in `~/.crowbar/state.json` outside your repos.

#### Settings

`/plugin configure crowbar@crowbar`, or Manage Plugins in VS Code, has three switches, all on at first. A change counts from the next session:

- **Report page**: turn each review or scan report into a page.
- **Open the page by itself**: when off, the page is made but not opened. `CROWBAR_NO_OPEN=1` does the same. VS Code does not show where the page is, so there turn off the report page instead.
- **Remember "Not a bug"**: your answers and the findings of the last 5 reports are kept in `~/.crowbar/answers/`. When off, nothing more is stored; what is there stays unused, and counts again when you turn it on. Delete the folder to forget it all.

### Other agents

| Agent | Install | What you get |
|---|---|---|
| Antigravity CLI | `agy plugin install https://github.com/nghiaxb/crowbar` | Always-on rules, skills, subagents, MCP tools, and the pointer to the data map. |
| Gemini CLI | `gemini extensions install https://github.com/nghiaxb/crowbar` | Always-on rules from `skills/crowbar/SKILL.md`, skills, and Crowbar MCP tools. Installs and connects on Gemini CLI 0.74.1, which skips the subagents with a warning; no session tried yet. |
| Codex | `codex plugin marketplace add nghiaxb/crowbar`, then `codex plugin add crowbar@crowbar` | Skills and Crowbar MCP tools. For the always-on rules, copy the body of [`skills/crowbar/SKILL.md`](skills/crowbar/SKILL.md) (below the frontmatter) into `~/.codex/AGENTS.md` or your project's `AGENTS.md`. Skills and tools verified live with Codex CLI 0.180. |
| Cursor | Copy [`.cursor/rules/crowbar.mdc`](.cursor/rules/crowbar.mdc) into `.cursor/rules/` (and optionally connect `mcp/crowbar-server.js` in `.cursor/mcp.json`) | Always-applied rules (plus MCP tools when configured). |
| Any agent that reads `AGENTS.md` (Copilot CLI, Zed, Amp, Jules, OpenCode…) | Copy the body of [`skills/crowbar/SKILL.md`](skills/crowbar/SKILL.md) (below the frontmatter) into your project's `AGENTS.md` | The rules. |

## Evals

The test cases for the rules and skills live in
[crowbar-evals](https://github.com/nghiaxb/crowbar-evals), so that installing the
plugin does not download them.
