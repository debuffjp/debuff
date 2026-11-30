// Texture reads for all three targets, so a host does not write `declare function fetchX` three times.
// Every read clamps its coordinate to the texture's edge. texelFetch and textureLoad leave an out-of-range read
// undefined, so this gives the GPU and the CPU twin the same answer at the border. Filtered samples clamp the same way
// (CLAMP_TO_EDGE, "clamp-to-edge"), which the host sets on the texture or sampler.

/** A filtered read, `declare function name(uv: vec2f): vec4f`, with uv from 0 to 1 across the texture. */
export interface SampledRead {
  texture: string;
  filter: "linear";
}
export type TextureRead = string | SampledRead;

export interface TextureReadOptions {
  /** First WGSL binding number; textures take consecutive bindings from here. Default 0. */
  binding?: number;
  /** WGSL bind group. Default 0. */
  group?: number;
  /**
   * Fraction bits the CPU twin keeps in its bilinear weights. GPUs filter with fixed-point weights, commonly 8 bits,
   * so 8 brings the twin closer to the hardware; leave it out for exact weights.
   */
  weightBits?: number;
}

export interface TextureReads {
  /** Sampler uniforms and the read functions, to paste before the compiled GLSL. */
  glsl: string;
  /** Texture bindings and the read functions, to paste before the compiled WGSL. */
  wgsl: string;
  /** WGSL binding number per texture, in the order given. */
  bindings: Record<string, number>;
  /** WGSL binding number of each filtered texture's sampler, after the textures'. Set it to linear, clamp to edge. */
  samplers: Record<string, number>;
  /** Textures some function samples: give them LINEAR filtering and CLAMP_TO_EDGE (or a WebGPU sampler of the same). */
  filtered: string[];
  /**
   * The CPU twin's `host` readers: pass RGBA Float32Arrays of width * height * 4, row 0 first, and the size.
   * The result goes straight into `cpu(module, params, host)`. A fetch is called with (out, x, y) in texels, a
   * filtered read with (out, u, v) from 0 to 1.
   */
  host(
    textures: Record<string, Float32Array>,
    width: number,
    height: number,
  ): Record<string, (out: Float64Array, x: number, y: number) => Float64Array>;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Read functions keyed by function name, valued by the texture each reads. A texture name makes a texel fetch,
 * `declare function name(q: vec2i): vec4f`; `{ texture, filter: "linear" }` makes a filtered sample,
 * `declare function name(uv: vec2f): vec4f`. Two functions may read the same texture.
 *
 * ```ts
 * const reads = textureReads({ fetchState: "state", source: { texture: "image", filter: "linear" } });
 * const glsl = reads.glsl + compile(src).glsl + main;
 * const twin = cpu(module, params, reads.host({ state: pixels }, w, h));
 * ```
 */
export function textureReads(fns: Record<string, TextureRead>, opts: TextureReadOptions = {}): TextureReads {
  const all = Object.entries(fns).map(([fn, r]) => {
    const t = typeof r === "string" ? r : r.texture;
    if (!IDENT.test(fn) || !IDENT.test(t)) throw new Error(`textureReads: '${fn}: ${t}' is not a valid name`);
    if (typeof r !== "string" && r.filter !== "linear")
      throw new Error(`textureReads: '${fn}' has filter '${r.filter}'; only "linear" is supported`);
    return [fn, t, typeof r !== "string"] as const;
  });
  const entries = all.filter((e) => !e[2]);
  const samples = all.filter((e) => e[2]);
  const textures = [...new Set(all.map(([, t]) => t))];
  const filtered = [...new Set(samples.map(([, t]) => t))];
  const first = opts.binding ?? 0;
  const group = opts.group ?? 0;
  const bindings = Object.fromEntries(textures.map((t, i) => [t, first + i]));
  const samplers = Object.fromEntries(filtered.map((t, i) => [t, first + textures.length + i]));

  const glsl =
    textures.map((t) => `uniform highp sampler2D ${t};\n`).join("") +
    entries
      .map(([fn, t]) => `vec4 ${fn}(ivec2 q) { return texelFetch(${t}, clamp(q, ivec2(0), textureSize(${t}, 0) - 1), 0); }\n`)
      .join("") +
    samples.map(([fn, t]) => `vec4 ${fn}(vec2 uv) { return texture(${t}, uv); }\n`).join("");
  const wgsl =
    textures.map((t) => `@group(${group}) @binding(${bindings[t]}) var ${t}: texture_2d<f32>;\n`).join("") +
    filtered.map((t) => `@group(${group}) @binding(${samplers[t]}) var ${t}_sampler: sampler;\n`).join("") +
    samples.map(([fn, t]) => `fn ${fn}(uv: vec2f) -> vec4f { return textureSampleLevel(${t}, ${t}_sampler, uv, 0.0); }\n`).join("") +
    entries
      .map(
        ([fn, t]) =>
          `fn ${fn}(q: vec2i) -> vec4f { return textureLoad(${t}, clamp(q, vec2i(0), vec2i(textureDimensions(${t})) - 1), 0); }\n`,
      )
      .join("");

  return {
    glsl,
    wgsl,
    bindings,
    samplers,
    filtered,
    host(data, width, height) {
      const out: Record<string, (out: Float64Array, x: number, y: number) => Float64Array> = {};
      const scale = opts.weightBits === undefined ? 0 : 2 ** opts.weightBits;
      for (const [fn, t, sampled] of all) {
        const a = data[t];
        if (!a) throw new Error(`textureReads: no data for texture '${t}'`);
        if (a.length !== width * height * 4) {
          throw new Error(`textureReads: '${t}' has ${a.length} values, expected ${width * height * 4}`);
        }
        const cx = (x: number) => (x < 0 ? 0 : x >= width ? width - 1 : x);
        const cy = (y: number) => (y < 0 ? 0 : y >= height ? height - 1 : y);
        if (sampled) {
          // GL's LINEAR with CLAMP_TO_EDGE: texel centres at (i + 0.5) / size, the four nearest mixed by distance.
          out[fn] = (o, u, v) => {
            const tx = u * width - 0.5;
            const ty = v * height - 0.5;
            const x0 = Math.floor(tx);
            const y0 = Math.floor(ty);
            let fx = tx - x0;
            let fy = ty - y0;
            if (scale) {
              fx = Math.round(fx * scale) / scale;
              fy = Math.round(fy * scale) / scale;
            }
            const r0 = cy(y0) * width;
            const r1 = cy(y0 + 1) * width;
            const i00 = (r0 + cx(x0)) * 4;
            const i10 = (r0 + cx(x0 + 1)) * 4;
            const i01 = (r1 + cx(x0)) * 4;
            const i11 = (r1 + cx(x0 + 1)) * 4;
            for (let k = 0; k < 4; k++) {
              const top = (a[i00 + k] as number) * (1 - fx) + (a[i10 + k] as number) * fx;
              const bottom = (a[i01 + k] as number) * (1 - fx) + (a[i11 + k] as number) * fx;
              o[k] = top * (1 - fy) + bottom * fy;
            }
            return o;
          };
          continue;
        }
        out[fn] = (o, x, y) => {
          const i = (cy(y) * width + cx(x)) * 4;
          o[0] = a[i] as number;
          o[1] = a[i + 1] as number;
          o[2] = a[i + 2] as number;
          o[3] = a[i + 3] as number;
          return o;
        };
      }
      return out;
    },
  };
}
