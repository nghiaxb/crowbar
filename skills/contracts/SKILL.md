---
name: contracts
description: Use when the user asks to write down, or bring up to date, where a project's data is written and read, in which units, and what outside systems depend on, so that later sessions need not work it out again.
---

# Crowbar contracts

Keep one map of the project's data in `.crowbar/contracts.md`. Later sessions trust it, so a wrong line misleads all of them: write what the code shows, not what its docs say.

## 1. Trace

Read the schemas, entry points, stores and screens (with the `crowbar-tracer` subagent or `crowbar_sweep_audit` when available). For the part of the project the user names, else for its main data, find:

- **Entities**: for each value, its unit, format, meaning, when it is null, and the rule that always holds.
- **Flows**: where it is written, stored and copied, and every place that reads it.
- **External contracts**: what something outside this repo depends on (public endpoints and headers, DB columns others read, webhook payloads, env vars, CLI flags), and who that is.

A line earns its place when it takes several files to work out, or when no file here says it. Skip what one look at a file tells, such as a full list of routes or env vars: it only goes stale.

**Done:** every line has the file that proves it.

## 2. Write

At most 150 lines. In an existing map, correct or delete the lines that no longer hold instead of adding to them.

```markdown
# Data contracts

## Entities
- `orders.total_cents` (`db/schema.sql`, `src/orders.ts`): integer cents, tax included, never null.

## Flows
- Order total: written in `src/import.ts` and `src/checkout.ts` -> `orders.total_cents` -> read by `src/invoice.ts` and `ui/OrderRow.tsx`.

## External contracts (ask before changing)
- `orders.external_id`: the warehouse system reads it from the database every hour.
```

**Done:** the file holds only lines that are true today.

## 3. Report

Say what the map covers and what it leaves out. List each writer and reader that disagree, with `file:line`, and suggest the crowbar `diagnose` skill for them; change no code while mapping.
