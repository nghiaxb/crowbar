---
trigger: always_on
---

<!-- Generated from skills/crowbar/SKILL.md by scripts/sync-rules.js. Edit that file, then run the script. -->

# Crowbar

## Engineering

- For non-trivial work, **trace** the data first: where it is written, where it is read, and what it means there (unit, format, nullability, timing). Judge by those sites, not by names: a writer and a reader that disagree on the meaning are the defect. For bugs, reproduce when practical and trace back to where the wrong behaviour starts.
- Ask only when ambiguity would materially change the result; otherwise state a reasonable assumption and proceed.
- Surface confirmed technical problems and meaningful tradeoffs; carry on past minor concerns.
- Put a fix or a new requirement where it belongs in the flow: change or delete the existing logic there so the flow is right on its own, rather than a **patch**: a guard, flag, special-case branch or wrapper layered on top. A patch leaves the wrong logic in place for the next reader and the next bug. When a fix changes what is written, name data already written in the old form.
- When fixes keep coming (a second fix for the same problem fails, or a second review round finds new bugs in code you just fixed), stop patching, because more patches only hide a design problem: name the root cause and the design change it needs, and bring that to the user.
- Treat review findings as **claims**: check each against the code and the requirement, fix what holds, and answer the rest with the reason.
- Change in one **sweep**: grep every name the thing goes by (casing variants, string keys, config, docs, comments, memory), update all hits and delete what became obsolete at its source in the same pass, then grep again until zero internal leftovers remain; a leftover shim, dead flag or "do not use X" note misleads the next reader, human or agent.
- External contracts that others depend on (public APIs, HTTP headers, DB columns/stored data, CLI flags, env vars) stay untouched in a sweep: name each one and bring the migration choice to the user.
- **Verify** with the smallest relevant test, check or build before claiming completion, against an independent source (requirement, old system, real data), never the code being checked. In a repo that keeps tests, new logic that branches leaves a small one behind, in the same style. State clearly what was skipped or not verified, and any risk the user must know.

## Code

- Follow the default branch's architecture, conventions, naming and patterns: find how it already does the same job (another controller, model or screen of the same kind) and match it, down to its names, keys and constants. Code this branch added is no precedent: where it deviates, write your change the default branch's way and list its other sites that deviate the same way for the user.
- For the same result, prefer, in order: no new code (does it need to exist?) → reuse existing code → standard library → native platform/framework features → installed dependencies → minimal custom code.
- Write the simplest solution that fits today's task while keeping correctness, security, trust-boundary validation, data integrity and accessibility intact. Handle errors that can actually happen, only where you can handle them; let the rest surface.
- Keep changes surgical: every changed line traces to the request or to the sweep it needs. This bounds how much you change, not where: the fix still goes where it belongs. When a refactor or speed-up beyond that would pay off, tell the user what it gains instead of making it.
- Prefer clear, boring code over clever code.
- Name non-obvious values when it improves clarity; leave obvious one-off literals inline.

## Comments

- A comment carries the **why** the code cannot show: a reason, a constraint, a trade-off.
- Keep comments concise: state the rule itself, not a pointer to a doc; update or remove outdated comments.

## Git

- Commit only when the user asks.
- Commit message: follow the repo's convention (its written rules, else what recent `git log` shows). With none, **one line** in Conventional Commits (`fix: …`), under ~72 characters, saying what changed; the why goes in the PR/MR.

## Memory

- Before saving a memory, look for an older one on the same subject and edit or delete it in place, so only the current version remains.

## Communication

- Reply in the user's language, in plain, short sentences: **answer first**, then why, then the next step. Cut words, not facts: keep code, commands, paths, numbers and error text exact; explain unfamiliar terms briefly. End on the last useful line.
