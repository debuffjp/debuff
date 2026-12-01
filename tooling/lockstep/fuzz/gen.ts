// Random well-typed lockstep programs for differential fuzzing. Every program is an entry `fz(P: vec2i): vec4f`
// whose inputs come from P, so one draw tries many inputs. Guards keep each builtin inside the domain where GLSL,
// WGSL and JavaScript define it (no division by zero, no sqrt of a negative, no out-of-range i32()), so any
// difference left is lockstep's.

export type Ty = "f" | "i" | "u" | "b" | "v";

/** A program as a tree, so a failing one can be shrunk. */
export type Node = { ty: Ty; text: string } | { ty: Ty; op: string; args: Node[] };

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2 ** 32;
  };
}

const leaf = (ty: Ty, text: string): Node => ({ ty, text });
const node = (ty: Ty, op: string, ...args: Node[]): Node => ({ ty, op, args });

// Each op is a template: $0, $1, ... are its arguments.
const OPS: Record<Ty, [string, Ty[]][]> = {
  f: [
    ["($0 + $1)", ["f", "f"]],
    ["($0 - $1)", ["f", "f"]],
    ["($0 * $1)", ["f", "f"]],
    ["($0 / (abs($1) + 0.5))", ["f", "f"]],
    ["($0 % (abs($1) + 0.5))", ["f", "f"]],
    ["mod($0, abs($1) + 0.5)", ["f", "f"]],
    ["(-$0)", ["f"]],
    ["floor($0)", ["f"]],
    ["ceil($0)", ["f"]],
    ["fract($0)", ["f"]],
    ["trunc($0)", ["f"]],
    ["round($0 + 0.25)", ["f"]],
    ["abs($0)", ["f"]],
    ["sign($0)", ["f"]],
    ["min($0, $1)", ["f", "f"]],
    ["max($0, $1)", ["f", "f"]],
    ["clamp($0, -2.0, 3.0)", ["f"]],
    ["saturate($0)", ["f"]],
    ["mix($0, $1, $2)", ["f", "f", "f"]],
    ["step($0, $1)", ["f", "f"]],
    ["smoothstep(-1.0, 2.0, $0)", ["f"]],
    ["sqrt(abs($0))", ["f"]],
    ["exp(clamp($0, -8.0, 8.0))", ["f"]],
    ["log(abs($0) + 1.0)", ["f"]],
    ["sin(clamp($0, -10.0, 10.0))", ["f"]],
    ["cos(clamp($0, -10.0, 10.0))", ["f"]],
    ["tanh(clamp($0, -5.0, 5.0))", ["f"]],
    ["pow(abs($0) + 0.1, clamp($1, -3.0, 3.0))", ["f", "f"]],
    ["atan2($0, abs($1) + 0.25)", ["f", "f"]],
    ["length($0)", ["v"]],
    ["dot($0, $1)", ["v", "v"]],
    ["distance($0, $1)", ["v", "v"]],
    ["f32($0)", ["i"]],
    ["f32($0)", ["u"]],
    ["($0 ? $1 : $2)", ["b", "f", "f"]],
    ["$0.x", ["v"]],
    ["$0.y", ["v"]],
  ],
  i: [
    ["($0 + $1)", ["i", "i"]],
    ["($0 - $1)", ["i", "i"]],
    ["($0 * $1)", ["i", "i"]],
    ["($0 / max(abs($1), 1))", ["i", "i"]],
    ["($0 % max(abs($1), 1))", ["i", "i"]],
    ["(-$0)", ["i"]],
    ["abs($0)", ["i"]],
    ["sign($0)", ["i"]],
    ["min($0, $1)", ["i", "i"]],
    ["max($0, $1)", ["i", "i"]],
    ["clamp($0, -50, 70)", ["i"]],
    ["i32(clamp($0, -100000.0, 100000.0))", ["f"]],
    ["($0 ? $1 : $2)", ["b", "i", "i"]],
    ["vec2i($0).x", ["v"]],
    ["i32($0 ^ ub)", ["u"]],
    ["($0 & $1)", ["i", "i"]],
    ["($0 | $1)", ["i", "i"]],
    ["($0 ^ $1)", ["i", "i"]],
    ["(~$0)", ["i"]],
    ["($0 << ($1 + ia))", ["i", "i"]],
    ["($0 >> ($1 - ib))", ["i", "i"]],
    ["($0 >> 3)", ["i"]],
  ],
  u: [
    ["($0 + $1)", ["u", "u"]],
    ["($0 - $1)", ["u", "u"]],
    ["($0 * $1)", ["u", "u"]],
    ["($0 / max($1, 1))", ["u", "u"]],
    ["($0 % max($1, 1))", ["u", "u"]],
    ["($0 & $1)", ["u", "u"]],
    ["($0 | $1)", ["u", "u"]],
    ["($0 ^ $1)", ["u", "u"]],
    ["(~$0)", ["u"]],
    ["($0 << ($1 * ib))", ["u", "i"]],
    ["($0 >> ($1 + ia))", ["u", "i"]],
    ["($0 >> ($1 + ub))", ["u", "u"]],
    ["($0 << 7)", ["u"]],
    ["($0 * 747796405 + 2891336453)", ["u"]],
    ["u32($0 ^ ia)", ["i"]],
    ["u32(clamp($0, 0.0, 100000.0))", ["f"]],
    ["min($0, $1)", ["u", "u"]],
    ["max($0, $1)", ["u", "u"]],
    ["clamp($0, 5, 4000000000)", ["u"]],
    ["($0 ? $1 : $2)", ["b", "u", "u"]],
    ["vec2u($0, $1).y", ["u", "u"]],
    ["vec2u(vec2i($0, $1)).x", ["i", "i"]],
    ["(vec2u($0, $1) >> vec2u(3, 30)).y", ["u", "u"]],
  ],
  b: [
    ["($0 < $1)", ["f", "f"]],
    ["($0 >= $1)", ["f", "f"]],
    ["($0 == $1)", ["i", "i"]],
    ["($0 != $1)", ["i", "i"]],
    ["($0 <= $1)", ["i", "i"]],
    ["($0 < $1)", ["u", "u"]],
    ["($0 == $1)", ["u", "u"]],
    ["(($0 & 1) == 0)", ["u"]],
    ["($0 && $1)", ["b", "b"]],
    ["($0 || $1)", ["b", "b"]],
    ["(!$0)", ["b"]],
    ["all(lessThan($0, $1))", ["v", "v"]],
    ["any(greaterThanEqual($0, $1))", ["v", "v"]],
  ],
  v: [
    ["vec2f($0, $1)", ["f", "f"]],
    ["($0 + $1)", ["v", "v"]],
    ["($0 * $1)", ["v", "f"]],
    ["floor($0)", ["v"]],
    ["mix($0, $1, $2)", ["v", "v", "f"]],
    ["vec2f(vec2i($0, $1))", ["i", "i"]],
    ["$0.yx", ["v"]],
    ["vec2f(lessThan($0, $1))", ["v", "v"]],
  ],
};

