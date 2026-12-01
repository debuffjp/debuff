import assert from "node:assert/strict";
import { test } from "vitest";
import { compile, cpu } from "../src/index.ts";

type Fn = (...a: unknown[]) => unknown;
const run = (src: string, name: string, ...args: unknown[]) => (cpu<Record<string, Fn>>(compile(src).module)[name] as Fn)(...args);
const throws = (src: string, message: RegExp) => assert.throws(() => compile(src), message);

const PCG = `
export function pcg(v: u32): u32 {
  const state = v * 747796405 + 2891336453;
  const word = ((state >> ((state >> 28) + 4)) ^ state) * 277803737;
  return (word >> 22) ^ word;
}`;

// The same hash written straight in JavaScript.
function pcgRef(v: number): number {
  const state = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

test("a PCG hash on the twin matches the same hash written in JavaScript", () => {
  const fns = cpu<{ pcg: (v: number) => number }>(compile(PCG).module);
  for (const v of [0, 1, 2, 12345, 0x7fffffff, 0x80000000, 0xffffffff]) assert.equal(fns.pcg(v), pcgRef(v));
});

test("u32 arithmetic wraps modulo 2^32 and stays unsigned", () => {
  const src = "export function f(a: u32, b: u32): vec4u { return vec4u(a - b, a * b, a + b, a / b); }";
  assert.deepEqual([...(run(src, "f", new Float64Array(4), 1, 2) as Float64Array)], [0xffffffff, 2, 3, 0]);
  assert.deepEqual([...(run(src, "f", new Float64Array(4), 0xffffffff, 3) as Float64Array)], [0xfffffffc, 0xfffffffd, 2, 0x55555555]);
});

test("right shift is arithmetic on i32 and logical on u32; the amount is taken modulo 32", () => {
  const src = `export function f(i: i32, u: u32, n: i32): vec4i {
  return vec4i(i >> 1, i32(u >> 1), i << n, i32(u << u32(n)));
}`;
  assert.deepEqual([...(run(src, "f", new Float64Array(4), -8, 0x80000000, 33) as Float64Array)], [-4, 0x40000000, -16, 0]);
});

test("bit operators and their compound assignments", () => {
  const src = `export function f(a: u32, b: u32): u32 {
  let x = a;
  x ^= b;
  x |= 1;
  x &= ~4;
  x <<= 2;
  x >>= 1;
  return x;
}`;
  let x = 0xf0f0f0f5 ^ 0x0ff00ff0;
  x = ((x | 1) & ~4) >>> 0;
  x = ((x << 2) >>> 0) >>> 1;
  assert.equal(run(src, "f", 0xf0f0f0f5, 0x0ff00ff0), x);
});

test("conversions between i32 and u32 keep the bits", () => {
  const src = "export function f(i: i32, u: u32): vec2i { return vec2i(i32(u), i32(u32(i) >> 28)); }";
  assert.deepEqual([...(run(src, "f", new Float64Array(2), -1, 0xffffffff) as Float64Array)], [-1, 15]);
  const vsrc = "export function g(v: vec2i): vec2u { return vec2u(v); }";
  assert.deepEqual([...(run(vsrc, "g", new Float64Array(2), -1, 5) as Float64Array)], [0xffffffff, 5]);
});

test("u32 counts wrap: 0 minus one is the largest u32", () => {
  const src = "export function f(): u32 { let x: u32 = 0; x--; return x; }";
  assert.equal(run(src, "f"), 0xffffffff);
});

test("GLSL and WGSL spell u32", () => {
  const out = compile(`${PCG}\nexport function g(v: vec2u, n: i32): vec2u { return v << n; }`);
  assert.match(out.glsl, /uint pcg\(uint v\)/);
  assert.match(out.glsl, /2891336453u/);
  assert.match(out.glsl, /& 31u/);
  assert.match(out.wgsl, /fn pcg\(v: u32\) -> u32/);
  assert.match(out.wgsl, /2891336453u/);
  assert.match(out.wgsl, /vec2u/);
});

test("u32 mistakes say what to write", () => {
  throws("export function f(a: u32): u32 { return -a; }", /u32 can't be negated/);
  throws("export function f(a: u32, b: i32): u32 { return a + b; }", /can't mix u32 and i32.*u32\(\)/);
  throws("export function f(a: f32): f32 { return a & 1.0; }", /'&' needs i32 or u32/);
  throws("export function f(a: u32): u32 { return a + 4294967296; }", /4294967296 doesn't fit in u32/);
  throws("export function f(a: u32): u32 { return a + (-1); }", /-1 doesn't fit in u32/);
  throws("export function f(a: i32): i32 { return a + 3000000000; }", /3000000000 doesn't fit in i32/);
  throws("export function f(a: i32): i32 { return a >>> 1; }", /'>>>' isn't supported: make the value a u32/);
  throws("export function f(a: u32): u32 { return abs(a); }", /abs\(\) of a u32/);
  throws("export function f(a: u32): u32 { return a << 32; }", /shift by 0 to 31/);
  throws("export function f(a: bool, b: bool): bool { return a & b; }", /'&' needs i32 or u32.*&&/);
});

test("min, max and clamp of u32 stay u32", () => {
  const src = "export function f(a: u32): u32 { return clamp(min(a, 4000000000), 5, max(a, 3000000000)); }";
  assert.equal(run(src, "f", 4294967295), 4000000000);
});

test("integer literals joined by operators fold, wrapping as at run time", () => {
  const out = compile("export function f(a: u32): u32 { return a + ((0 - 1) << 7) + 1262073671 * 7; }");
  assert.doesNotMatch(out.wgsl, /<<|\*/);
  const want = (((((0 - 1) << 7) >>> 0) + Math.imul(1262073671, 7)) >>> 0) + 2;
  assert.equal(cpu<{ f: (a: number) => number }>(out.module).f(2), want >>> 0);
  assert.throws(() => compile("export function f(a: u32): u32 { return a << (30 + 5); }"), /shift by 0 to 31, found 35/);
});

test("abs() of the most negative i32 is itself, as on the GPU", () => {
  const src = "export function f(a: i32): i32 { return abs(a << 31); }";
  assert.equal(run(src, "f", 1), -(2 ** 31));
});

test("a u32 constant shifted right by a run-time amount shifts in zeros in GLSL", () => {
  // ANGLE's Direct3D 11 backend types a shifted uint constant as an int, so GLSL gives it a uint operand.
  const glsl = compile("export function f(n: u32): u32 { return 3372414950 >> n; }").glsl;
  assert.match(glsl, /3372414950u \| \(\(n & 31u\) & 0u\)/);
  assert.equal(run("export function f(n: u32): u32 { return 3372414950 >> n; }", "f", 18), 3372414950 >>> 18);
});

test("any constant shifted in GLSL gets the uint operand, conversions included", () => {
  assert.match(compile("export function f(n: u32): u32 { return vec2u(vec2i(-9, 1)).x >> n; }").glsl, /& 0u\)/);
});

test("an untyped local holding only integer literals is i32, as in WGSL", () => {
  const src = `export function f(a: i32, b: i32): i32 {
  let n = 0;
  const lead = a > b ? 1 : 2;
  n += lead * 2;
  return n;
}`;
  assert.equal(run(src, "f", 3, 1), 2);
  assert.match(compile(src).wgsl, /var n: i32 = 0;|var n = 0i;|var n: i32/);
});

test("an untyped integer local used as a float says how to fix it", () => {
  throws("export function f(x: f32): f32 { let s = 0; s += x; return s; }", /0\.0/);
});
