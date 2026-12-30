// Turns the Markdown report of a review or scan into one self-contained page: every claim is a card that can be
// filtered by its tag and ticked, and the ticked numbers are copied back into the chat. No model writes this HTML.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

export interface ReportClaim {
  number: number;
  tag: string;
  title: string;
  /** False for a line that only names the claim, as in an index. */
  explained: boolean;
}

export interface ReportPage {
  htmlPath: string;
  claims: ReportClaim[];
}

const MARK = "<!-- crowbar report page -->";
const ITEM = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const FENCE = /^\s*(`{3,}|~{3,})/;
// "2. [HIGH] **Title** (`file:1`)", also as a heading ("### 2. [HIGH] Title") or with the bold around the number or the tag.
const CLAIM = /^\s{0,3}(#{1,6}\s+)?(?:\*\*)?(\d{1,4})[.)]\s*(?:\*\*)?\s*(\*\*)?`?\[([^\]\n]{1,40})\]`?(\*\*)?(?!\()\s*(.*)$/;
const COLORS: Record<string, string> = { blocker: "red", high: "orange", medium: "yellow", low: "blue", "fix first": "red", "pry out": "orange", "clean up": "blue" };

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === "";
const isRow = (line: string | undefined): boolean => line !== undefined && line.includes("|");
const isRule = (line: string | undefined): boolean => isRow(line) && /^[\s|:-]+$/.test(line as string) && (line as string).includes("-");

function inline(text: string): string {
  const codes: string[] = [];
  const held = text.replace(/\0/g, "").replace(/(`+)(.+?)\1(?!`)/g, (_m: string, _t: string, code: string) => `\0${codes.push(code) - 1}\0`);
  return escapeHtml(held)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, '<a href="$2" rel="noreferrer">$1</a>')
    .replace(/\0(\d+)\0/g, (_m: string, i: string) => `<code>${escapeHtml(codes[Number(i)].trim())}</code>`);
}

function tableRow(line: string, cell: string): string {
  const cells = line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/);
  return `<tr>${cells.map((c) => `<${cell}>${inline(c.trim().replace(/\\\|/g, "|"))}</${cell}>`).join("")}</tr>`;
}

/** The end of the list item that starts at `start`: its own lines, and what is indented under it. */
function itemEnd(lines: string[], start: number): number {
  const indent = indentOf(lines[start]);
  let end = start + 1;
  let fence = FENCE.exec(lines[start].replace(ITEM, "$3"))?.[1] ?? "";
  for (; end < lines.length; end++) {
    const line = lines[end];
    const mark = FENCE.exec(line)?.[1];
    if (fence) {
      if (mark?.startsWith(fence)) fence = "";
      continue;
    }
    if (isBlank(line)) continue;
    const under = indentOf(line) > indent;
    if (!under && (isBlank(lines[end - 1]) || ITEM.test(line) || HEADING.test(line) || CLAIM.test(line) || mark)) break;
    if (mark) fence = mark;
  }
  while (isBlank(lines[end - 1])) end--;
  return end;
}

/** The end of a claim: as a list item, or with its bullets not indented, as reports write them when the number is bold. */
function claimEnd(lines: string[], start: number): number {
  let end = itemEnd(lines, start);
  if (end > start + 1) return end;
  const skipBlank = (i: number): number => {
    while (i < lines.length && isBlank(lines[i])) i++;
    return i;
  };
  // After a blank line only a bold number takes them: under a plain one they may be the next section.
  let next = lines[start].trimStart().startsWith("**") ? skipBlank(end) : end;
  while (/^\s*[-*+]\s/.test(lines[next] ?? "")) {
    end = itemEnd(lines, next);
    next = skipBlank(end);
  }
  return end;
}

function dedent(lines: string[]): string[] {
  const width = Math.min(...lines.filter((l) => !isBlank(l)).map(indentOf));
  return lines.map((l) => l.slice(Math.min(width, indentOf(l))));
}

class Renderer {
  claims: ReportClaim[] = [];

  render(lines: string[], top = false): string {
    const out: string[] = [];
    for (let i = 0; i < lines.length; ) {
      const line = lines[i];
      if (isBlank(line)) {
        i++;
        continue;
      }
      const claim = top ? CLAIM.exec(line) : null;
      // The index names each claim again: only the first use of a number is the claim itself.
      if (claim && !this.claims.some((c) => c.number === Number(claim[2]))) {
        const end = claim[1] ? this.sectionEnd(lines, i, claim[1].trim().length) : claimEnd(lines, i);
        out.push(this.claim(claim, lines.slice(i + 1, end)));
        i = end;
        continue;
      }
      const fence = FENCE.exec(line)?.[1];
      if (fence) {
        let end = i + 1;
        while (end < lines.length && !FENCE.exec(lines[end])?.[1].startsWith(fence)) end++;
        out.push(`<pre><code>${escapeHtml(dedent(lines.slice(i + 1, end).concat("")).join("\n").trimEnd())}</code></pre>`);
        i = end + 1;
        continue;
      }
      const heading = HEADING.exec(line);
      if (heading) {
        out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
        i++;
        continue;
      }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
        out.push("<hr>");
        i++;
        continue;
      }
      if (isRow(line) && isRule(lines[i + 1])) {
        let end = i + 2;
        while (isRow(lines[end]) && !isBlank(lines[end])) end++;
        const body = lines.slice(i + 2, end).map((l) => tableRow(l, "td"));
        out.push(`<div class="table"><table><thead>${tableRow(line, "th")}</thead><tbody>${body.join("")}</tbody></table></div>`);
        i = end;
        continue;
      }
      if (/^\s*>/.test(line)) {
        let end = i;
        while (/^\s*>/.test(lines[end] ?? "")) end++;
        out.push(`<blockquote>${this.render(lines.slice(i, end).map((l) => l.replace(/^\s*>\s?/, "")))}</blockquote>`);
        i = end;
        continue;
      }
      const item = ITEM.exec(line);
      if (item) {
        const end = itemEnd(lines, i);
        const rest = lines.slice(i + 1, end);
        const number = parseInt(item[2], 10);
        const list = Number.isNaN(number) ? "ul" : "ol";
        const body = this.render([item[3], ...(rest.length ? dedent(rest) : [])]);
        const li = `<li${list === "ol" ? ` value="${number}"` : ""}>${body}</li></${list}>`;
        const last = out[out.length - 1];
        if (last?.startsWith(`<${list}>`)) out[out.length - 1] = last.slice(0, -`</${list}>`.length) + li;
        else out.push(`<${list}>${li}`);
        i = end;
        continue;
      }
      let end = i + 1;
      while (end < lines.length && !isBlank(lines[end]) && !ITEM.test(lines[end]) && !HEADING.test(lines[end]) && !FENCE.test(lines[end]) && !(top && CLAIM.test(lines[end]))) end++;
      out.push(`<p>${lines.slice(i, end).map((l) => inline(l.trim())).join("<br>")}</p>`);
      i = end;
    }
    return out.join("\n");
  }

  private sectionEnd(lines: string[], start: number, level: number): number {
    let end = start + 1;
    for (let fenced = false; end < lines.length; end++) {
      if (FENCE.test(lines[end])) fenced = !fenced;
      const heading = fenced ? null : HEADING.exec(lines[end]);
      if (heading && heading[1].length <= level) break;
    }
    return end;
  }

  private claim(m: RegExpExecArray, rest: string[]): string {
    const number = Number(m[2]);
    const tag = m[4].trim();
    let title = m[6].trim();
    // An opening ** before the tag closes inside the title.
    if ((title.split("**").length - 1) % 2 === 1) title = title.replace("**", "");
    const explained = rest.some((l) => !isBlank(l));
    this.claims.push({ number, tag, title: title.replace(/\*\*|`/g, ""), explained });
    const body = explained ? this.render(dedent(rest)) : "";
    const color = COLORS[tag.toLowerCase()] ?? "gray";
    return (
      `<article class="claim ${color}" id="claim-${number}" data-tag="${escapeHtml(tag)}">` +
      `<label><input type="checkbox" value="${number}"><span class="n">${number}</span> <span class="tag">${escapeHtml(tag)}</span> <span class="title">${inline(title)}</span></label>` +
      `${body}</article>`
    );
  }
}

