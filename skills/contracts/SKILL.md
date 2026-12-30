---
name: contracts
description: Use when starting or inheriting a project, vibe-coding across many prompts, or when the user asks to map data flows, units, invariants, and external contracts into a single living truth map.
---

# Crowbar contracts

Maintain **one** living 1-page truth map at `.crowbar/contracts.md` (under ~150 lines) so neither human nor agent loses track of data units, writer-to-reader flows, or external contracts across sessions and compactions.

## 1. Trace reality from code

Never copy assumptions from stale docs. Read the actual schemas, entrypoints, APIs, state stores, and UI consumers (use the `crowbar-tracer` subagent or `crowbar_sweep_audit` / `crowbar_ledger` when available):

- **Entities & invariants**: source-of-truth store, primary keys, exact units (`amount_cents` integer vs float, UTC timestamps), nullability, and state transitions that must always hold.
- **Critical flows (`Writers -> Readers`)**: for the main domain values, name where each is written, cached, serialized, and read across backend and UI.
- **External contracts (do not rename in a sweep)**: public endpoints/headers, committed DB columns/migrations, webhook payloads, CLI flags, and env vars.
- **Active deferrals**: intentional MVP shortcuts (`crowbar-defer: <limit> -> <upgrade trigger>`), flagging any shortcut missing an explicit upgrade trigger.

**Done:** every line you plan to write is backed by current code paths.

## 2. Write or update in place

Write `.crowbar/contracts.md` (or update the existing file **in place**, editing or deleting superseded lines rather than appending history, keeping the whole file under 150 lines):

```markdown
# System Contracts

## Entities & Invariants
- `Order.total_cents` (`db/schema.sql`, `src/orders.ts`): integer >= 0 in minor currency units; never float.

## Critical Flows (Writers -> Readers)
- Checkout total: written in `src/import.ts` & `src/checkout.ts` -> stored in `orders.total_cents` -> read by `src/invoice.ts` & `ui/OrderRow.tsx`.

## External Contracts (Ask Before Changing)
- HTTP: `POST /api/webhooks/stripe` (`x-stripe-signature`), `GET /api/orders`
- Env & CLI: `DATABASE_URL`, `WEBHOOK_SECRET`, `--port`
- Storage: `orders.total_cents`, `users.external_id`

## Active Deferrals
- `src/rate-limit.ts:14` — in-memory counter -> move to Redis before running >1 worker instance.
```

## 3. Report mismatches found while mapping

If tracing exposes an existing writer/reader disagreement (unit drift, missing env var in `.env.example`, or a triggerless deferral), list each with `file:line` at the end of your reply and suggest the crowbar `diagnose`, `pry`, or `grill` skill as appropriate—without silently patching code while mapping.
