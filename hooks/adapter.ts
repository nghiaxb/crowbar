import type { GuardDecision, HarnessName, NormalizedHookEvent } from "../lib/types.ts";

export function detectHarness(
  argv: string[],
  env: NodeJS.ProcessEnv,
  payload: Record<string, unknown>
): HarnessName {
  for (const arg of argv) {
    if (arg === "--harness=antigravity") return "antigravity";
    if (arg === "--harness=claude") return "claude";
    if (arg === "--harness=cursor") return "cursor";
  }
  if ("toolCall" in payload || "conversationId" in payload || "workspacePaths" in payload) {
    return "antigravity";
  }
  if (env.CURSOR_PLUGIN_ROOT || "cursor_version" in payload) {
    return "cursor";
  }
  return "claude";
}

function asObj(val: unknown): Record<string, unknown> {
  return val && typeof val === "object" && !Array.isArray(val) ? (val as Record<string, unknown>) : {};
}

function extractTargetFile(args: Record<string, unknown>): string | undefined {
  for (const key of ["file_path", "path", "Path", "target_file", "TargetFile", "filePath"]) {
    const v = args[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

function extractCommandLine(args: Record<string, unknown>): string | undefined {
  for (const key of ["command", "CommandLine", "cmd"]) {
    const v = args[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return undefined;
}

export function normalizeHookInput(
  harness: HarnessName,
  cliEvent: string,
  payload: Record<string, unknown>,
  fallbackCwd: string
): NormalizedHookEvent {
  const cwd =
    (typeof payload.cwd === "string" && payload.cwd) ||
    (Array.isArray(payload.workspacePaths) && typeof payload.workspacePaths[0] === "string" ? payload.workspacePaths[0] : "") ||
    fallbackCwd;

  const sessionId =
    (typeof payload.session_id === "string" && payload.session_id) ||
    (typeof payload.conversationId === "string" && payload.conversationId) ||
    (typeof payload.conversation_id === "string" && payload.conversation_id) ||
    "default";

  let toolName: string | undefined;
  let toolArgs: Record<string, unknown> = {};

  if (harness === "antigravity") {
    const tc = asObj(payload.toolCall);
    if (typeof tc.name === "string") toolName = tc.name;
    toolArgs = asObj(tc.args);
  } else {
    if (typeof payload.tool_name === "string") toolName = payload.tool_name;
    else if (typeof payload.hook_event_name === "string" && payload.hook_event_name === "afterFileEdit") {
      toolName = "afterFileEdit";
    }
    toolArgs = Object.keys(asObj(payload.tool_input)).length ? asObj(payload.tool_input) : payload;
  }

  const targetFile = extractTargetFile(toolArgs);
  const commandLine = extractCommandLine(toolArgs);

  let failed = false;
  let errorText: string | undefined;
  if (cliEvent === "PostToolUseFailure") {
    failed = true;
    errorText = typeof payload.error === "string" ? payload.error : "tool failed";
  } else if (typeof payload.error === "string" && payload.error.trim()) {
    failed = true;
    errorText = payload.error.trim();
  } else {
    const resp = asObj(payload.tool_response);
    if (typeof resp.exit_code === "number" && resp.exit_code !== 0) {
      failed = true;
      errorText = `exit code ${resp.exit_code}`;
    } else if (resp.is_error === true || payload.is_error === true) {
      failed = true;
      errorText = "tool error";
    }
  }

  const source = typeof payload.source === "string" ? payload.source : undefined;

  return {
    harness,
    event: cliEvent,
    cwd,
    sessionId,
    ...(toolName ? { toolName } : {}),
    ...(targetFile ? { targetFile } : {}),
    ...(commandLine ? { commandLine } : {}),
    failed,
    ...(errorText ? { errorText } : {}),
    ...(source ? { source } : {}),
  };
}

export function formatPreToolOutput(harness: HarnessName, decision: GuardDecision): Record<string, unknown> {
  if (decision.action === "allow") return {};

  if (harness === "antigravity") {
    // Strict protojson PreToolUse result: ONLY `decision` and `reason`
    return {
      decision: decision.action,
      ...(decision.reason ? { reason: decision.reason } : {}),
    };
  }

  if (harness === "cursor") {
    return decision.action === "deny"
      ? { permission: "deny", user_message: decision.reason || "Blocked by Crowbar Guard" }
      : { permission: "ask", user_message: decision.reason || "Confirm action" };
  }

  // Claude Code PreToolUse
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: decision.action,
      ...(decision.reason ? { permissionDecisionReason: decision.reason } : {}),
    },
  };
}

export function formatPostToolOutput(
  harness: HarnessName,
  eventName: string,
  message?: string
): Record<string, unknown> {
  // Antigravity PostToolUse ONLY supports `overwriteResult` (which would erase real tool output!).
  // Always return {} on Antigravity; the notice is delivered via PreInvocation instead.
  if (harness === "antigravity" || !message) {
    return {};
  }

  if (harness === "cursor") {
    return { additional_context: message };
  }

  return {
    hookSpecificOutput: {
      hookEventName: eventName,
      additionalContext: message,
    },
  };
}

export function formatPreInvocationOutput(
  harness: HarnessName,
  message?: string | null
): Record<string, unknown> {
  if (!message) return {};
  if (harness === "antigravity") {
    // Strict protojson PreInvocationHookResult
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: message,
          },
        },
      ],
    };
  }
  return {};
}

export function formatSessionAnchorOutput(
  harness: HarnessName,
  anchor?: string | null
): Record<string, unknown> {
  if (!anchor) return {};
  if (harness === "antigravity") {
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: anchor,
          },
        },
      ],
    };
  }
  if (harness === "cursor") {
    return { additional_context: anchor };
  }
  return {
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: anchor,
    },
  };
}
