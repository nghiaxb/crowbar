// Turns the Markdown report of a review or scan into one self-contained page: every claim is a card that can be
// filtered by its tag and ticked, and the ticked numbers are copied back into the chat. No model writes this HTML.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isOn } from "./settings.ts";

export interface ReportClaim {
  number: number;
  tag: string;
  title: string;
  /** False for a line that only names the claim, as in an index. */
  explained: boolean;
  /** True for a claim that the report gives as a row of a table. */
  row: boolean;
  /** The first "file:line" of its title, else of its text, or "". */
  place: string;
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
const COLORS: Record<string, string> = { blocker: "top", high: "high", medium: "mid", low: "low", "fix first": "top", "pry out": "high", "clean up": "low" };
/** From this many claims on, the page opens with a list of their titles to scan and jump from. */
const LIST_FROM = 4;
/** From this many claims on, a finished report opens in the browser. */
const OPEN_FROM = 10;
/** What the user can answer to a ticked claim, in the order of the copied message; the first is the default. */
const ANSWERS = ["Fix", "Explain", "Not a bug"];
/** The place at the end of a rendered title: "(<code>file:1</code>)" or ": <code>file:1</code>". */
const PLACE = /\s*(?:\((?:[^()<]*<code>[^<]*<\/code>)+[^()<]*\)|[:–—-]\s*<code>[^<]*<\/code>)\s*$/;
const FILE_LINE = /[A-Za-z_.][\w./\\-]*(?::\d+|#L\d+)/;
const LEVELS = new Set([...Object.keys(COLORS), "info"]);
/** A level where prose may stand too, so only as reports spell it: "High-level view" names none. */
const LEVEL = /\b(BLOCKER|HIGH|MEDIUM|LOW|INFO|Fix first|Pry out|Clean up)\b/;
const LEVEL_FIRST = new RegExp(`^[\\[*\`]*${LEVEL.source}(?:[\\]*\`]+:?|:)\\s*`);

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string | undefined): boolean => line === undefined || line.trim() === "";
const isRow = (line: string | undefined): boolean => line !== undefined && line.includes("|");
const cellsOf = (line: string): string[] => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const isRule = (line: string | undefined): boolean => isRow(line) && /^[\s|:-]+$/.test(line as string) && (line as string).includes("-");

function inline(text: string): string {
  const codes: string[] = [];
  const held = text.replace(/\0/g, "").replace(/(`+)(.+?)\1(?!`)/g, (_m: string, _t: string, code: string) => `\0${codes.push(code) - 1}\0`);
  return escapeHtml(held)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^\s)]+)\)/g, '<a href="$2" rel="noreferrer">$1</a>')
    // A link to a local file does not open from the page: its label stays.
    .replace(/\[([^\]]+)\]\((?!https?:)[^\s)]+\)/g, "$1")
    .replace(/\0(\d+)\0/g, (_m: string, i: string) => `<code>${escapeHtml(codes[Number(i)].trim())}</code>`);
}

function tableRow(line: string, cell: string): string {
  return `<tr>${cellsOf(line).map((c) => `<${cell}>${inline(c)}</${cell}>`).join("")}</tr>`;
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
  // After a blank line only a bold number takes them: under a plain one they may be the next section.
  const skipBlank = (i: number): number => {
    while (i < lines.length && isBlank(lines[i])) i++;
    return i;
  };
  let next = lines[start].trimStart().startsWith("**") ? skipBlank(end) : end;
  while (/^\s*[-*+]\s/.test(lines[next] ?? "")) {
    end = itemEnd(lines, next);
    // A blank line ends the claim, since the verdict may follow, unless it only closes a table or code in the bullet.
    next = lines.slice(next, end).some(isBlank) ? skipBlank(end) : end;
  }
  return end;
}

function dedent(lines: string[]): string[] {
  const width = Math.min(...lines.filter((l) => !isBlank(l)).map(indentOf));
  return lines.map((l) => l.slice(Math.min(width, indentOf(l))));
}

class Renderer {
  claims: ReportClaim[] = [];
  private entries: string[] = [];

