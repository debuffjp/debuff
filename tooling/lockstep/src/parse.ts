// Lexer and parser for the shader subset of TypeScript: function declarations, `declare const` (uniforms),
// `declare function` (host functions), module constants, and inside functions let/const, if, for, return.

export class ShaderError extends Error {
  /** Offset in the source. */
  readonly at: number;
  /** 1-based line and column, when the error points into a source. */
  readonly line: number | undefined;
  readonly column: number | undefined;
  /** The line of source with a caret under the column, or "" for errors outside the source (a bad bake). */
  readonly frame: string;
  constructor(message: string, at: number, source?: string) {
    const pos = source === undefined ? undefined : position(source, at);
    const frame = source === undefined || !pos ? "" : codeFrame(source, pos.line, pos.column);
    super(pos ? `${message} (line ${pos.line}, column ${pos.column})\n${frame}` : message);
    this.name = "ShaderError";
    this.at = at;
    this.line = pos?.line;
    this.column = pos?.column;
    this.frame = frame;
  }
}

function position(source: string, at: number) {
  const before = source.slice(0, at).split("\n");
  return { line: before.length, column: (before.at(-1)?.length ?? 0) + 1 };
}

function codeFrame(source: string, line: number, column: number) {
  const text = (source.split("\n")[line - 1] ?? "").replace(/\r$/, "");
  const gutter = String(line);
  // Tabs stay tabs so the caret lines up under them.
  const pad = text.slice(0, column - 1).replace(/[^\t]/g, " ");
  return `  ${gutter} | ${text}\n  ${" ".repeat(gutter.length)} | ${pad}^`;
}

export function where(source: string, at: number) {
  const p = position(source, at);
  return `line ${p.line}, column ${p.column}`;
}

interface Tok {
  k: "num" | "id" | "p" | "str" | "eof";
  v: string;
  at: number;
}

const PUNCT = [
  ">>>=",
  ">>>",
  "<<=",
  ">>=",
  "<<",
  ">>",
  "===",
  "!==",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "=>",
  ..."+-*/%<>=!?:;,.(){}[]&|^~@",
];

// JavaScript words a shader can't use, with what to write instead.
const NOT_IN_SHADERS: Record<string, string> = {
  new: "'new' isn't supported: build values with constructors such as vec3f(...) or object literals",
  typeof: "'typeof' isn't supported: every value's type is known when the shader compiles",
  this: "'this' isn't supported: pass values as parameters",
  null: "shaders have no null: use a value such as 0.0, or a bool flag",
  undefined: "shaders have no undefined: use a value such as 0.0, or a bool flag",
  function: "function expressions aren't supported: write a named function at the top level",
  await: "shaders can't await",
  Infinity: "write a large number instead of Infinity, such as 1e30",
  NaN: "NaN isn't supported as a literal",
};

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i] as string;
    if (/\s/.test(c)) {
      i++;
    } else if (src.startsWith("//", i)) {
      i = src.indexOf("\n", i);
      if (i < 0) i = src.length;
    } else if (src.startsWith("/*", i)) {
      const end = src.indexOf("*/", i + 2);
      if (end < 0) throw new ShaderError("unclosed comment", i, src);
      i = end + 2;
    } else if (/^0[xX][0-9a-fA-F]/.test(src.slice(i, i + 3))) {
      const m = /^0[xX][0-9a-fA-F_]+/.exec(src.slice(i)) as RegExpExecArray;
      out.push({ k: "num", v: String(Number.parseInt(m[0].slice(2).replaceAll("_", ""), 16)), at: i });
      i += m[0].length;
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      const m = /^(?:[0-9][0-9_]*(?:\.[0-9_]*)?|\.[0-9_]+)(?:[eE][+-]?[0-9]+)?/.exec(src.slice(i)) as RegExpExecArray;
      out.push({ k: "num", v: m[0].replaceAll("_", ""), at: i });
      i += m[0].length;
      const suffix = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(src.slice(i))?.[0];
      if (suffix) throw new ShaderError(`number literals take no suffix: write '${m[0]}', not '${m[0]}${suffix}'`, i, src);
    } else if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(src.slice(i)) as RegExpExecArray;
      out.push({ k: "id", v: m[0], at: i });
      i += m[0].length;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out.push({ k: "str", v: src.slice(i + 1, j), at: i });
      i = j + 1;
    } else {
      const p = PUNCT.find((x) => src.startsWith(x, i));
      if (!p) throw new ShaderError(`unexpected character '${c}'`, i, src);
      out.push({ k: "p", v: p, at: i });
      i += p.length;
    }
  }
  out.push({ k: "eof", v: "", at: src.length });
  return out;
}

export interface TypeRef {
  name: string;
  array: boolean;
  at: number;
}

