// Remembers the findings the user answered with "Not a bug", so that a later review or scan of the project does not
// raise them again. Kept outside the repo, in ~/.crowbar/answers/, one file per project. An answer holds only while the
// lines it was given for are still in the file: after that the finding is raised again.
// hooks/remember-answers.ts runs onEvent when the user sends a prompt and after a skill is loaded; hooks/stop-report.ts
// calls saveReport.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { findProjectRoot } from "./paths.ts";
import type { ReportClaim } from "./report-page.ts";

/** What Claude Code sends a hook, as far as it is read here. */
export interface HookEvent {
  hook_event_name?: string;
  session_id?: string;
  cwd?: string;
  prompt?: string;
  tool_name?: string;
  tool_input?: { skill?: string };
  last_assistant_message?: string;
}

/** Lines of a file, recognised by their hash wherever they move to in it. */
interface Watch {
  file: string;
  size: number;
  hash: string;
}

interface SavedClaim {
  number: number;
  tag: string;
  title: string;
  watch: Watch | null;
}

interface Answer extends Watch {
  tag: string;
  title: string;
  reason: string;
}

interface Store {
  reports: Array<{ session: string; claims: SavedClaim[] }>;
  answers: Answer[];
}

const REPORTS_KEPT = 5;
// Lines watched on each side of the one a finding names.
const AROUND = 2;
// The lines the report page copies: "Fix 1, 3" and "Not a bug 2: reason".
const ANSWER = /^[ \t]*(fix|not a bug)[ \t]+(\d{1,4}(?:[ \t]*,[ \t]*\d{1,4})*)[ \t]*(?::[ \t]*(.*\S))?[ \t]*$/gim;
const REVIEW_COMMAND = /^\s*\/crowbar:(review|scan)\b/m;
const REVIEW_SKILL = /^crowbar:(review|scan)$/;

const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 16);

export function storePath(root: string, home: string = os.homedir()): string {
  return path.join(home, ".crowbar", "answers", `${hash(process.platform === "win32" ? root.toLowerCase() : root)}.json`);
}

function readStore(file: string): Store {
  try {
    const { reports, answers } = JSON.parse(fs.readFileSync(file, "utf8"));
    return { reports: Array.isArray(reports) ? reports : [], answers: Array.isArray(answers) ? answers : [] };
  } catch {
    return { reports: [], answers: [] };
  }
}