const CSS = `
:root{color-scheme:light dark;--bg:#fafaf9;--card:#fff;--ink:#1c1917;--soft:#57534e;--line:#e0ddd9;--code:#f1efec;--red:#b91c1c;--orange:#b45309;--yellow:#7a6200;--blue:#1d5fa8;--gray:#57534e}
@media(prefers-color-scheme:dark){:root{--bg:#171614;--card:#211f1d;--ink:#ebe8e4;--soft:#a8a29e;--line:#3a3733;--code:#2d2a27;--red:#f98080;--orange:#f5a04a;--yellow:#e0c040;--blue:#7db8f5;--gray:#a8a29e}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 system-ui,sans-serif}
main{max-width:60rem;margin:0 auto;padding:1.5rem 1rem 7rem;overflow-wrap:anywhere}
h1{font-size:1.6rem;line-height:1.3}h2{font-size:1.25rem;margin-top:2.2rem}h3{font-size:1.05rem;margin-top:1.6rem}
code{background:var(--code);border-radius:4px;padding:.1em .3em;font:.88em ui-monospace,Consolas,monospace}
pre{background:var(--code);border-radius:6px;padding:.8rem;overflow-x:auto;overflow-wrap:normal}pre code{padding:0;background:none}
a{color:var(--blue)}blockquote{margin:1rem 0;padding-left:1rem;border-left:3px solid var(--line);color:var(--soft)}
.table{overflow-x:auto}table{border-collapse:collapse}th,td{border:1px solid var(--line);padding:.35rem .6rem;text-align:left;vertical-align:top}
li>p{margin:.2rem 0}ul,ol{padding-left:1.4rem}
nav{position:sticky;top:0;z-index:1;display:flex;flex-wrap:wrap;gap:.5rem;padding:.7rem 0;background:var(--bg);border-bottom:1px solid var(--line)}
button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:.3rem .75rem;cursor:pointer}
button[aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.claim{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:.8rem 1rem;margin:.8rem 0;scroll-margin-top:4rem}
.claim label{display:block;cursor:pointer;line-height:1.5}.claim label input{width:1.05rem;height:1.05rem;margin:0 .5rem 0 0;vertical-align:-.15em}
.claim ul{margin:.6rem 0 0}.claim:has(input:checked){border-color:var(--blue);box-shadow:0 0 0 1px var(--blue)}
.n{font-weight:700}.tag{font-size:.78rem;font-weight:700;border:1px solid;border-radius:4px;padding:.05rem .4rem;white-space:nowrap}.title{font-weight:600}
.red .tag{color:var(--red)}.orange .tag{color:var(--orange)}.yellow .tag{color:var(--yellow)}.blue .tag{color:var(--blue)}.gray .tag{color:var(--gray)}
footer{position:fixed;inset:auto 0 0;background:var(--card);border-top:1px solid var(--line);padding:.7rem 1rem}
footer div{max-width:58rem;margin:0 auto;display:flex;gap:.6rem;align-items:center}
footer input{flex:1;min-width:0;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:6px;padding:.3rem .6rem}
[hidden]{display:none!important}
@media print{nav,footer{display:none}}
`;

