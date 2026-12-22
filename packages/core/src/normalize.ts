/**
 * Normalisation used for hashing and duplicate detection. These functions are
 * deliberately lossy: they are never used for display.
 */

const INVISIBLES = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
const SINGLE_QUOTES = /[\u2018\u2019\u201A\u201B\u2032\u00B4\u0060]/g;
const DOUBLE_QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g;
const DASHES = /[\u2010-\u2015\u2212]/g;

export function normalizeText(input: string | undefined | null): string {
  if (!input) return "";
  return input
    .normalize("NFKC")
    .replace(INVISIBLES, "")
    .replace(SINGLE_QUOTES, "'")
    .replace(DOUBLE_QUOTES, '"')
    .replace(DASHES, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** "Dawkins, Richard" and "Richard Dawkins" normalise to the same key; multiple authors are order-independent. */
export function normalizeAuthor(input: string | undefined | null): string {
  if (!input) return "";
  const people = input
    .split(/\s*(?:;|&|\band\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const parts = p.split(",").map((s) => s.trim());
      const flipped = parts.length === 2 && parts[0] && parts[1] ? `${parts[1]} ${parts[0]}` : p;
      return normalizeText(flipped).replace(/[.,]/g, "").replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
  return [...new Set(people)].sort().join("; ");
}

/**
 * A purely numeric location (optionally prefixed by a word such as "Location" and
 * optionally a range) reduces to its start, so "1406-1407" (My Clippings) and
 * "Location 1406" (notebook HTML) match. Anything else (xpointers, Kobo paths) is
 * normalised as text.
 */
export function normalizeLocation(input: string | undefined | null): string {
  if (!input) return "";
  const t = normalizeText(input);
  const m = /^[^\d/#]*?(\d+)(?:\s*-\s*\d+)?$/.exec(t);
  return m ? (m[1] ?? t) : t;
}

const NAME_SUFFIX = /^(jr|sr|ii|iii|iv|v|phd|md|esq)\.?$/i;

/**
 * Display form of an author. A single "Last, First" (exactly one comma, no
 * "; " / "&" / "and" list) becomes "First Last"; anything else is returned
 * trimmed but unchanged. "King, Jr." style suffixes are not flipped.
 */
export function displayAuthor(raw: string | undefined | null): string {
  const a = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!a || /;|&|\band\b/i.test(a)) return a;
  const parts = a.split(",");
  if (parts.length !== 2) return a;
  const last = parts[0]!.trim();
  const first = parts[1]!.trim();
  if (!last || !first || NAME_SUFFIX.test(first)) return a;
  return `${first} ${last}`;
}

/**
 * Title without its subtitle or parenthesised series/edition note:
 * "Atomic Habits: An Easy & Proven Way…" -> "Atomic Habits", "Dune (Dune Chronicles, Book 1)" -> "Dune".
 * Readwise drops subtitles and the Kindle plugin's file names do too, so book
 * notes are also matched on this form. Returns the input when nothing is left.
 */
export function shortTitle(title: string): string {
  const t = title
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/\s*\[[^\]]*\]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const colon = t.search(/\s*:\s/);
  const short = (colon > 0 ? t.slice(0, colon) : t).trim();
  return short || title.trim();
}
