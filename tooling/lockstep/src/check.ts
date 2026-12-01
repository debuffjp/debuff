// Types every expression, resolves every name and rejects what the three targets cannot all do.
import { type Expr, type Item, parse, ShaderError, type Stmt, type Sym, type TypeRef } from "./parse.ts";
import { ABS, BOOL, comp, F32, I32, isInt, named, same, show, type T, U32, VOID, vec, width } from "./types.ts";

export type Bake = Record<string, number | boolean | readonly number[] | readonly (readonly number[])[]>;

export interface FnInfo {
  name: string;
  params: { name: string; t: T; id: number; assigned?: boolean }[];
  ret: T;
  body: Stmt[];
  exported: boolean;
}
export interface ConstInfo {
  name: string;
  t: T;
  /** Every component in order, booleans as 0 and 1. */
  value: number[];
}
export interface ExternInfo {
  name: string;
  params: T[];
  ret: T;
}
export interface Module {
  /** Callees before callers, as GLSL needs. */
  fns: FnInfo[];
  uniforms: { name: string; t: T }[];
  consts: ConstInfo[];
  externs: Map<string, ExternInfo>;
  /** In declaration order, so each one's fields are declared before it. */
  structs: Extract<T, { k: "st" }>[];
}

// Names that are fine in TypeScript but reserved in GLSL ES 3.00 or WGSL.
const RESERVED = new Set(
  "fn loop override struct uniform sample input output filter texture active common partition smooth flat centroid attribute varying precision highp mediump lowp layout location binding group discard bitcast alias const_assert diagnostic enable requires unifor buffer shared coherent volatile restrict readonly writeonly resource packed goto inline noinline external interface long short double half fixed unsigned superp sizeof cast namespace using row_major mat2 mat3 mat4 vec2 vec3 vec4 ivec2 ivec3 ivec4 bvec2 bvec3 bvec4 float int uint main".split(
    " ",
  ),
);

const FLOAT1 = new Set(
  "exp exp2 log log2 sqrt inverseSqrt sin cos tan asin acos atan tanh floor ceil fract round trunc saturate".split(" "),
);
const NUM1 = new Set(["abs", "sign"]);

// Operators on i32 and u32 only. Shifts take their amount modulo 32, as JavaScript and WGSL do.
const BITS = new Set(["&", "|", "^", "<<", ">>"]);
const isShift = (op: string) => op === "<<" || op === ">>";
const RANGE = { i32: [-(2 ** 31), 2 ** 31 - 1], u32: [0, 2 ** 32 - 1] } as const;

// The vector comparison for each operator. GLSL and WGSL disagree on what `a == b` means for vectors, so lockstep
// rejects the operators and names the function.
const COMPARE: Record<string, string> = {
  "<": "lessThan",
  "<=": "lessThanEqual",
  ">": "greaterThan",
  ">=": "greaterThanEqual",
  "==": "equal",
  "!=": "notEqual",
};

// Every builtin and constructor, for "did you mean" suggestions.
const BUILTINS = [
  ...FLOAT1,
  ...NUM1,
  ..."min max pow atan2 mod step clamp mix smoothstep dot distance length normalize cross".split(" "),
  ..."lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual all any not".split(" "),
  ..."f32 i32 u32 bool vec2f vec3f vec4f vec2i vec3i vec4i vec2u vec3u vec4u vec2b vec3b vec4b".split(" "),
];
// Names from GLSL, HLSL and JavaScript that lockstep spells differently.
const ALIASES: Record<string, string> = {
  lerp: "mix",
  frac: "fract",
  fmod: "mod",
  rsqrt: "inverseSqrt",
  inversesqrt: "inverseSqrt",
  atan: "atan (one argument) or atan2(y, x)",
  float: "f32",
  int: "i32",
  uint: "u32",
  uvec2: "vec2u",
  uvec3: "vec3u",
  uvec4: "vec4u",
  vec2: "vec2f",
  vec3: "vec3f",
  vec4: "vec4f",
  ivec2: "vec2i",
  ivec3: "vec3i",
  ivec4: "vec4i",
  float2: "vec2f",
  float3: "vec3f",
  float4: "vec4f",
  sqr: "x * x",
  hypot: "length(vec2f(x, y))",
};

// GLSL and WGSL builtins lockstep doesn't have yet, so the suggestion doesn't offer a near-miss name instead.
const MISSING = new Set(
  "sinh cosh asinh acosh atanh fma ldexp frexp modf reflect refract faceforward determinant transpose inverse degrees radians isnan isinf select texture textureSize texelFetch textureLoad textureDimensions textureSampleLevel inversesqrt dpdx dpdy fwidth dFdx dFdy bitcast countOneBits countLeadingZeros countTrailingZeros reverseBits firstLeadingBit firstTrailingBit extractBits insertBits bitCount bitfieldExtract bitfieldInsert bitfieldReverse findLSB findMSB".split(
    " ",
  ),
);

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0] as number;
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = d[j] as number;
      d[j] = Math.min(cur + 1, (d[j - 1] as number) + 1, prev + (a[i - 1]?.toLowerCase() === b[j - 1]?.toLowerCase() ? 0 : 1));
      prev = cur;
    }
  }
  return d[b.length] as number;
}

