// Zero-dependency Model Context Protocol (MCP) stdio server for Crowbar.
// Supports both Content-Length byte framing and newline-delimited JSON-RPC 2.0,
// plus SEP-1865 Interactive MCP Apps (`ui://crowbar/app.html`).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chestertonFence } from "../lib/chesterton-fence.ts";
import { finishCut, formatRevert, revertCut, snapshotCut } from "../lib/cut.ts";
import { hotspotChurn } from "../lib/hotspot-churn.ts";
import { auditDeferrals, clearLedger, getLedger, recordDecision } from "../lib/ledger.ts";
import { findProjectRoot } from "../lib/paths.ts";
import { formatSweep, sweepAudit } from "../lib/sweep-audit.ts";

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

const CWD = { type: "string", description: "Repo folder; default: where the server runs." };

// Every session pays for these texts, so each says only what the model needs to pick the tool and call it.
const TOOLS = [
  {
    name: "crowbar_sweep_audit",
    description: "Find every use of a name in all its casings, split into internal hits (sweep to zero) and external contracts (ask the user first).",
    inputSchema: { type: "object", properties: { term: { type: "string" }, cwd: CWD }, required: ["term"] },
  },
  {
    name: "crowbar_chesterton_fence",
    description: "Say why code exists before you remove it: the commits behind a line range or a symbol, and the tests that came with them.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        startLine: { type: "number" },
        endLine: { type: "number", description: "Default: startLine + 10." },
        symbol: { type: "string", description: "Instead of path and lines." },
        limit: { type: "number" },
        cwd: CWD,
      },
    },
  },
  {
    name: "crowbar_hotspot_churn",
    description: "From git history: the files changed and fixed most, the pairs that change together, and `crowbar-defer:` markers.",
    inputSchema: {
      type: "object",
      properties: { scopePath: { type: "string" }, limitCommits: { type: "number" }, topN: { type: "number" }, cwd: CWD },
    },
  },
  {
    name: "crowbar_cut",
    description:
      "Undo a refactoring step safely. `snapshot` before you edit; run the check yourself; then `done` when it passes, or `revert` with the files of the cut when it fails. A revert touches only those files and keeps a backup of what it drops.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["snapshot", "revert", "done"] },
        files: { type: "array", items: { type: "string" }, description: "For revert: the files you changed, added or deleted in this cut." },
        cwd: CWD,
      },
      required: ["action"],
    },
  },
  {
    name: "crowbar_ledger",
    description: "Keep the user's settled decisions across context compaction (24 hours), or list `crowbar-defer:` markers that lack a trigger.",
    _meta: { ui: { visibility: ["model", "app"] } },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "record_batch", "audit_deferrals", "clear"] },
        decisions: {
          type: "array",
          items: {
            type: "object",
            properties: { topic: { type: "string" }, category: { type: "string" }, decision: { type: "string" }, reason: { type: "string" } },
            required: ["topic", "decision"],
          },
        },
        cwd: CWD,
      },
      required: ["action"],
    },
  },
];

// Listed only for a host that can draw them (MCP Apps): elsewhere they would repeat the Markdown answer.
const UI_TOOLS = [
  {
    name: "crowbar_ui_grill",
    description: "Show a round of `grill` decisions as cards the user accepts or overrides with a click.",
    _meta: { ui: { resourceUri: UI_URI } },
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        round: { type: "number" },
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              tag: { type: "string" },
              title: { type: "string" },
              prompt: { type: "string" },
              recommended: { type: "string" },
              reason: { type: "string" },
              options: { type: "array", items: { type: "string" } },
            },
            required: ["id", "title", "prompt", "recommended"],
          },
        },
        cwd: CWD,
      },
    },
  },
  {
    name: "crowbar_ui_triage",
    description: "Show verified `review` or `scan` claims as a board where the user picks what to fix.",
    _meta: {
      ui: { resourceUri: UI_URI },
      "com.google.antigravity/ui": { entrypoints: [{ type: "aux_pane", title: "Crowbar Triage", hideFloatingComposer: false }] },
    },
    inputSchema: {
      type: "object",
      properties: {
        mode: { type: "string", enum: ["review", "scan"] },
        summary: { type: "string" },
        readyVerdict: { type: "string" },
        cleanup: { type: "string" },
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
        cwd: CWD,
      },
    },
  },
];

let hostDrawsUi = false;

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
    return { content: [{ type: "text", text: formatSweep(sweepAudit({ term, cwd })) }] };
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
    return { content: [{ type: "text", text }] };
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
    return { content: [{ type: "text", text }] };
  }

  if (name === "crowbar_cut") {
    // Only names leave the machine's disk, never what the files hold.
    if (args.action === "snapshot") {
      const names = Object.keys(snapshotCut({ cwd }).files);
      return { content: [{ type: "text", text: `Snapshot taken. ${names.length} file(s) already had changes: ${names.slice(0, 20).join(", ") || "none"}.` }] };
    }
    if (args.action === "revert") {
      const files = Array.isArray(args.files) ? args.files.filter((f): f is string => typeof f === "string" && f.trim() !== "") : [];
      return { content: [{ type: "text", text: formatRevert(revertCut({ cwd, files })) }] };
    }
    if (args.action === "done") {
      const res = finishCut({ cwd });
      return { content: [{ type: "text", text: `Cut kept: ${res.files.length} file(s), ${res.netLines > 0 ? "+" : ""}${res.netLines} lines net.` }] };
    }
    return { isError: true, content: [{ type: "text", text: "action must be snapshot, revert or done." }] };
  }

  if (name === "crowbar_ledger") {
    const action = typeof args.action === "string" ? args.action : "get";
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
      const extensions = asRecord(asRecord(params.capabilities).extensions);
      hostDrawsUi = "io.modelcontextprotocol/ui" in extensions || /antigravity/i.test(String(asRecord(params.clientInfo).name || ""));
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
      return { jsonrpc: "2.0", id, result: { tools: hostDrawsUi ? [...TOOLS, ...UI_TOOLS] : TOOLS } };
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
