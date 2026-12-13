/** Locale-tolerant date parsing for e-reader exports. Returns "YYYY-MM-DDTHH:mm:ss" (no zone) or undefined. */

const MONTHS: Record<string, number> = {};
const add = (names: string[], n: number) => names.forEach((m) => (MONTHS[m] = n));
// en, es, de, fr, it, pt, nl (accents folded)
add(["january", "jan", "enero", "januar", "janner", "janvier", "gennaio", "janeiro", "januari"], 1);
add(["february", "feb", "febrero", "februar", "fevrier", "febbraio", "fevereiro", "februari"], 2);
add(["march", "mar", "marzo", "marz", "maerz", "mars", "marco", "maart"], 3);
add(["april", "apr", "abril", "avril", "aprile"], 4);
add(["may", "mayo", "mai", "maggio", "maio", "mei"], 5);
add(["june", "jun", "junio", "juni", "juin", "giugno", "junho"], 6);
add(["july", "jul", "julio", "juli", "juillet", "luglio", "julho"], 7);
add(["august", "aug", "agosto", "aout", "augustus"], 8);
add(["september", "sep", "sept", "septiembre", "setiembre", "septembre", "settembre", "setembro"], 9);
add(["october", "oct", "octubre", "oktober", "octobre", "ottobre", "outubro"], 10);
add(["november", "nov", "noviembre", "novembre", "novembro"], 11);
add(["december", "dec", "diciembre", "dezember", "decembre", "dicembre", "dezembro"], 12);

const pad = (n: number) => String(n).padStart(2, "0");
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function parseLooseDate(input: string | undefined): string | undefined {
  if (!input) return undefined;
  let s = input.normalize("NFKC");
  let year: number | undefined;
  let month: number | undefined;
  let day: number | undefined;

  const cjk = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/.exec(s);
  if (cjk) {
    year = Number(cjk[1]);
    month = Number(cjk[2]);
    day = Number(cjk[3]);
    s = s.replace(cjk[0], " ");
  }

  let hour = 0;
  let minute = 0;
  let second = 0;
  const pm = /(午後|下午)/.test(s);
  const amMarker = /(午前|上午)/.test(s);
  const t = /(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap])\.?\s*m\.?)?/i.exec(s);
  if (t) {
    hour = Number(t[1]);
    minute = Number(t[2]);
    second = t[3] ? Number(t[3]) : 0;
    const ap = t[4]?.toLowerCase();
    if ((ap === "p" || pm) && hour < 12) hour += 12;
    if ((ap === "a" || amMarker) && hour === 12) hour = 0;
    s = s.replace(t[0], " ");
  }

  if (year === undefined) {
    const f = fold(s);
    const y = /\b(\d{4})\b/.exec(f);
    if (!y) return undefined;
    year = Number(y[1]);
    const rest = f.replace(y[0], " ");
    for (const tok of rest.match(/[a-z]+/g) ?? []) {
      if (MONTHS[tok] !== undefined) {
        month = MONTHS[tok];
        break;
      }
    }
    const d = /\b(\d{1,2})\b/.exec(rest);
    if (d) day = Number(d[1]);
  }

  if (!year || !month || !day || month > 12 || day > 31 || hour > 23 || minute > 59 || second > 59) return undefined;
  return `${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}`;
}

/** ISO-ish "YYYY-MM-DD HH:MM:SS" (KOReader, Kobo) to "YYYY-MM-DDTHH:mm:ss". */
export function normalizeIsoish(input: string | undefined | null): string | undefined {
  if (!input) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(input.trim());
  if (!m) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}`;
}

/**
 * Unix seconds to naive local "YYYY-MM-DDTHH:mm:ss" (no zone suffix), in the
 * time zone of the device running the import. Every other source (clippings,
 * Kobo, KOReader Lua) already records naive local wall-clock time, so all
 * dates share one form. See README "Dates".
 */
export function fromUnixSeconds(sec: number | undefined): string | undefined {
  if (sec === undefined || !Number.isFinite(sec)) return undefined;
  const d = new Date(sec * 1000);
  if (Number.isNaN(d.getTime())) return undefined;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
