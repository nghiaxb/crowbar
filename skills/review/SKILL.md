---
name: review
description: Use when the user asks to review a change, commit, branch or PR, including work just done in this session ("review it when you are done"), or asks whether a fix is a patch, left anything behind, or is over-engineered.
---

# Crowbar review

Review a change for bugs and for **patches**: a fix laid on top of wrong logic instead of put where it belongs. This is a report: change no code and leave the checkout as it is; read another branch or PR with `git show`, `gh pr diff` or a separate worktree.

**Fresh eyes.** An author reads their own code as correct, so when you wrote the change in this session and it is over about 200 changed lines (the scope's `git diff --shortstat` plus new untracked files), hand the review to a fresh subagent (prefer the bundled `crowbar-reviewer` subagent when available); review a smaller change here yourself. Brief it with the diff command, the requirement and settled decisions quoted in full as the user gave them, the paths of any plan and mock, the path of this file (or sections 1 to 4 inline) and the user's language. Pass its report on unchanged and keep any pushback until the user asks you to act on it. With no subagent tool, review it yourself and note under Not verified that the review lacked fresh eyes.

**Large change.** When the change has more requirements and changed screens than one pass can give a line each (typically thousands of changed lines over several screens), split section 2 into two passes, each a fresh subagent briefed as above (with no subagent tool, one after another): **code** (`crowbar-reviewer` for the eleven checks of section 2 and its Requirements list) and **screens** (`crowbar-screen-walker` for its Screens list). With no screen changed, keep one pass. Each returns its claims with their lines; you run section 3 on them, merge the duplicates and write the one report.

## 1. Map the change

- Scope: what the user names (work done in this session counts as named). Otherwise, on a branch other than the default one (`origin/HEAD`, else `main` or `master`), the whole branch: `git diff $(git merge-base <default> HEAD)`, which includes uncommitted edits, plus untracked files. On the default branch, the uncommitted work with untracked files; with none, the last commit.
- From the diff, **trace** outward: who calls each changed function, what it calls, where the data it writes is read, and the tests and docs that describe it.
- Measure it against the requirement (issue, PR description, a settled plan from the crowbar `grill` skill, the user's words) and the rules the repo writes down (AGENTS.md, CLAUDE.md, CONTRIBUTING, or coding/testing guides under `docs/`). With no requirement, say so and judge the code on its own.
- A point is **settled** when the user or the requirement's owner decided that point. A plan, even an approved one, is the author's reading of the requirement: hold each decision it took for itself against the requirement as you hold the code, and where they disagree the requirement wins.
- When the change touches screens, list them and find their mock or design. With a browser tool, open the screens at desktop and phone width; without one, read the templates.
- Run the read-only checks the repo already defines (lint, static analysis, type check; no `--fix` or format) and the tests that cover the changed code, picked by file or filter (the whole suite is the author's run), when they run here, installing nothing: each hit on a changed line is a claim.
- Note the **load** it runs under (README, deploy config): single-user or multi-user, and which threads, background loops or user actions can run at the same time.

**Done:** you can say what the change does, what it was meant to do, and where its data flows.

## 2. Look for

The eleven, grouped by the crowbar rule they come from.

**Trace**: follow the data.

1. **Bug**: an input the change gets wrong or crashes on (empty, zero, rounding, a time zone), a caller it breaks, or a check it deletes or moves (guard, validation, error path, test) whose job nothing left does.
2. **Mismatch**: a writer and a reader of the same data, on any layer (backend, API, UI), that disagree on its meaning or state (such as a label claiming an action ran when a flag says it did not).
3. **Old data**: a change to how data is written that ignores rows, files or caches written before it, or a cache whose key drops an input that changes the output.
4. **Risk**: unvalidated input at a trust boundary (user text put into a `LIKE`, regex or glob pattern with its wildcards unescaped counts), a leaked secret, an error swallowed so data is lost, writes that can half-finish.
5. **Load**: right for one run, wrong or slow at its **load**: two actions, threads or runs racing on shared state (such as a guard checked before I/O and acted on after, or a write the user can send twice by a second click, a retry or a second tab, with no pending state on the screen and no guard on the server), a query or call per item, work repeated inside a loop, memory or a list that only grows.

**Place**: where the fix sits.

6. **Patch**: a guard, flag, special-case branch, try/catch or wrapper that works around wrong logic and leaves it in place. The fix belongs where the **trace** shows the data first going wrong.

**Sweep**: what the change leaves behind.

7. **Leftover**: grep every name the change renames, replaces or removes (use `crowbar_sweep_audit` when available to check all casing variants and external contracts). A remaining hit, alias, shim, dead flag or "deprecated" note is a finding.
8. **Extra**: dead or speculative code the task did not need (unused export, parameter or option no caller sets, abstraction with one caller), or logic that an existing helper in the repo (name its path), the standard library or the platform already provides.
9. **Bloat**: logic copied across hunks or files that must change together (name both sites), a function mixing unrelated jobs or passing long positional tuples, or added code that reads worse than it needs to (clever over plain, unnamed non-obvious value, stale or obvious comment).

**Verify**: what the change answers to.

10. **Off-spec**: a requirement missing, partial (on one screen, tab or path of several) or done wrong; a screen that differs from its mock; behaviour nobody asked for; a repo rule broken.
11. **Unverified**: risky logic (branching, parsing, money, security, data writes, a bug fix) with no test or check that goes **red** when it breaks. A test that asserts what the requirement forbids is a finding too.

Then two lists, for what a read of the hunks cannot show because nothing was written there:

- **Requirements**: a line for each requirement ID or numbered rule in scope: met, partial, missing or not checked, with the code that proves it. Met means met on every layer it speaks of (if the user must see an error, a server that only refuses is **partial**) and in every mode, tab and state the change adds, including the ones that run code older than the change.
- **Screens**: a line for each changed screen, from three walks through it.
  - Beside the mock, part by part from top to bottom: which fields are there and in what form, labels, required marks, copy, which states and tabs show what, column headers and order, alignment, grouping, what sits next to what.
  - As its user: submit with nothing entered; paste past the limit; open it with no records; open it when a list it must choose from is still empty; open it when only some of the records or settings behind a total are set up; change a field another one depends on; reload; leave with unsaved input. At each step read what the screen says: does it tell this user what happened and what to do next, and is every number and rate on it true?
  - Across screens: for each period, count, status or total whose name also stands on another screen, open the code behind both and compare the rule ("unread" counting posts on one, notifications on the other). Different rules under one name are a mismatch, even when each is right alone.

**Done:** every hunk held against all eleven, and every requirement and every changed screen has its line.

## 3. Test each claim

A finding is a **claim** until the code backs it.

- A claim needs a case: this input or situation gives this wrong result, this leftover misleads this reader, these copies will drift apart, or this dead code or mixed-job function can be deleted, split, or replaced by the helper at `<path>`. Without one it is a worry: drop it. A case whose trigger is uncertain (timing, config, a rare path, a business rule only the owner knows) goes to Needs verification.
- Re-read the lines behind it: the caller is real, the value can be empty, the code is unused. Drop a claim that has a case only when a line you can quote proves it wrong or already handled.
- Put the fix where the **trace** says it belongs, preferring one that deletes code. When the cause is unclear, the fix is the crowbar `diagnose` skill, for the user to run.

**Done:** every claim left has its case and the lines you re-read; the rest are dropped.

## 4. Report

Write it in the user's language, headings and labels included, for a reader who has only this report: name each requirement and claim by what it says, not by a brief's (a) or 1. Its parts, in this order:

1. **The change**: the range you reviewed and how to ask for another (only the last commit, only uncommitted work, or a named commit, branch or PR), then two or three sentences on what it does, plus the load you assumed when it matters.
2. **The claims**: every verified claim from section 3 (trim wording, never a claim), numbered straight through so the user can answer "fix 2 and 5", ordered by **severity**, most severe first. Score each claim by the harm it does and how far it reaches; it takes the highest level any of its effects earns. The size of the fix, and a plan having chosen the behaviour, never lower it.
   - **BLOCKER**: data lost, money wrong, a security hole or one customer seeing another's data, existing data broken by the change, a crash on a main path, a break under load, however rare.
   - **HIGH**: a wrong result, a missing or partial requirement, or a wrong instruction that users meet in normal use; wrong or duplicate rows that stay, from a race or a write sent twice, however rare.
   - **MEDIUM**: a wrong result only on an uncommon path or setting; the other claims of the eleven: old data needing migration, a mismatch, a patch, what the sweep left behind, an off-spec or unverified point, slowness under the load.
   - **LOW**: a real defect that does little harm (cosmetic output, a wrong log line that nothing acts on, a race with no lasting effect, slowness nobody has measured), safe to fix in a later change.
   - **INFO**: readability only (naming, shorter form, small comment cleanup).

   Each claim, at every level: its level in brackets, a bold title, `file:line`, then all six labelled bullets below (labels in the user's language). Trim the words inside a bullet, never the bullet; one that cannot be filled says why in a few words (such as **Test:** none, the repo has no way to render the screen).
   - **Trigger**: the input, steps or situation that sets it off.
   - **Expected / Actual**: what should happen, and what the code does instead.
   - **Impact**: who meets it, how often, and what it costs.
   - **Evidence**: the lines you re-read (`file:line`) and any command output behind it.
   - **Fix**: where the fix goes and what it changes.
   - **Test**: the regression test to add, proposed for the author to write and run: it fails on the current code and passes once fixed.

   One mistake repeated in several places is one claim that names them all. For example:

   ```
   2. [BLOCKER] **Refund can pay out more than the order** (`billing/refund.py:31`)
      - **Trigger:** an API call `refund(order, 120)` on a 100 yen order.
      - **Expected / Actual:** refused with 422 / pays 120, because only the form checks the amount.
      - **Impact:** any API caller can drain a shop's balance, on every call.
      - **Evidence:** `billing/refund.py:31` passes `amount` straight to `gateway.pay`; `api/refund.py:12` has no bound.
      - **Fix:** cap the amount in `refund()`, where every caller passes through.
      - **Test:** refund 120 on a 100 yen order → 422, balance unchanged.
   ```
3. **Needs verification**: each claim whose trigger is uncertain: the question, the evidence so far, the step that would settle it, and the level it takes if confirmed. Leave it out when there is none.
4. **Checked**: the requirements by verdict (the met ones together on one line), the screens you walked, the risky-looking spots you confirmed safe, and the checks you ran with their result.
5. **Outside this change**: a bug, security hole or data-loss risk you saw while tracing that the change did not cause, one line each with `file:line`; leave it out when there is none.
6. The verdict, three labelled bullets:
   - **Ready**: yes when only LOW and INFO claims are left; otherwise "after 1 to 3", the numbers of all BLOCKER, HIGH and MEDIUM claims. When a changed screen or write path sits under Not verified, name it here as still to check.
   - **Cleanup**: the code to delete, merge into an existing helper, or split; or none, after checking for duplication, re-implemented helpers and mixed-job functions.
   - **Not verified**: what mattered but could not be checked.

With no claims, parts 2, 3 and 5 drop out and Ready is yes, unless Not verified holds a changed screen or write path. When `crowbar_ui_triage` is available and there are verified claims, pass them to `crowbar_ui_triage` alongside the report so the user can triage and dispatch fixes in one click; before merging or deploying to production, suggest the crowbar `ship` skill when migrations, env config, or live endpoints changed.
