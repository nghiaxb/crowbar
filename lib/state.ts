// Persistent state for Crowbar's Claude Code always-on rules hook.
// Stored outside any repo at ~/.crowbar/state.json; precedence:
//   CROWBAR_RULES env > project override > global mode > "on"
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { findProjectRoot, getProjectKey } from "./paths.ts";

export type Mode = "on" | "main" | "off";
export type ModeSource = "default" | "env" | "project" | "global";

export interface ModeInfo {
  mode: Mode;
  source: ModeSource;
  globalMode: Mode;
  projectMode: Mode | null;
  project: string;
  stateFile: string;
  stateExists: boolean;
  warnings: string[];
}

/** What state.json may hold. It is a file the user can edit, so every value is checked before use. */
interface StateData {
  mode?: unknown;
  projects?: Record<string, unknown>;
}

const MODES: ReadonlySet<string> = new Set(["on", "main", "off"]);

function normalizeMode(value: unknown): Mode | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return MODES.has(v) ? (v as Mode) : null;
}

function stateFilePath(homeDir: string): string {
  return path.join(homeDir, ".crowbar", "state.json");
}

function readState(homeDir: string): { data: StateData; exists: boolean; warning: string | null } {
  const file = stateFilePath(homeDir);
  if (!fs.existsSync(file)) return { data: {}, exists: false, warning: null };
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(file, "utf8"));
    const data: StateData = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    return { data, exists: true, warning: null };
  } catch (err) {
    return { data: {}, exists: true, warning: `invalid JSON in ${file}: ${(err as Error).message}` };
  }
}

function writeState(data: StateData, homeDir: string): void {
  const file = stateFilePath(homeDir);
  const clean: StateData = {};
  const globalMode = normalizeMode(data.mode);
  if (globalMode && globalMode !== "on") clean.mode = globalMode;

  if (data.projects && typeof data.projects === "object") {
    const projects: Record<string, Mode> = {};
    for (const [k, v] of Object.entries(data.projects)) {
      const m = normalizeMode(v);
      if (m) projects[k] = m;
    }
    if (Object.keys(projects).length > 0) clean.projects = projects;
  }

  if (Object.keys(clean).length === 0) {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(clean, null, 2) + "\n", "utf8");
}

export function resolveMode({ cwd = process.cwd(), env = process.env, homeDir = os.homedir() }: { cwd?: string; env?: NodeJS.ProcessEnv; homeDir?: string } = {}): ModeInfo {
  const { data, exists, warning } = readState(homeDir);
  const file = stateFilePath(homeDir);
  const key = getProjectKey(cwd);
  const envRaw = env.CROWBAR_RULES;
  const envMode = normalizeMode(envRaw);
  const projectMode = data.projects ? normalizeMode(data.projects[key]) : null;
  const globalMode = normalizeMode(data.mode);

  const envWarning =
    envRaw && !envMode ? `ignoring invalid CROWBAR_RULES="${envRaw}" (expected on|main|off)` : null;

  let mode: Mode = "on";
  let source: ModeSource = "default";
  if (envMode) {
    mode = envMode;
    source = "env";
  } else if (projectMode) {
    mode = projectMode;
    source = "project";
  } else if (globalMode) {
    mode = globalMode;
    source = "global";
  }

  return {
    mode,
    source,
    globalMode: globalMode || "on",
    projectMode,
    project: findProjectRoot(cwd),
    stateFile: file,
    stateExists: exists,
    warnings: [warning, envWarning].filter((w) => w !== null),
  };
}

/** `mode` comes from the command line, so it may be anything: an unknown one throws. */
export function setMode(mode: string, { project = false, cwd = process.cwd(), homeDir = os.homedir() }: { project?: boolean; cwd?: string; homeDir?: string } = {}): void {
  const { data, warning } = readState(homeDir);
  // Writing now would drop every setting the file still holds.
  if (warning) throw new Error(`Mode not changed: ${warning}. Fix or delete that file, then try again.`);
  const projects: Record<string, unknown> = { ...data.projects };
  const next: StateData = { mode: data.mode, projects };

  if (project) {
    const key = getProjectKey(cwd);
    if (mode === "reset") {
      delete projects[key];
    } else {
      const valid = normalizeMode(mode);
      if (!valid) throw new Error(`Invalid mode "${mode}". Use: on, main, off, or reset.`);
      projects[key] = valid;
    }
  } else if (mode === "reset") {
    delete next.mode;
  } else {
    const valid = normalizeMode(mode);
    if (!valid) throw new Error(`Invalid mode "${mode}". Use: on, main, off, or reset.`);
    next.mode = valid;
  }

  writeState(next, homeDir);
}
