// Generated from mcp/crowbar-server.ts by scripts/build.js. Edit that file, then run the script.
// Zero-dependency Model Context Protocol (MCP) stdio server for Crowbar.
// Supports both Content-Length byte framing and newline-delimited JSON-RPC 2.0.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { finishCut, formatRevert, revertCut, snapshotCut } from "./cut.mjs";
import { hotspotChurn } from "./hotspot-churn.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, "..");
const VERSION         = JSON.parse(fs.readFileSync(path.join(PLUGIN_ROOT, ".claude-plugin", "plugin.json"), "utf8")).version;

for (const arg of process.argv.slice(2)) {
  if (arg.startsWith("--data-dir=")) {
    const val = arg.slice("--data-dir=".length).trim();
    if (val && !val.includes("${")) {
      process.env.CROWBAR_DATA_DIR = val;
    }
  }
}

const CWD = { type: "string", description: "The project folder, absolute." };

// Every session pays for these texts, so each says only what the model needs to pick the tool and call it.
const TOOLS = [
  {
    name: "crowbar_hotspot_churn",
    description: "From git history: the files changed and fixed most and the pairs that change together.",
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
];

function asRecord(v         )                          {
  return v && typeof v === "object" && !Array.isArray(v) ? (v                           ) : {};
}

function handleToolCall(name        , rawArgs         )                          {
  const args = asRecord(rawArgs);
  const cwd = typeof args.cwd === "string" && args.cwd ? args.cwd : process.cwd();
  // Codex starts the server in the plugin's own folder: without `cwd` a tool would answer about crowbar, not the project.
  if (!args.cwd && path.resolve(cwd) === PLUGIN_ROOT) {
    return { isError: true, content: [{ type: "text", text: "Pass `cwd`: the absolute path of the project folder." }] };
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
      const files = Array.isArray(args.files) ? args.files.filter((f)              => typeof f === "string" && f.trim() !== "") : [];
      return { content: [{ type: "text", text: formatRevert(revertCut({ cwd, files })) }] };
    }
    if (args.action === "done") {
      const res = finishCut({ cwd });
      return { content: [{ type: "text", text: `Cut kept: ${res.files.length} file(s), ${res.netLines > 0 ? "+" : ""}${res.netLines} lines net.` }] };
    }
    return { isError: true, content: [{ type: "text", text: "action must be snapshot, revert or done." }] };
  }

  return { isError: true, content: [{ type: "text", text: `Unknown tool: ${name}` }] };
}

function sendResponse(mode             , payload         )       {
  const json = JSON.stringify(payload);
  if (mode === "newline") {
    process.stdout.write(json + "\n");
    return;
  }
  const byteLen = Buffer.byteLength(json, "utf8");
  process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
}

function buildRpcResponse(msg                         )                                 {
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
          },
          serverInfo: {
            name: "crowbar",
            version: VERSION,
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
      } catch (err         ) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          jsonrpc: "2.0",
          id,
          result: { isError: true, content: [{ type: "text", text: `Tool error: ${message}` }] },
        };
      }
    }

    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err         ) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32603, message: `Internal error: ${message}` },
    };
  }
}

function dispatchParsedPayload(mode             , parsed         )       {
  if (Array.isArray(parsed)) {
    const responses = parsed
      .map((item) => (item && typeof item === "object" ? buildRpcResponse(item                           ) : { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } }))
      .filter((r) => r !== null);
    if (responses.length > 0) sendResponse(mode, responses);
    return;
  }
  if (parsed && typeof parsed === "object") {
    const resp = buildRpcResponse(parsed                           );
    if (resp) sendResponse(mode, resp);
  }
}

let rxBuffer = Buffer.alloc(0);

function drainBuffer()       {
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
      let parsed         ;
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
    let parsed         ;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      sendResponse("content-length", { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      continue;
    }
    dispatchParsedPayload("content-length", parsed);
  }
}

process.stdin.on("data", (chunk        ) => {
  rxBuffer = Buffer.concat([rxBuffer, chunk]);
  drainBuffer();
});
process.stdin.on("end", () => {
  // Drain any buffered frame and let stdout flush naturally instead of forcing process.exit(0)
  drainBuffer();
});
process.stdin.resume();
