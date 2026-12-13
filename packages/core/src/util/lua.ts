/**
 * Parser for the *data subset* of Lua used by KOReader sidecar files
 * (`return { ... }` produced by KOReader's dump.lua). Never evaluates code:
 * identifiers other than true/false/nil in value position are rejected.
 *
 * Tables become plain objects; integer keys become their decimal string
 * ("1", "2", ...). Use `luaArray()` to read positional values in order.
 * Strings are byte strings in Lua; escapes like \226\128\148 are decoded as UTF-8.
 */

export type LuaValue = string | number | boolean | LuaTable;
export interface LuaTable {
  [key: string]: LuaValue;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

class LuaDataParser {
  private i = 0;
  constructor(private readonly s: string) {}

  fail(msg: string): never {
    const line = this.s.slice(0, this.i).split("\n").length;
    throw new Error(`Lua parse error at line ${line}: ${msg}`);
  }

  private peek(n = 0): string {
    return this.s[this.i + n] ?? "";
  }

  private longBracketLevel(at: number): number {
    // Returns level if s[at] starts "[" "="* "[", else -1.
    if (this.s[at] !== "[") return -1;
    let j = at + 1;
    while (this.s[j] === "=") j++;
    return this.s[j] === "[" ? j - at - 1 : -1;
  }

  private readLongBracket(): string {
    const level = this.longBracketLevel(this.i);
    this.i += level + 2;
    if (this.s[this.i] === "\r") this.i++;
    if (this.s[this.i] === "\n") this.i++;
    const close = "]" + "=".repeat(level) + "]";
    const end = this.s.indexOf(close, this.i);
    if (end < 0) this.fail("unterminated long bracket");
    const out = this.s.slice(this.i, end);
    this.i = end + close.length;
    return out;
  }

  skip(): void {
    for (;;) {
      const c = this.peek();
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v" || c === "\uFEFF") {
        this.i++;
      } else if (c === "-" && this.peek(1) === "-") {
        this.i += 2;
        if (this.longBracketLevel(this.i) >= 0) this.readLongBracket();
        else {
          const nl = this.s.indexOf("\n", this.i);
          this.i = nl < 0 ? this.s.length : nl + 1;
        }
      } else return;
    }
  }