import type { T } from "./types.ts";

interface Node {
  at: number;
  t?: T;
}
export type Expr = Node &
  (
    | { k: "num"; v: number; int: boolean }
    | { k: "bool"; v: boolean }
    | { k: "id"; name: string; sym?: Sym }
    | { k: "un"; op: string; e: Expr }
    | { k: "bin"; op: string; a: Expr; b: Expr }
    | { k: "tern"; c: Expr; a: Expr; b: Expr }
    | { k: "call"; name: string; args: Expr[] }
    | { k: "mem"; e: Expr; name: string }
    | { k: "idx"; e: Expr; i: Expr }
    | { k: "arr"; items: Expr[] }
    | { k: "obj"; fields: { name: string; e: Expr }[] }
  );

/** What a name refers to, filled in by the checker. */
export type Sym =
  | { kind: "local"; t: T; mut: boolean; id: number }
  | { kind: "param"; t: T; id: number }
  | { kind: "uniform"; t: T; name: string }
  | { kind: "const"; t: T; name: string };

export type Stmt = { at: number } & (
  | { k: "var"; kind: "let" | "const"; name: string; type?: TypeRef | undefined; init?: Expr | undefined; id?: number; vt?: T }
  | { k: "assign"; target: Expr; op: string; value: Expr }
  | { k: "inc"; target: Expr; op: "++" | "--" }
  | { k: "if"; c: Expr; then: Stmt[]; else?: Stmt[] | undefined }
  | { k: "for"; init?: Stmt | undefined; c?: Expr | undefined; step?: Stmt | undefined; body: Stmt[] }
  | { k: "ret"; e?: Expr | undefined }
  | { k: "expr"; e: Expr }
  | { k: "break" }
  | { k: "continue" }
);

export interface Param {
  name: string;
  type: TypeRef;
  at: number;
}
export type Item =
  | { k: "fn"; name: string; params: Param[]; ret: TypeRef | null; body: Stmt[]; exported: boolean; at: number }
  | { k: "uniform"; name: string; type: TypeRef; at: number }
  | { k: "extern"; name: string; params: Param[]; ret: TypeRef | null; at: number }
  | { k: "const"; name: string; type?: TypeRef | undefined; init: Expr; at: number }
  | { k: "struct"; name: string; fields: Param[]; at: number };

// JavaScript's precedence: bitwise operators bind looser than comparisons, shifts tighter.
const BIN: Record<string, number> = {
  "||": 1,
  "&&": 2,
  "|": 3,
  "^": 4,
  "&": 5,
  "==": 6,
  "!=": 6,
  "===": 6,
  "!==": 6,
  "<": 7,
  ">": 7,
  "<=": 7,
  ">=": 7,
  "<<": 8,
  ">>": 8,
  ">>>": 8,
  "+": 9,
  "-": 9,
  "*": 10,
  "/": 10,
  "%": 10,
};
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>=", ">>>="]);

