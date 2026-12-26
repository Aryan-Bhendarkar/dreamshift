// Markdown marks out of a line of text, for one-line previews: the folded done card (Chat.tsx) and the hover peek
// (Peek.tsx). Pure, tested in headline.test.ts.

// A code span stays as it is; a link (or an image) becomes its text, which may hold code: [`user_id`](url).
const LINK_OR_CODE = /(`[^`\n]*`)|!?\[((?:[^\[\]`\n]|`[^`\n]*`)*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g;

// Which `*` a preview drops, decided as the chat decides it (Markdown, CommonMark). The iPhone's and Android's copies
// follow the same rules, and all three run web/marks.cases.json.
// 1. A `*` that starts a line, with a space after it, is a list mark. A line of three or more is a divider, no text.
// 2. Elsewhere a run of `*` goes only as half of a pair: one that opens before a word and one that closes after one, so
//    `*.tmp`, `src/**/*.ts` or `5 * 3` keep theirs.
// 3. A pair may wrap onto the next line but never leaves its block (paragraph, list item, heading, quote).
// 4. Inline code, fenced code, a bare link and `\*` keep their stars.
// 5. A run shaped as a path glob (`src/**/x`, `**/dist`, `a/*.md`) is no mark. Markdown would pair two such globs in one
//    message and show "src//x"; a preview keeps them.
const SPACE = /\s/;
const PUNCT = /[\p{P}\p{S}]/u;
const NAME = /[\p{L}\p{N}]/u;
const URL_START = /^(?:https?:\/\/|www\.)/;
const URL_END = /[\s<`]/;
const URL_TRAIL = /[?!.,:;*_~'")]/;
const LINE_MARK = /^\s*(?:>\s*|#{1,6}(?:\s+|$))*/;
const LIST_STAR = /^((?:[ \t]*>)*[ \t]*)\*[ \t]+/;
const FENCE = /^\s*(?:```|~~~)/;
const RULE = /^(?:[ \t]*>)*\s*(?:\*[ \t]*){3,}$/;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;
const HEADING = /^\s*(?:>\s*)*#{1,6}(?:\s|$)/;
const QUOTE = /^\s*>/;

/** Rule 2 and 4 for one block. */
function dropStarPairs(block: string): string {
  const c = Array.from(block);
  const gone = new Set<number>();
  const open: { at: number; left: number; size: number; closes: boolean }[] = [];
  for (let i = 0; i < c.length; i++) {
    if (c[i] === "`") {
      let end = i + 1;
      while (end < c.length && c[end] !== "`" && c[end] !== "\n") end++;
      if (c[end] === "`") i = end;
      continue;
    }
    if (c[i] === "\\") {
      if (c[i + 1] === "*") gone.add(i);
      i++;
      continue;
    }
    if ((c[i] === "h" || c[i] === "w") && URL_START.test(c.slice(i, i + 8).join(""))) {
      let end = i;
      while (end < c.length && !URL_END.test(c[end])) end++;
      while (URL_TRAIL.test(c[end - 1])) end--;
      i = end - 1;
      continue;
    }
    if (c[i] !== "*") continue;
    let end = i;
    while (c[end] === "*") end++;
    const before = c[i - 1] ?? " ", after = c[end] ?? " ";
    const opens = !SPACE.test(after) && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
    const closes = !SPACE.test(before) && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
    if ((after === "/" && (before === "/" || SPACE.test(before))) || (before === "/" && after === "." && NAME.test(c[end + 1] ?? ""))) {
      i = end - 1;
      continue;
    }
    const size = end - i;
    let at = i, left = size;
    for (let j = open.length - 1; closes && left > 0 && j >= 0; j--) {
      const o = open[j];
      // CommonMark's rule of three: `a**b*` is no pair.
      if ((o.closes || opens) && (o.size + size) % 3 === 0 && !(o.size % 3 === 0 && size % 3 === 0)) continue;
      while (left > 0 && o.left > 0) {
        const n = o.left >= 2 && left >= 2 ? 2 : 1;
        for (let k = 0; k < n; k++) gone.add(o.at + --o.left).add(at++);
        left -= n;
      }
      open.length = o.left > 0 ? j + 1 : j;
    }
    if (opens && left > 0) open.push({ at, left, size, closes });
    i = end - 1;
  }
  return c.filter((_, i) => !gone.has(i)).join("");
}

