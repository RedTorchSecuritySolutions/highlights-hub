/**
 * RFC 4180 CSV reader: comma-separated, `"`-quoted fields that may hold commas,
 * line breaks and doubled quotes (`""`). Accepts CRLF, LF or CR line ends and a
 * leading BOM. Linear time, no regex backtracking. A quote that appears inside
 * an unquoted field is kept literally (lenient, as spreadsheet apps do).
 */
export function parseCsv(input: string): string[][] {
  const s = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let quoted = false;
  let fieldStarted = false;
  const n = s.length;
  const endField = () => {
    row.push(field);
    field = "";
    fieldStarted = false;
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  while (i < n) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
      i++;
      continue;
    }
    if (c === ",") {
      endField();
      i++;
      continue;
    }
    if (c === "\r" || c === "\n") {
      endRow();
      i += c === "\r" && s[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    field += c;
    fieldStarted = true;
    i++;
  }
  if (fieldStarted || field !== "" || row.length) endRow();
  return rows;
}

/** First record of a CSV text (the header), read from at most the first 64 KiB. */
export function csvHeader(head: string): string[] {
  const firstLineEnd = head.search(/\r|\n/);
  const line = firstLineEnd < 0 ? head : head.slice(0, firstLineEnd);
  // Header cells never contain line breaks, so parsing the first line alone is enough.
  return (parseCsv(line)[0] ?? []).map((c) => c.trim());
}
