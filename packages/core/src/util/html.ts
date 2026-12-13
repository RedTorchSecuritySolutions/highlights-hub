/** Minimal, dependency-free HTML text helpers (no DOM needed: works in Node, Obsidian mobile and browsers). */

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00A0",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201D",
  ldquo: "\u201C",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
  middot: "\u00B7",
  shy: "\u00AD",
  laquo: "\u00AB",
  raquo: "\u00BB",
  copy: "\u00A9",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const cp = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

const BR = "\uE000";

/**
 * HTML fragment to plain text with HTML whitespace semantics: source newlines
 * collapse to spaces, <br> becomes "\n", entities are decoded, tags are dropped.
 */
export function htmlToText(fragment: string): string {
  const s = decodeEntities(fragment.replace(/<br\s*\/?>/gi, BR).replace(/<[^>]*>/g, ""));
  return s
    .replace(/[\s\u00A0]+/g, " ")
    .split(BR)
    .map((l) => l.trim())
    .join("\n")
    .trim();
}
