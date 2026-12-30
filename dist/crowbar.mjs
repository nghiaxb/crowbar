// Generated from cli/crowbar.ts by scripts/build.js. Edit that file, then run the script.
// Crowbar deterministic CLI fallback (wraps lib/* identically to mcp/crowbar-server.ts).
// Usage: node cli/crowbar.js <subcommand> [options] [--json]
import { finishCut, formatRevert, revertCut, snapshotCut } from "./cut.mjs";
import { hotspotChurn } from "./hotspot-churn.mjs";
import { openPage, writeReportPage } from "./report-page.mjs";

const SWITCHES = new Set(["json", "no-open"]);

function parseFlags(argv          )                                                                    {
  const positional           = [];
  const flags                                   = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq > 0) {
        flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (!SWITCHES.has(a.slice(2)) && i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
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

function emit(data         , asJson         , summary        )       {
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

if (cmd === "hotspots") {
  const scopePath = positional[0] || (typeof flags.path === "string" ? flags.path : undefined);
  const limitCommits = typeof flags.commits === "string" ? Number(flags.commits) : undefined;
  const res = hotspotChurn({ scopePath, limitCommits, cwd });
  const lines = [
    `Hotspots in ${res.scopePath} (${res.commitsAnalyzed} commits analyzed):`,
    ...res.hotspots.map((h) => `  - ${h.file}: ${h.commits} commits (${h.fixCommits} fixes)`),
    `Co-change coupled pairs (${res.coChanges.length}):`,
    ...res.coChanges.map((c) => `  - ${c.fileA} <-> ${c.fileB} (${c.sharedCommits} shared, jaccard ${c.jaccard})`),
  ];
  emit(res, asJson, lines.join("\n"));
} else if (cmd === "cut") {
  const sub = positional[0];
  try {
    if (sub === "snapshot") {
      const snap = snapshotCut({ cwd });
      emit({ headSha: snap.headSha, files: Object.keys(snap.files) }, asJson, `Snapshot taken (${Object.keys(snap.files).length} file(s) already had changes).`);
    } else if (sub === "revert") {
      const res = revertCut({ cwd, files: positional.slice(1) });
      emit(res, asJson, formatRevert(res));
    } else if (sub === "done") {
      const res = finishCut({ cwd });
      emit(res, asJson, `Cut kept: ${res.files.length} file(s), ${res.netLines > 0 ? "+" : ""}${res.netLines} lines net.`);
    } else {
      throw new Error("Usage: crowbar cut <snapshot | revert FILE... | done>");
    }
  } catch (err         ) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
} else if (cmd === "report") {
  try {
    if (!positional[0]) throw new Error("Usage: crowbar report FILE.md [--no-open]");
    const page = writeReportPage(positional[0]);
    const opened = !flags["no-open"] && openPage(page.htmlPath);
    emit({ ...page, opened }, asJson, `${opened ? "Opened" : "Wrote"} ${page.htmlPath} (${page.claims.length} claims to tick).`);
  } catch (err         ) {
    process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
} else {
  process.stdout.write(
    [
      "Crowbar CLI — deterministic code, git history, and verification tools",
      "Commands:",
      "  hotspots [path] [--commits N] [--json]            Find churn hotspots, co-change pairs",
      "  cut <snapshot | revert FILE... | done> [--json]   Undo a refactoring step, only in the files you name",
      "  report FILE.md [--no-open] [--json]               Turn a review or scan report into a page to tick claims on",
    ].join("\n") + "\n"
  );
}
