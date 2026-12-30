// Zero-dependency Model Context Protocol (MCP) stdio server for Crowbar.
// Supports both Content-Length byte framing and newline-delimited JSON-RPC 2.0,
// plus SEP-1865 Interactive MCP Apps (`ui://crowbar/app.html`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chestertonFence } from "../lib/chesterton-fence.ts";
import { snapshotCut, verifyCut } from "../lib/cut-gate.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
import { auditDeferrals, clearLedger, getLedger, recordDecision } from "../lib/ledger.ts";
import { findProjectRoot } from "../lib/paths.ts";
import { sweepAudit } from "../lib/sweep-audit.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_URI = "ui://crowbar/app.html";
const UI_HTML_PATH = path.join(__dirname, "ui", "crowbar-app.html");

for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--data-dir=")) {
    const val = arg.slice("--data-dir=".length).trim();
    if (val && !val.includes("${")) {
      process.env.CROWBAR_DATA_DIR = val;
    }
  }
}

const TOOLS = [
  {
    name: "crowbar_sweep_audit",
    title: "Crowbar Sweep Audit",
    description:
      "Expand an identifier into all casing variants (camelCase, PascalCase, snake_case, SCREAMING_SNAKE_CASE, kebab-case, dot.case), scan the repo, and separate internal hits (sweep to zero) from external contracts (ask user before migrating).",
    inputSchema: {
      type: "object",
      properties: {
        term: { type: "string", description: "Identifier or name being renamed, replaced, or deleted." },
        cwd: { type: "string", description: "Optional repository/directory path." },
      },
      required: ["term"],
    },
  },
  {
    name: "crowbar_chesterton_fence",
    title: "Crowbar Chesterton's Fence",
    description:
      "Trace why an unusual line range or symbol exists using `git log -L` / `git log -S` and list any test files introduced or modified in the same commits before removing or rewriting it.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", description: "Relative file path in the repo." },
        startLine: { type: "number", description: "1-based start line for line-range git log -L." },
        endLine: { type: "number", description: "1-based end line (defaults to startLine + 10)." },
        symbol: { type: "string", description: "Symbol or literal string for pickaxe git log -S." },
        limit: { type: "number", description: "Max commits to return (default 5)." },
        cwd: { type: "string", description: "Optional repository path." },
      },
    },
  },
  {
    name: "crowbar_hotspot_churn",
    title: "Crowbar Hotspot & Co-Change Churn",
    description:
      "Rank high-churn and frequently-patched files in git history, detect co-change coupled file pairs (hidden duplication or writer/reader coupling), and list `crowbar-defer:` debt markers.",
    inputSchema: {
      type: "object",
      properties: {
        scopePath: { type: "string", description: "Optional subfolder or module path to scope the audit." },
        limitCommits: { type: "number", description: "Number of recent commits to analyze (default 200)." },
        topN: { type: "number", description: "Max hotspots and coupled pairs to return (default 15)." },
        cwd: { type: "string", description: "Optional repository path." },
      },
    },
  },
  {
    name: "crowbar_cut_gate",
    title: "Crowbar Test-Gated Cut",
    description:
      "Snapshot the working tree before a surgical deletion/refactor (`action: \"snapshot\"`), then run the repo's check (`action: \"verify\"`); automatically reverts only the failed cut while preserving pre-existing dirty edits if checks break.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["snapshot", "verify"], description: "Run `snapshot` before editing, then `verify` after editing." },
        checkCommand: { type: "string", description: "Test/build/typecheck command required when action is `verify`." },
        description: { type: "string", description: "Short label of what was pried out or deleted." },
        revertOnFail: { type: "boolean", description: "Automatically revert to pre-cut snapshot on non-zero exit (default true)." },
        cwd: { type: "string", description: "Optional repository path." },
      },
      required: ["action"],
    },
  },
  {
    name: "crowbar_ledger",
    title: "Crowbar Decision & Deferral Ledger",
    description:
      "Read or upsert settled architectural decisions (preserved across context compaction via `<crowbar-anchor>`) and audit `crowbar-defer: <limit> -> <trigger>` comments.",
    _meta: {
      ui: { visibility: ["model", "app"] },
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["get", "record_decision", "record_batch", "audit_deferrals", "clear"],
        },
        topic: { type: "string" },
        category: { type: "string" },
        decision: { type: "string" },
        reason: { type: "string" },
        decisions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              topic: { type: "string" },
              category: { type: "string" },
              decision: { type: "string" },
              reason: { type: "string" },
            },
          },
        },
        cwd: { type: "string" },
      },
      required: ["action"],
    },
  },
  {
    name: "crowbar_ui_grill",
    title: "Crowbar Grill Decision Deck",
    description:
      "Present a round of Crowbar `grill` frontier decisions as an interactive 1-click decision deck (with Markdown text fallback on terminal hosts).",
    _meta: {
      ui: { resourceUri: UI_URI },
    },
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", description: "Plan or feature title." },
        round: { type: "number", description: "Grill round number." },
        cwd: { type: "string", description: "Optional repository/workspace root path." },
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              tag: { type: "string", description: "Crowbar question tag (PLACE, MEANING, SWEEP, LEFTOVERS, PROOF, NEED, PLAN)." },
              title: { type: "string" },
              prompt: { type: "string" },
              recommended: { type: "string" },
              reason: { type: "string" },
              options: { type: "array", items: { type: "string" } },
            },
            required: ["id", "title", "prompt", "recommended"],
          },
        },
      },
    },
  },
  {
    name: "crowbar_ui_triage",
    title: "Crowbar Triage",
    description:
      "Present verified `review` or `scan` claims as an interactive triage board where the user can jump to `file:line`, select findings, and dispatch test-gated fixes.",
    _meta: {
      ui: { resourceUri: UI_URI },
      "com.google.antigravity/ui": {
        entrypoints: [
          { type: "aux_pane", title: "Crowbar Triage", hideFloatingComposer: false },
        ],
      },
    },
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["review", "scan"] },
        summary: { type: "string" },
        readyVerdict: { type: "string" },
        cleanup: { type: "string" },
        cwd: { type: "string" },
        findings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              severity: { type: "string" },
              title: { type: "string" },
              file: { type: "string" },
              line: { type: "number" },
              trigger: { type: "string" },
              fix: { type: "string" },
            },
            required: ["id", "severity", "title"],
          },
        },
      },
    },
  },
];

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function handleToolCall(name: string, rawArgs: unknown): Record<string, unknown> {
  const args = asRecord(rawArgs);
  const cwd = typeof args.cwd === "string" && args.cwd ? args.cwd : process.cwd();

  if (name === "crowbar_sweep_audit") {
    const term = typeof args.term === "string" ? args.term : "";
    if (!term) {
      return { isError: true, content: [{ type: "text", text: "Missing required parameter: term" }] };
    }
    const res = sweepAudit({ term, cwd });
    const summary = [
      `Sweep audit for "${res.term}" (variants: ${res.variants.join(", ")}) — ${res.totalHits} hits`,
      `- Internal code & tests (sweep to 0): ${res.internal.length}`,
      ...res.internal.slice(0, 30).map((h) => `  ${h.file}:${h.line} [${h.matchedVariant}] ${h.text}`),
      `- Docs & config (update in sync): ${res.docsAndConfig.length}`,
      ...res.docsAndConfig.slice(0, 20).map((h) => `  ${h.file}:${h.line} [${h.matchedVariant}]`),
      `- External contracts (KEEP UNTOUCHED & ASK USER): ${res.externalContracts.length}`,
      ...res.externalContracts.map((h) => `  ${h.file}:${h.line} (${h.contractReason}) ${h.text}`),
    ].join("\n");
    return { content: [{ type: "text", text: summary }], structuredContent: res };
  }

  if (name === "crowbar_chesterton_fence") {
    const res = chestertonFence({
      path: typeof args.path === "string" ? args.path : undefined,
      startLine: typeof args.startLine === "number" ? args.startLine : undefined,
      endLine: typeof args.endLine === "number" ? args.endLine : undefined,
      symbol: typeof args.symbol === "string" ? args.symbol : undefined,
      limit: typeof args.limit === "number" ? args.limit : undefined,
      cwd,
    });
    const text =
      res.commits.length === 0
        ? "No git history found for the requested target."
        : res.commits
            .map(
              (c) =>
                `${c.sha.slice(0, 7)} (${c.date}, ${c.author}): ${c.subject}` +
                (c.body ? `\n  Why: ${c.body.split(/\r?\n/)[0]}` : "") +
                (c.relatedTests.length ? `\n  Co-committed tests: ${c.relatedTests.join(", ")}` : "")
            )
            .join("\n\n");
    return { content: [{ type: "text", text }], structuredContent: res };
  }

  if (name === "crowbar_hotspot_churn") {
    const res = hotspotChurn({
      scopePath: typeof args.scopePath === "string" ? args.scopePath : undefined,
      limitCommits: typeof args.limitCommits === "number" ? args.limitCommits : undefined,
      topN: typeof args.topN === "number" ? args.topN : undefined,
      cwd,
    });
    const text = [
      `Hotspots in ${res.scopePath} (${res.commitsAnalyzed} commits):`,
      ...res.hotspots.map((h) => `- ${h.file}: ${h.commits} commits (${h.fixCommits} fixes)`),
      `Co-change coupled pairs (${res.coChanges.length}):`,
      ...res.coChanges.map((c) => `- ${c.fileA} <-> ${c.fileB} (${c.sharedCommits} shared, jaccard ${c.jaccard})`),
      `Deferral markers (${res.deferrals.length}):`,
      ...res.deferrals.map((d) => `- ${d.file}:${d.line} [trigger=${d.hasTrigger ? d.trigger : "MISSING"}] ${d.limit}`),
    ].join("\n");
    return { content: [{ type: "text", text }], structuredContent: res };
  }

  if (name === "crowbar_cut_gate") {
    const action = typeof args.action === "string" ? args.action : "snapshot";
    if (action === "snapshot") {
      const snap = snapshotCut({ cwd });
      return {
        content: [{ type: "text", text: `Snapshot saved at HEAD ${snap.headSha?.slice(0, 7) || "none"} (${Object.keys(snap.files).length} pre-existing dirty files preserved).` }],
        structuredContent: snap,
      };
    }
    const checkCommand = typeof args.checkCommand === "string" ? args.checkCommand : "";
    if (!checkCommand) {
      return { isError: true, content: [{ type: "text", text: "checkCommand is required when action is 'verify'" }] };
    }
    const res = verifyCut({
      checkCommand,
      description: typeof args.description === "string" ? args.description : undefined,
      revertOnFail: typeof args.revertOnFail === "boolean" ? args.revertOnFail : true,
      cwd,
    });
    const text = res.passed
      ? `Cut PASSED (${res.netStat || "clean"}).\n${res.outputTail}`
      : `Cut FAILED (exit ${res.exitCode}, reverted=${res.reverted}).\n${res.outputTail}`;
    return { content: [{ type: "text", text }], structuredContent: res };
  }

  if (name === "crowbar_ledger") {
    const action = typeof args.action === "string" ? args.action : "get";
    if (action === "record_decision") {
      const state = recordDecision({
        topic: String(args.topic || "Decision"),
        category: String(args.category || "PLAN"),
        decision: String(args.decision || ""),
        reason: String(args.reason || ""),
        cwd,
      });
      return {
        content: [{ type: "text", text: `Recorded settled decision "${args.topic}" (${state.decisions.length} active).` }],
        structuredContent: state,
      };
    }
    if (action === "record_batch" && Array.isArray(args.decisions)) {
      let state = getLedger({ cwd });
      let recorded = 0;
      for (const item of args.decisions) {
        const d = asRecord(item);
        const topic = typeof d.topic === "string" ? d.topic.trim() : "";
        const decision = typeof d.decision === "string" ? d.decision.trim() : "";
        if (topic && decision) {
          recorded++;
          state = {
            ...recordDecision({
              topic,
              category: String(d.category || "PLAN"),
              decision,
              reason: String(d.reason || ""),
              cwd,
            }),
            contractsExcerpt: state.contractsExcerpt,
          };
        }
      }
      return {
        content: [{ type: "text", text: `Recorded ${recorded} settled decision(s).` }],
        structuredContent: state,
      };
    }
    if (action === "audit_deferrals") {
      const deferrals = auditDeferrals({ cwd });
      const missing = deferrals.filter((d) => !d.hasTrigger).length;
      return {
        content: [{ type: "text", text: `Found ${deferrals.length} crowbar-defer markers (${missing} missing upgrade triggers).` }],
        structuredContent: { deferrals, missingTriggers: missing },
      };
    }
    if (action === "clear") {
      clearLedger({ cwd });
      return { content: [{ type: "text", text: "Cleared session decision ledger." }], structuredContent: { cleared: true } };
    }
    const ledger = getLedger({ cwd });
    const text =
      ledger.decisions.length === 0
        ? "No settled decisions recorded yet."
        : ledger.decisions.map((d) => `- [${d.category}] ${d.topic}: ${d.decision} (${d.reason})`).join("\n");
    return { content: [{ type: "text", text }], structuredContent: ledger };
  }

  if (name === "crowbar_ui_grill") {
    const title = typeof args.title === "string" ? args.title : "Crowbar Grill";
    const round = typeof args.round === "number" ? args.round : 1;
    const questions = Array.isArray(args.questions) ? args.questions : [];
    const md = questions
      .map((raw, idx) => {
        const q = asRecord(raw);
        return `### ${idx + 1} · ${q.tag || "PLAN"} · ${q.title || ""}\n${q.prompt || ""}\n> 🔧 **Recommend:** ${q.recommended || ""}${q.reason ? `, because ${q.reason}` : ""}`;
      })
      .join("\n\n---\n\n");
    return {
      content: [{ type: "text", text: md || `${title} (Round ${round})` }],
      structuredContent: {
        view: "grill",
        title,
        round,
        questions,
        workspaceRoot: findProjectRoot(cwd),
      },
    };
  }

  if (name === "crowbar_ui_triage") {
    const mode = args.mode === "scan" ? "scan" : "review";
    const findings = Array.isArray(args.findings) ? args.findings : [];
    const summary = typeof args.summary === "string" ? args.summary : "";
    const readyVerdict = typeof args.readyVerdict === "string" ? args.readyVerdict : undefined;
    const cleanup = typeof args.cleanup === "string" ? args.cleanup : undefined;
    const md =
      findings.length === 0
        ? "Crowbar Triage Board opened (no active claims passed)."
        : findings
            .map((raw) => {
              const f = asRecord(raw);
              return `${f.id}. [${f.severity}] **${f.title}**${f.file ? ` (\`${f.file}${f.line ? `:${f.line}` : ""}\`)` : ""}`;
            })
            .join("\n");
    return {
      content: [{ type: "text", text: md }],
      structuredContent: {
        view: "triage",
        mode,
        summary,
        ...(readyVerdict ? { readyVerdict } : {}),
        ...(cleanup ? { cleanup } : {}),
        findings,
        workspaceRoot: findProjectRoot(cwd),
      },
    };
  }

  return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
}

type FramingMode = "content-length" | "newline";

function sendResponse(mode: FramingMode, payload: unknown): void {
  const json = JSON.stringify(payload);
  if (mode === "newline") {
    process.stdout.write(json + "\n");
    return;
  }
  const byteLen = Buffer.byteLength(json, "utf8");
  process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
}

function buildRpcResponse(msg: Record<string, unknown>): Record<string, unknown> | null {
  const id = msg.id;
  const method = typeof msg.method === "string" ? msg.method : "";

  if (id === undefined) {
    return null;
  }

  const params = asRecord(msg.params);

  try {
    if (method === "initialize") {
      const clientProto = typeof params.protocolVersion === "string" ? params.protocolVersion : "2025-03-26";
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: clientProto,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: "crowbar",
            version: "0.2.9",
          },
        },
      };
    }

    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }

    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
    }

    if (method === "tools/call") {
      try {
        const toolName = typeof params.name === "string" ? params.name : "";
        const result = handleToolCall(toolName, params.arguments);
        return { jsonrpc: "2.0", id, result };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          jsonrpc: "2.0",
          id,
          result: { isError: true, content: [{ type: "text", text: `Tool error: ${message}` }] },
        };
      }
    }

    if (method === "resources/list") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          resources: [
            {
              uri: UI_URI,
              name: "Crowbar Interactive App",
              description: "1-click Grill Decision Deck and Review/Scan Triage Board",
              mimeType: "text/html;profile=mcp-app",
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      };
    }

    if (method === "resources/read") {
      const uri = typeof params.uri === "string" ? params.uri : "";
      if (uri !== UI_URI) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }
      const html = fs.readFileSync(UI_HTML_PATH, "utf8");
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri: UI_URI,
              mimeType: "text/html;profile=mcp-app",
              text: html,
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: `Internal error: ${message}` },
    };
  }
}

function dispatchParsedPayload(mode: FramingMode, parsed: unknown): void {
  if (Array.isArray(parsed)) {
    const responses = parsed
      .map((item) => (item && typeof item === "object" ? buildRpcResponse(item as Record<string, unknown>) : { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }))
      .filter((r) => r !== null);
    if (responses.length > 0) sendResponse(mode, responses);
    return;
  }
  if (parsed && typeof parsed === "object") {
    const resp = buildRpcResponse(parsed as Record<string, unknown>);
    if (resp) sendResponse(mode, resp);
  }
}

let rxBuffer = Buffer.alloc(0);

function drainBuffer(): void {
  while (rxBuffer.length > 0) {
    let offset = 0;
    while (
      offset < rxBuffer.length &&
      (rxBuffer[offset] === 0x20 || rxBuffer[offset] === 0x09 || rxBuffer[offset] === 0x0d || rxBuffer[offset] === 0x0a)
    ) {
      offset++;
    }
    if (offset > 0) {
      rxBuffer = rxBuffer.subarray(offset);
    }
    if (rxBuffer.length === 0) return;

    // Auto-detect JSON line (object `{` or batch array `[`) vs Content-Length header
    if (rxBuffer[0] === 0x7b /* '{' */ || rxBuffer[0] === 0x5b /* '[' */) {
      const nlIdx = rxBuffer.indexOf(0x0a /* '\n' */);
      if (nlIdx < 0) return;
      const line = rxBuffer.subarray(0, nlIdx).toString("utf8").trim();
      rxBuffer = rxBuffer.subarray(nlIdx + 1);
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        sendResponse("newline", { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
        continue;
      }
      dispatchParsedPayload("newline", parsed);
      continue;
    }

    let sepIdx = rxBuffer.indexOf("\r\n\r\n");
    let sepLen = 4;
    if (sepIdx < 0) {
      sepIdx = rxBuffer.indexOf("\n\n");
      sepLen = 2;
    }
    if (sepIdx < 0) return;

    const headerText = rxBuffer.subarray(0, sepIdx).toString("utf8");
    const m = headerText.match(/Content-Length:\s*(\d+)/i);
    if (!m) {
      rxBuffer = rxBuffer.subarray(sepIdx + sepLen);
      continue;
    }
    const contentLen = Number(m[1]);
    const bodyStart = sepIdx + sepLen;
    if (rxBuffer.length < bodyStart + contentLen) {
      return;
    }

    const bodyText = rxBuffer.subarray(bodyStart, bodyStart + contentLen).toString("utf8");
    rxBuffer = rxBuffer.subarray(bodyStart + contentLen);
    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      sendResponse("content-length", { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      continue;
    }
    dispatchParsedPayload("content-length", parsed);
  }
}

process.stdin.on("data", (chunk: Buffer) => {
  rxBuffer = Buffer.concat([rxBuffer, chunk]);
  drainBuffer();
});
process.stdin.on("end", () => {
  // Drain any buffered frame and let stdout flush naturally instead of forcing process.exit(0)
  drainBuffer();
});
process.stdin.resume();