/** "; did you mean 'x'?" for the closest name within a small edit distance, or "". */
function suggest(name: string, candidates: Iterable<string>): string {
  const alias = ALIASES[name];
  if (alias) return `; write ${alias}`;
  if (MISSING.has(name)) return ": lockstep doesn't have it yet (debuff.jp/lockstep/language#builtins lists what it has)";
  if (name.length < 3) return "";
  let best = "";
  let bestD = name.length <= 3 ? 1 : 2;
  for (const c of candidates) {
    if (c === name) continue;
    const d = distance(name, c);
    if (d <= bestD && (d < bestD || !best)) {
      best = c;
      bestD = d;
    }
  }
  return best ? `; did you mean '${best}'?` : "";
}

class Scope {
  vars = new Map<string, Sym>();
  readonly parent: Scope | undefined;
  constructor(parent?: Scope) {
    this.parent = parent;
  }
  get(name: string): Sym | undefined {
    return this.vars.get(name) ?? this.parent?.get(name);
  }
  names(): string[] {
    return [...this.vars.keys(), ...(this.parent?.names() ?? [])];
  }
}

/** `sizes` gives an unbaked uniform array its length. */
export function check(src: string, bake: Bake = {}, sizes: Record<string, number> = {}): Module {
  const items = parse(src);
  const fail = (msg: string, at: number): never => {
    throw new ShaderError(msg, at, src);
  };
  const fits = (v: number, s: "i32" | "u32", at: number) => {
    const [lo, hi] = RANGE[s];
    if (!(v >= lo && v <= hi)) fail(`${v} doesn't fit in ${s} (${lo} to ${hi})`, at);
  };
  const structs = new Map<string, Extract<T, { k: "st" }>>();
  const typeOf = (r: TypeRef, len?: number): T => {
    const t = structs.get(r.name) ?? named(r.name);
    if (t?.k === "st" && r.array) fail("arrays of structs are not supported", r.at);
    if (!t) fail(`unknown type '${r.name}' (use f32, i32, u32, bool or vec2f..vec4u)`, r.at);
    if (!r.array) return t as T;
    if (len === undefined) fail("an array needs a known length: bake its value or give it one in `sizes`", r.at);
    return { k: "a", of: t as T, len: len as number };
  };

  const top = new Scope();
  const fnItems = new Map<string, Extract<Item, { k: "fn" }>>();
  const externs = new Map<string, ExternInfo>();
  const consts: ConstInfo[] = [];
  const uniforms: { name: string; t: T }[] = [];
  const declare = (name: string, at: number) => {
    if (RESERVED.has(name)) fail(`'${name}' is reserved in GLSL or WGSL; rename it`, at);
    // GLSL can't redeclare a builtin function's name.
    if (BUILTINS.includes(name)) fail(`'${name}' is a builtin; rename it`, at);
    if (MISSING.has(name)) fail(`'${name}' is a GLSL or WGSL builtin; rename it`, at);
    if (top.vars.has(name) || fnItems.has(name) || externs.has(name)) fail(`'${name}' is declared twice`, at);
  };

  const constEval = (e: Expr): { t: T; value: number[] } => {
    if (e.k === "num") return { t: e.int ? ABS : F32, value: [e.v] };
    if (e.k === "bool") return { t: BOOL, value: [e.v ? 1 : 0] };
    if (e.k === "id") {
      const c = consts.find((x) => x.name === e.name);
      if (!c) fail(`'${e.name}' is not a constant`, e.at);
      return c as ConstInfo;
    }
    if (e.k === "un" && e.op === "-") {
      const v = constEval(e.e);
      return { t: v.t, value: v.value.map((x) => -x) };
    }
    if (e.k === "arr") {
      const items = e.items.map(constEval);
      if (!items.length) fail("an empty array has no type", e.at);
      const of = items.some((x) => comp(x.t) === "f32") ? (items[0]?.t.k === "s" ? F32 : (items[0]?.t as T)) : (items[0]?.t as T);
      return { t: { k: "a", of: of.k === "s" && of.s === "abs" ? F32 : of, len: items.length }, value: items.flatMap((x) => x.value) };
    }
    if (e.k === "call") {
      const t = named(e.name);
      if (t?.k === "v") {
        const value = e.args.flatMap((a) => constEval(a).value);
        const n = t.n;
        return { t, value: value.length === 1 ? Array(n).fill(value[0]) : value.length === 0 ? Array(n).fill(0) : value };
      }
    }
    if (e.k === "bin" && "+-*/".includes(e.op)) {
      const a = constEval(e.a);
      const b = constEval(e.b);
      const f = {
        "+": (x: number, y: number) => x + y,
        "-": (x: number, y: number) => x - y,
        "*": (x: number, y: number) => x * y,
        "/": (x: number, y: number) => x / y,
      }[e.op as "+"];
      if (a.value.length === 1 && b.value.length === 1) {
        const isInt = a.t === ABS && b.t === ABS && e.op !== "/";
        return { t: isInt ? ABS : F32, value: [f(a.value[0] as number, b.value[0] as number)] };
      }
    }
    return fail("a module constant must be made of numbers, arrays and vector constructors", e.at);
  };

  for (const it of items) {
    if (it.k !== "struct") continue;
    if (RESERVED.has(it.name) || structs.has(it.name) || named(it.name)) fail(`'${it.name}' can't name a struct`, it.at);
    const fields = it.fields.map((fd) => {
      if (RESERVED.has(fd.name)) fail(`'${fd.name}' is reserved in GLSL or WGSL; rename it`, fd.at);
      if (fd.type.array) fail("array fields are not supported: use separate fields, or a vec4f for up to four values", fd.at);
      const t = typeOf(fd.type);
      return { name: fd.name, t };
    });
    if (!fields.length) fail("a struct needs at least one field", it.at);
    if (new Set(fields.map((x) => x.name)).size !== fields.length) fail(`'${it.name}' has a field twice`, it.at);
    structs.set(it.name, { k: "st", name: it.name, fields });
  }
  for (const it of items) {
    if (it.k === "struct") continue;
    declare(it.name, it.at);
    if (it.k === "fn") fnItems.set(it.name, it);
    else if (it.k === "extern")
      externs.set(it.name, { name: it.name, params: it.params.map((p) => typeOf(p.type)), ret: it.ret ? typeOf(it.ret) : VOID });
    else if (it.k === "uniform") {
      const b = bake[it.name];
      if (b !== undefined) {
        const flat = (Array.isArray(b) ? (b as readonly (number | readonly number[])[]).flat() : [b]).map(Number);
        const base = named(it.type.name) as T;
        const t = typeOf(it.type, it.type.array ? flat.length / width(base) : undefined);
        if (flat.length !== width(t.k === "a" ? t.of : t) * (t.k === "a" ? t.len : 1))
          fail(
            `baked value for '${it.name}' has ${flat.length} numbers, ${show(t)} needs ${width(t.k === "a" ? t.of : t) * (t.k === "a" ? t.len : 1)}`,
            it.at,
          );
        consts.push({ name: it.name, t, value: flat });
        top.vars.set(it.name, { kind: "const", t, name: it.name });
      } else {
        const t = typeOf(it.type, sizes[it.name]);
        if (t.k === "st") fail("struct uniforms are not supported", it.at);
        uniforms.push({ name: it.name, t });
        top.vars.set(it.name, { kind: "uniform", t, name: it.name });
      }
    } else {
      const v = constEval(it.init);
      let t = v.t.k === "s" && v.t.s === "abs" ? F32 : v.t;
      if (it.type) {
        const want = typeOf(it.type, t.k === "a" ? t.len : undefined);
        const intWant = comp(want) === "i32" || comp(want) === "u32";
        if (intWant && v.t === ABS) fits(v.value[0] as number, comp(want) as "u32", it.at);
        if (!(same(want, t) || (intWant && v.t === ABS) || (want.k === "a" && t.k === "a" && width(want.of) === width(t.of))))
          fail(`'${it.name}' is ${show(want)} but its value is ${show(t)}`, it.at);
        t = want;
      }
      consts.push({ name: it.name, t, value: v.value });
      top.vars.set(it.name, { kind: "const", t, name: it.name });
    }
  }
  for (const [k, v] of Object.entries(bake))
    if (v === undefined || (typeof v === "number" && Number.isNaN(v))) throw new ShaderError(`baked value '${k}' is ${v}`, 0);
  for (const k of Object.keys(bake))
    if (!uniforms.some((u) => u.name === k) && !consts.some((c) => c.name === k))
      throw new ShaderError(`baked value '${k}' has no 'declare const ${k}'`, 0);

  let nextId = 0;
  const infos = new Map<string, FnInfo>();
  for (const f of fnItems.values()) {
    infos.set(f.name, {
      name: f.name,
      params: f.params.map((p) => {
        if (RESERVED.has(p.name)) fail(`'${p.name}' is reserved in GLSL or WGSL; rename it`, p.at);
        return { name: p.name, t: typeOf(p.type), id: nextId++ };
      }),
      ret: f.ret ? typeOf(f.ret) : VOID,
      body: f.body,
      exported: f.exported,
    });
  }
  const calls = new Map<string, Set<string>>();

  /** Gives integer literals inside `e` the kind `s`. */
  const coerce = (e: Expr, s: "f32" | "i32" | "u32" | "bool") => {
    if (!e.t || comp(e.t) !== "abs") return;
    if (s === "bool") fail("expected a bool, found a number: compare it, such as x != 0", e.at);
    if (s === "f32" && (e.k === "un" ? e.op === "~" : e.k === "bin" && BITS.has(e.op)))
      fail(`'${e.k === "un" ? "~" : (e as { op: string }).op}' needs i32 or u32; give the value a type, such as let m: i32 = ...`, e.at);
    if (e.k === "num" && s !== "f32") fits(e.v, s as "i32", e.at);
    e.t = s === "f32" ? F32 : s === "u32" ? U32 : I32;
    // Integer literals joined by operators become one literal, wrapped as at run time: WGSL rejects a constant
    // expression that overflows, where GLSL and JavaScript wrap.
    if ((e.k === "bin" || e.k === "un" || e.k === "call") && s !== "f32") {
      const v = fold(e, s as "i32");
      if (v !== undefined) {
        Object.assign(e as object, { k: "num", v, int: true });
        return;
      }
    }
    if (e.k === "un") coerce(e.e, s);
    if (e.k === "bin") {
      coerce(e.a, s);
      // A shift's amount is a u32 already.
      if (!isShift(e.op)) coerce(e.b, s);
    }
    if (e.k === "tern") {
      coerce(e.a, s);
      coerce(e.b, s);
    }
    // abs(4), min(1, 2) and the like: a builtin of integer literals is one too.
    if (e.k === "call") {
      if (s === "u32" && NUM1.has(e.name)) fail(`${e.name}() of a u32 isn't supported: a u32 is never negative`, e.at);
      for (const a of e.args) coerce(a, s);
    }
  };
  const hasBits = (e: Expr): boolean =>
    e.k === "un"
      ? e.op === "~" || hasBits(e.e)
      : e.k === "bin"
        ? BITS.has(e.op) || hasBits(e.a) || hasBits(e.b)
        : e.k === "tern"
          ? hasBits(e.a) || hasBits(e.b)
          : e.k === "call" && e.args.some(hasBits);
  /** The value of an expression made only of integer literals, as `s` computes it, or undefined. */
  const fold = (e: Expr, s: "i32" | "u32"): number | undefined => {
    const w = (x: number) => (s === "u32" ? x >>> 0 : x | 0);
    if (e.k === "num") {
      if (!e.int) return undefined;
      if (!(e.v >= -(2 ** 31) && e.v <= 2 ** 32 - 1)) fail(`${e.v} doesn't fit in 32 bits`, e.at);
      return w(e.v);
    }
    if (e.k === "un" && (e.op === "~" || e.op === "-")) {
      const x = fold(e.e, s);
      return x === undefined ? undefined : w(e.op === "~" ? ~x : -x);
    }
    if (e.k === "call" && ["min", "max", "clamp", "abs"].includes(e.name)) {
      const xs = e.args.map((x) => fold(x, s));
      if (xs.some((x) => x === undefined)) return undefined;
      const [x, y, z] = xs as number[];
      if (e.name === "abs") return w(Math.abs(x as number));
      if (e.name === "clamp") return Math.min(Math.max(x as number, y as number), z as number);
      return Math[e.name as "min"](x as number, y as number);
    }
    if (e.k !== "bin") return undefined;
    const a = fold(e.a, s);
    const b = isShift(e.op) ? (e.b.k === "num" ? e.b.v : undefined) : fold(e.b, s);
    if (a === undefined || b === undefined) return undefined;
    switch (e.op) {
      case "+":
        return w(a + b);
      case "-":
        return w(a - b);
      case "*":
        return w(Math.imul(a, b));
      case "/":
        return b === 0 ? undefined : w(Math.trunc(a / b));
      case "%":
        return b === 0 ? undefined : w(a % b);
      case "&":
        return w(a & b);
      case "|":
        return w(a | b);
      case "^":
        return w(a ^ b);
      case "<<":
        return w(a << b);
      case ">>":
        return s === "u32" ? a >>> b : a >> b;
    }
    return undefined;
  };
  /** Locals that became i32 only because they start as an integer literal, by id, for error hints. */
  const fromLiteral = new Map<number, string>();
  const hint = (...es: Expr[]) => {
    for (const e of es) {
      const name = e.k === "id" && e.sym?.kind === "local" ? fromLiteral.get(e.sym.id) : undefined;
      if (name) return `. '${name}' is i32 because it starts as an integer literal: give it a '.0' or a type, let ${name} = 0.0;`;
    }
    return "";
  };
  const settle = (e: Expr, def: "f32" | "i32") => {
    // Literals joined by bit operators can only be integers.
    const bits = hasBits(e);
    if (e.t && comp(e.t) === "abs") coerce(e, bits ? "i32" : def);
    return e.t as T;
  };
  /** Checks `e` can be used where `want` is expected, filling in literal kinds. */
  const expect = (e: Expr, want: T, what: string) => {
    if (want.k === "s" || want.k === "v") coerce(e, want.s as "f32");
    if (!same(e.t as T, want)) fail(`${what}: expected ${show(want)}, found ${show(e.t as T)}`, e.at);
  };
  const vecName = (n: number, s: string) => `vec${n}${s[0]}`;
  /** Replaces a scalar argument with a vector of it, so every target sees matching shapes. */
  const splatArg = (args: Expr[], i: number, to: T) => {
    const a = args[i] as Expr;
    if (to.k !== "v" || (a.t as T).k !== "s") return;
    coerce(a, to.s);
    args[i] = { k: "call", name: vecName(to.n, to.s), args: [a], at: a.at, t: to };
  };
  const numeric = (e: Expr, what: string) => {
    const t = e.t as T;
    if (!((t.k === "v" || t.k === "s") && t.s !== "bool")) fail(`${what} needs a number or vector, found ${show(t)}`, e.at);
  };
  /** Shared shape of several numeric arguments; scalars spread over vectors. */
  const unify = (args: Expr[], floatOnly: boolean, at: number) => {
    let shape: T | undefined;
    for (const a of args) {
      numeric(a, "this");
      if ((a.t as T).k === "v") shape = a.t;
    }
    const kinds = new Set(args.map((a) => comp(a.t as T)).filter((k) => k !== "abs"));
    if (kinds.size > 1) fail(`can't mix ${[...kinds].join(" and ")} here; convert with f32(), i32() or u32()${hint(...args)}`, at);
    const kind = floatOnly ? "f32" : ((kinds.values().next().value as "f32" | "i32" | "u32" | undefined) ?? "f32");
    if (floatOnly && (kinds.has("i32") || kinds.has("u32"))) fail("this needs f32; convert with f32()", at);
    if (!floatOnly && kinds.size === 0 && !shape) return ABS;
    for (const a of args) coerce(a, kind);
    if (shape?.k === "v") {
      for (const a of args)
        if ((a.t as T).k === "v" && !same(a.t as T, shape)) fail(`vector sizes differ: ${show(shape)} and ${show(a.t as T)}`, a.at);
      for (let i = 0; i < args.length; i++) splatArg(args, i, shape as T);
      return shape;
    }
    return kind === "f32" ? F32 : kind === "u32" ? U32 : I32;
  };

  function checkFn(f: FnInfo) {
    const scope = new Scope(top);
    for (const p of f.params) scope.vars.set(p.name, { kind: "param", t: p.t, id: p.id });
    const callees = new Set<string>();
    calls.set(f.name, callees);

    /** Types `& | ^ << >>` once both sides are typed. A shift's amount becomes a u32 of the value's shape. */
    const bitop = (e: Extract<Expr, { k: "bin" }>): T => {
      for (const x of [e.a, e.b]) {
        const t = x.t as T;
        if (!((t.k === "s" || t.k === "v") && isInt(t)))
          fail(`'${e.op}' needs i32 or u32, found ${show(t)}${comp(t) === "bool" ? "; for bools write && or ||" : ""}`, x.at);
      }
      if (isShift(e.op)) {
        if (e.b.k === "num" && e.b.v < 0) fail(`shift by 0 to 31, found ${e.b.v}`, e.b.at);
        coerce(e.b, "u32");
        if (e.b.k === "num" && e.b.v > 31) fail(`shift by 0 to 31, found ${e.b.v}`, e.b.at);
        const ta = e.a.t as T;
        let tb = e.b.t as T;
        if (ta.k === "s" && tb.k === "v") fail("can't shift a number by a vector", e.b.at);
        if (ta.k === "v" && tb.k === "v" && ta.n !== tb.n) fail(`vector sizes differ: ${show(ta)} and ${show(tb)}`, e.at);
        if (comp(tb) === "i32") {
          const to = tb.k === "v" ? vec(tb.n, "u32") : U32;
          e.b = { k: "call", name: tb.k === "v" ? vecName(tb.n, "u32") : "u32", args: [e.b], at: e.b.at, t: to };
          tb = to;
        }
        if (ta.k === "v" && tb.k === "s") {
          const args = [e.b];
          splatArg(args, 0, vec(ta.n, "u32"));
          e.b = args[0] as Expr;
        }
        return ta;
      }
      const ka = comp(e.a.t as T);
      const kb = comp(e.b.t as T);
      if (ka === "abs" && kb === "abs") return ABS;
      if (ka === "abs") coerce(e.a, kb as "i32");
      if (kb === "abs") coerce(e.b, ka as "i32");
      const k1 = comp(e.a.t as T);
      const k2 = comp(e.b.t as T);
      if (k1 !== k2) fail(`can't mix ${k1} and ${k2} in '${e.op}'; convert with i32() or u32()`, e.at);
      const va = e.a.t as T;
      const vb = e.b.t as T;
      if (va.k === "v" && vb.k === "v" && va.n !== vb.n) fail(`vector sizes differ: ${show(va)} and ${show(vb)}`, e.at);
      // WGSL has no scalar-with-vector form of these, so the scalar becomes a vector.
      const shape = va.k === "v" ? va : vb;
      if (shape.k === "v") {
        const args = [e.a, e.b];
        splatArg(args, 0, shape);
        splatArg(args, 1, shape);
        [e.a, e.b] = args as [Expr, Expr];
      }
      return shape;
    };

    const ex = (e: Expr, s: Scope): T => {
      e.t = exInner(e, s);
      return e.t;
    };
    const exInner = (e: Expr, s: Scope): T => {
      switch (e.k) {
        case "num":
          return e.int ? ABS : F32;
        case "bool":
          return BOOL;
        case "arr":
          return fail("array literals are only allowed in module constants: move it to the top level, const W = [...]", e.at);
        case "obj":
          return fail("an object here has no known type: give the variable a struct type, or return or pass it", e.at);
        case "id": {
          const sym = s.get(e.name);
          if (!sym)
            return fail(
              fnItems.has(e.name) ? `'${e.name}' is a function; call it` : `unknown name '${e.name}'${suggest(e.name, s.names())}`,
              e.at,
            );
          e.sym = sym;
          return sym.t;
        }
        case "un": {
          const t = ex(e.e, s);
          if (e.op === "!") {
            if (t.k === "v" && t.s === "bool") fail("'!' takes a bool: write not(v) for a bool vector", e.at);
            expect(e.e, BOOL, "'!'");
            return BOOL;
          }
          if (e.op === "~") {
            if (!((t.k === "s" || t.k === "v") && isInt(t))) fail(`'~' needs i32 or u32, found ${show(t)}`, e.at);
            return t;
          }
          numeric(e.e, "'-'");
          if (comp(t) === "u32") fail("u32 can't be negated: write 0 - x for the wrapped value, or convert with i32()", e.at);
          return t;
        }
        case "bin": {
          ex(e.a, s);
          ex(e.b, s);
          if (e.op === "&&" || e.op === "||") {
            expect(e.a, BOOL, `'${e.op}'`);
            expect(e.b, BOOL, `'${e.op}'`);
            return BOOL;
          }
          if (["<", ">", "<=", ">=", "==", "!="].includes(e.op)) {
            const at = e.a.t as T;
            const bt = e.b.t as T;
            if (at.k === "v" || bt.k === "v")
              fail(
                `'${e.op}' compares scalars: for vectors write ${COMPARE[e.op]}(a, b), which gives a bool vector, and all() or any() to get one bool`,
                e.at,
              );
            if (at === BOOL || bt === BOOL) {
              if (e.op !== "==" && e.op !== "!=") fail("bools can only be compared with == and !=", e.at);
              expect(e.a, BOOL, "comparison");
              expect(e.b, BOOL, "comparison");
              return BOOL;
            }
            if (comp(at) === "abs" && comp(bt) === "abs") {
              coerce(e.a, "i32");
              coerce(e.b, "i32");
            }
            unify([e.a, e.b], false, e.at);
            // unify may have spread a scalar into a vector; comparisons stay scalar, so undo is not needed.
            return BOOL;
          }
          if (BITS.has(e.op)) return bitop(e);
          const ta = e.a.t as T;
          const tb = e.b.t as T;
          numeric(e.a, `'${e.op}'`);
          numeric(e.b, `'${e.op}'`);
          if (comp(ta) === "abs" && comp(tb) === "abs") return ABS;
          if (comp(ta) === "abs") coerce(e.a, comp(tb) as "f32");
          if (comp(tb) === "abs") coerce(e.b, comp(ta) as "f32");
          const ka = comp(e.a.t as T);
          const kb = comp(e.b.t as T);
          if (ka !== kb) fail(`can't mix ${ka} and ${kb} in '${e.op}'; convert with f32(), i32() or u32()${hint(e.a, e.b)}`, e.at);
          const va = e.a.t as T;
          const vb = e.b.t as T;
          if (va.k === "v" && vb.k === "v" && va.n !== vb.n) fail(`vector sizes differ: ${show(va)} and ${show(vb)}`, e.at);
          return va.k === "v" ? va : vb;
        }
        case "tern": {
          ex(e.c, s);
          expect(e.c, BOOL, "condition");
          ex(e.a, s);
          ex(e.b, s);
          if (comp(e.a.t as T) === "abs" && comp(e.b.t as T) === "abs") return ABS;
          if (comp(e.a.t as T) === "abs") coerce(e.a, comp(e.b.t as T) as "f32");
          if (comp(e.b.t as T) === "abs") coerce(e.b, comp(e.a.t as T) as "f32");
          if (!same(e.a.t as T, e.b.t as T)) fail(`both sides of '?:' must match: ${show(e.a.t as T)} and ${show(e.b.t as T)}`, e.at);
          return e.a.t as T;
        }
        case "mem": {
          const t = ex(e.e, s);
          if (t.k === "st") {
            const fd = t.fields.find((x) => x.name === e.name);
            if (!fd)
              return fail(
                `${t.name} has no field '${e.name}'${suggest(
                  e.name,
                  t.fields.map((x) => x.name),
                )}`,
                e.at,
              );
            return fd.t;
          }
          if (t.k !== "v") return fail(`'.${e.name}' needs a vector or struct, found ${show(t)}`, e.at);
          const set = /^[xyzw]{1,4}$/.test(e.name) ? "xyzw" : /^[rgba]{1,4}$/.test(e.name) ? "rgba" : null;
          if (!set) {
            if (BUILTINS.includes(e.name)) return fail(`'.${e.name}' isn't a property: write ${e.name}(v)`, e.at);
            if (/^[xyzwrgba]+$/.test(e.name)) return fail(`'.${e.name}' mixes swizzle sets: use only xyzw or only rgba`, e.at);
            return fail(`'.${e.name}' is not a swizzle: use up to four of x, y, z, w (or r, g, b, a)`, e.at);
          }
          for (const ch of e.name) if (set.indexOf(ch) >= t.n) fail(`${show(t)} has no '.${ch}'`, e.at);
          if (set === "rgba") e.name = [...e.name].map((ch) => "xyzw"["rgba".indexOf(ch)]).join("");
          return e.name.length === 1 ? { k: "s", s: t.s } : vec(e.name.length, t.s);
        }
        case "idx": {
          const t = ex(e.e, s);
          ex(e.i, s);
          expect(e.i, I32, "index");
          if (t.k === "a") return t.of;
          if (t.k === "v") return { k: "s", s: t.s };
          return fail(`can't index ${show(t)}`, e.at);
        }
        case "call":
          return call(e, s);
      }
    };

    /** Checks `e` where `want` is expected; an object literal takes its fields from `want`. */
    const exAs = (e: Expr, want: T, s: Scope, what: string) => {
      if (e.k !== "obj") {
        ex(e, s);
        expect(e, want, what);
        return;
      }
      if (want.k !== "st") fail(`${what}: expected ${show(want)}, found an object`, e.at);
      const st = want as Extract<T, { k: "st" }>;
      for (const fd of e.fields) if (!st.fields.some((x) => x.name === fd.name)) fail(`${st.name} has no field '${fd.name}'`, fd.e.at);
      const ordered = st.fields.map((fd) => {
        const got = e.fields.find((x) => x.name === fd.name);
        if (!got) return fail(`missing field '${fd.name}' of ${st.name}`, e.at);
        exAs(got.e, fd.t, s, `field '${fd.name}'`);
        return got;
      });
      e.fields = ordered;
      e.t = want;
    };

    const call = (e: Extract<Expr, { k: "call" }>, s: Scope): T => {
      const target = infos.get(e.name) ?? externs.get(e.name);
      if (target && !named(e.name)) {
        const params = "body" in target ? target.params.map((p) => p.t) : target.params;
        if (e.args.length !== params.length) fail(`${e.name}() takes ${params.length} arguments, found ${e.args.length}`, e.at);
        e.args.forEach((a, i) => {
          exAs(a, params[i] as T, s, `argument ${i + 1} of ${e.name}()`);
        });
        if ("body" in target) callees.add(e.name);
        return target.ret;
      }
      for (const a of e.args) ex(a, s);
      const n = e.args.length;
      const argc = (want: number) => {
        if (n !== want) fail(`${e.name}() takes ${want} argument${want === 1 ? "" : "s"}, found ${n}`, e.at);
      };
      const ctor = named(e.name);
      if (ctor) {
        if (ctor.k === "s") {
          argc(1);
          const a = e.args[0] as Expr;
          if ((a.t as T).k !== "s") fail(`${e.name}() takes a scalar`, e.at);
          if (ctor.s === "u32") coerce(a, "u32");
          settle(a, ctor.s === "f32" ? "f32" : "i32");
          return ctor;
        }
        if (ctor.k !== "v") return fail("bad constructor", e.at);
        const only = e.args[0]?.t as T | undefined;
        // vec2f(v) for a vec2i or vec2b v, and the like: a conversion, component by component.
        if (n === 1 && only?.k === "v" && only.n === ctor.n && only.s !== ctor.s) return ctor;
        let total = 0;
        for (const a of e.args) {
          coerce(a, ctor.s);
          const at = a.t as T;
          if (at.k === "a" || at.k === "void")
            fail(`${e.name}() takes scalars and vectors, not arrays: index the array, such as ${e.name}(w[0], w[1])`, a.at);
          if (comp(at) !== ctor.s)
            fail(
              `${e.name}() needs ${ctor.s} parts, found ${show(at)}; convert ${at.k === "v" ? "each component" : "it"} with ${ctor.s}(), such as ${ctor.s}(${at.k === "v" ? "v.x" : "x"})`,
              a.at,
            );
          total += width(at);
        }
        if (!(total === ctor.n || total === 0 || (n === 1 && total === 1)))
          fail(`${e.name}() needs ${ctor.n} components, found ${total}`, e.at);
        return ctor;
      }
      if (FLOAT1.has(e.name) || NUM1.has(e.name)) {
        argc(1);
        if (NUM1.has(e.name) && comp(e.args[0]?.t as T) === "u32")
          fail(`${e.name}() of a u32 isn't supported: a u32 is never negative${e.name === "sign" ? ", so compare it with 0" : ""}`, e.at);
        return unify(e.args, FLOAT1.has(e.name), e.at);
      }
      switch (e.name) {
        case "min":
        case "max":
          argc(2);
          return unify(e.args, false, e.at);
        case "pow":
        case "atan2":
        case "mod":
        case "step":
          argc(2);
          return unify(e.args, true, e.at);
        case "clamp":
          argc(3);
          return unify(e.args, false, e.at);
        case "mix":
        case "smoothstep":
          argc(3);
          return unify(e.args, true, e.at);
        case "dot":
        case "distance": {
          argc(2);
          const t = unify(e.args, true, e.at);
          if (t.k !== "v" && e.name === "dot") fail("dot() takes two vectors", e.at);
          return F32;
        }
        case "lessThan":
        case "lessThanEqual":
        case "greaterThan":
        case "greaterThanEqual":
        case "equal":
        case "notEqual": {
          argc(2);
          const t = unify(e.args, false, e.at);
          if (t.k !== "v") fail(`${e.name}() compares two vectors; for numbers use the operator`, e.at);
          return vec((t as { n: number }).n, "bool");
        }
        case "all":
        case "any":
        case "not": {
          argc(1);
          const t = e.args[0]?.t as T;
          if (!(t.k === "v" && t.s === "bool"))
            fail(
              `${e.name}() takes a bool vector, such as ${e.name === "not" ? "not(lessThan(a, b))" : `${e.name}(lessThan(a, b))`}; found ${show(t)}`,
              e.at,
            );
          return e.name === "not" ? t : BOOL;
        }
        case "length": {
          argc(1);
          unify(e.args, true, e.at);
          return F32;
        }
        case "normalize": {
          argc(1);
          const t = unify(e.args, true, e.at);
          if (t.k !== "v") fail("normalize() takes a vector", e.at);
          return t;
        }
        case "cross": {
          argc(2);
          const t = unify(e.args, true, e.at);
          if (!same(t, vec(3, "f32"))) fail("cross() takes two vec3f", e.at);
          return t;
        }
      }
      return fail(`unknown function '${e.name}'${suggest(e.name, [...BUILTINS, ...fnItems.keys(), ...externs.keys()])}`, e.at);
    };

    const assignable = (t: Expr, s: Scope) => {
      let base = t;
      while (base.k === "mem" || base.k === "idx") {
        const inner = base.e.t as T;
        if (base.k === "mem" && inner.k === "v" && base.name.length > 1) fail("assign one component at a time", base.at);
        if (base.k === "idx" && base.i.k !== "num") fail("assign to a vector component by a literal index", base.at);
        if (base.k === "idx" && inner.k === "a") fail("local arrays are not supported", base.at);
        base = base.e;
      }
      if (base.k !== "id") return fail("can only assign to a variable or one of its parts", t.at);
      const sym = s.get(base.name);
      if (sym?.kind === "param") {
        const p = f.params.find((x) => x.id === sym.id);
        if (p) p.assigned = true;
        return;
      }
      if (!(sym?.kind === "local" && sym.mut)) fail(`'${base.name}' can't be assigned (declare it with let)`, t.at);
    };

    let loops = 0;
    const st = (x: Stmt, s: Scope) => {
      switch (x.k) {
        case "var": {
          if (RESERVED.has(x.name)) fail(`'${x.name}' is reserved in GLSL or WGSL; rename it`, x.at);
          if (s.vars.has(x.name)) fail(`'${x.name}' is declared twice`, x.at);
          if (x.type?.array) fail("local arrays are not supported: make it a module constant at the top level, or a uniform", x.at);
          let t: T;
          if (x.init) {
            if (x.type) {
              t = typeOf(x.type);
              exAs(x.init, t, s, `'${x.name}'`);
            } else {
              ex(x.init, s);
              // An integer literal makes an i32, as WGSL's 'let' does.
              const literal = comp(x.init.t as T) === "abs";
              t = settle(x.init, "i32");
              if (literal && t.k === "s") fromLiteral.set(nextId, x.name);
            }
          } else {
            if (!x.type) fail(`'${x.name}' needs a type or a value: let ${x.name} = 0.0; or let ${x.name}: f32;`, x.at);
            t = typeOf(x.type as TypeRef);
          }
          if (t.k === "a" || t.k === "void")
            fail("local arrays are not supported: make it a module constant at the top level, or a uniform", x.at);
          x.id = nextId++;
          x.vt = t;
          s.vars.set(x.name, { kind: "local", t, mut: x.kind === "let", id: x.id });
          return;
        }
        case "assign": {
          ex(x.target, s);
          assignable(x.target, s);
          const tt = x.target.t as T;
          if (x.op === "=") {
            exAs(x.value, tt, s, "assignment");
            return;
          }
          const op = x.op.slice(0, -1);
          if (BITS.has(op)) {
            const b: Extract<Expr, { k: "bin" }> = { k: "bin", op, a: x.target, b: x.value, at: x.at };
            ex(x.value, s);
            bitop(b);
            x.value = b.b;
            return;
          }
          ex(x.value, s);
          numeric(x.target, `'${x.op}'`);
          if ((x.value.t as T).k === "s") coerce(x.value, comp(tt) as "f32");
          else expect(x.value, tt, `'${x.op}'`);
          if (comp(x.value.t as T) !== comp(tt)) fail(`can't mix ${comp(tt)} and ${comp(x.value.t as T)}${hint(x.target, x.value)}`, x.at);
          return;
        }
        case "inc":
          ex(x.target, s);
          assignable(x.target, s);
          if ((x.target.t as T).k !== "s") fail(`'${x.op}' needs a scalar`, x.at);
          return;
        case "if":
          ex(x.c, s);
          expect(x.c, BOOL, "if condition (compare explicitly)");
          body(x.then, new Scope(s));
          if (x.else) body(x.else, new Scope(s));
          return;
        case "for": {
          const inner = new Scope(s);
          if (x.init) st(x.init, inner);
          if (x.c) {
            ex(x.c, inner);
            expect(x.c, BOOL, "loop condition");
          }
          if (x.step) st(x.step, inner);
          loops++;
          body(x.body, new Scope(inner));
          loops--;
          return;
        }
        case "ret":
          if (f.ret.k === "void") {
            if (x.e) fail(`${f.name}() has no return type but returns a value: add one after the parameters, such as ): f32`, x.at);
          } else {
            if (!x.e) return fail(`${f.name}() must return ${show(f.ret)}`, x.at);
            exAs(x.e, f.ret, s, "return");
          }
          return;
        case "expr":
          ex(x.e, s);
          if (x.e.k !== "call" && !(x.e.k === "bool")) fail("this expression does nothing", x.at);
          settle(x.e, "f32");
          return;
        case "break":
        case "continue":
          if (!loops) fail(`'${x.k}' outside a loop`, x.at);
          return;
      }
    };
    const body = (xs: Stmt[], s: Scope) => {
      for (const x of xs) st(x, s);
    };
    body(f.body, scope);
    const returns = (xs: Stmt[]): boolean =>
      xs.some((x) => x.k === "ret" || (x.k === "if" && !!x.else && returns(x.then) && returns(x.else)));
    if (f.ret.k !== "void" && !returns(f.body)) fail(`${f.name}() can reach its end without returning`, fnItems.get(f.name)?.at ?? 0);
  }
  for (const f of infos.values()) checkFn(f);

  const order: FnInfo[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (name: string, from: number) => {
    if (state.get(name) === 2) return;
    if (state.get(name) === 1) fail(`${name}() calls itself; shaders can't recurse`, from);
    state.set(name, 1);
    for (const c of calls.get(name) ?? []) visit(c, fnItems.get(name)?.at ?? 0);
    state.set(name, 2);
    order.push(infos.get(name) as FnInfo);
  };
  for (const name of infos.keys()) visit(name, fnItems.get(name)?.at ?? 0);
  return { fns: order, uniforms, consts, externs, structs: [...structs.values()] };
}

export { ABS, BOOL, F32, I32 };
