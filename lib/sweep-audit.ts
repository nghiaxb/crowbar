import path from "node:path";
import { normalizeSlashes, searchRepoLines } from "./git.ts";
import type { SweepAuditResult, SweepCategory, SweepHit } from "./types.ts";

export function tokenizeIdentifier(term: string): string[] {
  const parts = term.trim().split(/[-_.\s/]+/).filter(Boolean);
  const tokens: string[] = [];
  for (const part of parts) {
    if (/^[A-Z0-9]+$/.test(part) || /^[a-z0-9]+$/.test(part)) {
      tokens.push(part.toLowerCase());
      continue;
    }
    const matches = part.match(/[A-Z]+[0-9]*(?=[A-Z][a-z]|$)|[A-Z]?[a-z]+[0-9]*|[0-9]+/g);
    if (matches) {
      for (const m of matches) tokens.push(m.toLowerCase());
    } else {
      tokens.push(part.toLowerCase());
    }
  }
  return tokens;
}

function capitalize(word: string): string {
  return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : "";
}

export function expandIdentifierVariants(term: string): string[] {
  const tokens = tokenizeIdentifier(term);
  if (tokens.length === 0) return [];
  if (tokens.length === 1) {
    const t = tokens[0];
    return [...new Set([t, capitalize(t), t.toUpperCase()])];
  }
  const camel = tokens[0] + tokens.slice(1).map(capitalize).join("");
  const pascal = tokens.map(capitalize).join("");
  const snake = tokens.join("_");
  const scream = snake.toUpperCase();
  const kebab = tokens.join("-");
  const dot = tokens.join(".");
  return [...new Set([camel, pascal, snake, scream, kebab, dot])];
}

export function classifySweepHit(
  file: string,
  lineText: string,
  variants: string[]
): { category: SweepCategory; reason?: string } {
  const norm = normalizeSlashes(file);
  const base = path.basename(norm).toLowerCase();
  const tokens = tokenizeIdentifier(variants[0] || "");
  const kebab = tokens.join("-");

  if (/(^|\/)(migrations?|alembic\/versions|prisma\/migrations|drizzle)\//i.test(norm)) {
    return { category: "externalContracts", reason: "database migration" };
  }
  if (/\.(proto|graphql|gql)$/i.test(norm) || /(^|\/)(openapi|swagger)\.(ya?ml|json)$/i.test(norm) || /(^|\/)schema\.(prisma|sql)$/i.test(norm)) {
    return { category: "externalContracts", reason: "API or DB schema contract" };
  }
  if (/(^|\/)\.env(\.|$)/i.test(norm)) {
    return { category: "externalContracts", reason: "environment variable file" };
  }
  if (base === "package.json" && /"(exports|bin|main|types)"/.test(lineText)) {
    return { category: "externalContracts", reason: "package public entrypoint" };
  }
  if (/\b(process\.env|os\.environ|os\.Getenv|env::var|ENV\[|Deno\.env)\b/.test(lineText)) {
    return { category: "externalContracts", reason: "environment variable read" };
  }
  if (kebab) {
    const escapedKebab = kebab.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`(^|[^a-zA-Z0-9])--${escapedKebab}(?![a-zA-Z0-9-])`, "i").test(lineText)) {
      return { category: "externalContracts", reason: "CLI flag" };
    }
    if (new RegExp(`(^|[^a-zA-Z0-9])x-${escapedKebab}(?![a-zA-Z0-9-])`, "i").test(lineText)) {
      return { category: "externalContracts", reason: "HTTP header" };
    }
  }

  if (/\.(md|mdx|rst|txt|adoc)$/i.test(norm) || /(^|\/)(docs?|memory)\//i.test(norm) || /\.(json|ya?ml|toml|ini)$/i.test(norm)) {
    return { category: "docsAndConfig" };
  }

  return { category: "internal" };
}

export function sweepAudit(opts: { term: string; cwd?: string }): SweepAuditResult {
  const cwd = path.resolve(opts.cwd || process.cwd());
  const variants = expandIdentifierVariants(opts.term);
  const rawHits = searchRepoLines(cwd, variants);

  const internal: SweepHit[] = [];
  const docsAndConfig: SweepHit[] = [];
  const externalContracts: SweepHit[] = [];

  for (const h of rawHits) {
    const matchedVariant = variants.find((v) => h.text.includes(v)) || variants[0] || opts.term;
    const { category, reason } = classifySweepHit(h.file, h.text, variants);
    const entry: SweepHit = {
      file: h.file,
      line: h.line,
      text: h.text.trim().slice(0, 200),
      matchedVariant,
      category,
      ...(reason ? { contractReason: reason } : {}),
    };
    if (category === "externalContracts") externalContracts.push(entry);
    else if (category === "docsAndConfig") docsAndConfig.push(entry);
    else internal.push(entry);
  }

  return {
    term: opts.term,
    variants,
    internal,
    docsAndConfig,
    externalContracts,
    totalHits: internal.length + docsAndConfig.length + externalContracts.length,
  };
}