// A negative literal in parentheses, so negating it doesn't print `--`.
const paren = (s: string) => (s.startsWith("-") ? `(${s})` : s);

const LEAVES: Record<Ty, (r: () => number) => string> = {
  f: (r) => ["fa", "fb", "fc", paren((Math.round((r() * 8 - 4) * 100) / 100).toFixed(2))][Math.floor(r() * 4)] as string,
  i: (r) => ["ia", "ib", paren(String(Math.floor(r() * 19) - 9))][Math.floor(r() * 3)] as string,
  u: (r) => ["ua", "ub", "ub", `(ub ^ ${Math.floor(r() * 4294967296)})`, String(Math.floor(r() * 40))][Math.floor(r() * 5)] as string,
  b: (r) => ["(fa < fb)", "(ia > ib)", "true"][Math.floor(r() * 3)] as string,
  v: (r) => ["va", "vec2f(fb, fc)"][Math.floor(r() * 2)] as string,
};

export function gen(r: () => number, ty: Ty, depth: number): Node {
  if (depth <= 0 || r() < 0.2) return leaf(ty, LEAVES[ty](r));
  const ops = OPS[ty];
  const [op, args] = ops[Math.floor(r() * ops.length)] as [string, Ty[]];
  return node(ty, op, ...args.map((a) => gen(r, a, depth - 1)));
}

export function text(n: Node): string {
  if ("text" in n) return n.text;
  return n.op.replace(/\$(\d)/g, (_, k) => text(n.args[Number(k)] as Node));
}

/** The four results of a program: two floats, an i32 and a u32 (the integers output exactly, as their low 16 bits). */
export type Program = [Node, Node, Node, Node];

export function program(seed: number, depth = 4): Program {
  const r = rng(seed);
  return [gen(r, "f", depth), gen(r, "f", depth), gen(r, "i", depth), gen(r, "u", depth)];
}

/** Several programs in one module: program k runs on rows 8k to 8k + 7, each seeing P with y from 0 to 7. */
export function batch(ps: Program[]): string {
  const fns = ps.map((p, k) => source(p).replace("export function fz(", `function p${k}(`));
  const calls = ps.map((_, k) => `  if (k == ${k}) return p${k}(Q);`).join("\n");
  return `${fns.join("\n")}
export function fz(P: vec2i): vec4f {
  const k = P.y / 8;
  const Q = vec2i(P.x, P.y % 8);
${calls}
  return vec4f(0.0);
}`;
}

export function source(p: Program): string {
  return `export function fz(P: vec2i): vec4f {
  const fa = f32(P.x - 8) * 0.37;
  const fb = f32(P.y - 4) * 1.13 + 0.05;
  const fc = f32(P.x * P.y) * 0.011 - 0.4;
  const ia = P.x - 7;
  const ib = P.y * 3 - 11;
  const va = vec2f(fa, fb);
  const ua = u32(P.x) * 2654435761 + u32(P.y);
  const ub = u32(P.x * 977 - P.y * 131);
  const r0 = ${text(p[0])};
  const r1 = ${text(p[1])};
  const r2: i32 = ${text(p[2])};
  const r3: u32 = ${text(p[3])};
  return vec4f(r0, r1, f32(r2 % 65536), f32(r3 % 65536));
}`;
}

/** Smaller programs to try when `p` fails: each node replaced by a leaf, or by one of its same-typed children. */
export function* shrinks(p: Program): Generator<Program> {
  for (let k = 0; k < 4; k++) {
    for (const small of shrinkNode(p[k] as Node)) {
      const q = [...p] as Program;
      q[k] = small;
      yield q;
    }
  }
}
function* shrinkNode(n: Node): Generator<Node> {
  if ("text" in n) return;
  yield leaf(n.ty, { f: "fa", i: "ia", u: "ua", b: "true", v: "va" }[n.ty]);
  for (const a of n.args) if (a.ty === n.ty) yield a;
  for (let i = 0; i < n.args.length; i++) {
    for (const s of shrinkNode(n.args[i] as Node)) {
      const args = [...n.args];
      args[i] = s;
      yield { ...n, args };
    }
  }
}
