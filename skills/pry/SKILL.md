---
name: pry
description: Use when refactoring tangled or heavily patched code, removing legacy shims/wrappers, or when the user asks to untangle or clean up a rotten module safely without breaking existing behaviour.
---

# Crowbar pry

Pry stacked patches, wrappers, and duplicated seams out of working code safely: pin behaviour at the outer boundary first, then cut one seam at a time behind a mechanical test gate so broken cuts revert cleanly instead of spawning new patches.

## 1. Understand the fence and pin the boundary

- Before deleting an odd branch or workaround, check **why** it was written using `crowbar_chesterton_fence` (or `node --no-warnings --experimental-strip-types "<skill-dir>/../../bin/crowbar.ts" fence --file <path> --lines <a-b>` / `git log -L`). Note any bug or edge case it guarded and the tests committed with it.
- Check whether an **outer-boundary test** (HTTP handler, CLI run, public module entrypoint—using real data rather than internal mocks) already exercises the behaviour, including old-format data if relevant.
- If no test goes **red** when the target path breaks, write a small **characterization test** at that outer boundary first and watch it pass on the current code. If the boundary cannot be reached by any automated check, stop and tell the user before prying.

**Done:** you know why the old code existed and have one fast command that turns red if outer behaviour regresses.

## 2. Pry one seam at a time

Work seam by seam, never in one giant unverified rewrite:

1. **Snapshot** before the cut: call `crowbar_cut_gate` with `action: "snapshot"` (or `node --no-warnings --experimental-strip-types "<skill-dir>/../../bin/crowbar.ts" cut-gate snapshot`).
2. **Move logic to the origin** and delete one wrapper, flag, shim, or duplicated block.
3. **Verify the cut**: call `crowbar_cut_gate` with `action: "verify"` and the boundary check command (`revertOnFail: true`).
   - **Green**: keep the cut and move to the next seam.
   - **Red** (auto-reverted to the snapshot): do **not** layer a guard over the failure. Inspect what the failed check revealed; if a second attempt on the same seam also fails, stop and suggest the crowbar `grill` or `diagnose` skill.

**Done:** the rotten seam is gone at the origin and the boundary check is green.

## 3. Sweep leftovers to zero

Run `crowbar_sweep_audit` (or `bin/crowbar.ts sweep-audit <name>`) on every removed helper, flag, shim, or type:
- Delete all remaining `internal` hits and update `docsAndConfig` in sync until internal leftovers hit **zero**.
- Leave `externalContracts` untouched and ask the user how to migrate them.

## 4. Weigh what came out

Report `git diff --shortstat` (aiming for net lines removed), which patches/shims were pried out, which characterization/boundary tests guard the flow, any untouched external contracts, and what was `Not verified`.
