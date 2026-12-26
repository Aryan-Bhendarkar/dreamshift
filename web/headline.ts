// Markdown marks out of a line of text, for one-line previews: the folded done card (Chat.tsx) and the hover peek
// (Peek.tsx). Pure, tested in headline.test.ts.

// A code span stays as it is; a link (or an image) becomes its text, which may hold code: [`user_id`](url).
const LINK_OR_CODE = /(`[^`\n]*`)|!?\[((?:[^\[\]`\n]|`[^`\n]*`)*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g;

// A run of `*` is an emphasis mark only as half of a pair, as the chat shows it (CommonMark): it opens before a
// word and closes after one, so `*.tmp`, `src/**/*.ts` or `5 * 3` keep theirs. A code span is stepped over, and
// `\*` is a star that pairs with nothing.
const SPACE = /\s/;
const PUNCT = /[\p{P}\p{S}]/u;
function dropStarPairs(line: string): string {
  const c = Array.from(line);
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
    if (c[i] !== "*") continue;
    let end = i;
    while (c[end] === "*") end++;
    const before = c[i - 1] ?? " ", after = c[end] ?? " ";
    const opens = !SPACE.test(after) && (!PUNCT.test(after) || SPACE.test(before) || PUNCT.test(before));
    const closes = !SPACE.test(before) && (!PUNCT.test(before) || SPACE.test(after) || PUNCT.test(after));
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

const FENCE = /^\s*(?:```|~~~)/;
const RULE = /^\s*(?:\*[ \t]*){3,}$/;
const ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])\s/;

// A `*` pair may wrap onto the next line, never into another paragraph or list item, so pairs are looked for block by
// block. A `* * *` divider is no text, and a fenced code block keeps its stars.
function dropStars(text: string): string {
  const blocks: { text: string; code: boolean }[] = [];
  let fenced = false, open = false;
  for (const raw of text.split("\n")) {
    const fence = FENCE.test(raw);
    if (fence || fenced) {
      blocks.push({ text: raw, code: true });
      if (fence) fenced = !fenced;
      open = false;
      continue;
    }
    const line = RULE.test(raw) ? "" : raw;
    const rest = line.replace(/^([ \t]*)\*[ \t]+/, "$1");
    if (open && line.trim() && !ITEM.test(line)) blocks[blocks.length - 1].text += "\n" + rest;
    else blocks.push({ text: rest, code: false });
    open = line.trim() !== "";
  }
  return blocks.map((b) => (b.code ? b.text : dropStarPairs(b.text))).join("\n");
}

/** `text` without backticks, `*`/`_` emphasis and `*` list marks, and a link as its text. An underscore inside a name
 *  (`parse_date`, `MAX_RETRIES`) is not a mark, as in Markdown itself, and stays. Inline code keeps every sign it
 *  holds, only its backticks go: `` `__init__.py` `` reads "__init__.py", `` `**kwargs` `` "**kwargs". */
export function noMarks(text: string): string {
  const bare = text
    .replace(LINK_OR_CODE, "$1$2")
    .split(/(`[^`\n]*`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/(^|[^\p{L}\p{N}_])(__?)(?=\S)(.+?)(?<=\S)\2(?![\p{L}\p{N}_])/gu, "$1$3")))
    .join("");
  return dropStars(bare).replace(/`/g, "");
}

/** The lines of a Markdown text without their marks, heading and quote marks at a line's start included. The text goes
 *  through `noMarks` whole, so a pair that wraps onto the next line goes too. */
export function unmarkedLines(md: string): string[] {
  return noMarks(md.split("\n").map((l) => l.replace(/^\s*(?:>\s*|#{1,6}(?:\s+|$))*/, "")).join("\n")).split("\n");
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
