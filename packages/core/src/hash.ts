import { normalizeAuthor, normalizeLocation, normalizeText } from "./normalize.js";

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;
const encoder = new TextEncoder();

/** FNV-1a 64-bit over the UTF-8 bytes of `input`, as 16 lower-case hex chars. Pure JS: runs in Obsidian mobile and browsers. */
export function fnv1a64(input: string): string {
  let h = FNV_OFFSET;
  for (const byte of encoder.encode(input)) {
    h ^= BigInt(byte);
    h = (h * FNV_PRIME) & MASK;
  }
  return h.toString(16).padStart(16, "0");
}

/**
 * Stable highlight id. Built from the normalised book title + author, the
 * normalised highlight text and the normalised location anchor. Re-importing the
 * same export (or the same highlight from another Kindle format) yields the same id.
 *
 * `anchor` is the most stable position the source offers: the Kindle location
 * start, a KOReader xpointer, or a Kobo container path. It need not be the
 * display location.
 */
export function highlightHash(book: { title: string; author: string }, text: string, anchor?: string): string {
  const key = [normalizeText(book.title), normalizeAuthor(book.author), normalizeText(text), normalizeLocation(anchor)].join("\u241F");
  return fnv1a64(key);
}

/**
 * Fletcher-16 checksum of the UTF-8 bytes of `input`, as a decimal string. This is
 * the highlight id hadynz/obsidian-kindle-plugin writes in its `^ref-<id>` block
 * references (fletcher@0.0.3 over the lower-cased text); used only to tell whether
 * a highlight was edited after that plugin synced it.
 */
export function fletcher16(input: string): string {
  const buf = encoder.encode(input);
  let sum1 = 0xff;
  let sum2 = 0xff;
  let i = 0;
  let len = buf.length;
  while (len) {
    let tlen = len > 20 ? 20 : len;
    len -= tlen;
    do {
      sum2 += sum1 += buf[i++]!;
    } while (--tlen);
    sum1 = (sum1 & 0xff) + (sum1 >> 8);
    sum2 = (sum2 & 0xff) + (sum2 >> 8);
  }
  sum1 = (sum1 & 0xff) + (sum1 >> 8);
  sum2 = (sum2 & 0xff) + (sum2 >> 8);
  return String((sum2 << 8) | sum1);
}
