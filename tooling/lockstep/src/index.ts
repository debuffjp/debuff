import { type Bake, check, type Module } from "./check.ts";
import { LATE, toGlsl, toWgsl, type UniformLayout, uniformLayout } from "./gpu.ts";
import { cpu, type JsOptions, toJs } from "./js.ts";

export { ShaderError } from "./parse.ts";
export { type SampledRead, type TextureRead, type TextureReadOptions, type TextureReads, textureReads } from "./textures.ts";
export type { Bake, JsOptions, Module, UniformLayout };
export { check, cpu, LATE, toGlsl, toJs, toWgsl, uniformLayout };

export type Target = "glsl" | "wgsl" | "js";
export interface Compiled {
  module: Module;
  /** Empty for a target not asked for. */
  glsl: string;
  wgsl: string;
  /** Body of a function returning `create(params, host)`; see `toJs`. */
  js: string;
  layout: UniformLayout | null;
}
export interface CompileOptions {
  /** Turns `declare const`s into constants. */
  bake?: Bake;
  /** Lengths of unbaked uniform arrays. */
  sizes?: Record<string, number>;
  js?: JsOptions;
  /** Which outputs to make; all three by default. WGSL can't hold bool or array uniforms, so leave it out for those. */
  targets?: readonly Target[];
  /**
   * Unbaked uniforms the GLSL prints as constants (`const float slope = LATE slope LATE;`), for a host that knows them
   * only when it builds its programs. The JS twin still takes them as params.
   */
  late?: readonly string[];
}

/** One shader source to every target. */
export function compile(src: string, opts: CompileOptions = {}): Compiled {
  const module = check(src, opts.bake, opts.sizes);
  const want = new Set(opts.targets ?? ["glsl", "wgsl", "js"]);
  const wgsl = want.has("wgsl");
  return {
    module,
    glsl: want.has("glsl") ? toGlsl(module, opts.late) : "",
    wgsl: wgsl ? toWgsl(module) : "",
    js: want.has("js") ? toJs(module, opts.js) : "",
    layout: wgsl && module.uniforms.length ? uniformLayout(module) : null,
  };
}
