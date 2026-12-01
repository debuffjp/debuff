import assert from "node:assert/strict";
import { test } from "vitest";
import { compile, cpu, LATE } from "../src/index.ts";

type Fns = Record<string, (...a: never[]) => unknown>;
const run = (src: string, name: string, ...args: unknown[]) => {
  const fns = cpu<Fns>(compile(src).module);
  return (fns[name] as (...a: unknown[]) => unknown)(...args);
};
const throws = (src: string, message: RegExp) => assert.throws(() => compile(src), message);

test("vectors are split into components and swizzles read them", () => {
  const src = "export function f(a: vec3f, b: f32): vec4f { return vec4f(a.zyx * b, a.x); }";
  assert.deepEqual([...(run(src, "f", new Float64Array(4), 1, 2, 3, 2) as Float64Array)], [6, 4, 2, 1]);
});

test("assigning a swizzle of itself swaps, as on the GPU", () => {
  const src = "export function f(a: vec2f): vec2f { let v = a; v = v.yx; return v; }";
  assert.deepEqual([...(run(src, "f", new Float64Array(2), 1, 2) as Float64Array)], [2, 1]);
});

test("i32 division truncates and % is the truncated remainder", () => {
  const src = "export function f(a: i32, b: i32): vec2i { return vec2i(a / b, a % b); }";
  assert.deepEqual([...(run(src, "f", new Float64Array(2), -7, 2) as Float64Array)], [-3, -1]);
  const glsl = compile("export function g(a: f32, b: f32): f32 { return a % b; }").glsl;
  assert.match(glsl, /trunc/);
  // GLSL ES leaves int % undefined for negative operands, so it isn't used.
  assert.doesNotMatch(compile(src).glsl, /%/);
});

test("?: and || only run the side they need", () => {
  let calls = 0;
  const src = "declare function probe(x: f32): f32;\nexport function f(c: bool): f32 { return c ? 1.0 : probe(2.0); }";
  const fns = cpu<{ f: (c: boolean) => number }>(
    compile(src).module,
    {},
    {
      probe: () => {
        calls++;
        return 5;
      },
    },
  );
  assert.equal(fns.f(true), 1);
  assert.equal(calls, 0);
  assert.equal(fns.f(false), 5);
  assert.equal(calls, 1);
});

test("loops with break and continue, and early returns from inlined calls", () => {
  const src = `
function firstOver(limit: f32): i32 {
  for (let i = 0; i < 100; i++) {
    if (f32(i) * 1.5 > limit) { return i; }
  }
  return -1;
}
export function f(limit: f32): f32 {
  let sum = 0.0;
  for (let i = 0; i < 10; i++) {
    if (i == 3) { continue; }
    if (i == 6) { break; }
    sum += f32(i);
  }
  return sum + f32(firstOver(limit));
}`;
  // 0+1+2+4+5 = 12, and 1.5 * 7 = 10.5 > 10.
  assert.equal(run(src, "f", 10), 12 + 7);
});

test("uniforms come from params, baked values become constants", () => {
  const src = "declare const k: f32;\ndeclare const c: vec2f;\nexport function f(x: f32): f32 { return x * k + c.y; }";
  const u = compile(src);
  assert.deepEqual(
    u.module.uniforms.map((x) => x.name),
    ["k", "c"],
  );
  assert.match(u.glsl, /uniform float k;/);
  assert.match(u.wgsl, /var<uniform> params: Params;/);
  assert.deepEqual(
    u.layout?.fields.map((f) => [f.name, f.offset]),
    [
      ["k", 0],
      ["c", 8],
    ],
  );
  assert.equal(cpu<{ f: (x: number) => number }>(u.module, { k: 2, c: [0, 1] }).f(3), 7);
  const b = compile(src, { bake: { k: 2, c: [0, 1] } });
  assert.match(b.glsl, /const float k = 2\.0;/);
  assert.equal(b.module.uniforms.length, 0);
});

test("integer literals take the kind of where they are used", () => {
  const { glsl, wgsl } = compile("export function f(x: f32, i: i32): f32 { return x * 2 + f32(i + 1); }");
  assert.match(glsl, /x \* 2\.0/);
  assert.match(glsl, /i \+ 1\)/);
  assert.match(wgsl, /i \+ 1i/);
});

