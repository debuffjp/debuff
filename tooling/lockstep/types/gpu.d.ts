// biome-ignore-all lint/suspicious/noRedeclare: each vector name is both a type and its constructor, as in the shader language.
// Editor types for shader sources. The compiler does the real type checking; these only stop TypeScript
// complaining about vector arithmetic and swizzles, by treating every vector as a number with components.
type f32 = number;
type i32 = number;
type u32 = number;
type bool = boolean;
type vec2f = number;
type vec3f = number;
type vec4f = number;
type vec2i = number;
type vec3i = number;
type vec4i = number;
type vec2u = number;
type vec3u = number;
type vec4u = number;

interface Number {
  // One component can be assigned (v.x = 1.0); a swizzle of several can't, as lockstep rejects that.
  x: number;
  y: number;
  z: number;
  w: number;
  r: number;
  g: number;
  b: number;
  a: number;
  readonly xy: number;
  readonly yx: number;
  readonly xz: number;
  readonly yz: number;
  readonly zw: number;
  readonly xyz: number;
  readonly rgb: number;
  readonly zyx: number;
  readonly xyzw: number;
}

declare function vec2f(...parts: number[]): vec2f;
declare function vec3f(...parts: number[]): vec3f;
declare function vec4f(...parts: number[]): vec4f;
declare function vec2i(...parts: number[]): vec2i;
declare function vec3i(...parts: number[]): vec3i;
declare function vec4i(...parts: number[]): vec4i;
declare function vec2u(...parts: number[]): vec2u;
declare function vec3u(...parts: number[]): vec3u;
declare function vec4u(...parts: number[]): vec4u;
declare function f32(x: number | boolean): f32;
declare function i32(x: number | boolean): i32;
declare function u32(x: number | boolean): u32;
declare function exp(x: number): number;
declare function exp2(x: number): number;
declare function log(x: number): number;
declare function log2(x: number): number;
declare function sqrt(x: number): number;
declare function inverseSqrt(x: number): number;
declare function sin(x: number): number;
declare function cos(x: number): number;
declare function tan(x: number): number;
declare function atan(x: number): number;
declare function atan2(y: number, x: number): number;
declare function tanh(x: number): number;
declare function floor(x: number): number;
declare function ceil(x: number): number;
declare function fract(x: number): number;
declare function round(x: number): number;
declare function trunc(x: number): number;
declare function abs(x: number): number;
declare function sign(x: number): number;
declare function saturate(x: number): number;
declare function min(a: number, b: number): number;
declare function max(a: number, b: number): number;
declare function pow(a: number, b: number): number;
declare function mod(a: number, b: number): number;
declare function step(edge: number, x: number): number;
declare function clamp(x: number, lo: number, hi: number): number;
declare function mix(a: number, b: number, t: number): number;
declare function smoothstep(e0: number, e1: number, x: number): number;
declare function dot(a: number, b: number): f32;
declare function length(v: number): f32;
declare function distance(a: number, b: number): f32;
declare function normalize(v: number): number;
declare function cross(a: number, b: number): vec3f;