export function parse(src: string): Item[] {
  const toks = lex(src);
  let p = 0;
  const peek = (o = 0) => toks[Math.min(p + o, toks.length - 1)] as Tok;
  const next = () => toks[p++] as Tok;
  const is = (v: string, o = 0) => {
    const t = peek(o);
    return (t.k === "p" || t.k === "id") && t.v === v;
  };
  const fail = (msg: string, t = peek()): never => {
    throw new ShaderError(msg, t.at, src);
  };
  const eat = (v: string) => {
    if (!is(v)) fail(`expected '${v}', found '${peek().v || "end of file"}'`);
    return next();
  };
  const opt = (v: string) => {
    if (!is(v)) return false;
    next();
    return true;
  };
  const ident = () => {
    const t = peek();
    if (t.k !== "id") fail(`expected a name, found '${t.v || "end of file"}'`);
    return next().v;
  };
  const typeRef = (): TypeRef => {
    const at = peek().at;
    opt("readonly");
    const name = ident();
    let array = false;
    if (is("[") && is("]", 1)) {
      next();
      next();
      array = true;
    }
    return { name, array, at };
  };
  const skipTo = (v: string) => {
    while (!is(v) && peek().k !== "eof") next();
    opt(v);
  };

  // `(a: f32) => ...` or `() => ...`: a ')' matching this '(' followed by '=>'.
  function arrowAhead(): boolean {
    let depth = 0;
    for (let o = 0; ; o++) {
      const t = peek(o);
      if (t.k === "eof") return false;
      if (t.v === "(") depth++;
      else if (t.v === ")" && --depth === 0) return is("=>", o + 1);
    }
  }

  function primary(): Expr {
    const t = peek();
    if (t.k === "str") fail("shaders have no strings");
    const word = t.k === "id" ? NOT_IN_SHADERS[t.v] : undefined;
    if (word) fail(word);
    if (is("(") && arrowAhead()) fail("arrow functions aren't supported: write a named function at the top level");
    if (t.k === "num") {
      next();
      return { k: "num", v: Number(t.v), int: !/[.eE]/.test(t.v), at: t.at };
    }
    if (t.k === "id") {
      next();
      if (t.v === "true" || t.v === "false") return { k: "bool", v: t.v === "true", at: t.at };
      if (is("(")) {
        next();
        const args: Expr[] = [];
        while (!is(")")) {
          args.push(expr());
          if (!opt(",")) break;
        }
        eat(")");
        return { k: "call", name: t.v, args, at: t.at };
      }
      return { k: "id", name: t.v, at: t.at };
    }
    if (is("(")) {
      next();
      const e = expr();
      eat(")");
      return e;
    }
    if (is("{")) {
      next();
      const fields: { name: string; e: Expr }[] = [];
      while (!is("}")) {
        const ft = peek();
        const name = ident();
        fields.push({ name, e: opt(":") ? expr() : { k: "id", name, at: ft.at } });
        if (!opt(",")) break;
      }
      eat("}");
      return { k: "obj", fields, at: t.at };
    }
    if (is("[")) {
      next();
      const items: Expr[] = [];
      while (!is("]")) {
        items.push(expr());
        if (!opt(",")) break;
      }
      eat("]");
      return { k: "arr", items, at: t.at };
    }
    return fail(`unexpected '${t.v || "end of file"}'`);
  }
  function postfix(): Expr {
    let e = primary();
    for (;;) {
      if (is(".")) {
        const at = next().at;
        e = { k: "mem", e, name: ident(), at };
      } else if (is("[")) {
        const at = next().at;
        const i = expr();
        eat("]");
        e = { k: "idx", e, i, at };
      } else if (is("(")) {
        if (e.k === "mem" && e.e.k === "id" && e.e.name === "Math")
          fail(`write ${e.name}(...), not Math.${e.name}(...): builtins are plain functions`, { ...peek(), at: e.e.at });
        if (e.k === "mem")
          fail(`methods don't exist in shaders: write ${e.name}(x, ...) instead of x.${e.name}(...)`, { ...peek(), at: e.at });
        fail("only named functions can be called");
      } else return e;
    }
  }
  function unary(): Expr {
    const t = peek();
    if (t.k === "p" && (t.v === "-" || t.v === "!" || t.v === "+" || t.v === "~")) {
      next();
      const e = unary();
      if (t.v === "+") return e;
      if (t.v === "-" && e.k === "num") return { ...e, v: -e.v, at: t.at };
      return { k: "un", op: t.v, e, at: t.at };
    }
    return postfix();
  }
  function binary(min: number): Expr {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t.k === "p" && t.v === "*" && is("*", 1) && peek(1).at === t.at + 1) fail("'**' isn't supported: write pow(a, b)");
      const prec = t.k === "p" ? BIN[t.v] : undefined;
      if (prec === undefined || prec < min) return a;
      if (t.v === ">>>") fail("'>>>' isn't supported: make the value a u32, whose >> shifts in zeros");
      next();
      const b = binary(prec + 1);
      a = { k: "bin", op: t.v === "===" ? "==" : t.v === "!==" ? "!=" : t.v, a, b, at: t.at };
    }
  }
  function expr(): Expr {
    const c = binary(1);
    if (is("?")) {
      const at = next().at;
      const a = expr();
      eat(":");
      const b = expr();
      return { k: "tern", c, a, b, at };
    }
    return c;
  }

  function simple(): Stmt {
    const at = peek().at;
    if (is("let") || is("const")) {
      const kind = next().v as "let" | "const";
      const nameAt = peek().at;
      const name = ident();
      const type = opt(":") ? typeRef() : undefined;
      const init = opt("=") ? expr() : undefined;
      if (kind === "const" && !init) fail("a const needs a value");
      return { k: "var", kind, name, type, init, at: nameAt };
    }
    const e = expr();
    const t = peek();
    if (t.k === "p" && ASSIGN.has(t.v)) {
      if (t.v === ">>>=") fail("'>>>=' isn't supported: make the value a u32, whose >>= shifts in zeros");
      next();
      return { k: "assign", target: e, op: t.v, value: expr(), at };
    }
    if (is("++") || is("--")) return { k: "inc", target: e, op: next().v as "++" | "--", at };
    return { k: "expr", e, at };
  }
  function block(): Stmt[] {
    if (!is("{")) return [stmt()];
    next();
    const out: Stmt[] = [];
    while (!is("}")) {
      if (peek().k === "eof") fail("missing '}'");
      out.push(stmt());
    }
    next();
    return out;
  }
  function stmt(): Stmt {
    const at = peek().at;
    if (opt(";")) return { k: "expr", e: { k: "bool", v: true, at }, at };
    if (opt("if")) {
      eat("(");
      const c = expr();
      eat(")");
      const then = block();
      const els = opt("else") ? block() : undefined;
      return { k: "if", c, then, else: els, at };
    }
    if (is("while") || is("do"))
      fail(
        `'${peek().v}' loops aren't supported: write a for loop with a fixed bound and break, for (let i = 0; i < 64; i++) { if (done) break; }`,
      );
    if (is("switch")) fail("'switch' isn't supported: write if / else if");
    if (is("var")) fail("write let or const instead of var");
    if (opt("for")) {
      eat("(");
      if ((is("let") || is("const")) && peek(1).k === "id" && (is("of", 2) || is("in", 2)))
        fail(`for...${peek(2).v} isn't supported: count with an index, for (let i = 0; i < n; i++)`, peek(2));
      const init = is(";") ? undefined : simple();
      eat(";");
      const c = is(";") ? undefined : expr();
      eat(";");
      const step = is(")") ? undefined : simple();
      eat(")");
      return { k: "for", init, c, step, body: block(), at };
    }
    if (opt("return")) {
      const e = is(";") || is("}") ? undefined : expr();
      opt(";");
      return { k: "ret", e, at };
    }
    if (opt("break")) {
      opt(";");
      return { k: "break", at };
    }
    if (opt("continue")) {
      opt(";");
      return { k: "continue", at };
    }
    const s = simple();
    opt(";");
    return s;
  }
  function params(): Param[] {
    eat("(");
    const out: Param[] = [];
    while (!is(")")) {
      const at = peek().at;
      const name = ident();
      if (is("?")) fail(`parameters can't be optional: drop the '?' and pass '${name}' every time`);
      if (!is(":")) fail(`give '${name}' a type, for example ${name}: f32`);
      next();
      out.push({ name, type: typeRef(), at });
      if (is("=")) fail(`parameters can't have default values: pass '${name}' every time`);
      if (!opt(",")) break;
    }
    eat(")");
    return out;
  }
  const ret = () => {
    if (!opt(":")) return null;
    const r = typeRef();
    return r.name === "void" ? null : r;
  };

  const items: Item[] = [];
  while (peek().k !== "eof") {
    if (opt(";")) continue;
    if (is("import")) {
      skipTo(";");
      continue;
    }
    if (is("interface") || (is("export") && is("interface", 1))) {
      opt("export");
      next();
      const nameAt = peek().at;
      const name = ident();
      eat("{");
      const fields: Param[] = [];
      while (!is("}")) {
        const fat = peek().at;
        opt("readonly");
        const fname = ident();
        eat(":");
        fields.push({ name: fname, type: typeRef(), at: fat });
        if (!opt(";")) opt(",");
      }
      eat("}");
      items.push({ k: "struct", name, fields, at: nameAt });
      continue;
    }
    if (is("type")) {
      // Type aliases are for the editor; skip to the end of the declaration.
      let depth = 0;
      while (peek().k !== "eof") {
        const t = next();
        if (t.v === "{") depth++;
        if (t.v === "}" && --depth === 0 && t.k === "p") break;
        if (t.v === ";" && depth === 0) break;
      }
      continue;
    }
    const exported = opt("export");
    if (opt("declare")) {
      if (opt("function")) {
        const nameAt = peek().at;
        const name = ident();
        items.push({ k: "extern", name, params: params(), ret: ret(), at: nameAt });
      } else {
        if (is("let") || is("var")) fail(`a uniform is 'declare const', not 'declare ${peek().v}'`);
        eat("const");
        const nameAt = peek().at;
        const name = ident();
        eat(":");
        items.push({ k: "uniform", name, type: typeRef(), at: nameAt });
      }
      opt(";");
    } else if (opt("function")) {
      const nameAt = peek().at;
      const name = ident();
      const ps = params();
      const r = ret();
      if (!is("{")) fail("expected '{'");
      items.push({ k: "fn", name, params: ps, ret: r, body: block(), exported, at: nameAt });
    } else if (opt("const")) {
      const nameAt = peek().at;
      const name = ident();
      const type = opt(":") ? typeRef() : undefined;
      eat("=");
      items.push({ k: "const", name, type, init: expr(), at: nameAt });
      opt(";");
    } else if (is("class")) fail("shaders have no classes: use an interface for data and plain functions");
    else if (is("let") || is("var")) fail("module-level values are const; for a value set from outside, write 'declare const name: f32'");
    else if (is("enum")) fail("enums aren't supported: use const values, such as const RED = 0");
    else fail(`expected a function, const or declare, found '${peek().v || "end of file"}'`);
  }
  return items;
}
