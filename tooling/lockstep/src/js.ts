// The CPU twin: every function inlined into its callers and every vector split into scalars, so a call allocates
// nothing and runs at the speed of hand-written loops.
import type { FnInfo, Module } from "./check.ts";
import type { Expr, Stmt } from "./parse.ts";
import { comp, fieldAt, show, type T, width } from "./types.ts";

export interface JsOptions {
  /** Round every f32 result to single precision, as the GPU does. Slower; off by default. */
  f32?: boolean;
  /**
   * `declare function`s of the shape `(q: vec2i): vec4f` that read an RGBA texture. For each exported function
   * taking one `vec2i`, the twin gets `name_grid(textures, outs, width, height)` as well: it runs the function at
   * every cell, reads these textures straight from `textures[externName]` (Float32Arrays of width * height * 4,
   * row 0 first), and writes each four components of the result into the next of `outs`.
   */
  textures?: readonly string[];
  /**
   * Planar textures for the grid entries: `textures[name]` and each of `outs` is four arrays of width * height, one
   * per component (x, y, z, w), as a CPU model that keeps a field per array holds them. A missing (null) component
   * reads as 0 and its writes are dropped.
   */
  planar?: boolean;
}

const XYZW = "xyzw";
type Val = string[];
const trivial = (s: string) => /^[A-Za-z_$][\w$]*$|^-?[0-9.e+-]+$|^(true|false)$/.test(s);

/**
 * Source of `function create(params, host) { ...; return { fnName, ... } }`.
 * Exported functions take `(out, ...components)` when they return a vector, writing into `out` and returning it,
 * and `(...components)` returning a number otherwise. Vector arguments are passed as their components in order.
 * A `declare function` is read from `host` and called as `host.name(out, ...components)` when it returns a vector,
 * or `host.name(...components)` for a scalar.
 */