/** Rules 1 and 3: the text in its blocks, each with its pairs out. It keeps the number of lines. */
function dropStars(text: string): string {
  const blocks: { text: string; code: boolean }[] = [];
  let fenced = false, open = false, quoted = false;
  for (const raw of text.split("\n")) {
    const fence = FENCE.test(raw);
    if (fence || fenced) {
      blocks.push({ text: raw, code: true });
      if (fence) fenced = !fenced;
      open = false;
      continue;
    }
    const line = RULE.test(raw) ? "" : raw;
    const rest = line.replace(LIST_STAR, "$1");
    const blank = line.replace(/^(?:\s*>)*/, "").trim() === "";
    const heading = HEADING.test(line);
    const starts = heading || ITEM.test(line) || (QUOTE.test(line) && !quoted);
    if (open && !blank && !starts) blocks[blocks.length - 1].text += "\n" + rest;
    else blocks.push({ text: rest, code: false });
    open = !blank && !heading;
    quoted = QUOTE.test(line);
  }
  return blocks.map((b) => (b.code ? b.text : dropStarPairs(b.text))).join("\n");
}

/** `text` without backticks, `_` emphasis and the `*` of emphasis and lists (the rules above), and a link as its text.
 *  An underscore inside a name (`parse_date`, `MAX_RETRIES`) is not a mark, as in Markdown itself, and stays. Inline
 *  code keeps every sign it holds, only its backticks go: `` `__init__.py` `` reads "__init__.py", `` `**kwargs` ``
 *  "**kwargs". */
export function noMarks(text: string): string {
  const bare = text
    .replace(/\r\n?/g, "\n")
    .replace(LINK_OR_CODE, "$1$2")
    .split(/(`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/(^|[^\p{L}\p{N}_])(__?)(?=\S)(.+?)(?<=\S)\2(?![\p{L}\p{N}_])/gu, "$1$3")))
    .join("");
  return dropStars(bare).replace(/`/g, "");
}

/** The lines of a Markdown text for a preview: without their marks, heading and quote marks at a line's start included.
 *  The text goes through `noMarks` whole, with those marks still on, so it sees where each block starts. */
export function unmarkedLines(md: string): string[] {
  const raw = md.split(/\r\n?|\n/);
  return noMarks(md).split("\n").map((line, i) => line.slice(LINE_MARK.exec(raw[i])![0].length));
}

/** A Markdown text as one plain line, for a folded card: heading and quote marks at a line's start, emphasis and
 *  backticks out (`noMarks`), line breaks as spaces. "## Ship **it**?" reads "Ship it?". */
export function plainLine(md: string): string {
  return unmarkedLines(md)
    .map((l) => l.trim())
    .filter(Boolean)
    .join(" ");
}

/** The first sentence of a summary as plain text, for a one-line preview. A list mark ahead of it (`-`, `+`, `1.`, `2)`)
 *  goes with the heading and quote marks: "1. Fixed the bug." reads "Fixed the bug.", not "1.". A sign that is no mark
 *  stays ("#4512 is fixed.", "--force works now."); a rule (`---`) is no text. */
export function headline(md: string): string {
  const line = md.split("\n").map((l) => noMarks(l.replace(/^\s*(?:>\s*|(?:#{1,6}|[-*+])(?:\s+|$)|-{3,}\s*$)*/, "").replace(/^\d{1,9}[.)]\s+/, "")).trim()).find(Boolean) ?? "";
  const m = /^(.+?[.!?])(\s|$)/.exec(line);
  return m ? m[1] : line;
}
