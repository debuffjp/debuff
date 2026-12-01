// The parity runner: one shader entry run on WebGL2 and WebGPU in a real browser and on the CPU twin, compared value
// by value. Node only, and the one part of lockstep with a dependency: playwright-core (or playwright), an optional
// peer, imported only when no browser is passed in.
import { type Bake, compile, cpu, type TextureRead, textureReads } from "./index.ts";

export type GpuTarget = "webgl2" | "webgpu";

export interface VerifyOptions {
  /** The shader source. */
  source: string;
  /** An exported function `(P: vec2i): vec4f`, run once per cell. */
  entry: string;
  width: number;
  height: number;
  /** Texture data by name: RGBA Float32Arrays of width * height * 4, row 0 first. All textures share the grid size. */
  textures?: Record<string, Float32Array>;
  /**
   * `declare function` texture reads, as for `textureReads`: function name to a texture name (a texel fetch) or
   * `{ texture, filter: "linear" }` (a filtered sample). Filtered textures need float filtering on the GPU:
   * OES_texture_float_linear in WebGL2 and the float32-filterable feature in WebGPU.
   */
  reads?: Record<string, TextureRead>;
  /** Fraction bits in the twin's bilinear weights, as for `textureReads`. Leave it out for exact weights. */
  weightBits?: number;
  /** Values for unbaked uniforms (f32, i32 and their vectors). */
  params?: Record<string, number | readonly number[]>;
  bake?: Bake;
  /** Largest absolute difference that still counts as equal. Default 1e-5. */
  tolerance?: number;
  /** Default both. */
  targets?: readonly GpuTarget[];
  /** Run the twin with f32 rounding (`cpu`'s `f32` option), closer to the GPU. */
  f32?: boolean;
  /**
   * A Playwright `Browser` to use. Without one, verify launches Playwright's bundled Chromium, headless, and closes it
   * afterwards.
   */
  browser?: BrowserLike | undefined;
  /** Extra Chromium flags for the browser verify launches, after `CHROMIUM_ARGS`. */
  args?: readonly string[];
}

/** The parts of a Playwright `Browser` verify uses. */
export interface BrowserLike {
  newPage(): Promise<PageLike>;
  close(): Promise<void>;
}
interface PageLike {
  route(url: string, handler: (route: { fulfill(r: { contentType: string; body: string }): Promise<void> }) => unknown): Promise<void>;
  goto(url: string): Promise<unknown>;
  evaluate<R, A>(fn: (arg: A) => R | Promise<R>, arg: A): Promise<R>;
  close(): Promise<void>;
}

export interface Difference {
  x: number;
  y: number;
  /** Component, 0 to 3. */
  c: number;
  gpu: number;
  cpu: number;
}

export interface TargetReport {
  /** Whether every value is within the tolerance. */
  ok: boolean;
  /** Set when the target could not run (no adapter, a compile error); `ok` is then false. */
  error?: string;
  /** Values that differ at all, and beyond the tolerance. */
  differing: number;
  overTolerance: number;
  /** Largest absolute difference (NaN against a number counts as Infinity). */
  max: number;
  /** Up to 10 differences beyond the tolerance, largest first. */
  worst: Difference[];
  values?: Float32Array;
}

export interface VerifyResult {
  ok: boolean;
  /** The twin's values, width * height * 4, row 0 first. */
  cpu: Float32Array;
  webgl2?: TargetReport;
  webgpu?: TargetReport;
}

/**
 * Runs `entry` on every cell of a width x height grid on each GPU target and on the CPU twin, and compares.
 *
 * ```ts
 * const r = await verify({ source, entry: "blur", width: 64, height: 64,
 *   textures: { image }, reads: { fetchImage: "image" }, params: { strength: 0.75 } });
 * if (!r.ok) console.log(r.webgl2, r.webgpu);
 * ```
 */
