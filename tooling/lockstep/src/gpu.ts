// GLSL ES 3.00 and WGSL from a checked module. Both print declarations only: the host writes main() and defines
// the `declare function`s (texture reads and the like) before this code.
import type { ConstInfo, FnInfo, Module } from "./check.ts";
import type { Expr, Stmt } from "./parse.ts";
import { comp, type T, width } from "./types.ts";

export function float(v: number): string {
  if (!Number.isFinite(v)) throw new Error(`${v} has no shader literal`);
  const s = String(v);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

interface Dialect {
  type(t: T): string;
  num(v: number, t: T): string;
  ctor(t: T, args: string[]): string;
  call(name: string, args: string[], e: Extract<Expr, { k: "call" }>): string;
  tern(c: string, a: string, b: string): string;
  rem(a: string, b: string, t: T): string;
  /** A shift's amount, already a u32: GLSL leaves 32 and up undefined, so it is masked to the low five bits. */
  shift(b: string): string;
  decl(kind: "let" | "const", name: string, t: T, init: string): string;
  forInit(name: string, t: T, init: string): string;
  fn(f: FnInfo, params: string): string;
  uniform(name: string, t: T): string;
  constant(c: ConstInfo): string;
}

const GLSL_FNS: Record<string, string> = { inverseSqrt: "inversesqrt", atan2: "atan" };

const glsl: Dialect = {
  type(t) {
    if (t.k === "s") return t.s === "f32" ? "float" : t.s === "i32" ? "int" : t.s === "u32" ? "uint" : "bool";
    if (t.k === "v") return `${t.s === "i32" ? "i" : t.s === "u32" ? "u" : t.s === "bool" ? "b" : ""}vec${t.n}`;
    if (t.k === "a") return glsl.type(t.of);
    if (t.k === "st") return t.name;
    return "void";
  },
  num: (v, t) => (comp(t) === "f32" ? float(v) : comp(t) === "u32" ? `${v}u` : String(v)),
  ctor: (t, args) => `${glsl.type(t)}(${args.join(", ")})`,
  call(name, args, e) {
    if (name === "saturate") return `clamp(${args[0]}, 0.0, 1.0)`;
    // ANGLE's Direct3D 11 backend computes fract() of a large float imprecisely (fract(3e9 + 0.04) gives 0.04, not
    // 0); GLSL defines it as x - floor(x), which is exact there.
    if (name === "fract") return `(${args[0]} - floor(${args[0]}))`;
    // abs() of the most negative int is itself in WGSL and JavaScript; GLSL leaves it open and ANGLE's Direct3D 11
    // backend gives a value that clamp() then misreads. Negation wraps everywhere, so max(x, -x) agrees.
    if (name === "abs" && comp(e.t as T) === "i32") return `max(${args[0]}, -${args[0]})`;
    // ANGLE's D3D11 backend prints float sign() as HLSL sign(), which returns an int. Passed to one of ANGLE's own
    // vecN constructors, the int can pick a bvecN overload (present when the shader converts a bool vector), so
    // sign(-2.0) becomes true, then 1.0. Comparisons give the same values on every backend.
    const t = e.t as T;
    if (name === "sign" && comp(t) === "f32") {
      const x = args[0] as string;
      if (t.k !== "v") return `(float(${x} > 0.0) - float(${x} < 0.0))`;
      const v = glsl.type(t);
      return `(${v}(greaterThan(${x}, ${v}(0.0))) - ${v}(lessThan(${x}, ${v}(0.0))))`;
    }
    return `${GLSL_FNS[name] ?? name}(${args.join(", ")})`;
  },
  tern: (c, a, b) => `(${c} ? ${a} : ${b})`,
  // Truncated remainder, as JavaScript's `%` (GLSL's mod() floors). GLSL ES leaves int `%` undefined when an operand
  // is negative (ANGLE folds -4 % 7 to 0), so ints use division, which truncates.
  rem: (a, b, t) =>
    comp(t) === "f32" ? `(${a} - ${b} * trunc(${a} / ${b}))` : comp(t) === "u32" ? `(${a} % ${b})` : `(${a} - ${b} * (${a} / ${b}))`,
  shift: (b) => `(${b} & 31u)`,
  decl: (_kind, name, t, init) => `${glsl.type(t)} ${name} = ${init};`,
  forInit: (name, t, init) => `${glsl.type(t)} ${name} = ${init}`,
  fn: (f, params) => `${glsl.type(f.ret)} ${f.name}(${params})`,
  uniform: (name, t) => `uniform ${glsl.type(t)} ${name}${t.k === "a" ? `[${t.len}]` : ""};`,
  constant(c) {
    const t = c.t;
    if (t.k === "a") {
      const w = width(t.of);
      const items = Array.from({ length: t.len }, (_, i) => literal(glsl, t.of, c.value.slice(i * w, i * w + w)));
      return `const ${glsl.type(t.of)} ${c.name}[${t.len}] = ${glsl.type(t.of)}[${t.len}](${items.join(", ")});`;
    }
    return `const ${glsl.type(t)} ${c.name} = ${literal(glsl, t, c.value)};`;
  },
};

const WGSL_COMPARE: Record<string, string> = {
  lessThan: "<",
  lessThanEqual: "<=",
  greaterThan: ">",
  greaterThanEqual: ">=",
  equal: "==",
  notEqual: "!=",
};

const wgsl: Dialect = {
  type(t) {
    if (t.k === "s") return t.s === "abs" ? "i32" : t.s;
    if (t.k === "v") return t.s === "bool" ? `vec${t.n}<bool>` : `vec${t.n}${t.s[0]}`;
    if (t.k === "a") return `array<${wgsl.type(t.of)}, ${t.len}>`;
    if (t.k === "st") return t.name;
    return "";
  },
  num: (v, t) => (comp(t) === "f32" ? float(v) : comp(t) === "i32" ? `${v}i` : comp(t) === "u32" ? `${v}u` : String(v)),
  ctor: (t, args) => `${wgsl.type(t)}(${args.join(", ")})`,
  call(name, args) {
    const op = WGSL_COMPARE[name];
    if (op) return `(${args[0]} ${op} ${args[1]})`;
    if (name === "not") return `(!${args[0]})`;
    // fract() of a large float is imprecise on some GPUs; WGSL defines it as x - floor(x), which is exact.
    if (name === "fract") return `(${args[0]} - floor(${args[0]}))`;
    if (name === "mod") return `(${args[0]} - ${args[1]} * floor(${args[0]} / ${args[1]}))`;
    return `${name}(${args.join(", ")})`;
  },
  tern: (c, a, b) => `select(${b}, ${a}, ${c})`,
  rem: (a, b) => `(${a} % ${b})`,
  shift: (b) => b,
  decl: (kind, name, t, init) => `${kind === "const" ? "let" : "var"} ${name}: ${wgsl.type(t)} = ${init};`,
  forInit: (name, t, init) => `var ${name}: ${wgsl.type(t)} = ${init}`,
  fn: (f, params) => `fn ${f.name}(${params})${f.ret.k === "void" ? "" : ` -> ${wgsl.type(f.ret)}`}`,
  uniform: () => "",
  constant(c) {
    const t = c.t;
    if (t.k === "a") {
      const w = width(t.of);
      const items = Array.from({ length: t.len }, (_, i) => literal(wgsl, t.of, c.value.slice(i * w, i * w + w)));
      // A private var, not a const: a const array indexed at run time is copied per use on some drivers.
      return `var<private> ${c.name}: ${wgsl.type(t)} = ${wgsl.type(t)}(${items.join(", ")});`;
    }
    return `const ${c.name}: ${wgsl.type(t)} = ${literal(wgsl, t, c.value)};`;
  },
};

/** Whether `e` is known when the shader compiles, so a compiler may fold it into a literal. */
const constant = (e: Expr): boolean =>
  e.k === "num" ||
  (e.k === "id" && e.sym?.kind === "const") ||
  (e.k === "call" && /^(f32|i32|u32|vec[234][fiu])$/.test(e.name) && e.args.every(constant)) ||
  (e.k === "mem" && constant(e.e)) ||
  (e.k === "un" && constant(e.e)) ||
  (e.k === "bin" && constant(e.a) && constant(e.b));

function literal(d: Dialect, t: T, v: number[]): string {
  if (t.k === "s") return t.s === "bool" ? String(v[0] === 1) : d.num(v[0] as number, t);
  const s = (t as { s: "f32" | "i32" | "u32" | "bool" }).s;
  return d.ctor(
    t,
    v.map((x) => (s === "bool" ? String(x === 1) : d.num(x, { k: "s", s }))),
  );
}

export interface UniformLayout {
  /** The uniform block's size in bytes, rounded to 16 as WGSL requires. */
  size: number;
  fields: { name: string; offset: number; type: string; components: number }[];
}

/** Offsets in the WGSL uniform struct, so a host can fill it from a Float32Array. */
export function uniformLayout(m: Module): UniformLayout {
  let offset = 0;
  const fields = m.uniforms.map((u) => {
    if (u.t.k === "a")
      throw new Error(
        `uniform array '${u.name}': bake it, or leave WGSL out with targets: ["glsl", "js"] (WGSL uniform arrays need padding lockstep doesn't do yet)`,
      );
    if (comp(u.t) === "bool")
      throw new Error(
        `uniform bool '${u.name}': WGSL can't put a bool in a uniform buffer; bake it, use an i32, or leave WGSL out with targets: ["glsl", "js"]`,
      );
    const n = width(u.t);
    const align = n === 1 ? 4 : n === 2 ? 8 : 16;
    offset = Math.ceil(offset / align) * align;
    const f = { name: u.name, offset, type: wgsl.type(u.t), components: n };
    offset += n * 4;
    return f;
  });
  return { size: Math.ceil(offset / 16) * 16, fields };
}

/** Marks a late constant's value in GLSL (GLSL has no @), `LATE name LATE`, for the host to replace with a literal. */
export const LATE = "@";

function emit(
  m: Module,
  d: Dialect,
  isWgsl: boolean,
  opts: { group?: number; binding?: number; params?: string; late?: readonly string[] | undefined },
): string {
  const out: string[] = [];
  const names = new Map<number, string>();
  const used = new Set<string>();
  const nameFor = (id: number, base: string) => {
    let n = names.get(id);
    if (!n) {
      n = base;
      for (let i = 2; used.has(n); i++) n = `${base}_${i}`;
      used.add(n);
      names.set(id, n);
    }
    return n;
  };
  const params = opts.params ?? "params";
  const ex = (e: Expr): string => {
    const t = e.t as T;
    switch (e.k) {
      case "num":
        return e.v < 0 ? `(${d.num(e.v, t)})` : d.num(e.v, t);
      case "bool":
        return String(e.v);
      case "id": {
        const s = e.sym;
        if (!s) throw new Error(`unresolved '${e.name}'`);
        if (s.kind === "local" || s.kind === "param") return names.get(s.id) as string;
        if (s.kind === "uniform" && isWgsl) return `${params}.${e.name}`;
        return e.name;
      }
      case "un":
        return `(${e.op}${ex(e.e)})`;
      case "bin":
        if (e.op === "%") return d.rem(ex(e.a), ex(e.b), t);
        if (e.op === "<<" || e.op === ">>") {
          const a = ex(e.a);
          const s = d.shift(ex(e.b));
          // ANGLE's Direct3D 11 backend prints uint constants without their 'u', so HLSL types a shifted constant
          // as an int: >> copies the sign bit in and the int carries into %, / and the rest. Or-ing in a run-time
          // zero of type uint keeps the value and makes HLSL see a uint.
          if (!isWgsl && comp(t) === "u32" && constant(e.a)) return `((${a} | (${s} & 0u)) ${e.op} ${s})`;
          return `(${a} ${e.op} ${s})`;
        }
        return `(${ex(e.a)} ${e.op} ${ex(e.b)})`;
      case "tern":
        return d.tern(ex(e.c), ex(e.a), ex(e.b));
      case "mem":
        return `${ex(e.e)}.${e.name}`;
      case "idx":
        return `${ex(e.e)}[${ex(e.i)}]`;
      case "arr":
        throw new Error("array literal in a function");
      case "obj":
        return d.ctor(
          t,
          e.fields.map((f) => ex(f.e)),
        );
      case "call": {
        const args = e.args.map(ex);
        if (/^(f32|i32|u32|bool|vec[234][fiub])$/.test(e.name)) {
          if (t.k === "v" && args.length === 0) return zero(t);
          return d.ctor(t, args);
        }
        return d.call(e.name, args, e);
      }
    }
  };
  const zero = (t: T): string =>
    t.k === "st"
      ? d.ctor(
          t,
          t.fields.map((f) => zero(f.t)),
        )
      : comp(t) === "bool"
        ? t.k === "v"
          ? d.ctor(t, ["false"])
          : "false"
        : t.k === "v"
          ? d.ctor(t, [d.num(0, t)])
          : d.num(0, t);
  const st = (x: Stmt, pad: string): void => {
    switch (x.k) {
      case "var": {
        const name = nameFor(x.id as number, x.name);
        out.push(pad + d.decl(x.kind, name, x.vt as T, x.init ? ex(x.init) : zero(x.vt as T)));
        return;
      }
      case "assign": {
        const v = ex(x.value);
        out.push(`${pad}${ex(x.target)} ${x.op} ${x.op === "<<=" || x.op === ">>=" ? d.shift(v) : v};`);
        return;
      }
      case "inc":
        out.push(`${pad}${ex(x.target)}${x.op};`);
        return;
      case "if":
        out.push(`${pad}if (${ex(x.c)}) {`);
        for (const y of x.then) st(y, `${pad}  `);
        if (x.else) {
          out.push(`${pad}} else {`);
          for (const y of x.else) st(y, `${pad}  `);
        }
        out.push(`${pad}}`);
        return;
      case "for": {
        let init = "";
        if (x.init?.k === "var")
          init = d.forInit(nameFor(x.init.id as number, x.init.name), x.init.vt as T, x.init.init ? ex(x.init.init) : zero(x.init.vt as T));
        else if (x.init?.k === "assign") init = `${ex(x.init.target)} ${x.init.op} ${ex(x.init.value)}`;
        const step =
          x.step?.k === "inc"
            ? `${ex(x.step.target)}${x.step.op}`
            : x.step?.k === "assign"
              ? `${ex(x.step.target)} ${x.step.op} ${ex(x.step.value)}`
              : "";
        out.push(`${pad}for (${init}; ${x.c ? ex(x.c) : "true"}; ${step}) {`);
        for (const y of x.body) st(y, `${pad}  `);
        out.push(`${pad}}`);
        return;
      }
      case "ret":
        out.push(`${pad}return${x.e ? ` ${ex(x.e)}` : ""};`);
        return;
      case "expr":
        if (x.e.k === "call") out.push(`${pad}${ex(x.e)};`);
        return;
      case "break":
      case "continue":
        out.push(`${pad}${x.k};`);
        return;
    }
  };

  for (const s of m.structs) {
    const fields = s.fields.map((f) => (isWgsl ? `  ${f.name}: ${d.type(f.t)},` : `  ${d.type(f.t)} ${f.name};`));
    out.push(`struct ${s.name} {\n${fields.join("\n")}\n}${isWgsl ? "" : ";"}`);
  }
  for (const c of m.consts) out.push(d.constant(c));
  if (isWgsl && m.uniforms.length) {
    const layout = uniformLayout(m);
    out.push(`struct Params {\n${layout.fields.map((f) => `  ${f.name}: ${f.type},`).join("\n")}\n}`);
    out.push(`@group(${opts.group ?? 0}) @binding(${opts.binding ?? 0}) var<uniform> ${params}: Params;`);
  } else
    for (const u of m.uniforms) {
      if (!opts.late?.includes(u.name)) out.push(d.uniform(u.name, u.t));
      else if (u.t.k === "a" || u.t.k === "st") throw new Error(`'${u.name}' can't be late: only scalars and vectors`);
      else out.push(`const ${d.type(u.t)} ${u.name} = ${LATE}${u.name}${LATE};`);
    }
  for (const f of m.fns) {
    names.clear();
    used.clear();
    // WGSL parameters are immutable, so one the body assigns arrives under another name and is copied into a var.
    const copies: string[] = [];
    const ps = f.params.map((p) => {
      const n = nameFor(p.id, p.name);
      let pn = n;
      if (isWgsl && p.assigned) {
        pn = `${n}_in`;
        for (let i = 2; used.has(pn); i++) pn = `${n}_in${i}`;
        used.add(pn);
        copies.push(`  var ${n}: ${d.type(p.t)} = ${pn};`);
      }
      return isWgsl ? `${pn}: ${d.type(p.t)}` : `${d.type(p.t)} ${pn}`;
    });
    out.push(`${d.fn(f, ps.join(", "))} {`);
    out.push(...copies);
    for (const x of f.body) st(x, "  ");
    out.push("}");
  }
  return `${out.join("\n")}\n`;
}

/** `late` names uniforms to print as constants whose value the host fills in at run time (see `LATE`). */
export const toGlsl = (m: Module, late?: readonly string[]) => emit(m, glsl, false, { late });
export const toWgsl = (m: Module, opts: { group?: number; binding?: number; params?: string } = {}) => emit(m, wgsl, true, opts);
