// Shared compaction-anchor & contracts reader used by both CommonJS hooks (`inject-rules.js`)
// and TypeScript modules (`lib/ledger.ts`), eliminating duplicate logic.
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { projectRoot, projectKey, resolveHomeDir } = require("./state");

const MAX_ANCHOR_CHARS = 1500;
const DECISION_TTL_MS = 24 * 60 * 60 * 1000;
const KEEP_MS = 7 * 24 * 60 * 60 * 1000;

function resolveDataDir(env = process.env, homeDir = resolveHomeDir(env)) {
  // Kept in step with resolveDataDir in lib/paths.ts, which says why the host's plugin data folder is not used.
  const custom = env && env.CROWBAR_DATA_DIR && env.CROWBAR_DATA_DIR.trim();
  return custom ? path.resolve(custom) : path.join(homeDir, ".crowbar");
}

function getLedgerPath({ cwd = process.cwd(), env = process.env, homeDir = resolveHomeDir(env) } = {}) {
  const root = projectRoot(cwd);
  const hash = crypto.createHash("sha1").update(projectKey(root)).digest("hex").slice(0, 12);
  return path.join(resolveDataDir(env, homeDir), "ledgers", `${hash}.json`);
}

function readContractsExcerpt(root, maxChars = 700) {
  for (const rel of [".crowbar/contracts.md", "docs/CONTRACTS.md", "CONTRACTS.md"]) {
    const p = path.join(root, rel);
    if (fs.existsSync(p)) {
      try {
        const raw = fs.readFileSync(p, "utf8").trim();
        if (!raw) continue;
        return raw.length > maxChars ? raw.slice(0, maxChars) + "\n..." : raw;
      } catch {
        // Ignore unreadable candidate
      }
    }
  }
  return null;
}

function readFreshDecisions(file, nowMs = Date.now()) {
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!Array.isArray(parsed.decisions)) return [];
    return parsed.decisions.filter((d) => {
      if (!d || typeof d.topic !== "string" || typeof d.decision !== "string") return false;
      if (!d.updatedAt) return true;
      const t = Date.parse(d.updatedAt);
      return Number.isNaN(t) || nowMs - t <= DECISION_TTL_MS;
    });
  } catch {
    return [];
  }
}

function buildCompactAnchor({ cwd = process.cwd(), env = process.env, homeDir = resolveHomeDir(env) } = {}) {
  const root = projectRoot(cwd);
  const decisions = readFreshDecisions(getLedgerPath({ cwd: root, env, homeDir }));
  const contractsExcerpt = readContractsExcerpt(root);
  if (decisions.length === 0 && !contractsExcerpt) return null;

  const lines = ["<crowbar-anchor>", "Active settled decisions and data contracts (preserved across compaction):"];
  if (decisions.length > 0) {
    lines.push("## Settled Decisions");
    for (const d of decisions.slice(-10)) {
      lines.push(`- [${d.category || "PLAN"}] ${d.topic}: ${d.decision} (${d.reason || ""})`);
    }
  }
  if (contractsExcerpt) {
    lines.push("## Data & External Contracts");
    lines.push(contractsExcerpt);
  }
  lines.push("</crowbar-anchor>");

  let joined = lines.join("\n");
  if (joined.length > MAX_ANCHOR_CHARS) {
    const suffix = "\n...\n</crowbar-anchor>";
    joined = joined.slice(0, MAX_ANCHOR_CHARS - suffix.length) + suffix;
  }
  return joined;
}

function clearDecisions(opts = {}) {
  fs.rmSync(getLedgerPath(opts), { force: true });
}

// Drops session counters, cut snapshots and cut backups that nobody touched for a week.
function pruneStale({ env = process.env, homeDir = resolveHomeDir(env) } = {}) {
  for (const kind of ["sessions", "cuts", "cut-backups"]) {
    const folder = path.join(resolveDataDir(env, homeDir), kind);
    if (!fs.existsSync(folder)) continue;
    for (const name of fs.readdirSync(folder)) {
      const full = path.join(folder, name);
      try {
        if (Date.now() - fs.statSync(full).mtimeMs > KEEP_MS) fs.rmSync(full, { recursive: true, force: true });
      } catch {
        // Another session removed it first.
      }
    }
  }
}

module.exports = {
  resolveDataDir,
  getLedgerPath,
  readContractsExcerpt,
  readFreshDecisions,
  buildCompactAnchor,
  clearDecisions,
  pruneStale,
};
