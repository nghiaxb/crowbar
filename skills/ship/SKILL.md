---
name: ship
description: Use before opening a PR, merging, deploying, or releasing when the user asks if a change is safe to ship, deploy-ready, or production-ready.
---

# Crowbar ship

Pre-ship reality gate: verify that a change survives contact with existing production data, rolling deploys, environment config, and a real execution path—not just mocked unit tests. Report-only unless the user asks you to fix what it finds or open the PR/release.

*(For line-by-line code defects and UI mock walks, run the crowbar `review` skill first; `ship` checks operational and deployment survival.)*

## 1. Old data, migrations & rollback safety

Inspect every changed schema, migration, cache key, queue payload, session/cookie format, and persisted file:

- **Pre-existing data**: what happens when the new code reads rows, files, or cache entries written *before* this deploy?
- **Rolling deploy window**: if old and new versions run side by side for a few minutes, does a new write crash old readers, or an incompatible migration (`DROP COLUMN`, non-null column without default, locking `ALTER` on a hot table) break live traffic?
- **Rollback door**: is this a **two-way door** (rolling back the binary/commit still works against the migrated DB/cache) or a **one-way door** (destructive migration or irreversible data rewrite)? Name it plainly.

## 2. Config, secrets & dependency parity

- Diff every environment variable, feature flag, or secret read in changed code (`process.env`, `os.Getenv`, config loaders) against `.env.example`, deploy manifests, Dockerfiles, and CI workflows. Any new required variable missing from config templates or docs is a blocker.
- Check `package.json` / `pyproject.toml` / `Cargo.toml` / `go.mod` changes: confirm lockfiles match, no secret or local path leaked into tracked files, and no generated file (such as synced rule copies) is out of date.

## 3. Real build & live smoke loop

Mocked unit tests do not prove the app boots. Run the closest real verification available without destructive side effects:

1. Production build / typecheck / bundle command.
2. Integration test suite covering changed boundaries.
3. One **live smoke loop** against the built artifact (start the server/CLI/UI locally, hit the changed endpoint or open the changed page with a browser tool to confirm zero boot crashes, console/hydration errors, or broken imports—then tear down cleanly).

Where a live step cannot run locally (missing credentials, external service), do not fake it with a mock: record the exact command under `Not verified:` for the user to run on staging.

## 4. Ship verdict

Report concisely in the user's language:

1. **Blast radius & door**: `Two-way` or `One-way` door, systems/contracts touched, and rollback steps if a deploy goes wrong.
2. **Blockers before ship**: numbered findings (`Old data / migration`, `Config parity`, `Build / smoke failure`), each with `file:line` and fix—or `none`.
3. **Verified**: exact build, test, and live smoke commands run with their exit results.
4. **Ship ready**: `yes`, or `after 1..N`, followed by `Not verified:` (anything that still needs a staging/manual check).
