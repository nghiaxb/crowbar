// Non-blocking JSON stdin reader for lifecycle hooks.
// Prevents Windows pipe hangs when a caller spawns the hook without closing stdin immediately.
export function readHookStdin(firstByteTimeoutMs = 120, maxTotalMs = 500): Promise<Record<string, unknown>> {
  if (process.stdin.isTTY) {
    return Promise.resolve({});
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let settled = false;
    let firstByteTimer: ReturnType<typeof setTimeout> | undefined;
    let maxTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (): void => {
      if (settled) return;
      settled = true;
      if (firstByteTimer) clearTimeout(firstByteTimer);
      if (maxTimer) clearTimeout(maxTimer);
      try {
        process.stdin.pause();
        process.stdin.removeAllListeners();
        process.stdin.unref();
        process.stdin.destroy();
      } catch {
        // Ignore cleanup errors
      }
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    };

    firstByteTimer = setTimeout(finish, firstByteTimeoutMs);
    firstByteTimer.unref();
    maxTimer = setTimeout(finish, maxTotalMs);
    maxTimer.unref();

    process.stdin.on("data", (chunk: Buffer) => {
      if (firstByteTimer) {
        clearTimeout(firstByteTimer);
        firstByteTimer = undefined;
      }
      chunks.push(chunk);
    });
    process.stdin.on("end", finish);
    process.stdin.on("error", finish);
    process.stdin.on("close", finish);
    process.stdin.resume();
  });
}
