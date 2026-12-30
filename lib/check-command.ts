// Tells what a shell command says about the repo's checks. A word such as "test" in a path or a message is no check:
// the program that runs has to be one.

const RUNNERS =
  /^(pytest|phpunit|pest|paratest|vitest|jest|mocha|ava|rspec|tsc|vue-tsc|eslint|oxlint|stylelint|biome|ruff|mypy|pyright|phpstan|psalm|pint|golangci-lint|clippy-driver|ctest)$/;
const SCRIPT = /^(test|tests|check|lint|build|type-?check|types|verify|ci|e2e|unit)([:\-_.]\w[\w:\-.]*)?$/;
// Programs that only start another one.
const WRAPPERS = new Set(["npx", "bunx", "pnpx", "sudo", "time", "timeout", "env", "docker", "docker-compose", "podman", "sail", "uv", "poetry", "pipenv", "bundle", "xvfb-run", "cross-env"]);
const SUBCOMMANDS: Record<string, RegExp> = {
  cargo: /^(test|check|clippy|build|nextest)$/,
  go: /^(test|vet|build)$/,
  dotnet: /^(test|build)$/,
  deno: /^(test|check|lint)$/,
  mvn: /^(test|verify|package)$/,
  gradle: /^(test|check|build)$/,
  gradlew: /^(test|check|build)$/,
  make: SCRIPT,
  just: SCRIPT,
  composer: SCRIPT,
};

function startsCheck(words: string[]): boolean {
  const program = (words[0] || "").replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|phar|js|mjs|cjs)$/i, "").toLowerCase();
  const rest = words.slice(1);
  if (RUNNERS.test(program)) return true;
  if (/^(npm|pnpm|yarn|bun)$/.test(program)) {
    const args = rest.filter((w) => !w.startsWith("-"));
    if (/^(exec|dlx|x)$/.test(args[0] || "")) return startsCheck(args.slice(1));
    return SCRIPT.test((/^(run|run-script)$/.test(args[0] || "") ? args[1] : args[0]) || "") || args[0] === "t";
  }
  if (/^python[\d.]*$|^py$/.test(program)) return rest[0] === "-m" && /^(pytest|unittest|mypy|ruff)$/.test(rest[1] || "");
  if (program === "php") return /(^|[\\/])artisan$/.test(rest[0] || "") ? rest[1] === "test" : startsCheck(rest.filter((w) => !w.startsWith("-")));
  if (program === "node") return rest.includes("--test") || startsCheck(rest.filter((w) => !w.startsWith("-")).slice(0, 1));
  if (SUBCOMMANDS[program]) return SUBCOMMANDS[program].test(rest.find((w) => !w.startsWith("-") && !w.startsWith("+")) || "");
  if (WRAPPERS.has(program)) return rest.some((_, i) => startsCheck(rest.slice(i)));
  return false;
}

const RED_SUMMARY =
  /^\s*(?:#|ℹ) fail [1-9]|^\s*(?:FAILURES|ERRORS)!|^\s*(?:Tests|Test Files|Test Suites):?\s+[1-9]\d* failed\b|^=*\s*[1-9]\d* (?:failed|errors?)\b.* in [\d.]+s|\berror TS\d+:|^\s*✖ \d+ problems? \([1-9]\d* error|^test result: FAILED|^--- FAIL:|^FAIL\t|^Failed!\s+-/m;
const GREEN_SUMMARY =
  /^\s*(?:#|ℹ) fail 0\b|^OK \(\d+ tests?\b|^\s*(?:Tests):?\s+(?:\d+ \w+(?:,| \|) )*\d+ passed\b|^=*\s*\d+ passed\b.* in [\d.]+s|^test result: ok\.|^ok\s+\S+\s+[\d.(]|^Passed!\s+-/m;

/** What the check itself printed: its own summary line, never a guess from other words. */
function readSummary(output: string): "passed" | "failed" | null {
  const text = output.replace(/\u001b\[[\d;]*m/g, "").replace(/\r/g, "");
  if (RED_SUMMARY.test(text)) return "failed";
  return GREEN_SUMMARY.test(text) ? "passed" : null;
}

/**
 * "passed" or "failed" from the exit code when it is the check's own. Agents mostly pipe a check into `tail` or `grep`,
 * which hides that code: then the summary in the output decides. null says nothing about the checks.
 */
export function checkOutcome(command: string, failed: boolean, output = ""): "passed" | "failed" | null {
  // The body of a heredoc is text, and quoted text is an argument: neither is a program of its own.
  const plain = command
    .replace(/\\\r?\n/g, " ")
    .replace(/<<-?\s*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\s|$)/g, "$3")
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, (q) => (/\s|[;&|]/.test(q) ? "QUOTED" : q.slice(1, -1)));
  const parts = plain.replace(/\d*>&\d+|&>/g, " ").split(/(&&|\|\||[;|&\n])/);
  const steps = parts.filter((_, i) => i % 2 === 0).map((s) => s.trim().split(/\s+/).filter((w) => !/^\w+=/.test(w)));
  const joins = parts.filter((_, i) => i % 2 === 1);
  while (steps.length > 1 && steps[steps.length - 1].join("") === "") {
    steps.pop();
    joins.pop();
  }
  const last = steps.length - 1;
  const at = steps.findIndex(startsCheck);
  if (at < 0) return null;
  if (failed && startsCheck(steps[last]) && joins[last - 1] !== "|") return "failed";
  // Whatever follows the check must depend on it: `npm test | tail` and `npm test; echo done` succeed either way.
  if (!failed && joins.slice(at).every((j) => j === "&&")) return "passed";
  return readSummary(output);
}

/** How many failures a check reported, or null when its output does not say. */
export function failureCount(output: string): number | null {
  const text = output.replace(/\u001b\[[\d;]*m/g, "");
  const typeErrors = text.match(/\berror TS\d+:/g);
  if (typeErrors) return typeErrors.length;
  const m = /^\s*(?:#|ℹ) fail (\d+)|^\s*Tests:?\s+(\d+) failed|^=*\s*(\d+) failed\b|\bFailures: (\d+)|\((\d+) errors?,|(\d+) failed;/m.exec(text);
  return m ? Number(m.slice(1).find((n) => n !== undefined)) : null;
}
