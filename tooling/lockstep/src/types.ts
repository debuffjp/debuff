/** Scalar kinds. `abs` is an integer literal whose kind is set by where it is used, as in WGSL. */
export type Scalar = "f32" | "i32" | "u32" | "bool";
export type T =
  | { k: "s"; s: Scalar | "abs" }
  | { k: "v"; n: 2 | 3 | 4; s: Scalar }
  | { k: "a"; of: T; len: number }
  | { k: "st"; name: string; fields: { name: string; t: T }[] }
  | { k: "void" };

export const F32: T = { k: "s", s: "f32" };
export const I32: T = { k: "s", s: "i32" };
export const U32: T = { k: "s", s: "u32" };
export const BOOL: T = { k: "s", s: "bool" };
export const ABS: T = { k: "s", s: "abs" };
export const VOID: T = { k: "void" };
export const vec = (n: number, s: Scalar): T => ({ k: "v", n: n as 2 | 3 | 4, s });

export function named(name: string): T | undefined {
  if (name === "f32" || name === "number") return F32;
  if (name === "i32") return I32;
  if (name === "u32") return U32;
  if (name === "bool" || name === "boolean") return BOOL;
  const m = /^vec([234])([fiub])$/.exec(name);
  if (m) return vec(Number(m[1]), ({ f: "f32", i: "i32", u: "u32", b: "bool" } as const)[m[2] as "f"]);
  return undefined;
}

export function show(t: T): string {
  if (t.k === "s") return t.s === "abs" ? "integer literal" : t.s;
  if (t.k === "v") return `vec${t.n}${t.s[0]}`;
  if (t.k === "a") return `${show(t.of)}[${t.len}]`;
  if (t.k === "st") return t.name;
  return "void";
}

export const same = (a: T, b: T): boolean => show(a) === show(b);
/** Components in a value: 1 for a scalar, n for a vector, every field's for a struct. */
export const width = (t: T): number => (t.k === "v" ? t.n : t.k === "st" ? t.fields.reduce((n, f) => n + width(f.t), 0) : 1);
/** Where a struct's field starts among its components. */
export function fieldAt(t: Extract<T, { k: "st" }>, name: string): { start: number; t: T } | undefined {
  let start = 0;
  for (const f of t.fields) {
    if (f.name === name) return { start, t: f.t };
    start += width(f.t);
  }
  return undefined;
}
export const comp = (t: T): Scalar | "abs" => (t.k === "v" ? t.s : t.k === "s" ? t.s : "f32");
/** i32 or u32, or an integer literal. */
export const isInt = (t: T): boolean => {
  const c = comp(t);
  return c === "i32" || c === "u32" || c === "abs";
};