export async function verify(o: VerifyOptions): Promise<VerifyResult> {
  const { width: W, height: H } = o;
  if (!(Number.isInteger(W) && Number.isInteger(H) && W > 0 && H > 0))
    throw new Error("verify: width and height must be positive integers");
  const tolerance = o.tolerance ?? 1e-5;
  const targets = o.targets ?? ["webgl2", "webgpu"];
  const out = compile(o.source, o.bake ? { bake: o.bake } : {});
  const fn = out.module.fns.find((f) => f.name === o.entry);
  if (!fn?.exported) throw new Error(`verify: no exported function '${o.entry}'`);
  const p = fn.params[0];
  if (
    fn.params.length !== 1 ||
    !p ||
    p.t.k !== "v" ||
    p.t.n !== 2 ||
    p.t.s !== "i32" ||
    fn.ret.k !== "v" ||
    fn.ret.n !== 4 ||
    fn.ret.s !== "f32"
  )
    throw new Error(`verify: '${o.entry}' must be (P: vec2i): vec4f`);

  const fields = out.layout?.fields ?? [];
  const params = o.params ?? {};
  for (const f of fields) {
    const v = params[f.name];
    const n = typeof v === "number" ? 1 : v?.length;
    if (n !== f.components) throw new Error(`verify: uniform '${f.name}' needs ${f.components} value(s)`);
  }

  const readsMap = o.reads ?? {};
  const reads = textureReads(readsMap, {
    binding: fields.length ? 1 : 0,
    ...(o.weightBits === undefined ? {} : { weightBits: o.weightBits }),
  });
  const data = o.textures ?? {};
  const host = Object.keys(readsMap).length ? reads.host(data, W, H) : {};
  const twin = cpu<Record<string, (out: Float64Array, x: number, y: number) => Float64Array>>(out.module, params, host, { f32: !!o.f32 });
  const run = twin[o.entry] as (out: Float64Array, x: number, y: number) => Float64Array;
  const want = new Float32Array(W * H * 4);
  const tmp = new Float64Array(4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) want.set(run(tmp, x, y), (y * W + x) * 4);

  const textureNames = Object.keys(reads.bindings);
  const arg: PageArg = {
    entry: o.entry,
    W,
    H,
    glsl: reads.glsl + out.glsl,
    wgsl: `${out.wgsl}\n${reads.wgsl}`,
    textures: textureNames.map((name) => ({
      name,
      binding: reads.bindings[name] as number,
      sampler: reads.samplers[name],
      data: Array.from(data[name] as Float32Array),
    })),
    uniforms: fields.map((f) => ({ ...f, value: ([] as number[]).concat(params[f.name] as number | number[]) })),
    size: out.layout?.size ?? 0,
    targets: [...targets],
  };

  let browser = o.browser;
  const own = !browser;
  if (!browser) browser = await launchBrowser(o.args ?? []);
  let got: Record<string, number[] | string>;
  try {
    const page = await browser.newPage();
    // WebGPU needs a secure context; serve an empty page from a made-up https origin.
    await page.route("https://lockstep.verify/", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
    await page.goto("https://lockstep.verify/");
    got = await page.evaluate(runOnGpu, arg);
    await page.close();
  } finally {
    if (own) await browser.close();
  }

  const result: VerifyResult = { ok: true, cpu: want };
  for (const t of targets) {
    const v = got[t];
    const report = typeof v === "string" || v === undefined ? failed(v ?? "did not run") : compare(new Float32Array(v), want, W, tolerance);
    result[t] = report;
    if (!report.ok) result.ok = false;
  }
  return result;
}

function failed(error: string): TargetReport {
  return { ok: false, error, differing: 0, overTolerance: 0, max: Number.NaN, worst: [] };
}

function compare(got: Float32Array, want: Float32Array, W: number, tolerance: number): TargetReport {
  let differing = 0;
  let overTolerance = 0;
  let max = 0;
  const worst: Difference[] = [];
  for (let i = 0; i < want.length; i++) {
    const g = got[i] as number;
    const w = want[i] as number;
    if (Object.is(g, w) || g === w) continue;
    const d = Number.isNaN(g) || Number.isNaN(w) ? Number.POSITIVE_INFINITY : Math.abs(g - w);
    differing++;
    if (d > max) max = d;
    if (d > tolerance) {
      overTolerance++;
      const cell = i >> 2;
      worst.push({ x: cell % W, y: Math.floor(cell / W), c: i & 3, gpu: g, cpu: w });
      if (worst.length > 40) trim(worst);
    }
  }
  trim(worst);
  return { ok: overTolerance === 0, differing, overTolerance, max, worst, values: got };
}

function trim(a: Difference[]) {
  const gap = (d: Difference) => (Number.isNaN(d.gpu) || Number.isNaN(d.cpu) ? Number.POSITIVE_INFINITY : Math.abs(d.gpu - d.cpu));
  a.sort((p, q) => gap(q) - gap(p));
  a.length = Math.min(a.length, 10);
}

/**
 * The flags verify launches Chromium with. Headless Chromium needs `--enable-gpu` for a WebGPU adapter. On Windows,
 * Playwright's Chromium fails to load `dxcompiler.dll` (requestDevice: "DynamicLib.Open: dxcompiler.dll"), so Dawn
 * is told to use FXC instead.
 */
export const CHROMIUM_ARGS: readonly string[] = [
  "--enable-gpu",
  "--enable-unsafe-webgpu",
  "--ignore-gpu-blocklist",
  "--force_high_performance_gpu",
  ...(process.platform === "win32" ? ["--disable-dawn-features=use_dxc"] : []),
];

/** Launches Playwright's bundled Chromium, headless, with `CHROMIUM_ARGS`: share one across many `verify` calls. */
export async function launchBrowser(extra: readonly string[] = []): Promise<BrowserLike> {
  type Pw = { chromium: { launch(o: { headless: boolean; args: string[] }): Promise<BrowserLike> } };
  let pw: Pw | undefined;
  for (const name of ["playwright-core", "playwright"]) {
    try {
      pw = (await import(name)) as Pw;
      break;
    } catch {}
  }
  if (!pw)
    throw new Error(
      "verify: install playwright-core (npm i -D playwright-core && npx playwright-core install chromium), or pass a browser",
    );
  return pw.chromium.launch({ headless: true, args: [...CHROMIUM_ARGS, ...extra] });
}

interface PageArg {
  entry: string;
  W: number;
  H: number;
  glsl: string;
  wgsl: string;
  textures: { name: string; binding: number; sampler: number | undefined; data: number[] }[];
  uniforms: { name: string; offset: number; type: string; components: number; value: number[] }[];
  size: number;
  targets: GpuTarget[];
}

// Runs in the page: self-contained, as Playwright serialises it.
async function runOnGpu(a: PageArg): Promise<Record<string, number[] | string>> {
  const { W, H } = a;
  const res: Record<string, number[] | string> = {};
  const isInt = (t: string) => t === "i32" || t.endsWith("i");
  const isUint = (t: string) => t === "u32" || t.endsWith("u");
  // WebGPU usage flags by value: TypeScript's DOM types have the WebGPU interfaces but not these constants.
  const BUFFER = { MAP_READ: 0x1, COPY_DST: 0x8, UNIFORM: 0x40 };
  const TEXTURE = { COPY_SRC: 0x1, COPY_DST: 0x2, TEXTURE_BINDING: 0x4, RENDER_ATTACHMENT: 0x10 };
  const MAP_READ = 0x1;

  if (a.targets.includes("webgl2")) {
    try {
      const gl = new OffscreenCanvas(W, H).getContext("webgl2");
      if (!gl) throw new Error("no WebGL2");
      if (!gl.getExtension("EXT_color_buffer_float")) throw new Error("no EXT_color_buffer_float");
      if (a.textures.some((t) => t.sampler !== undefined) && !gl.getExtension("OES_texture_float_linear"))
        throw new Error("no OES_texture_float_linear, which filtered reads of float textures need");
      const vs =
        "#version 300 es\nvoid main() {\n  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);\n  gl_Position = vec4(p, 0.0, 1.0);\n}";
      const fs = `#version 300 es\nprecision highp float;\nprecision highp int;\nprecision highp sampler2D;\n${a.glsl}\nout vec4 lockstepOut;\nvoid main() { lockstepOut = ${a.entry}(ivec2(gl_FragCoord.xy)); }`;
      const prog = gl.createProgram();
      for (const [type, src] of [
        [gl.VERTEX_SHADER, vs],
        [gl.FRAGMENT_SHADER, fs],
      ] as const) {
        const s = gl.createShader(type) as WebGLShader;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`GLSL: ${gl.getShaderInfoLog(s)}\n${src}`);
        gl.attachShader(prog, s);
      }
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`GLSL link: ${gl.getProgramInfoLog(prog)}`);
      gl.useProgram(prog);
      a.textures.forEach((t, unit) => {
        const tex = gl.createTexture();
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, H, 0, gl.RGBA, gl.FLOAT, new Float32Array(t.data));
        const filter = t.sampler === undefined ? gl.NEAREST : gl.LINEAR;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(gl.getUniformLocation(prog, t.name), unit);
      });
      for (const u of a.uniforms) {
        const loc = gl.getUniformLocation(prog, u.name);
        const set = (
          isInt(u.type)
            ? ["uniform1iv", "uniform2iv", "uniform3iv", "uniform4iv"]
            : isUint(u.type)
              ? ["uniform1uiv", "uniform2uiv", "uniform3uiv", "uniform4uiv"]
              : ["uniform1fv", "uniform2fv", "uniform3fv", "uniform4fv"]
        )[u.components - 1] as "uniform1fv";
        gl[set](loc, u.value);
      }
      const target = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + a.textures.length);
      gl.bindTexture(gl.TEXTURE_2D, target);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
      gl.viewport(0, 0, W, H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const out = new Float32Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, out);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      res.webgl2 = Array.from(out);
    } catch (e) {
      res.webgl2 = String(e instanceof Error ? e.message : e);
    }
  }

  if (a.targets.includes("webgpu")) {
    try {
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error("no WebGPU adapter");
      const filtering = a.textures.some((t) => t.sampler !== undefined);
      if (filtering && !adapter.features.has("float32-filterable"))
        throw new Error("no float32-filterable, which filtered reads of float textures need");
      const device = await adapter.requestDevice(filtering ? { requiredFeatures: ["float32-filterable"] } : {});
      const code = `${a.wgsl}\n@vertex fn lockstepVs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {\n  return vec4f(select(-1.0, 3.0, i == 1u), select(-1.0, 3.0, i == 2u), 0.0, 1.0);\n}\n@fragment fn lockstepFs(@builtin(position) p: vec4f) -> @location(0) vec4f {\n  return ${a.entry}(vec2i(p.xy));\n}`;
      device.pushErrorScope("validation");
      const module = device.createShaderModule({ code });
      const pipeline = device.createRenderPipeline({
        layout: "auto",
        vertex: { module, entryPoint: "lockstepVs" },
        fragment: { module, entryPoint: "lockstepFs", targets: [{ format: "rgba32float" }] },
      });
      const entries: GPUBindGroupEntry[] = [];
      if (a.uniforms.length) {
        const bytes = new DataView(new ArrayBuffer(a.size));
        for (const u of a.uniforms) {
          for (const [k, v] of u.value.entries()) {
            if (isInt(u.type)) bytes.setInt32(u.offset + k * 4, v, true);
            else if (isUint(u.type)) bytes.setUint32(u.offset + k * 4, v, true);
            else bytes.setFloat32(u.offset + k * 4, v, true);
          }
        }
        const buf = device.createBuffer({ size: a.size, usage: BUFFER.UNIFORM | BUFFER.COPY_DST });
        device.queue.writeBuffer(buf, 0, bytes.buffer);
        entries.push({ binding: 0, resource: { buffer: buf } });
      }
      for (const t of a.textures) {
        const tex = device.createTexture({ size: [W, H], format: "rgba32float", usage: TEXTURE.TEXTURE_BINDING | TEXTURE.COPY_DST });
        device.queue.writeTexture({ texture: tex }, new Float32Array(t.data), { bytesPerRow: W * 16 }, [W, H]);
        entries.push({ binding: t.binding, resource: tex.createView() });
        if (t.sampler !== undefined)
          entries.push({
            binding: t.sampler,
            resource: device.createSampler({
              magFilter: "linear",
              minFilter: "linear",
              addressModeU: "clamp-to-edge",
              addressModeV: "clamp-to-edge",
            }),
          });
      }
      const target = device.createTexture({ size: [W, H], format: "rgba32float", usage: TEXTURE.RENDER_ATTACHMENT | TEXTURE.COPY_SRC });
      const bytesPerRow = Math.ceil((W * 16) / 256) * 256;
      const read = device.createBuffer({ size: bytesPerRow * H, usage: BUFFER.COPY_DST | BUFFER.MAP_READ });
      const enc = device.createCommandEncoder();
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: "clear", storeOp: "store" }] });
      pass.setPipeline(pipeline);
      if (entries.length) pass.setBindGroup(0, device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries }));
      pass.draw(3);
      pass.end();
      enc.copyTextureToBuffer({ texture: target }, { buffer: read, bytesPerRow }, [W, H]);
      device.queue.submit([enc.finish()]);
      const err = await device.popErrorScope();
      if (err) throw new Error(`WGSL: ${err.message}\n${code}`);
      await read.mapAsync(MAP_READ);
      const raw = new Float32Array(read.getMappedRange());
      const out: number[] = [];
      for (let y = 0; y < H; y++) for (let i = 0; i < W * 4; i++) out.push(raw[(y * bytesPerRow) / 4 + i] as number);
      device.destroy();
      res.webgpu = out;
    } catch (e) {
      res.webgpu = String(e instanceof Error ? e.message : e);
    }
  }
  return res;
}