export function toJs(m: Module, opts: JsOptions = {}): string {
  const fround = !!opts.f32;
  const fns = new Map(m.fns.map((f) => [f.name, f]));
  const head: string[] = [];
  for (const c of m.consts) {
    if (c.t.k === "a") head.push(`const K_${c.name} = new ${fround ? "Float32Array" : "Float64Array"}([${c.value.join(", ")}]);`);
  }
  const inner: string[] = [];
  for (const u of m.uniforms) {
    // In f32 mode a float uniform holds what the GPU's uniform buffer holds.
    const f = (s: string) => (fround && comp(u.t) === "f32" ? `Math.fround(${s})` : s);
    if (u.t.k === "a") {
      inner.push(`const U_${u.name} = ${fround && comp(u.t) === "f32" ? "Float32Array" : "Float64Array"}.from(params.${u.name}.flat());`);
    } else if (u.t.k === "v") {
      for (let k = 0; k < u.t.n; k++) inner.push(`const u_${u.name}_${XYZW[k]} = ${f(`params.${u.name}[${k}]`)};`);
    } else inner.push(`const u_${u.name} = ${f(`params.${u.name}`)};`);
  }
  for (const e of m.externs.values()) inner.push(`const h_${e.name} = host.${e.name};`);
  if ([...m.externs.values()].some((e) => e.ret.k === "v")) inner.push("const H = new Float64Array(4);");

  const textures = new Set(opts.textures ?? []);
  for (const name of textures) {
    const e = m.externs.get(name);
    if (e?.params.length !== 1 || show(e.params[0] as T) !== "vec2i" || show(e.ret) !== "vec4f")
      throw new Error(`texture '${name}' must be a 'declare function ${name}(q: vec2i): vec4f'`);
  }
  const exported = m.fns.filter((f) => f.exported);
  const names: string[] = [];
  for (const f of exported.length ? exported : m.fns) {
    inner.push(entry(f));
    names.push(f.name);
    if (textures.size && f.params.length === 1 && show(f.params[0]?.t as T) === "vec2i" && width(f.ret) % 4 === 0) {
      inner.push(grid(f));
      names.push(`${f.name}_grid`);
    }
  }
  inner.push(`return { ${names.join(", ")} };`);
  return `${head.join("\n")}${head.length ? "\n" : ""}return function create(params = {}, host = {}) {\n${inner.map((l) => `  ${l}`).join("\n")}\n};\n`;

  function grid(f: FnInfo): string {
    const planar = !!opts.planar;
    const g = new Gen(fns, m, fround, textures, planar);
    for (const a of ["x", "y", "GW", "GH", "tex", "outs", "o", "Z", "S"]) g.taken.add(a);
    const res = g.inline(f, [["x", "y"]]);
    if (planar) {
      const reads = [...textures].map((t) => [0, 1, 2, 3].map((k) => `const X_${t}_${k} = tex.${t}[${k}] ?? Z;`).join(" ")).join("\n  ");
      const outs = Array.from({ length: res.length }, (_, k) => `const O${k} = outs[${k >> 2}][${k & 3}] ?? S;`).join(" ");
      const writes = res.map((r, k) => `O${k}[o] = ${r};`).join(" ");
      const body = g.lines.map((l) => `      ${l}`).join("\n");
      return `function ${f.name}_grid(tex, outs, GW, GH) {\n  const Z = new Float32Array(GW * GH), S = new Float32Array(GW * GH);\n  ${reads}\n  ${outs}\n  for (let y = 0; y < GH; y++) {\n    for (let x = 0; x < GW; x++) {\n      const o = y * GW + x;\n${body}\n      ${writes}\n    }\n  }\n  return outs;\n}`;
    }
    const reads = [...textures].map((t) => `const X_${t} = tex.${t};`).join(" ");
    const outs = Array.from({ length: res.length / 4 }, (_, j) => `const O${j} = outs[${j}];`).join(" ");
    const writes = res.map((r, k) => `O${k >> 2}[o + ${k & 3}] = ${r};`).join(" ");
    const body = g.lines.map((l) => `      ${l}`).join("\n");
    return `function ${f.name}_grid(tex, outs, GW, GH) {\n  ${reads}\n  ${outs}\n  for (let y = 0; y < GH; y++) {\n    for (let x = 0; x < GW; x++) {\n      const o = (y * GW + x) * 4;\n${body}\n      ${writes}\n    }\n  }\n  return outs;\n}`;
  }

  function entry(f: FnInfo): string {
    const g = new Gen(fns, m, fround);
    const args: string[] = [];
    const vals = f.params.map((p) => {
      const v = Array.from({ length: width(p.t) }, (_, k) => (p.t.k === "v" ? `${p.name}_${XYZW[k]}` : p.name));
      args.push(...v);
      for (const a of v) g.taken.add(a);
      return v;
    });
    const res = g.inline(f, vals);
    const body = g.lines.map((l) => `  ${l}`).join("\n");
    if (f.ret.k === "v" || f.ret.k === "st") {
      const writes = res.map((r, k) => `out[${k}] = ${r};`).join(" ");
      return `function ${f.name}(out, ${args.join(", ")}) {\n${body}\n  ${writes}\n  return out;\n}`;
    }
    return `function ${f.name}(${args.join(", ")}) {\n${body}\n  return ${res[0] ?? "undefined"};\n}`;
  }
}

/** A field's components out of a struct's, or a swizzle's out of a vector's. */
function member(v: Val, t: T, name: string): Val {
  if (t.k === "st") {
    const f = fieldAt(t, name);
    if (!f) throw new Error(`no field ${name}`);
    return v.slice(f.start, f.start + width(f.t));
  }
  return [...name].map((ch) => v[XYZW.indexOf(ch)] as string);
}
const zeros = (t: T): Val =>
  t.k === "st" ? t.fields.flatMap((f) => zeros(f.t)) : Array(width(t)).fill(comp(t) === "bool" ? "false" : "0");