const SCRIPT = `
const claims=[...document.querySelectorAll(".claim")],boxes=claims.map(c=>c.querySelector("input"));
const text=document.getElementById("text"),copy=document.getElementById("copy"),all=document.getElementById("all");
const shown=()=>boxes.filter((b,i)=>!claims[i].hidden);
function update(){const n=boxes.filter(b=>b.checked).map(b=>b.value);text.value=n.length?"Fix "+n.join(", "):"";copy.disabled=!n.length;copy.textContent="Copy";
all.textContent=shown().length&&shown().every(b=>b.checked)?"Clear shown":"Tick shown"}
document.querySelector("nav").addEventListener("click",e=>{const b=e.target.closest("button[data-filter]");if(!b)return;
document.querySelectorAll("button[data-filter]").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));
claims.forEach(c=>{c.hidden=b.dataset.filter!==""&&c.dataset.tag!==b.dataset.filter});update()});
all.addEventListener("click",()=>{const s=shown(),on=!s.every(b=>b.checked);s.forEach(b=>{b.checked=on});update()});
document.addEventListener("change",update);
copy.addEventListener("click",async()=>{try{await navigator.clipboard.writeText(text.value)}catch{text.select();document.execCommand("copy")}copy.textContent="Copied"});
update();
`;

const sha = (s: string): string => `'sha256-${crypto.createHash("sha256").update(s).digest("base64")}'`;