function writeStore(file: string, root: string, { reports, answers }: Store): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}`;
  fs.writeFileSync(temp, JSON.stringify({ project: root, answers, reports }, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(temp, file);
}

function codeLines(root: string, file: string): string[] {
  try {
    return fs.readFileSync(path.join(root, file), "utf8").split(/\r?\n/).map((l) => l.trim());
  } catch {
    return [];
  }
}

/** The repo's file for a path as a report writes it, which may be only its last part. Null when none or several fit. */
function resolveFile(root: string, name: string, tracked: () => string[]): string | null {
  const wanted = path.isAbsolute(name) ? path.relative(root, name) : name;
  const clean = path.posix.normalize(wanted.replace(/\\/g, "/"));
  if (clean.startsWith("..") || path.isAbsolute(clean)) return null;
  if (fs.existsSync(path.join(root, clean))) return clean;
  const found = tracked().filter((f) => f.endsWith(`/${clean}`));
  return found.length === 1 ? found[0] : null;
}

/** What to watch for a place such as "src/a.js:12": the file, and its lines there without blank ones, as a hash. */
function watch(root: string, place: string, tracked: () => string[]): Watch | null {
  const [, name, line] = /^(.+?)(?::|#L)(\d+)/.exec(place) ?? [];
  const file = name && resolveFile(root, name, tracked);
  if (!file) return null;
  const at = Number(line) - 1;
  const block = codeLines(root, file).slice(Math.max(0, at - AROUND), at + AROUND + 1).filter(Boolean);
  return block.length ? { file, size: block.length, hash: hash(block.join("\n")) } : null;
}

function stillThere(root: string, { file, size, hash: wanted }: Watch): boolean {
  const lines = codeLines(root, file).filter(Boolean);
  for (let i = 0; i + size <= lines.length; i++) if (hash(lines.slice(i, i + size).join("\n")) === wanted) return true;
  return false;
}

/** Keeps what a later answer needs from a report: each claim, and the lines it is about as they are now. */
export function saveReport({ session_id: session, cwd }: HookEvent, claims: ReadonlyArray<Pick<ReportClaim, "number" | "tag" | "title" | "place">>, home?: string): void {
  if (!session) return;
  const root = findProjectRoot(cwd);
  let files: string[] | undefined;
  const tracked = () => {
    try {
      files ??= execFileSync("git", ["-C", root, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 5000, stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).split("\0");
    } catch {
      files = [];
    }
    return files;
  };
  const report = { session, claims: claims.map(({ number, tag, title, place }) => ({ number, tag, title, watch: watch(root, place, tracked) })) };
  // Read only now: finding the files can take seconds, in which another session may have stored an answer.
  const file = storePath(root, home);
  const store = readStore(file);
  writeStore(file, root, { ...store, reports: [report, ...store.reports.filter((r) => r.session !== session)].slice(0, REPORTS_KEPT) });
}

/** Records the answers in a prompt, and returns what to tell the agent about them. */
function recordAnswers(prompt: string, { session_id: session, cwd }: HookEvent, home?: string): string | null {
  const given = [...prompt.matchAll(ANSWER)].flatMap(([, answer, numbers, reason]) =>
    numbers.split(",").map((n) => ({ number: Number(n), bug: answer.toLowerCase() === "fix", reason: reason ?? "" })),
  );
  if (!given.length) return null;
  const root = findProjectRoot(cwd);
  const file = storePath(root, home);
  const store = readStore(file);
  const report = store.reports.find((r) => r.session === session);
  if (!report) return null;
  const kept: number[] = [];
  const unwatched: number[] = [];
  let changed = false;
  for (const { number, bug, reason } of given) {
    const claim = report.claims.find((c) => c.number === number);
    if (!claim) continue;
    if (!claim.watch) {
      if (!bug) unwatched.push(number);
      continue;
    }
    const { watch: watched } = claim;
    const others = store.answers.filter((a) => a.title !== claim.title || a.file !== watched.file);
    if (bug && others.length === store.answers.length) continue;
    store.answers = bug ? others : [...others, { tag: claim.tag, title: claim.title, reason, ...watched }];
    changed = true;
    if (!bug) kept.push(number);
  }
  if (changed) writeStore(file, root, store);
  const lines: string[] = [];
  if (kept.length) lines.push(`Crowbar remembered as not a bug: ${kept.join(", ")}. Later reviews and scans of this project will not raise them while the code there stays the same.`);
  if (unwatched.length) lines.push(`Not remembered: ${unwatched.join(", ")}, because the report names no line of a file in this repo for them.`);
  return lines.length ? `${lines.join(" ")} Tell the user this in one line.` : null;
}

/** The answers that still hold, for a review or scan that is about to start. */
function settled({ cwd }: HookEvent, home?: string): string | null {
  const root = findProjectRoot(cwd);
  const file = storePath(root, home);
  const holds = readStore(file).answers.filter((a) => stillThere(root, a));
  if (!holds.length) return null;
  return [
    "In earlier reviews of this project the user answered these findings with \"not a bug\", and the code there has not changed since. They are settled: do not raise them again as claims, name them in one line under Checked, and pass this list on when you brief a subagent. Raise one again only when the change under review makes its reason false, and say that it does.",
    ...holds.map((a) => `- [${a.tag}] ${a.title} (${a.file})${a.reason ? `. The user's reason: ${a.reason}` : ""}`),
    `To forget one, when the user asks, delete its entry in ${file}.`,
  ].join("\n");
}

export function onEvent(input: HookEvent, home?: string): { hookSpecificOutput: { hookEventName: string; additionalContext: string } } | null {
  const event = input.hook_event_name;
  const context =
    event === "UserPromptSubmit" && typeof input.prompt === "string"
      ? [recordAnswers(input.prompt, input, home), REVIEW_COMMAND.test(input.prompt) ? settled(input, home) : null].filter(Boolean).join("\n\n")
      : event === "PostToolUse" && REVIEW_SKILL.test(input.tool_input?.skill ?? "")
        ? settled(input, home)
        : null;
  return event && context ? { hookSpecificOutput: { hookEventName: event, additionalContext: context } } : null;
}
