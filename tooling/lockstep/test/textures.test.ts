import assert from "node:assert/strict";
import { test } from "vitest";
import { compile, cpu, textureReads } from "../src/index.ts";

const src = `declare function fetchA(q: vec2i): vec4f;
export function f(P: vec2i): vec4f { return fetchA(P + vec2i(1, 0)) + fetchA(P - vec2i(0, 1)); }`;

test("the CPU readers clamp to the edge and feed the twin", () => {
  const reads = textureReads({ fetchA: "a" });
  const a = new Float32Array(2 * 2 * 4).map((_, i) => i);
  const twin = cpu<{ f: (o: Float64Array, x: number, y: number) => Float64Array }>(compile(src).module, {}, reads.host({ a }, 2, 2));
  // At (1,0): x+1 clamps to texel (1,0) = 4..7, y-1 clamps to texel (1,0) = 4..7.
  assert.deepEqual([...twin.f(new Float64Array(4), 1, 0)], [8, 10, 12, 14]);
});

test("GLSL and WGSL declare one texture per name and clamp every read", () => {
  const reads = textureReads({ fetchA: "a", fetchA2: "a", fetchB: "b" }, { binding: 2, group: 1 });
  assert.equal(reads.glsl.match(/uniform highp sampler2D/g)?.length, 2);
  assert.equal(reads.glsl.match(/clamp\(/g)?.length, 3);
  assert.deepEqual(reads.bindings, { a: 2, b: 3 });
  assert.match(reads.wgsl, /@group\(1\) @binding\(3\) var b: texture_2d<f32>;/);
  assert.equal(reads.wgsl.match(/clamp\(/g)?.length, 3);
});

test("bad names and wrong sizes are refused", () => {
  assert.throws(() => textureReads({ "x;": "a" }), /not a valid name/);
  assert.throws(() => textureReads({ fetchA: "a" }).host({ a: new Float32Array(3) }, 1, 1), /expected 4/);
  assert.throws(() => textureReads({ fetchA: "a" }).host({}, 1, 1), /no data/);
});

test("grid entries clamp reads to the edge, like textureReads and the GPU", () => {
  const src = `declare function fetchA(q: vec2i): vec4f;
export function f(P: vec2i): vec4f { return fetchA(P + vec2i(-1, 1)); }`;
  const m = compile(src).module;
  const W = 3;
  const H = 2;
  const a = new Float32Array(W * H * 4).map((_, i) => i);
  const one = cpu<{ f: (o: Float64Array, x: number, y: number) => Float64Array }>(m, {}, textureReads({ fetchA: "a" }).host({ a }, W, H));
  const want: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) want.push(...one.f(new Float64Array(4), x, y));
  const grid = cpu<{ f_grid: (t: object, o: Float32Array[], w: number, h: number) => void }>(m, {}, {}, { textures: ["fetchA"] });
  const out = new Float32Array(W * H * 4);
  grid.f_grid({ fetchA: a }, [out], W, H);
  assert.deepEqual([...out], want);
  const planar = cpu<{ f_grid: (t: object, o: Float32Array[][], w: number, h: number) => void }>(
    m,
    {},
    {},
    { textures: ["fetchA"], planar: true },
  );
  const comps = [0, 1, 2, 3].map((k) => new Float32Array(W * H).map((_, i) => a[i * 4 + k] as number));
  const pout = [0, 1, 2, 3].map(() => new Float32Array(W * H));
  planar.f_grid({ fetchA: comps }, [pout], W, H);
  assert.deepEqual(
    Array.from({ length: W * H * 4 }, (_, i) => pout[i & 3]?.[i >> 2]),
    want,
  );
});

test("a filtered read samples with a sampler in WGSL and mixes the four nearest texels on the CPU", () => {
  const reads = textureReads({ fetchImage: "image", source: { texture: "image", filter: "linear" } });
  assert.match(reads.glsl, /vec4 source\(vec2 uv\) \{ return texture\(image, uv\); \}/);
  assert.match(reads.wgsl, /@binding\(1\) var image_sampler: sampler;/);
  assert.match(reads.wgsl, /textureSampleLevel\(image, image_sampler, uv, 0\.0\)/);
  assert.deepEqual(reads.samplers, { image: 1 });
  assert.deepEqual(reads.filtered, ["image"]);
  // 2x1: red then blue. The centre of the image is halfway between the two texel centres.
  const data = new Float32Array([1, 0, 0, 1, 0, 0, 1, 1]);
  const host = reads.host({ image: data }, 2, 1);
  const o = new Float64Array(4);
  assert.deepEqual([...(host.source?.(o, 0.5, 0.5) ?? [])], [0.5, 0, 0.5, 1]);
  assert.deepEqual([...(host.source?.(o, 0, 0.5) ?? [])], [1, 0, 0, 1]);
  const coarse = textureReads({ source: { texture: "image", filter: "linear" } }, { weightBits: 1 }).host({ image: data }, 2, 1);
  assert.equal(coarse.source?.(o, 0.6, 0.5)[0], 0.5);
});