  render(lines: string[], top = false): string {
    const out: string[] = [];
    const explained = top ? this.explainedTags(lines) : new Map<number, string>();
    // The list of claims goes after the title and what opens the report: before its second heading or its first claim.
    let listAt = -1;
    let headings = 0;
    for (let i = 0; i < lines.length; ) {
      const line = lines[i];
      if (isBlank(line)) {
        i++;
        continue;
      }
      const claim = top ? CLAIM.exec(line) : null;
      const claimStop = claim ? this.endOf(lines, i, claim) : i;
      // An index or an opening list names a claim too: the one with an explanation is the claim itself.
      const isClaim = claim && !this.claims.some((c) => c.number === Number(claim[2])) && (claimStop > i + 1 || !explained.has(Number(claim[2])));
      if (claim && isClaim) {
        if (listAt < 0) listAt = out.length;
        let title = claim[6].trim();
        // An opening ** before the tag closes inside the title.
        if ((title.split("**").length - 1) % 2 === 1) title = title.replace("**", "");
        out.push(this.claim(Number(claim[2]), claim[4].trim(), title, lines.slice(i + 1, claimStop)));
        i = claimStop;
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
        if (headings++ === 1 && listAt < 0) listAt = out.length;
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
        const rows = top ? this.claimRows(lines, i, end, explained) : [];
        if (rows.length) {
          if (listAt < 0) listAt = out.length;
          out.push(...rows.map((c) => this.claim(c.number, c.tag, c.title, c.rest, true)));
          i = end;
          continue;
        }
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
        let body = this.render([item[3], ...(rest.length ? dedent(rest) : [])]);
        // A line of an index leads to its claim.
        const named = claim ? (this.claims.find((c) => c.number === Number(claim[2]))?.tag ?? explained.get(Number(claim[2]))) : undefined;
        if (claim && named?.toLowerCase() === claim[4].trim().toLowerCase() && !rest.length && !body.includes("<a ")) {
          body = `<a href="#claim-${Number(claim[2])}">${body.replace(/^<p>|<\/p>$/g, "")}</a>`;
        }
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
    if (top && this.claims.length >= LIST_FROM) {
      out.splice(listAt, 0, `<ol class="list" aria-label="Claims">${this.entries.join("")}</ol>`);
      this.dropIndex(out);
    }
    return out.join("\n");
  }

  /**
   * The claims of the table at `start`, when each of its rows is one: a number no other claim has, and a level, in the row
   * or in the label above the table. Any other table, such as a summary or the requirements, stays a table.
   */
  private claimRows(lines: string[], start: number, end: number, explained: Map<number, string>): { number: number; tag: string; title: string; rest: string[] }[] {
    let at = start - 1;
    while (at >= 0 && !HEADING.test(lines[at]) && !/^\s*\*\*[^*]+\*\*:?\s*$/.test(lines[at])) at--;
    const above = LEVEL.exec(lines[at] ?? "")?.[1];
    const names = cellsOf(lines[start]);
    const seen = new Set([...explained.keys(), ...this.claims.map((c) => c.number)]);
    const rows = [];
    for (const line of lines.slice(start + 2, end)) {
      const cells = cellsOf(line);
      const number = /^\**(\d{1,4})[.)]?\**$/.exec(cells[0])?.[1];
      const plain = cells.map((c) => c.replace(/[[\]*`]/g, "").trim());
      const levelAt = plain.findIndex((c) => LEVELS.has(c.toLowerCase()));
      const fields = cells.map((text, i) => ({ name: names[i], text })).filter((f, i) => i > 0 && i !== levelAt && f.text);
      const first = LEVEL_FIRST.exec(fields[0]?.text ?? "");
      const tag = levelAt > 0 ? plain[levelAt] : first?.[1] ?? above;
      if (!number || !tag || !fields.length || seen.has(Number(number))) return [];
      seen.add(Number(number));
      const title = levelAt > 0 || !first ? fields[0].text : fields[0].text.slice(first[0].length);
      rows.push({ number: Number(number), tag, title, rest: fields.slice(1).map((f) => (f.name ? `- **${f.name.replace(/\*\*/g, "")}:** ${f.text}` : `- ${f.text}`)) });
    }
    return rows;
  }

  /** The report's own index is for the chat: here the list above replaces it, and its heading when nothing else is under it. Claims in a table need no line in it. */
  private dropIndex(blocks: string[]): void {
    const at = blocks.findIndex((b) => /^<ol>(<li value="\d+"><a href="#claim-\d+">.*<\/a><\/li>)+<\/ol>$/.test(b) && new Set(b.match(/href="#claim-\d+"/g)).size >= this.claims.filter((c) => !c.row).length);
    if (at < 0) return;
    const before = blocks[at - 1] ?? "";
    // A bold line that ends in a colon only introduces the index; a heading may have more under it.
    const alone = /^<p><strong>[^<]*(:<\/strong>|<\/strong>:)<\/p>$/.test(before) || (/^<h[2-6]>/.test(before) && /^<h[1-6]>|^$/.test(blocks[at + 1] ?? ""));
    blocks.splice(alone ? at - 1 : at, alone ? 2 : 1);
  }

  private endOf(lines: string[], i: number, claim: RegExpExecArray): number {
    return claim[1] ? this.sectionEnd(lines, i, claim[1].trim().length) : claimEnd(lines, i);
  }

  private explainedTags(lines: string[]): Map<number, string> {
    const tags = new Map<number, string>();
    for (let i = 0; i < lines.length; ) {
      const claim = CLAIM.exec(lines[i]);
      const end = claim ? this.endOf(lines, i, claim) : i + 1;
      if (claim && end > i + 1 && !tags.has(Number(claim[2]))) tags.set(Number(claim[2]), claim[4].trim());
      i = end;
    }
    return tags;
  }

  private sectionEnd(lines: string[], start: number, level: number): number {
    let end = start + 1;
    for (let fenced = false; end < lines.length; end++) {
      if (FENCE.test(lines[end])) fenced = !fenced;
      const heading = fenced ? null : HEADING.exec(lines[end]);
      if (heading && heading[1].length <= level) break;
    }
    while (isBlank(lines[end - 1])) end--;
    return end;
  }

  private claim(number: number, tag: string, title: string, rest: string[], row = false): string {
    const explained = rest.some((l) => !isBlank(l));
    const place = FILE_LINE.exec(title)?.[0] ?? FILE_LINE.exec(rest.join("\n"))?.[0] ?? "";
    this.claims.push({ number, tag, title: title.replace(/\*\*|`/g, ""), explained, row, place });
    const body = explained ? this.render(dedent(rest)) : "";
    const color = COLORS[tag.toLowerCase()] ?? "other";
    const key = escapeHtml(tag.toLowerCase());
    const line = `<span class="n">${number}</span> <span class="tag">${escapeHtml(tag)}</span> <span class="title">${inline(title)}</span>`;
    const name = inline(title).replace(/<\/?a\b[^>]*>/g, "").replace(PLACE, '<span class="place">$&</span>');
    this.entries.push(
      `<li class="${color}" data-tag="${key}"><input type="checkbox" aria-label="${number}">` +
      `<a href="#claim-${number}"><span class="n">${number}</span> <span class="tag">${escapeHtml(tag)}</span> <span class="title">${name}</span></a></li>`,
    );
    return (
      `<article class="claim ${color}" id="claim-${number}" data-tag="${key}">` +
      `<label><input type="checkbox" value="${number}">${line}</label>` +
      `<div class="reply" lang="en" hidden><select aria-label="Answer to claim ${number}">${ANSWERS.map((a) => `<option>${a}</option>`).join("")}</select>` +
      `<input type="text" aria-label="Note on claim ${number}" placeholder="Note for the agent (optional)"></div>` +
      `${body}</article>`
    );
  }
}

const CSS = `
/* The logo's colours: cream paper, charcoal overalls, and the orange of the hoodie for what is selected and for Copy. */
:root{color-scheme:light dark;--bg:#f6f4e9;--card:#fffefa;--ink:#26292c;--soft:#5b5b55;--line:#ddd8c6;--edge:#86826f;--code:#eeeadb;--accent:#d9661a;--link:#94430c;--red:#b3261e;--fill:#b3261e;--on-fill:#fff;--mid:#765b00;--low:#2b5f94}
@media(prefers-color-scheme:dark){:root{--bg:#1a1c1e;--card:#26292c;--ink:#f1eee3;--soft:#b3b1a8;--line:#3d4145;--edge:#8b8d8c;--code:#34383c;--accent:#e8792b;--link:#f0a468;--red:#ff8f85;--fill:#ff8f85;--on-fill:#26292c;--mid:#e5c04d;--low:#8fc0ee}}
aside{color-scheme:dark;--bg:#1a1c1e;--card:#26292c;--ink:#f1eee3;--soft:#b3b1a8;--line:#3d4145;--edge:#8b8d8c;--code:#34383c;--accent:#e8792b;--link:#f0a468;--red:#ff8f85;--fill:#ff8f85;--on-fill:#26292c;--mid:#e5c04d;--low:#8fc0ee}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 system-ui,sans-serif}
main{max-width:52rem;margin:0 auto;padding:1.5rem 1rem 7rem;overflow-wrap:anywhere}
h1{font-size:1.6rem;line-height:1.3}h2{font-size:1.25rem;margin-top:2.2rem}h3{font-size:1.05rem;margin-top:1.6rem}
code{background:var(--code);border-radius:4px;padding:.1em .3em;font:.88em ui-monospace,Consolas,monospace}
pre{background:var(--code);border-radius:6px;padding:.8rem;overflow-x:auto;overflow-wrap:normal}pre code{padding:0;background:none}
a{color:var(--link)}blockquote{margin:1rem 0;padding-left:1rem;border-left:3px solid var(--line);color:var(--soft)}
.table{overflow-x:auto}table{border-collapse:collapse}th,td{border:1px solid var(--line);padding:.35rem .6rem;text-align:left;vertical-align:top}
p{max-width:75ch}li>p{margin:.2rem 0}ul,ol{padding-left:1.4rem}
.bar{position:sticky;top:0;z-index:1;display:flex;flex-wrap:wrap;justify-content:space-between;gap:.5rem 1.5rem;padding:.7rem 0;background:var(--bg);border-bottom:1px solid var(--line)}
.bar div{display:flex;flex-wrap:wrap;gap:.5rem}
button{font:inherit;color:inherit;white-space:nowrap;background:var(--card);border:1px solid var(--edge);border-radius:6px;padding:.3rem .75rem;cursor:pointer}
button[aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}button:disabled{opacity:.5;cursor:default}button:hover:enabled:not([aria-pressed=true]){background:var(--code)}
#copy:enabled{background:var(--accent);border-color:var(--accent);color:#1b1d1f;font-weight:600}#copy:hover:enabled{background:#f08a3f;border-color:#f08a3f}input[type=checkbox]{accent-color:var(--accent)}
:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.list{list-style:none;display:grid;grid-template-columns:auto auto fit-content(7rem) minmax(0,1fr);align-content:start;column-gap:.5rem;margin:1.2rem 0;padding:.4rem;background:var(--card);border:1px solid var(--line);border-radius:8px}
.list li,.list a{display:grid;grid-template-columns:subgrid;align-items:baseline}.list li{grid-column:1/-1;padding:0 .5rem;border-radius:4px}.list a{grid-column:2/-1;padding:.25rem 0;color:inherit;text-decoration:none}
.list li:hover,.list li:has([aria-current]){background:var(--code)}.list li:has([aria-current]){box-shadow:inset 0 0 0 1px var(--edge)}.list input{width:1.05rem;height:1.05rem;margin:0;align-self:start;margin-top:.5rem;cursor:pointer}
.list .title{font-weight:400;line-height:1.45}.list strong{font-weight:inherit}.list .tag{justify-self:start;white-space:normal}.list .n{text-align:right;font-variant-numeric:tabular-nums}
.claim{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:.8rem 1rem;margin:.8rem 0}.claim:target{border-color:var(--ink)}
.claim label{display:block;cursor:pointer;line-height:1.5}.claim label input{width:1.05rem;height:1.05rem;margin:0 .5rem 0 0;vertical-align:-.15em}
.reply{display:flex;gap:.5rem;margin:.6rem 0 0}.reply select,.reply input{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--edge);border-radius:6px;padding:.25rem .5rem}.reply input{flex:1;min-width:0}.reply input::placeholder{color:var(--soft);opacity:1}
.claim ul{margin:.6rem 0 0}.claim:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
.n{font-weight:700}.tag{font-size:.78rem;font-weight:700;border:1px solid;border-radius:4px;padding:.05rem .4rem;white-space:nowrap}.title{font-weight:600}
.top .tag{color:var(--on-fill);background:var(--fill);border-color:var(--fill)}.high .tag{color:var(--red)}.mid .tag{color:var(--mid)}.low .tag{color:var(--low)}.other .tag{color:var(--soft)}
footer{position:fixed;inset:auto 0 0;background:var(--card);border-top:1px solid var(--line);padding:.7rem 1rem}
footer div{max-width:50rem;margin:0 auto;display:flex;flex-wrap:wrap;gap:.6rem;align-items:center}#status{color:var(--soft);font-variant-numeric:tabular-nums}
footer textarea{display:block;resize:none;max-height:10.5rem;overflow-y:auto;flex:1 1 14rem;min-width:0;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--edge);border-radius:6px;padding:.3rem .6rem}footer textarea::placeholder{color:var(--soft);opacity:1}
.split{display:grid;grid-template-columns:clamp(22rem,26vw,28rem) minmax(0,1fr)}.split main{width:100%;padding:1.5rem 2rem 4rem}.split main>:first-child{margin-top:0}
aside{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;overflow-y:auto;background:var(--card);color:var(--ink);overflow-wrap:anywhere}
.brand{display:flex;align-items:center;gap:.6rem;padding:.8rem 1rem 0;font-weight:700;font-size:1.05rem}.brand img{width:2.25rem;height:2.25rem;border-radius:50%}
@media(prefers-color-scheme:dark){aside{border-right:1px solid var(--line)}}
aside .bar{position:static;padding:.8rem 1rem;background:none}aside .bar button{font-size:.87rem;padding:.25rem .6rem}aside .bar,aside .bar div{gap:.4rem}aside .list{flex:1;min-height:8rem;overflow-y:auto;margin:0;padding:.5rem;background:none;border:0;border-radius:0}aside .place{display:none}
aside footer{position:static;padding:.8rem 1rem}aside footer textarea,aside #status{flex:1 1 100%}aside #status{min-height:1.6em}
.skip{position:absolute;left:-99rem}.skip:focus{left:1rem;top:.5rem;z-index:2;background:var(--card);padding:.3rem .75rem}main:focus{outline:0}
[hidden]{display:none!important}
@media(forced-colors:active){.list li:has([aria-current]){outline:1px solid Highlight}button[aria-pressed=true]{forced-color-adjust:none;background:Highlight;color:HighlightText;border-color:Highlight}}
@media print{.bar,aside,footer{display:none}.split{display:block}}
`;

const SCRIPT = `
const $=id=>document.getElementById(id),claims=[...document.querySelectorAll(".claim")],boxes=claims.map(c=>c.querySelector("input")),replies=claims.map(c=>c.querySelector(".reply"));
const main=document.querySelector("main"),bar=$("bar"),list=document.querySelector(".list"),filters=[...document.querySelectorAll("button[data-filter]")];
const side=$("side"),footer=document.querySelector("footer"),wide=matchMedia("(min-width:1100px)"),home=list&&list.previousElementSibling;
const entries=list?[...list.children]:[],picks=entries.map(e=>e.firstChild),links=entries.map(e=>e.lastChild),text=$("text"),copy=$("copy"),all=$("all"),none=$("none"),status=$("status");
let filter="";
let split=false;
const shown=()=>boxes.filter((b,i)=>!claims[i].hidden);
// The claim being read: the first one that shows below the bar.
const edge=()=>split?0:bar.getBoundingClientRect().bottom;
const reading=()=>claims.find(c=>!c.hidden&&c.getBoundingClientRect().bottom>edge()+8);
// One line for the claims with the same answer and no note, then one for each note.
const message=()=>${JSON.stringify(ANSWERS)}.flatMap(answer=>{const plain=[],noted=[];
boxes.forEach((b,i)=>{if(!b.checked||replies[i].firstChild.value!==answer)return;
const note=replies[i].lastChild.value.trim();if(note)noted.push(answer+" "+b.value+": "+note);else plain.push(b.value)});
return [...(plain.length?[answer+" "+plain.join(", ")]:[]),...noted]}).join("\\n");
function update(note){const on=boxes.filter(b=>b.checked),s=shown(),away=on.filter(b=>!s.includes(b)).length,parts=[];
replies.forEach((r,i)=>{r.hidden=!boxes[i].checked});picks.forEach((p,i)=>{p.checked=boxes[i].checked});text.value=message();fit();copy.disabled=none.disabled=!on.length;
all.textContent=(s.every(b=>b.checked)?"Unselect ":"Select ")+(filter?"shown":"all");
if(filter)parts.push(s.length+" of "+boxes.length+" shown");
if(on.length)parts.push(on.length+" selected"+(away?", "+away+" hidden":""));
if(note)parts.push(note);status.textContent=parts.join(" · ")}
function hideEmptyHeadings(){const blocks=[...main.children],level=e=>/^H[2-6]$/.test(e.tagName)?+e.tagName[1]:e.tagName==="H1"?1:9;
blocks.forEach((h,i)=>{const l=level(h);if(l===1||l===9)return;let end=i+1;while(end<blocks.length&&level(blocks[end])>l)end++;
const own=blocks.slice(i+1,end).filter(e=>level(e)===9&&e!==list&&e.tagName!=="HR");
h.hidden=own.length>0&&own.every(e=>e.matches(".claim")&&e.hidden)})}
function setFilter(tag){const seen=list&&list.getBoundingClientRect(),read=reading(),top=read&&read.getBoundingClientRect().top;
// The list already shows the result while the reader is at it, or still above the claims.
const stay=split?read===claims.find(c=>!c.hidden)&&top>innerHeight/2:seen&&seen.bottom>edge()&&seen.top<innerHeight;
filter=tag;filters.forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.filter===tag)));
[...claims,...entries].forEach(e=>{e.hidden=tag!==""&&e.dataset.tag!==tag});hideEmptyHeadings();update();
if(!stay){if(tag)claims.find(c=>!c.hidden).scrollIntoView();else if(read)scrollBy(0,read.getBoundingClientRect().top-top)}mark()}
function mark(){const c=reading(),at=c&&c.getBoundingClientRect().top<innerHeight/2?claims.indexOf(c):-1;
links.forEach((a,i)=>{if(i===at)a.setAttribute("aria-current","true");else a.removeAttribute("aria-current")});
if(!split||at<0)return;const e=entries[at].getBoundingClientRect(),l=list.getBoundingClientRect();
if(e.top<l.top)list.scrollTop+=e.top-l.top-8;else if(e.bottom>l.bottom)list.scrollTop+=e.bottom-l.bottom+8}
// Wide windows keep the filters, the list and the message beside the report; the others keep them around it.
function place(){split=Boolean(list)&&wide.matches;document.body.classList.toggle("split",split);side.hidden=!split;
if(split)side.append(bar,list,footer);else{main.prepend(bar);if(list)home.after(list);main.after(footer)}fit();mark()}
function fit(){text.style.height="auto";text.style.height=text.scrollHeight+text.offsetHeight-text.clientHeight+"px";pad()}
function pad(){const s=document.documentElement.style;s.scrollPaddingTop=(split?0:bar.offsetHeight)+8+"px";s.scrollPaddingBottom=(split?0:footer.offsetHeight)+8+"px"}
filters.forEach(b=>b.addEventListener("click",()=>setFilter(b.dataset.filter)));
all.addEventListener("click",()=>{const s=shown(),on=!s.every(b=>b.checked);s.forEach(b=>{b.checked=on});update()});
none.addEventListener("click",()=>{boxes.forEach(b=>{b.checked=false});update()});
document.addEventListener("change",e=>{const i=picks.indexOf(e.target);if(i>=0)boxes[i].checked=picks[i].checked;update()});document.addEventListener("input",e=>{if(e.target.type==="text")update()});
document.addEventListener("click",e=>{const a=e.target.closest('a[href^="#claim-"]'),c=a&&$(a.hash.slice(1));if(c&&c.hidden)setFilter("")});
copy.addEventListener("click",async()=>{let ok=true;try{await navigator.clipboard.writeText(text.value)}catch{text.select();ok=document.execCommand("copy")}
update(ok?"Copied":"Not copied: press Ctrl+C or ⌘C")});
addEventListener("resize",()=>{fit();mark()});wide.addEventListener("change",place);
let due=0;addEventListener("scroll",()=>{due||=requestAnimationFrame(()=>{due=0;mark()})},{passive:true});
// The browser puts the ticks back after Back or a reload, once this script has run.
addEventListener("pageshow",()=>{update();mark()});
place();update();
`;

// The face of the logo, for the sidebar and the browser tab. The page does without it when the file is missing.
const MARK_IMAGE = ((): string => {
  try {
    return `data:image/png;base64,${fs.readFileSync(fileURLToPath(new URL("../assets/mark.png", import.meta.url))).toString("base64")}`;
  } catch {
    return "";
  }
})();

const sha = (s: string): string => `'sha256-${crypto.createHash("sha256").update(s).digest("base64")}'`;

/** The language of the prose, for screen readers and glyph shapes, or "" when the letters do not tell. */
function languageOf(markdown: string): string {
  const prose = markdown.replace(/^\s*(`{3,}|~{3,})[\s\S]*?^\s*\1/gm, "").replace(/`[^`\n]*`/g, "").normalize("NFC");
  const letters = (prose.match(/\p{L}/gu) ?? []).length;
  const share = (letter: RegExp): number => (prose.match(letter) ?? []).length / (letters || 1);
  if (share(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) > 0.05) return "ja";
  if (share(/\p{Script=Hangul}/gu) > 0.2) return "ko";
  if (share(/\p{Script=Han}/gu) > 0.2) return "zh";
  if (share(/[ăđơư\u1EA0-\u1EF9]/giu) > 0.03) return "vi";
  return letters && share(/[a-z]/gi) > 0.995 ? "en" : "";
}

export function renderReport(markdown: string): { html: string; claims: ReportClaim[] } {
  const lines = markdown.replace(/^\uFEFF/, "").split(/\r?\n/);
  const renderer = new Renderer();
  const body = renderer.render(lines, true);
  const { claims } = renderer;
  const heading = lines.map((l) => HEADING.exec(l)).find(Boolean);
  const title = heading ? heading[2].replace(/\*\*|`/g, "") : "Crowbar report";
  // [High] and [HIGH] are one level, under the first spelling.
  const tags = new Map<string, { label: string; count: number }>();
  for (const { tag } of claims) {
    const seen = tags.get(tag.toLowerCase());
    if (seen) seen.count++;
    else tags.set(tag.toLowerCase(), { label: tag, count: 1 });
  }
  const filter = (tag: string, label: string, count: number): string =>
    `<button type="button" data-filter="${escapeHtml(tag)}" aria-pressed="${tag === ""}">${escapeHtml(label)} ${count}</button>`;
  const bar = claims.length
    ? `<div class="bar" id="bar" lang="en"><div role="group" aria-label="Filter">${filter("", "All", claims.length)}${[...tags].map(([key, t]) => filter(key, t.label, t.count)).join("")}</div><button type="button" id="all">Select all</button></div>`
    : "";
  const footer = claims.length
    ? `<footer lang="en"><div><textarea id="text" rows="1" readonly aria-label="Message to paste into the chat" placeholder="Select claims, then paste this into the chat"></textarea><span id="status" role="status"></span><button type="button" id="none" disabled>Unselect all</button><button type="button" id="copy" disabled>Copy</button></div></footer><script>${SCRIPT}</script>`
    : "";
  const aside = claims.length ? `<aside id="side" aria-label="Claims to fix" lang="en" hidden><a class="skip" href="#report">Skip to the report</a><div class="brand">${MARK_IMAGE ? `<img src="${MARK_IMAGE}" alt="">` : ""}Crowbar</div></aside>` : "";
  // The report quotes code under review, so the page may run nothing but the script above and load nothing: its one image is inside it.
  const csp = `default-src 'none'; style-src ${sha(CSS)}; script-src ${sha(SCRIPT)}; img-src data:; base-uri 'none'; form-action 'none'`;
  const lang = languageOf(markdown);
  const html = `<!DOCTYPE html>
${MARK}
<html${lang ? ` lang="${lang}"` : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${escapeHtml(title)}</title>${MARK_IMAGE ? `<link rel="icon" href="${MARK_IMAGE}">` : ""}<style>${CSS}</style></head>
<body>${aside}<main id="report" tabindex="-1">${bar}
${body}
</main>${footer}</body></html>
`;
  return { html, claims };
}

/** A review or scan report, not another numbered list: a claim with more below its title, under a known level or, when the level is translated, with its place. In a table, as when claims were verified, it takes a few rows with a level and a place. */
export function isReport(markdown: string): boolean {
  const { claims } = renderReport(markdown);
  if (claims.filter((c) => c.row && c.explained && c.place).length >= LIST_FROM) return true;
  return claims.some((c) => c.explained && !c.row && (LEVELS.has(c.tag.toLowerCase()) || (c.tag.length > 1 && FILE_LINE.test(c.title))));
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

/** Whether a finished report opens by itself. VS Code's chat panel does not show the hook's line with the path, so there any report does. */
export function opensAlone(claims: number, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isOn("open_page", env)) return false;
  const entrypoint = env.CLAUDE_CODE_ENTRYPOINT ?? "";
  // `claude -p` has nobody in front of the screen.
  if (entrypoint.startsWith("sdk")) return false;
  return claims >= (entrypoint === "claude-vscode" ? 1 : OPEN_FROM);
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
