---
name: mode
description: Use when the user asks to check, turn on, turn off, or change Crowbar's always-on rules mode or mechanical guards.
---

# Crowbar mode

Check or change whether Crowbar injects its always-on rules automatically and whether its mechanical lifecycle guards (`Patch-Spiral Circuit Breaker`, `Contract & Generated-File Guard`) are active. On-demand skills (`review`, `grill`, `diagnose`, `scan`, `contracts`, `pry`, `ship`) keep working in every mode.

## Modes

- `status` (default): show effective rules mode and mechanical guards status, where each comes from (`env`, `project`, `global`, or `default`), and the state file path.
- `on`: inject rules at `SessionStart` and `SubagentStart`.
- `main`: inject rules at `SessionStart` only; skip subagents.
- `off`: disable always-on injection; `SessionStart` still shows a status banner so you know it is off.
- `reset`: remove the stored rules override (use with `--project` to clear only the current repo's override).
- `guards <on|off|reset>`: enable, disable, or reset mechanical lifecycle guards on Claude Code and Antigravity (or set `CROWBAR_GUARDS=on|off`).

## Run

1. Determine the command from the user's request (`status` when they only ask to check). Add `--project` only when they ask to change it for this repo/project alone.
2. Run the bundled script located two levels above this skill file:
   `node "<skill-dir>/../../hooks/mode.js" <status | on | main | off | reset | guards <on|off|reset>> [--project]`
3. Report the output plainly, quoting the rules mode, mechanical guards status, and source as printed, and—when changed—that guards and new subagents pick it up immediately while main-session rules apply after `/clear`, `/compact`, or restart.

## Other agents

Always-on rules injection via `hooks/inject-rules.js` applies to Claude Code; mechanical `guards` in `hooks/mode.js` apply to Claude Code and Antigravity (`hooks.json`, while Cursor `hooks/cursor-hooks.json` provides `sessionStart` anchor and observational edit tracking). Tell the user where always-on rules are toggled on other agents when asked:

- **Antigravity**: `agy plugin disable crowbar` or `enable crowbar`, which turns the plugin's rules, hooks, MCP tools, and skills off or on together.
- **Cursor**: `alwaysApply` in `.cursor/rules/crowbar.mdc`.
- **Codex**: whether the rules are pasted into `~/.codex/AGENTS.md` or the repo's `AGENTS.md`.
- **Gemini CLI**: enabling or disabling the `crowbar` extension.