class Gen {
  lines: string[] = [];
  taken = new Set<string>();
  private pad = "";
  private n = 0;
  private frames: { res: string[]; label: string; vars: Map<number, Val> }[] = [];
  private loopLabels: string[] = [];
  private fns: Map<string, FnInfo>;
  private m: Module;
  private fround: boolean;
  private textures: Set<string>;
  private planar: boolean;
  constructor(fns: Map<string, FnInfo>, m: Module, fround: boolean, textures = new Set<string>(), planar = false) {
    this.fns = fns;
    this.m = m;
    this.fround = fround;
    this.textures = textures;
    this.planar = planar;
  }

  private push(s: string) {
    this.lines.push(this.pad + s);
  }
  private fresh(base: string) {
    let name = `${base}${this.n++}`;
    while (this.taken.has(name)) name = `${base}${this.n++}`;
    this.taken.add(name);
    return name;
  }
  /** Binds non-trivial components to constants so they are computed once. */
  private bind(v: Val, base = "t"): Val {
    return v.map((c) => {
      if (trivial(c)) return c;
      const name = this.fresh(base);
      this.push(`const ${name} = ${c};`);
      return name;
    });
  }
  /** A literal; in f32 mode a float literal is the f32 the GPU holds (0.1 is 0.100000001490116...). */
  private lit(v: number, t: T) {
    const x = this.fround && comp(t) === "f32" ? Math.fround(v) : v;
    return x < 0 ? `(${x})` : String(x);
  }
  private r(c: string, t: T) {
    return this.fround && comp(t) === "f32" ? `Math.fround(${c})` : c;
  }
  private get vars() {
    return (this.frames.at(-1) as { vars: Map<number, Val> }).vars;
  }

  inline(f: FnInfo, args: Val[]): Val {
    const label = this.fresh("F");
    const res = Array.from({ length: f.ret.k === "void" ? 0 : width(f.ret) }, () => this.fresh("r"));
    if (res.length) this.push(`let ${res.join(", ")};`);
    const vars = new Map<number, Val>();
    for (const [i, p] of f.params.entries()) {
      const a = args[i] as Val;
      if (!p.assigned) {
        vars.set(p.id, a);
        continue;
      }
      // The argument may name the caller's variable, so an assigned parameter gets its own copy.
      const names = a.map((_, k) => this.fresh(`${p.name}${a.length > 1 ? `_${k}` : ""}_`));
      for (const [k, n] of names.entries()) this.push(`let ${n} = ${a[k]};`);
      vars.set(p.id, names);
    }
    this.frames.push({ res, label, vars });
    const loops = this.loopLabels;
    this.loopLabels = [];
    this.push(`${label}: {`);
    this.block(f.body);
    this.push("}");
    this.loopLabels = loops;
    this.frames.pop();
    return res;
  }

  private block(xs: Stmt[]) {
    const pad = this.pad;
    this.pad += "  ";
    for (const x of xs) this.st(x);
    this.pad = pad;
  }

