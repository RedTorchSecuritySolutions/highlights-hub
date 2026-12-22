/**
 * Just enough YAML to read note frontmatter written by other plugins (gray-matter /
 * js-yaml, Obsidian's property editor): top-level keys, one level of nested
 * mapping, plain / 'single' / "double" quoted scalars (also spanning lines),
 * `>` / `|` block scalars with chomping indicators, `[a, b]` and `- item` lists,
 * and `{...}` flow mappings written as JSON. Numbers stay strings. Anything
 * else is skipped, never thrown. Hosts that have a full YAML parser (Obsidian's
 * metadata cache) should prefer it; this is the fallback and the test path.
 */
export type YamlValue = string | string[] | { [k: string]: YamlValue } | null;
export type YamlMap = { [k: string]: YamlValue };

export interface Frontmatter {
  data: YamlMap;
  /** Offset just past the closing `---` line (including its line break). */
  end: number;
}

/** Split `---` frontmatter off a note. Undefined when the note has none. */
export function readFrontmatter(content: string): Frontmatter | undefined {
  const bom = content.charCodeAt(0) === 0xfeff ? 1 : 0;
  const open = /^---[ \t]*\r?\n/.exec(content.slice(bom));
  if (!open) return undefined;
  const bodyStart = bom + open[0].length;
  const close = /^---[ \t]*(?:\r?\n|$)/m;
  const rest = content.slice(bodyStart);
  // An empty frontmatter block closes immediately.
  const m = rest.startsWith("---") ? /^---[ \t]*(?:\r?\n|$)/.exec(rest) : close.exec(rest);
  if (!m || (m.index > 0 && rest[m.index - 1] !== "\n")) return undefined;
  return { data: parseYamlBlock(rest.slice(0, m.index)), end: bodyStart + m.index + m[0].length };
}

interface Line {
  indent: number;
  text: string;
}

const KEY_RE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"{[\]}][^:]*?)\s*:(?:\s+(.*))?$/;

function unquoteKey(k: string): string {
  if (k.startsWith('"')) return doubleQuoted(k.slice(1, -1));
  if (k.startsWith("'")) return k.slice(1, -1).replace(/''/g, "'");
  return k.trim();
}

function doubleQuoted(s: string): string {
  return s.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/g, (_m, e: string) => {
    switch (e[0]) {
      case "n":
        return "\n";
      case "t":
        return "\t";
      case "r":
        return "\r";
      case "0":
        return "\0";
      case "x":
      case "u":
      case "U":
        return String.fromCodePoint(parseInt(e.slice(1), 16));
      case "N":
        return "\u0085";
      case "L":
        return "\u2028";
      case "P":
        return "\u2029";
      case "_":
        return "\u00a0";
      default:
        return e; // \" \\ \/ and anything unknown
    }
  });
}

