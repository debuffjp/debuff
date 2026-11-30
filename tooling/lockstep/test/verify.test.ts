// Runs on the real GPU in Playwright's bundled Chromium, headless: only with LOCKSTEP_GPU=1 (npm run test:gpu in this
// folder), and skipped when playwright-core or Chromium is missing. LOCKSTEP_ARGS adds Chromium flags.
import assert from "node:assert/strict";
import { afterAll as after, beforeAll as before, test } from "vitest";
import { type BrowserLike, launchBrowser, verify } from "../src/verify.ts";

let browser: BrowserLike | undefined;
let skip: string | false = false;
before(async () => {
  if (process.env.LOCKSTEP_GPU !== "1") {
    skip = "set LOCKSTEP_GPU=1 to run on the GPU";
    return;
  }
  try {
    browser = await launchBrowser((process.env.LOCKSTEP_ARGS ?? "").split(" ").filter(Boolean));
  } catch (e) {
    skip = `no browser: ${(e as Error).message.split("\n")[0]}`;
  }
});
after(() => browser?.close());

const W = 13;
const H = 7;
const image = new Float32Array(W * H * 4).map((_, i) => Math.sin(i * 12.9898) * 0.5 + 0.5);
const blur = `declare const strength: f32;
declare function fetchImage(q: vec2i): vec4f;
export function blur(P: vec2i): vec4f {
  let sum = vec4f(0.0);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      sum += fetchImage(P + vec2i(dx, dy));
    }
  }
  return mix(fetchImage(P), sum / 9.0, strength);
}`;
const common = { width: W, height: H, textures: { image }, reads: { fetchImage: "image" } };

test("a texture shader with a uniform agrees on WebGL2, WebGPU and the CPU", async (t) => {
  if (skip) return t.skip(skip);
  const r = await verify({ ...common, source: blur, entry: "blur", params: { strength: 0.75 }, browser });
  for (const k of ["webgl2", "webgpu"] as const) {
    const rep = r[k];
    assert.equal(rep?.error, undefined, rep?.error);
    assert.ok(rep?.ok, `${k}: ${JSON.stringify(rep?.worst)}`);
    assert.ok((rep?.max ?? 1) < 1e-6);
  }
  assert.ok(r.ok);
});

test("control: a real GPU/CPU mismatch is caught and located", async (t) => {
  if (skip) return t.skip(skip);
  // fract of a large product keeps only the digits single precision has already lost, so f32 and f64 disagree.
  const src = `export function f(P: vec2i): vec4f {
  const v = fract((f32(P.x) + f32(P.y) * 13.0 + 0.3) * 1234567.891);
  return vec4f(v, 0.0, 0.0, 1.0);
}`;
  const r = await verify({ source: src, entry: "f", width: W, height: H, browser });
  assert.equal(r.ok, false);
  for (const k of ["webgl2", "webgpu"] as const) {
    const rep = r[k];
    assert.equal(rep?.error, undefined, rep?.error);
    assert.equal(rep?.ok, false);
    assert.ok((rep?.overTolerance ?? 0) > W * H * 0.5, `${k}: only ${rep?.overTolerance} values off`);
    const w = rep?.worst[0];
    assert.ok(w && w.c === 0 && w.x >= 0 && w.x < W && w.y >= 0 && w.y < H);
  }
});

test("i32 and vector uniforms land at their offsets on both targets", async (t) => {
  if (skip) return t.skip(skip);
  const src = `declare const n: i32;
declare const tint: vec3f;
declare const at: vec2i;
declare const k: f32;
export function f(P: vec2i): vec4f {
  const hit = P.x === at.x && P.y === at.y ? 1.0 : 0.0;
  return vec4f(tint * f32(n) + vec3f(hit), k);
}`;
  const r = await verify({
    source: src,
    entry: "f",
    width: W,
    height: H,
    params: { n: 3, tint: [0.25, 0.5, 0.125], at: [4, 2], k: 0.625 },
    browser,
  });
  assert.ok(r.ok, JSON.stringify([r.webgl2?.error ?? r.webgl2?.worst, r.webgpu?.error ?? r.webgpu?.worst]));
  assert.deepEqual([...r.cpu.subarray((2 * W + 4) * 4, (2 * W + 4) * 4 + 4)], [1.75, 2.5, 1.375, 0.625]);
});

test("baked values and a single target", async (t) => {
  if (skip) return t.skip(skip);
  const r = await verify({ ...common, source: blur, entry: "blur", bake: { strength: 0.25 }, targets: ["webgl2"], browser });
  assert.ok(r.ok);
  assert.equal(r.webgpu, undefined);
});

test("bad entries and missing uniforms are refused before any browser starts", async () => {
  const base = { width: 4, height: 4 };
  await assert.rejects(verify({ ...base, source: blur, entry: "nope" }), /no exported function 'nope'/);
  await assert.rejects(
    verify({ ...base, source: "export function g(x: f32): f32 { return x; }", entry: "g" }),
    /must be \(P: vec2i\): vec4f/,
  );
  await assert.rejects(verify({ ...base, ...common, width: 4, height: 4, source: blur, entry: "blur" }), /uniform 'strength' needs 1/);
  await assert.rejects(verify({ ...base, width: 0, source: blur, entry: "blur" }), /positive integers/);
});