  private st(x: Stmt) {
    switch (x.k) {
      case "var": {
        const t = x.vt as T;
        const init = x.init ? this.ex(x.init) : zeros(t);
        const names = init.map((_, k) => this.fresh(`${x.name}${t.k === "v" ? `_${XYZW[k]}` : t.k === "st" ? `_${k}` : ""}_`));
        names.forEach((n, k) => {
          this.push(`let ${n} = ${init[k]};`);
        });
        this.vars.set(x.id as number, names);
        return;
      }
      case "assign": {
        const target = this.place(x.target);
        let v = this.ex(x.value);
        const tt = x.target.t as T;
        if (x.op !== "=") {
          const op = x.op.slice(0, -1);
          const cur = target;
          const b = v.length === 1 ? Array(cur.length).fill(v[0]) : v;
          v = cur.map((c, k) => this.r(this.arith(op, c, b[k] as string, tt), tt));
        }
        // Read every component before writing any, so `v = v.yx` swaps.
        const vals = target.length > 1 ? this.bindAll(v) : v;
        target.forEach((n, k) => {
          this.push(`${n} = ${vals[k]};`);
        });
        return;
      }
      case "inc": {
        const [n] = this.place(x.target);
        if (comp(x.target.t as T) === "u32") this.push(`${n} = (${n} ${x.op[0]} 1) >>> 0;`);
        else this.push(`${n}${x.op};`);
        return;
      }
      case "if": {
        const [c] = this.ex(x.c);
        this.push(`if (${c}) {`);
        this.scoped(x.then);
        if (x.else) {
          this.push("} else {");
          this.scoped(x.else);
        }
        this.push("}");
        return;
      }
      case "for": {
        this.push("{");
        const pad = this.pad;
        this.pad += "  ";
        if (x.init) this.st(x.init);
        const loop = this.fresh("L");
        const body = this.fresh("B");
        this.push(`${loop}: for (;;) {`);
        this.pad += "  ";
        if (x.c) {
          const [c] = this.ex(x.c);
          this.push(`if (!(${c})) break;`);
        }
        this.loopLabels.push(`${loop}|${body}`);
        this.push(`${body}: {`);
        this.scoped(x.body);
        this.push("}");
        this.loopLabels.pop();
        if (x.step) this.st(x.step);
        this.pad = pad;
        this.push("  }");
        this.push("}");
        return;
      }
      case "break":
      case "continue": {
        const [loop, body] = (this.loopLabels.at(-1) as string).split("|");
        this.push(x.k === "break" ? `break ${loop};` : `break ${body};`);
        return;
      }
      case "ret": {
        const frame = this.frames.at(-1) as { res: string[]; label: string };
        if (x.e) {
          const v = this.ex(x.e);
          frame.res.forEach((r, k) => {
            this.push(`${r} = ${v[k]};`);
          });
        }
        this.push(`break ${frame.label};`);
        return;
      }
      case "expr":
        if (x.e.k === "call") this.ex(x.e);
        return;
    }
  }
  private bindAll(v: Val): Val {
    return v.map((c) => {
      const name = this.fresh("t");
      this.push(`const ${name} = ${c};`);
      return name;
    });
  }
  private scoped(xs: Stmt[]) {
    this.block(xs);
  }

  /** The JS variables an assignment target names. */
  private place(e: Expr): string[] {
    if (e.k === "id") return this.ex(e);
    if (e.k === "mem") return member(this.place(e.e), e.e.t as T, e.name);
    if (e.k === "idx" && e.i.k === "num") return [this.place(e.e)[e.i.v] as string];
    throw new Error("bad assignment target");
  }

  private arith(op: string, a: string, b: string, t: T): string {
    if (comp(t) === "u32") {
      if (op === "/") return `((${a} / ${b}) >>> 0)`;
      if (op === "*") return `(Math.imul(${a}, ${b}) >>> 0)`;
      if (op === ">>") return `(${a} >>> ${b})`;
      return `((${a} ${op} ${b}) >>> 0)`;
    }
    if (comp(t) === "i32") {
      if (op === "/") return `(Math.trunc(${a} / ${b}) | 0)`;
      if (op === "*") return `Math.imul(${a}, ${b})`;
      return `((${a} ${op} ${b}) | 0)`;
    }
    return `(${a} ${op} ${b})`;
  }

