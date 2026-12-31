// Writes the always-on rule files that other agents read, from skills/crowbar/SKILL.md,
// and checks that every plugin manifest has the same version and that no skill is too long.
//   node scripts/sync-rules.js          write them
//   node scripts/sync-rules.js --check  exit 1 if any is out of date (CI)
const fs = require("fs");
const path = require("path");

async function main() {
  // dist/ holds ES modules, which require() cannot load before Node 20.19.
  const { rules } = await import("../dist/rules.mjs");
  const root = path.join(__dirname, "..");
  const note =
    "<!-- Generated from skills/crowbar/SKILL.md by scripts/sync-rules.js. Edit that file, then run the script. -->";
  const body = `${note}\n\n${rules()}\n`;

  const targets = {
    "rules/crowbar.md": "---\ntrigger: always_on\n---\n\n" + body,
    ".cursor/rules/crowbar.mdc":
      "---\ndescription: Crowbar engineering rules: aim for the result that looks out of reach, stay inside the request, prove it.\nalwaysApply: true\n---\n\n" +
      body,
  };

  const check = process.argv.includes("--check");
  let stale = 0;
  for (const [rel, text] of Object.entries(targets)) {
    const file = path.join(root, rel);
    const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (current === text) continue;
    if (check) {
      console.error(`${rel} is out of date: run node scripts/sync-rules.js`);
      stale++;
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      console.log(`wrote ${rel}`);
    }
  }
  // Every agent's manifest carries its own version; they must move together.
  const manifests = [
    ".claude-plugin/plugin.json",
    ".codex-plugin/plugin.json",
    ".antigravity-plugin/plugin.json",
    "gemini-extension.json",
  ];
  const versions = manifests.map((rel) => JSON.parse(fs.readFileSync(path.join(root, rel), "utf8")).version);
  if (new Set(versions).size > 1) {
    manifests.forEach((rel, i) => console.error(`${rel}: ${versions[i]}`));
    console.error("versions differ: set the same version in every manifest above");
    stale++;
  }

  // After a compaction Claude Code reloads only the first 5,000 tokens of a skill, about 15,000 characters.
  const MAX_SKILL_CHARS = 15000;
  for (const name of fs.readdirSync(path.join(root, "skills"))) {
    const file = path.join(root, "skills", name, "SKILL.md");
    if (!fs.existsSync(file)) continue;
    const chars = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n").length;
    if (chars <= MAX_SKILL_CHARS) continue;
    console.error(`skills/${name}/SKILL.md has ${chars} characters, over ${MAX_SKILL_CHARS}: its end is lost after a compaction`);
    stale++;
  }

  // Validate JSON syntax of all hook and MCP manifests shipped in the plugin.
  const jsonConfigs = [
    ...manifests,
    "hooks.json",
    "hooks/claude-hooks.json",
    ".mcp.json",
    ".codex-plugin/mcp.json",
    "mcp_config.json",
  ];
  for (const rel of jsonConfigs) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) {
      console.error(`missing required config file: ${rel}`);
      stale++;
      continue;
    }
    try {
      JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      console.error(`invalid JSON in ${rel}: ${err.message}`);
      stale++;
    }
  }

  // Validate bundled custom subagents exist and stay concise.
  const requiredAgents = ["crowbar-reviewer.md", "crowbar-screen-walker.md"];
  for (const agentFile of requiredAgents) {
    const full = path.join(root, "agents", agentFile);
    if (!fs.existsSync(full)) {
      console.error(`missing bundled subagent: agents/${agentFile}`);
      stale++;
      continue;
    }
    const text = fs.readFileSync(full, "utf8").replace(/\r\n/g, "\n");
    if (!/^---\n[\s\S]+?\n---\n/.test(text)) {
      console.error(`agents/${agentFile} is missing YAML frontmatter`);
      stale++;
    }
    if (text.length > MAX_SKILL_CHARS) {
      console.error(`agents/${agentFile} has ${text.length} characters, over ${MAX_SKILL_CHARS}`);
      stale++;
    }
  }

  process.exit(stale ? 1 : 0);
}

main();