test("errors name the problem and where it is", () => {
  throws("export function f(x: f32, i: i32): f32 { return x + i; }", /can't mix f32 and i32.*line 1/);
  throws("export function f(v: vec3f): vec3f { if (v.x) { return v; } return v; }", /compare explicitly\): expected bool, found f32/);
  throws("export function f(v: vec3f): f32 { return v.q; }", /not a swizzle/);
  throws("export function f(v: vec2f): f32 { return v.z; }", /vec2f has no '.z'/);
  throws("export function f(x: f32): f32 { if (x > 0.0) { return x; } }", /can reach its end/);
  throws("function g(x: f32): f32 { return g(x); }\nexport function f(x: f32): f32 { return g(x); }", /can't recurse/);
  throws("export function f(x: f32): f32 { const input = x; return input; }", /reserved/);
  throws("export function f(x: f32): f32 { return nope(x); }", /unknown function 'nope'/);
  throws("export function f(a: vec3f, b: vec2f): vec3f { return a + b; }", /vector sizes differ/);
});

test("scalars spread over vectors in builtins, for WGSL's sake", () => {
  const { wgsl } = compile("export function f(v: vec3f): vec3f { return clamp(v, 0.0, 1.0) + mix(v, v, 0.5); }");
  assert.match(wgsl, /clamp\(v, vec3f\(0\.0\), vec3f\(1\.0\)\)/);
  assert.match(wgsl, /mix\(v, v, vec3f\(0\.5\)\)/);
});

test("structs carry several results, built from object literals in any field order", () => {
  const src = `
interface Acc { w: f32; na: vec2f; }
function add(acc: Acc, k: f32): Acc { return { na: acc.na + vec2f(k, 2.0 * k), w: acc.w - k }; }
export function f(x: f32): Acc {
  let acc: Acc = { w: x, na: vec2f(0) };
  acc = add(acc, 1.0);
  acc = add(acc, 2.0);
  acc.na.y = acc.na.y + 0.5;
  return acc;
}`;
  const c = compile(src);
  assert.match(c.glsl, /struct Acc \{\n {2}float w;\n {2}vec2 na;\n\};/);
  assert.match(c.glsl, /return Acc\(\(acc\.w - k\), \(acc\.na \+ vec2\(k, \(2\.0 \* k\)\)\)\);/);
  assert.match(c.wgsl, /struct Acc \{\n {2}w: f32,\n {2}na: vec2f,\n\}/);
  assert.deepEqual([...(run(src, "f", new Float64Array(3), 10) as Float64Array)], [7, 3, 6.5]);
  throws("interface A { w: f32; }\nexport function f(): A { return { w: 1.0, q: 2.0 }; }", /A has no field 'q'/);
  throws("interface A { w: f32; v: f32; }\nexport function f(): A { return { w: 1.0 }; }", /missing field 'v'/);
  throws("export function f(): f32 { const o = { w: 1.0 }; return 1.0; }", /no known type/);
});

test("grid entries read textures directly and match the per-cell entry", () => {
  const src = `
declare function tex(q: vec2i): vec4f;
declare const w: i32;
export function blur(P: vec2i): vec4f {
  const l = P.x > 0 ? tex(P - vec2i(1, 0)) : tex(P);
  const r = P.x < w - 1 ? tex(P + vec2i(1, 0)) : tex(P);
  return (l + tex(P) + r) / 3.0;
}`;
  const W = 5;
  const H = 3;
  const data = Float32Array.from({ length: W * H * 4 }, (_, i) => (i * 7) % 11);
  const m = compile(src, { bake: { w: W } }).module;
  const host = {
    tex: (out: Float64Array, x: number, y: number) => {
      for (let k = 0; k < 4; k++) out[k] = data[(y * W + x) * 4 + k] as number;
    },
  };
  type Grid = {
    blur: (out: Float64Array, x: number, y: number) => Float64Array;
    blur_grid: (t: Record<string, Float32Array>, outs: Float32Array[], w: number, h: number) => void;
  };
  const fns = cpu<Grid>(m, {}, host, { textures: ["tex"] });
  const grid = new Float32Array(W * H * 4);
  fns.blur_grid({ tex: data }, [grid], W, H);
  const each = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) each.set(fns.blur(new Float64Array(4), x, y), (y * W + x) * 4);
  assert.deepEqual(grid, each);
  assert.throws(() => cpu(m, {}, {}, { textures: ["w"] }), /must be a 'declare function w/);
});

test("the f32 option rounds like the GPU", () => {
  const src = "export function f(a: f32, b: f32): f32 { return a * b; }";
  const m = compile(src).module;
  const x = 0.1;
  assert.equal(cpu<{ f: (a: number, b: number) => number }>(m).f(x, 3), x * 3);
  assert.equal(cpu<{ f: (a: number, b: number) => number }>(m, {}, {}, { f32: true }).f(x, 3), Math.fround(x * 3));
});

test("late uniforms print as constants the host fills in; the JS twin takes them as params", () => {
  const src = "declare const k: f32;\ndeclare const on: bool;\nexport function f(x: f32): f32 { return on ? x * k : x; }";
  const c = compile(src, { late: ["k", "on"], targets: ["glsl", "js"] });
  assert.match(c.glsl, new RegExp(`const float k = ${LATE}k${LATE};`));
  assert.match(c.glsl, new RegExp(`const bool on = ${LATE}on${LATE};`));
  assert.doesNotMatch(c.glsl, /uniform/);
  const fns = new Function(c.js)()({ k: 3, on: true }, {});
  assert.equal(fns.f(2), 6);
  assert.throws(
    () =>
      compile("declare const a: vec3f[];\nexport function f(): f32 { return a[0].x; }", {
        late: ["a"],
        sizes: { a: 2 },
        targets: ["glsl"],
      }),
    /can't be late/,
  );
});

test("planar grid entries read and write one array per component, a missing one reading 0", () => {
  const src =
    "declare function fetchA(q: vec2i): vec4f;\nexport function f(P: vec2i): vec4f { const a = fetchA(P); return vec4f(a.x + a.y, a.w, 1.0, a.z); }";
  const fns = new Function(compile(src, { targets: ["js"], js: { textures: ["fetchA"], planar: true } }).js)()({}, {});
  const x = Float32Array.of(1, 2),
    y = Float32Array.of(10, 20),
    w = Float32Array.of(5, 6);
  const out = [new Float32Array(2), new Float32Array(2), null, new Float32Array(2)];
  fns.f_grid({ fetchA: [x, y, null, w] }, [out], 2, 1);
  assert.deepEqual([...(out[0] as Float32Array)], [1 + 10, 2 + 20]);
  assert.deepEqual([...(out[1] as Float32Array)], [5, 6]);
  assert.deepEqual([...(out[3] as Float32Array)], [0, 0]);
});

test("an assigned parameter is copied, so the caller's value is untouched", () => {
  const src = `function bump(x: f32): f32 { x += 1.0; return x; }
export function f(a: f32): vec2f { let b = a; const c = bump(b); return vec2f(b, c); }`;
  assert.deepEqual([...(run(src, "f", new Float64Array(2), 2) as Float64Array)], [2, 3]);
  const out = compile(src);
  assert.match(out.wgsl, /fn bump\(x_in: f32\) -> f32 \{\n {2}var x: f32 = x_in;/);
  assert.match(out.glsl, /float bump\(float x\)/);
});

test("vectors convert between f32, i32 and bool component by component", () => {
  const src = `export function f(p: vec2i, q: vec2f): vec4f {
  const a = vec2f(p) * 0.5;
  const b = vec2i(q);
  return vec4f(a, vec2f(b) + vec2f(vec2b(b)));
}`;
  assert.deepEqual([...(run(src, "f", new Float64Array(4), 3, -4, 2.7, -0.5) as Float64Array)], [1.5, -2, 3, 0]);
  const out = compile(src);
  assert.match(out.glsl, /vec2\(p\)/);
  assert.match(out.wgsl, /vec2<bool>\(/);
});

test("vector comparisons give bool vectors, reduced with all and any", () => {
  const src = `export function f(a: vec2f, b: vec2f): vec4f {
  const lt = lessThan(a, b);
  return vec4f(all(lt) ? 1.0 : 0.0, any(lt) ? 1.0 : 0.0, vec2f(not(equal(a, b))));
}`;
  assert.deepEqual([...(run(src, "f", new Float64Array(4), 1, 5, 2, 5) as Float64Array)], [0, 1, 1, 0]);
  const out = compile(src);
  assert.match(out.glsl, /lessThan\(a, b\)/);
  assert.match(out.wgsl, /\(a < b\)/);
  assert.match(out.wgsl, /\(!\(a == b\)\)/);
  throws("export function f(a: vec2f): bool { return all(a); }", /all\(\) takes a bool vector/);
  throws("export function f(a: vec2b): vec2b { return !a; }", /write not\(v\)/);
});

test("a builtin of integer literals takes its type from where it is used", () => {
  const src = "export function f(a: i32, x: f32): vec2f { return vec2f(f32(a * clamp(7, -50, 70) + abs(-2)), x * min(2, 3)); }";
  assert.deepEqual([...(run(src, "f", new Float64Array(2), 3, 1.5) as Float64Array)], [23, 3]);
  const out = compile(src);
  // Integer builtins of literals fold to one literal; float ones stay.
  assert.match(out.wgsl, /\* 7i\) \+ 2i/);
  assert.match(out.glsl, /min\(2\.0, 3\.0\)/);
});

test("float sign() is written with comparisons in GLSL, to avoid ANGLE D3D11's int sign()", () => {
  const out = compile("export function f(a: f32, v: vec2f, i: i32): vec4f { return vec4f(sign(a), sign(v), f32(sign(i))); }");
  assert.match(out.glsl, /\(float\(a > 0\.0\) - float\(a < 0\.0\)\)/);
  assert.match(out.glsl, /vec2\(greaterThan\(v, vec2\(0\.0\)\)\)/);
  assert.match(out.glsl, /sign\(i\)/);
  assert.match(out.wgsl, /sign\(a\)/);
});