  private readQuoted(): string {
    const q = this.s[this.i++]!;
    const bytes: number[] = [];
    const pushStr = (str: string) => bytes.push(...encoder.encode(str));
    for (;;) {
      if (this.i >= this.s.length) this.fail("unterminated string");
      const c = this.s[this.i++]!;
      if (c === q) break;
      if (c === "\n") this.fail("newline in string");
      if (c !== "\\") {
        const cp = this.s.codePointAt(this.i - 1)!;
        if (cp > 0xffff) this.i++;
        pushStr(String.fromCodePoint(cp));
        continue;
      }
      const e = this.s[this.i++]!;
      switch (e) {
        case "n": bytes.push(10); break;
        case "t": bytes.push(9); break;
        case "r": bytes.push(13); break;
        case "a": bytes.push(7); break;
        case "b": bytes.push(8); break;
        case "f": bytes.push(12); break;
        case "v": bytes.push(11); break;
        case "\\": bytes.push(92); break;
        case '"': bytes.push(34); break;
        case "'": bytes.push(39); break;
        case "\n":
          bytes.push(10);
          if (this.peek() === "\r") this.i++;
          break;
        case "\r":
          bytes.push(10);
          if (this.peek() === "\n") this.i++;
          break;
        case "x": {
          const hex = this.s.slice(this.i, this.i + 2);
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) this.fail("bad \\x escape");
          bytes.push(parseInt(hex, 16));
          this.i += 2;
          break;
        }
        case "z":
          while (/\s/.test(this.peek())) this.i++;
          break;
        case "u": {
          const m = /^\{([0-9a-fA-F]+)\}/.exec(this.s.slice(this.i));
          if (!m) this.fail("bad \\u escape");
          pushStr(String.fromCodePoint(parseInt(m[1]!, 16)));
          this.i += m[0].length;
          break;
        }
        default: {
          if (/\d/.test(e)) {
            let digits = e;
            while (digits.length < 3 && /\d/.test(this.peek())) digits += this.s[this.i++];
            const n = Number(digits);
            if (n > 255) this.fail("decimal escape too large");
            bytes.push(n);
          } else this.fail(`invalid escape \\${e}`);
        }
      }
    }
    return decoder.decode(new Uint8Array(bytes));
  }

  private readNumber(): number {
    const m = /^-?\s*(0[xX][0-9a-fA-F]+(?:\.[0-9a-fA-F]*)?(?:[pP][+-]?\d+)?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/.exec(this.s.slice(this.i));
    if (!m) this.fail("bad number");
    this.i += m[0].length;
    const neg = m[0].trimStart().startsWith("-");
    const body = m[1]!;
    const v = /^0[xX]/.test(body) && !/[.pP]/.test(body) ? parseInt(body, 16) : Number(body);
    if (!Number.isFinite(v)) this.fail("bad number");
    return neg ? -v : v;
  }

  value(): LuaValue | undefined {
    this.skip();
    const c = this.peek();
    if (c === "{") return this.table();
    if (c === '"' || c === "'") return this.readQuoted();
    if (c === "[" && this.longBracketLevel(this.i) >= 0) return this.readLongBracket();
    if (c === "-" || c === "." || /\d/.test(c)) return this.readNumber();
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.s.slice(this.i))?.[0];
    if (id === "true" || id === "false" || id === "nil") {
      this.i += id.length;
      return id === "nil" ? undefined : id === "true";
    }
    if (id === "math") {
      // dump.lua writes math.huge / -math.huge for infinities.
      const m = /^math\.huge/.exec(this.s.slice(this.i));
      if (m) {
        this.i += m[0].length;
        return Infinity;
      }
    }
    this.fail(`unexpected ${id ? `identifier "${id}"` : `"${c}"`} (only data is allowed)`);
  }

  table(): LuaTable {
    this.i++; // {
    const t: LuaTable = {};
    let n = 1;
    for (;;) {
      this.skip();
      if (this.peek() === "}") {
        this.i++;
        return t;
      }
      let key: string | undefined;
      if (this.peek() === "[" && this.longBracketLevel(this.i) < 0) {
        this.i++;
        const k = this.value();
        this.skip();
        if (this.peek() !== "]") this.fail("expected ]");
        this.i++;
        this.skip();
        if (this.peek() !== "=") this.fail("expected =");
        this.i++;
        if (k === undefined || typeof k === "object") this.fail("unsupported key type");
        key = String(k);
      } else {
        const m = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/.exec(this.s.slice(this.i));
        if (m && !["true", "false", "nil"].includes(m[1]!)) {
          key = m[1]!;
          this.i += m[0].length;
        }
      }
      const v = this.value();
      if (key === undefined) key = String(n++);
      if (v !== undefined) t[key] = v;
      else delete t[key];
      this.skip();
      const sep = this.peek();
      if (sep === "," || sep === ";") this.i++;
      else if (sep !== "}") this.fail("expected , or }");
    }
  }

  document(): LuaValue | undefined {
    this.skip();
    if (this.s.startsWith("return", this.i)) this.i += "return".length;
    const v = this.value();
    this.skip();
    if (this.i < this.s.length) this.fail("trailing content");
    return v;
  }
}

export function parseLuaData(source: string): LuaValue | undefined {
  return new LuaDataParser(source).document();
}

export function isTable(v: unknown): v is LuaTable {
  return typeof v === "object" && v !== null;
}

/** Values under integer keys, in ascending key order. */
export function luaArray(t: LuaValue | undefined): LuaValue[] {
  if (!isTable(t)) return [];
  return Object.keys(t)
    .filter((k) => /^-?\d+$/.test(k))
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => t[k]!);
}
