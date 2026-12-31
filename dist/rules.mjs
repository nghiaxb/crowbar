// Generated from lib/rules.ts by scripts/build.js. Edit that file, then run the script.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

// From lib/ and from dist/ alike, skills/ is one folder up.
const file = fileURLToPath(new URL("../skills/crowbar/SKILL.md", import.meta.url));

/** The core rules as plain text: skills/crowbar/SKILL.md, the single source, without its frontmatter. */
export function rules()         {
  return fs.readFileSync(file, "utf8").replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").trim();
}