export function renderReport(markdown: string): { html: string; claims: ReportClaim[] } {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r?\n/);
  const renderer = new Renderer();
  const body = renderer.render(lines, true);
  const { claims } = renderer;
  const heading = lines.map((l) => HEADING.exec(l)).find(Boolean);
  const title = heading ? heading[2].replace(/\*\*|`/g, "") : "Crowbar report";
  const tags = [...new Set(claims.map((c) => c.tag))];
  const filter = (tag: string, label: string, count: number): string =>
    `<button type="button" data-filter="${escapeHtml(tag)}" aria-pressed="${tag === ""}">${escapeHtml(label)} ${count}</button>`;
  const nav = claims.length
    ? `<nav aria-label="Filter">${filter("", "All", claims.length)}${tags.map((t) => filter(t, t, claims.filter((c) => c.tag === t).length)).join("")}<button type="button" id="all">Tick shown</button></nav>`
    : "";
  const footer = claims.length
    ? `<footer><div><input id="text" readonly aria-label="Message to paste into the chat" placeholder="Tick the claims to fix, then paste this into the chat"><button type="button" id="copy" disabled>Copy</button></div></footer><script>${SCRIPT}</script>`
    : "";
  // The report quotes code under review, so the page may run nothing but the script above and load nothing.
  const csp = `default-src 'none'; style-src ${sha(CSS)}; script-src ${sha(SCRIPT)}; base-uri 'none'; form-action 'none'`;
  const html = `<!DOCTYPE html>
${MARK}
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${escapeHtml(title)}</title><style>${CSS}</style></head>
<body><main>${nav}
${body}
</main>${footer}</body></html>
`;
  return { html, claims };
}

/** A review or scan report, not another numbered list: a claim names its file and says more below its title. */
export function isReport(markdown: string): boolean {
  return renderReport(markdown).claims.some((c) => c.explained && /[\w)\]]\.\w+:\d+/.test(c.title));
}

export function writeReportPage(file: string): ReportPage {
  const source = path.resolve(file);
  if (!/\.md$/i.test(source)) throw new Error(`Give a Markdown report (.md), not ${file}`);
  const htmlPath = source.replace(/\.md$/i, ".html");
  if (fs.existsSync(htmlPath) && !fs.readFileSync(htmlPath, "utf8").includes(MARK)) {
    throw new Error(`${htmlPath} exists and is not a report page: save the report under another name`);
  }
  const { html, claims } = renderReport(fs.readFileSync(source, "utf8"));
  fs.writeFileSync(htmlPath, html, "utf8");
  return { htmlPath, claims };
}

/** Opens the page in the default browser, and says whether it tried: not over SSH, in CI or without a screen. */
export function openPage(htmlPath: string, env: NodeJS.ProcessEnv = process.env, platform: string = process.platform): boolean {
  if (env.CROWBAR_NO_OPEN || env.CI || env.SSH_CONNECTION) return false;
  const screen = platform === "win32" || platform === "darwin" || Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
  if (!screen) return false;
  const command = platform === "win32" ? "explorer.exe" : platform === "darwin" ? "open" : "xdg-open";
  const child = spawn(command, [htmlPath], { detached: true, stdio: "ignore" });
  child.on("error", () => {});
  child.unref();
  return true;
}
