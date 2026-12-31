import fs from "node:fs";
import path from "node:path";
import { findProjectRoot } from "./paths.ts";

const MAP = ".crowbar/contracts.md";

/** Points a session to the project's data map, when it has one (the crowbar `contracts` skill writes it). */
export function mapPointer(cwd: string): string | null {
  if (!fs.existsSync(path.join(findProjectRoot(cwd), MAP))) return null;
  return (
    `${MAP} maps this project's data: units, who writes and reads each value, what outside systems depend on. ` +
    "Read what it says on the data you are about to touch, and correct a line that your change makes false."
  );
}