  ex(e: Expr): Val {
    const t = e.t as T;
    switch (e.k) {
      case "num":
        return [this.lit(e.v, t)];
      case "bool":
        return [String(e.v)];
      case "id": {
        const s = e.sym;
        if (!s) throw new Error(`unresolved '${e.name}'`);
        if (s.kind === "local" || s.kind === "param") return this.vars.get(s.id) as Val;
        if (s.kind === "uniform") {
          if (t.k === "v") return Array.from({ length: t.n }, (_, k) => `u_${e.name}_${XYZW[k]}`);
          return [`u_${e.name}`];
        }
        const c = this.m.consts.find((x) => x.name === e.name);
        if (!c) throw new Error(`no constant '${e.name}'`);
        if (c.t.k === "s" && c.t.s === "bool") return [String(c.value[0] === 1)];
        return c.value.map((v) => this.lit(v, c.t));
      }
      case "un": {
        const v = this.ex(e.e);
        if (e.op === "!") return [`(!${v[0]})`];
        if (e.op === "~") return this.bind(v.map((c) => (comp(t) === "u32" ? `(~${c} >>> 0)` : `(~${c})`)));
        return this.bind(v.map((c) => (comp(t) === "i32" ? `(-(${c}) | 0)` : `(-(${c}))`)));
      }
      case "bin": {
        if (e.op === "&&" || e.op === "||") return this.logic(e);
        const a = this.ex(e.a);
        const b = this.ex(e.b);
        if (["<", ">", "<=", ">="].includes(e.op)) return this.bind([`(${a[0]} ${e.op} ${b[0]})`]);
        if (e.op === "==" || e.op === "!=") return this.bind([`(${a[0]} ${e.op}= ${b[0]})`]);
        const n = Math.max(a.length, b.length);
        const at = (v: Val, k: number) => (v.length === 1 ? (v[0] as string) : (v[k] as string));
        const out: string[] = [];
        for (let k = 0; k < n; k++) {
          const x = at(a, k);
          const y = at(b, k);
          out.push(this.r(e.op === "%" ? `(${x} % ${y})` : this.arith(e.op, x, y, t), t));
        }
        return this.bind(out);
      }
      case "tern": {
        const [c] = this.ex(e.c);
        const res = Array.from({ length: width(t) }, () => this.fresh("q"));
        this.push(`let ${res.join(", ")};`);
        this.push(`if (${c}) {`);
        this.branch(e.a, res);
        this.push("} else {");
        this.branch(e.b, res);
        this.push("}");
        return res;
      }
      case "mem":
        return member(this.ex(e.e), e.e.t as T, e.name);
      case "obj":
        return e.fields.flatMap((f) => this.ex(f.e));
      case "idx": {
        const base = e.e.t as T;
        if (base.k === "a") {
          const [i] = this.bind(this.ex(e.i));
          const w = width(base.of);
          const arr =
            (e.e as { sym?: { kind: string } }).sym?.kind === "uniform"
              ? `U_${(e.e as { name: string }).name}`
              : `K_${(e.e as { name: string }).name}`;
          const idx = w === 1 ? [`${arr}[${i}]`] : Array.from({ length: w }, (_, k) => `${arr}[${i} * ${w} + ${k}]`);
          return this.bind(idx);
        }
        const v = this.ex(e.e);
        if (e.i.k === "num") return [v[e.i.v] as string];
        const [i] = this.bind(this.ex(e.i));
        return this.bind([`[${v.join(", ")}][${i}]`]);
      }
      case "arr":
        throw new Error("array literal in a function");
      case "call":
        return this.call(e);
    }
  }

  /** A number converted between f32, i32 and u32. Between the integers the bits stay as they are. */
  private int(x: string, from: string, to: string, t: T): string {
    if (to === "f32") return this.r(x, t);
    if (from === to) return x;
    const whole = from === "f32" ? `Math.trunc(${x})` : x;
    return to === "u32" ? `(${whole} >>> 0)` : from === "u32" ? `(${x} | 0)` : whole;
  }

  private branch(e: Expr, res: string[]) {
    const pad = this.pad;
    this.pad += "  ";
    const v = this.ex(e);
    res.forEach((r, k) => {
      this.push(`${r} = ${v[k]};`);
    });
    this.pad = pad;
  }
  private logic(e: Extract<Expr, { k: "bin" }>): Val {
    const [a] = this.ex(e.a);
    const r = this.fresh("b");
    this.push(`let ${r} = ${a};`);
    this.push(`if (${e.op === "&&" ? r : `!${r}`}) {`);
    this.branch(e.b, [r]);
    this.push("}");
    return [r];
  }

