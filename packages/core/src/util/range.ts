/** Numeric position ranges ("1234-36" → 1234..1236) used for overlap/dedupe logic. */
export interface Range {
  start: number;
  end: number;
}

/** Expand an abbreviated Kindle range: "1234-36" → "1234-1236". Non-numeric input is returned unchanged. */
export function expandRange(raw: string): string {
  const m = /^\s*(\d+)\s*[-–]\s*(\d+)\s*$/.exec(raw);
  if (!m) return raw.trim();
  const a = m[1]!;
  let b = m[2]!;
  if (b.length < a.length && Number(b) < Number(a)) b = a.slice(0, a.length - b.length) + b;
  return `${a}-${b}`;
}

export function parseRange(raw: string | undefined): Range | undefined {
  if (!raw) return undefined;
  const m = /^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(expandRange(raw));
  if (!m) return undefined;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : start;
  return { start, end: Math.max(start, end) };
}

export const overlaps = (a: Range, b: Range): boolean => a.start <= b.end && b.start <= a.end;
