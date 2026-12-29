// Crowbar deterministic CLI fallback (wraps lib/* identically to mcp/crowbar-server.ts).
// Usage: node --no-warnings --experimental-strip-types bin/crowbar.ts <subcommand> [options] [--json]
import { chestertonFence } from "../lib/chesterton-fence.ts";
import { snapshotCut, verifyCut } from "../lib/cut-gate.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
import { auditDeferrals, clearLedger, getLedger, recordDecision } from "../lib/ledger.ts";
import { sweepAudit } from "../lib/sweep-audit.ts";

function parseFlags(argv: string[]): { positional: string[]; flags: Record<string, string | boolean> } {
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        flags[a.slice(2)] = argv[++i];
      } else {
        flags[a.slice(2)] = true;
      }
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function emit(data: unknown, asJson: boolean, summary: string): void {
  if (asJson) {
    process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  } else {
    process.stdout.write(summary.trimEnd() + "\n");
  }
}

const args = process.argv.slice(2);
const cmd = args[0] || "help";
const { positional, flags } = parseFlags(args.slice(1));
const asJson = Boolean(flags.json);
const cwd = typeof flags.cwd === "string" ? flags.cwd : process.cwd();

if (cmd === "sweep-audit") {
  const term = positional[0] || (typeof flags.term === "string" ? flags.term : "");
  if (!term) {
    process.stderr.write("Usage: crowbar sweep-audit <term> [--cwd DIR] [--json]\n");
    process.exit(1);
  }
  const res = sweepAudit({ term, cwd });
  const lines = [
    `Sweep audit for "${res.term}" (variants: ${res.variants.join(", ")}) — ${res.totalHits} hits`,
    `Internal (${res.internal.length}):`,
    ...res.internal.map((h) => `  - ${h.file}:${h.line} [${h.matchedVariant}] ${h.text}`),
    `Docs & Config (${res.docsAndConfig.length}):`,
    ...res.docsAndConfig.map((h) => `  - ${h.file}:${h.line} [${h.matchedVariant}] ${h.text}`),
    `External Contracts — DO NOT RENAME WITHOUT USER DECISION (${res.externalContracts.length}):`,
    ...res.externalContracts.map((h) => `  - ${h.file}:${h.line} (${h.contractReason}) ${h.text}`),
  ];
  emit(res, asJson, lines.join("\n"));
} else if (cmd === "fence") {
  const file = typeof flags.file === "string" ? flags.file : undefined;
  const symbol = typeof flags.symbol === "string" ? flags.symbol : positional[0];
  let startLine: number | undefined;
  let endLine: number | undefined;
  if (typeof flags.lines === "string") {
    const [s, e] = flags.lines.split("-").map(Number);
    if (s) startLine = s;
    if (e) endLine = e;
  }
  const res = chestertonFence({ path: file, startLine, endLine, symbol, cwd });
  const lines = [
    `Chesterton's Fence (${res.commits.length} commits):`,
    ...res.commits.map(
      (c) =>
        `- ${c.sha.slice(0, 7)} (${c.date}, ${c.author}): ${c.subject}` +
        (c.relatedTests.length ? `\n  Tests: ${c.relatedTests.join(", ")}` : "")
    ),
  ];
  emit(res, asJson, lines.join("\n"));
} else if (cmd === "hotspots") {
  const scopePath = positional[0] || (typeof flags.path === "string" ? flags.path : undefined);
  const limitCommits = typeof flags.commits === "string" ? Number(flags.commits) : undefined;
  const res = hotspotChurn({ scopePath, limitCommits, cwd });
  const lines = [
    `Hotspots in ${res.scopePath} (${res.commitsAnalyzed} commits analyzed):`,
    ...res.hotspots.map((h) => `  - ${h.file}: ${h.commits} commits (${h.fixCommits} fixes)`),
    `Co-change coupled pairs (${res.coChanges.length}):`,
    ...res.coChanges.map((c) => `  - ${c.fileA} <-> ${c.fileB} (${c.sharedCommits} shared, jaccard ${c.jaccard})`),
    `Deferral markers (${res.deferrals.length}):`,
    ...res.deferrals.map((d) => `  - ${d.file}:${d.line} [trigger=${d.hasTrigger ? d.trigger : "MISSING"}] ${d.limit}`),
  ];
  emit(res, asJson, lines.join("\n"));
} else if (cmd === "cut-gate") {
  const sub = positional[0] || "snapshot";
  if (sub === "snapshot") {
    const snap = snapshotCut({ cwd });
    emit(snap, asJson, `Snapshot saved (${Object.keys(snap.files).length} pre-existing dirty files tracked).`);
  } else if (sub === "verify") {
    const checkCommand = typeof flags.cmd === "string" ? flags.cmd : positional.slice(1).join(" ");
    if (!checkCommand) {
      process.stderr.write('Usage: crowbar cut-gate verify --cmd "<test command>" [--no-revert] [--json]\n');
      process.exit(1);
    }
    const revertOnFail = !flags["no-revert"];
    const res = verifyCut({ checkCommand, revertOnFail, cwd });
    emit(
      res,
      asJson,
      `Cut verify: ${res.passed ? "PASSED" : "FAILED"} (exit ${res.exitCode}, reverted=${res.reverted}) ${res.netStat}`
    );
    if (!res.passed) process.exit(1);
  } else {
    process.stderr.write("Usage: crowbar cut-gate <snapshot | verify --cmd \"...\">\n");
    process.exit(1);
  }
} else if (cmd === "ledger") {
  const sub = positional[0] || "get";
  if (sub === "get") {
    const res = getLedger({ cwd });
    emit(res, asJson, `Active decisions: ${res.decisions.length}\n` + res.decisions.map((d) => `- [${d.category}] ${d.topic}: ${d.decision}`).join("\n"));
  } else if (sub === "decide") {
    const topic = typeof flags.topic === "string" ? flags.topic : "";
    const decision = typeof flags.decision === "string" ? flags.decision : "";
    const reason = typeof flags.reason === "string" ? flags.reason : "";
    const category = typeof flags.category === "string" ? flags.category : "PLAN";
    if (!topic || !decision) {
      process.stderr.write("Usage: crowbar ledger decide --topic T --decision D [--reason R] [--category C]\n");
      process.exit(1);
    }
    const res = recordDecision({ topic, category, decision, reason, cwd });
    emit(res, asJson, `Recorded decision "${topic}" (${res.decisions.length} total).`);
  } else if (sub === "audit-deferrals") {
    const res = auditDeferrals({ cwd });
    emit(res, asJson, `Deferrals (${res.length}):\n` + res.map((d) => `- ${d.file}:${d.line} [hasTrigger=${d.hasTrigger}] ${d.raw}`).join("\n"));
  } else if (sub === "clear") {
    clearLedger({ cwd });
    emit({ cleared: true }, asJson, "Ledger cleared.");
  }
} else {
  process.stdout.write(
    [
      "Crowbar CLI — deterministic code, git history, and verification tools",
      "Commands:",
      "  sweep-audit <term> [--json]                       Expand variants & split internal vs external contracts",
      "  fence [--file F --lines A-B | --symbol S] [--json] Trace Chesterton's Fence history & co-committed tests",
      "  hotspots [path] [--commits N] [--json]            Find churn hotspots, co-change pairs & deferrals",
      "  cut-gate <snapshot | verify --cmd \"...\"> [--json] Snapshot working tree & test-gate a surgical cut",
      "  ledger <get | decide | audit-deferrals | clear>   Manage settled decisions & audit crowbar-defer tags",
    ].join("\n") + "\n"
  );
}