  private call(e: Extract<Expr, { k: "call" }>): Val {
    const t = e.t as T;
    const name = e.name;
    const user = this.fns.get(name);
    if (user)
      return this.inline(
        user,
        e.args.map((a) => this.bind(this.ex(a))),
      );
    const ext = this.m.externs.get(name);
    if (ext && this.textures.has(name)) {
      // Clamped to the edge, as textureReads() does on the GPU: an out-of-range read gives the border texel.
      const [rx, ry] = this.ex(e.args[0] as Expr);
      const [qx, qy] = this.bindAll([`(${rx} < 0 ? 0 : ${rx} >= GW ? GW - 1 : ${rx})`, `(${ry} < 0 ? 0 : ${ry} >= GH ? GH - 1 : ${ry})`]);
      if (this.planar) {
        // Left unbound: a grid entry never writes the arrays it reads, so a component is loaded only where it is used.
        const [i] = this.bindAll([`${qy} * GW + ${qx}`]);
        return [0, 1, 2, 3].map((k) => `X_${name}_${k}[${i}]`);
      }
      const [i] = this.bindAll([`(${qy} * GW + ${qx}) * 4`]);
      return this.bindAll([0, 1, 2, 3].map((k) => `X_${name}[${i} + ${k}]`));
    }
    if (ext) {
      const args = e.args.flatMap((a) => this.ex(a));
      if (ext.ret.k === "v") {
        this.push(`h_${name}(H, ${args.join(", ")});`);
        return this.bindAll(Array.from({ length: ext.ret.n }, (_, k) => `H[${k}]`));
      }
      return this.bind([`h_${name}(${args.join(", ")})`]);
    }
    const args = e.args.map((a) => this.ex(a));
    const w = width(t);
    const each = (f: (...xs: string[]) => string) =>
      this.bind(
        Array.from({ length: w }, (_, k) => this.r(f(...args.map((v) => (v.length === 1 ? (v[0] as string) : (v[k] as string)))), t)),
      );
    if (/^vec[234][fiub]$/.test(name)) {
      const parts = args.flat();
      const from = comp(e.args[0]?.t ?? t);
      const to = comp(t);
      if (from !== to && parts.length === w) {
        const conv = (x: string) => (to === "bool" ? `(${x} !== 0)` : from === "bool" ? `(${x} ? 1 : 0)` : this.int(x, from, to, t));
        return this.bind(parts.map(conv));
      }
      if (parts.length === 0) return Array(w).fill(to === "bool" ? "false" : "0");
      if (parts.length === 1) return Array(w).fill(parts[0]);
      return parts;
    }
    const a0 = e.args[0]?.t as T;
    switch (name) {
      case "f32":
        return comp(a0) === "bool" ? this.bind([`(${args[0]?.[0]} ? 1 : 0)`]) : [this.r(args[0]?.[0] as string, t)];
      case "i32":
      case "u32":
        return comp(a0) === "bool"
          ? this.bind([`(${args[0]?.[0]} ? 1 : 0)`])
          : this.bind([this.int(args[0]?.[0] as string, comp(a0), name, t)]);
      case "bool":
        return this.bind([`(${args[0]?.[0]} !== 0)`]);
      case "exp":
      case "log":
      case "sqrt":
      case "sin":
      case "cos":
      case "tan":
      case "asin":
      case "acos":
      case "atan":
      case "tanh":
      case "floor":
      case "ceil":
      case "trunc":
      case "sign":
      case "log2":
        return each((x) => `Math.${name}(${x})`);
      case "abs":
        // abs() of the most negative i32 is itself on the GPU.
        return each((x) => (comp(t) === "i32" ? `(Math.abs(${x}) | 0)` : `Math.abs(${x})`));
      case "round":
        return each((x) => `Math.round(${x})`);
      case "exp2":
        return each((x) => `(2 ** ${x})`);
      case "inverseSqrt":
        return each((x) => `(1 / Math.sqrt(${x}))`);
      case "fract":
        return each((x) => `(${x} - Math.floor(${x}))`);
      case "saturate":
        return each((x) => `Math.min(Math.max(${x}, 0), 1)`);
      case "min":
      case "max":
        return each((x, y) => `Math.${name}(${x}, ${y})`);
      case "pow":
        return each((x, y) => `(${x} ** ${y})`);
      case "atan2":
        return each((y, x) => `Math.atan2(${y}, ${x})`);
      case "mod":
        return each((x, y) => `(${x} - ${y} * Math.floor(${x} / ${y}))`);
      case "step":
        return each((edge, x) => `(${x} < ${edge} ? 0 : 1)`);
      case "clamp":
        return each((x, lo, hi) => `Math.min(Math.max(${x}, ${lo}), ${hi})`);
      case "mix":
        return each((x, y, a) => `(${x} * (1 - ${a}) + ${y} * ${a})`);
      case "smoothstep": {
        const s = each((e0, e1, x) => `Math.min(Math.max((${x} - ${e0}) / (${e1} - ${e0}), 0), 1)`);
        return this.bind(s.map((c) => this.r(`(${c} * ${c} * (3 - 2 * ${c}))`, t)));
      }
      case "lessThan":
        return each((x, y) => `(${x} < ${y})`);
      case "lessThanEqual":
        return each((x, y) => `(${x} <= ${y})`);
      case "greaterThan":
        return each((x, y) => `(${x} > ${y})`);
      case "greaterThanEqual":
        return each((x, y) => `(${x} >= ${y})`);
      case "equal":
        return each((x, y) => `(${x} === ${y})`);
      case "notEqual":
        return each((x, y) => `(${x} !== ${y})`);
      case "not":
        return each((x) => `(!${x})`);
      case "all":
      case "any":
        return this.bind([`(${(args[0] as Val).join(name === "all" ? " && " : " || ")})`]);
      case "dot": {
        const [a, b] = args as [Val, Val];
        return this.bind([this.r(a.map((x, k) => `${x} * ${b[k]}`).join(" + "), t)]);
      }
      case "length": {
        const [a] = args as [Val];
        return this.bind([this.r(a.length === 1 ? `Math.abs(${a[0]})` : `Math.sqrt(${a.map((x) => `${x} * ${x}`).join(" + ")})`, t)]);
      }
      case "distance": {
        const [a, b] = args as [Val, Val];
        const d = this.bind(a.map((x, k) => `(${x} - ${b[k]})`));
        return this.bind([this.r(d.length === 1 ? `Math.abs(${d[0]})` : `Math.sqrt(${d.map((x) => `${x} * ${x}`).join(" + ")})`, t)]);
      }
      case "normalize": {
        const [a] = args as [Val];
        const [len] = this.bind([`Math.sqrt(${a.map((x) => `${x} * ${x}`).join(" + ")})`]);
        return this.bind(a.map((x) => this.r(`(${x} / ${len})`, t)));
      }
      case "cross": {
        const [a, b] = args as [Val, Val];
        const [ax, ay, az] = a;
        const [bx, by, bz] = b;
        return this.bind(
          [`(${ay} * ${bz} - ${az} * ${by})`, `(${az} * ${bx} - ${ax} * ${bz})`, `(${ax} * ${by} - ${ay} * ${bx})`].map((c) =>
            this.r(c, t),
          ),
        );
      }
    }
    throw new Error(`no CPU version of ${name}()`);
  }
}

/** Compiles the module's CPU twin into callable functions. */
export function cpu<F = Record<string, (...args: never[]) => unknown>>(
  m: Module,
  params: Record<string, unknown> = {},
  host: Record<string, unknown> = {},
  opts: JsOptions = {},
): F {
  const create = new Function(toJs(m, opts))() as (p: unknown, h: unknown) => F;
  return create(params, host);
}