function stripComment(s: string): string {
  const i = s.search(/\s#/);
  return (i >= 0 ? s.slice(0, i) : s).trim();
}

/** Join folded continuation lines: single breaks become spaces, blank lines become newlines. */
function fold(parts: string[]): string {
  let out = "";
  let pendingBreaks = 0;
  for (const p of parts) {
    if (p === "") {
      pendingBreaks++;
      continue;
    }
    if (out) out += pendingBreaks ? "\n".repeat(pendingBreaks) : " ";
    out += p;
    pendingBreaks = 0;
  }
  return out;
}

function scalar(first: string, more: string[]): YamlValue {
  const v = first.trim();
  if (v.startsWith('"')) {
    const all = fold([v, ...more.map((l) => l.trim())]);
    // Closing quote: the first `"` not escaped by a backslash (no lookbehind: iOS < 16.4).
    let end = -1;
    for (let k = 1; k < all.length; k++) {
      if (all[k] === "\\") k++;
      else if (all[k] === '"') {
        end = k;
        break;
      }
    }
    return doubleQuoted(all.slice(1, end >= 1 ? end : undefined));
  }
  if (v.startsWith("'")) {
    const all = fold([v, ...more.map((l) => l.trim())]);
    const end = all.lastIndexOf("'");
    return all.slice(1, end > 0 ? end : undefined).replace(/''/g, "'");
  }
  if (v.startsWith("[")) {
    const all = [v, ...more.map((l) => l.trim())].join(" ");
    const inner = all.slice(1, all.lastIndexOf("]") > 0 ? all.lastIndexOf("]") : undefined);
    return inner
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
      .map((x) => String(scalar(x, [])));
  }
  if (v.startsWith("{")) {
    const all = [v, ...more.map((l) => l.trim())].join(" ");
    try {
      const o = JSON.parse(all) as Record<string, unknown>;
      const out: YamlMap = {};
      for (const [k, x] of Object.entries(o)) out[k] = x === null || x === undefined ? null : String(x);
      return out;
    } catch {
      return null;
    }
  }
  const plain = fold([stripComment(v), ...more.map((l) => stripComment(l))]);
  return plain === "" || plain === "~" || plain === "null" ? null : plain;
}

function blockScalar(header: string, lines: Line[], parentIndent: number): string {
  const literal = header.startsWith("|");
  const chomp = header.includes("-") ? "strip" : header.includes("+") ? "keep" : "clip";
  const body = lines;
  const indent = Math.min(...body.filter((l) => l.text !== "").map((l) => l.indent), Infinity);
  const raw = body.map((l) => (l.text === "" ? "" : " ".repeat(Math.max(0, l.indent - (Number.isFinite(indent) ? indent : parentIndent + 1))) + l.text));
  let text: string;
  if (literal) text = raw.join("\n");
  else {
    // Folded: more-indented lines keep their breaks; others join with a space.
    text = "";
    let prevMore = false;
    let breaks = 0;
    for (const r of raw) {
      if (r === "") {
        breaks++;
        continue;
      }
      const more = r.startsWith(" ");
      if (text) text += breaks ? "\n".repeat(breaks + (prevMore || more ? 1 : 0)) : prevMore || more ? "\n" : " ";
      text += r;
      prevMore = more;
      breaks = 0;
    }
  }
  text = text.replace(/\n+$/, "");
  return chomp === "strip" ? text : chomp === "keep" ? text + "\n" : text + "\n";
}

function parseYamlBlock(src: string): YamlMap {
  const lines: Line[] = src.split(/\r?\n/).map((l) => {
    const indent = /^ */.exec(l)![0].length;
    return { indent, text: l.slice(indent).replace(/\s+$/, "") };
  });
  return parseMapping(lines, 0, lines.length, 0);
}

function parseMapping(lines: Line[], from: number, to: number, indent: number): YamlMap {
  const out: YamlMap = {};
  let i = from;
  while (i < to) {
    const line = lines[i]!;
    if (line.text === "" || line.text.startsWith("#") || line.indent !== indent) {
      i++;
      continue;
    }
    const m = KEY_RE.exec(line.text);
    if (!m) {
      i++;
      continue;
    }
    const key = unquoteKey(m[1]!);
    const rest = (m[2] ?? "").trim();
    // The value's continuation lines are the following lines indented deeper (or blank).
    let j = i + 1;
    while (j < to && (lines[j]!.text === "" || lines[j]!.indent > indent || (lines[j]!.indent === indent && lines[j]!.text.startsWith("- ") && rest === ""))) j++;
    while (j > i + 1 && lines[j - 1]!.text === "") j--;
    const child = lines.slice(i + 1, j);
    if (/^[|>][-+0-9]*$/.test(rest)) out[key] = blockScalar(rest, child, indent);
    else if (rest === "" || rest.startsWith("#")) {
      const firstChild = child.find((l) => l.text !== "" && !l.text.startsWith("#"));
      if (!firstChild) out[key] = null;
      else if (firstChild.text.startsWith("- ") || firstChild.text === "-") {
        out[key] = child.filter((l) => l.text.startsWith("-")).map((l) => String(scalar(l.text.replace(/^-\s*/, ""), []) ?? ""));
      } else out[key] = parseMapping(lines, i + 1, j, firstChild.indent);
    } else out[key] = scalar(rest, child.map((l) => l.text));
    i = j;
  }
  return out;
}
