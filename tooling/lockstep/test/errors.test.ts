// One case per error the compiler can throw: the message (what's wrong and what to write instead) and where it
// points. `^` in a source marks the expected column, on the line it sits on, and is removed before compiling.
import assert from "node:assert/strict";
import { test } from "vitest";
import { compile, ShaderError } from "../src/index.ts";

const F = (body: string) => `export function f(a: f32, v: vec3f, P: vec2i): f32 {\n  ${body}\n}`;

const cases: [name: string, src: string, message: RegExp][] = [
  // Lexer
  ["unclosed comment", "^/* no end", /unclosed comment/],
  ["stray character", F("return a ^# 1.0;"), /unexpected character '#'/],
  ["number suffix", F("return 1.0^f;"), /no suffix: write '1.0', not '1.0f'/],
  // Parser: TypeScript habits
  ["Math.sin", F("return ^Math.sin(a);"), /write sin\(\.\.\.\), not Math\.sin/],
  ["method call", F("return v^.normalize();"), /write normalize\(x, \.\.\.\) instead of x\.normalize/],
  ["while", F("let x = a; ^while (x > 1.0) { x -= 1.0; } return x;"), /'while' loops aren't supported: write a for loop/],
  ["do", F("let x = a; ^do { x -= 1.0; } while (x > 1.0); return x;"), /'do' loops/],
  ["switch", F("^switch (P.x) { case 0: return a; } return 0.0;"), /write if \/ else if/],
  ["var", F("^var x = a; return x;"), /let or const instead of var/],
  ["arrow function", F("const g = ^(x: f32) => x; return a;"), /arrow functions/],
  ["function expression", F("const g = ^function () {}; return a;"), /named function at the top level/],
  ["string", F('const s = ^"hi"; return a;'), /no strings/],
  // biome-ignore lint/suspicious/noTemplateCurlyInString: the shader source holds a template literal on purpose.
  ["template", F("return ^`${a}`;"), /no strings/],
  ["**", F("return a ^** 2.0;"), /write pow\(a, b\)/],
  ["for...of", F("for (const x ^of w) { } return a;"), /for\.\.\.of isn't supported: count with an index/],
  ["new", F("const x = ^new Thing(); return a;"), /'new' isn't supported/],
  ["typeof", F("return ^typeof a;"), /'typeof'/],
  ["null", F("return ^null;"), /no null/],
  ["untyped parameter", "export function f(a^) { return a; }", /give 'a' a type, for example a: f32/],
  ["optional parameter", "export function f(a^?: f32): f32 { return 1.0; }", /can't be optional/],
  ["default parameter", "export function f(a: f32 ^= 1.0): f32 { return a; }", /default values/],
  ["class", "^class A {}", /no classes: use an interface/],
  ["module let", "^let k = 1.0;", /module-level values are const/],
  ["enum", "^enum E { A }", /enums aren't supported/],
  ["declare let", "declare ^let k: f32;", /'declare const', not 'declare let'/],
  // Parser: structure
  ["expected token", F("return f32(a^;"), /expected '\)', found ';'/],
  ["expected a name", "export function ^(a: f32): f32 { return a; }", /expected a name, found '\('/],
  ["unexpected token", F("return ^);"), /unexpected '\)'/],
  ["call on a call", F("return f(a)^(a);"), /only named functions can be called/],
  ["const without value", F("const x^; return a;"), /a const needs a value/],
  ["missing }", "export function f(a: f32): f32 { return a;^", /missing '\}'/],
  ["function without body", "export function f(a: f32): f32 ^;", /expected '\{'/],
  ["junk at top level", "^return 1.0;", /expected a function, const or declare, found 'return'/],
  // Types and declarations
  ["unknown type", "declare const k: ^float;", /unknown type 'float' \(use f32, i32, u32, bool or vec2f\.\.vec4u\)/],
  ["array of structs", "interface C { a: f32; }\ndeclare const cs: ^C[];", /arrays of structs/],
  [
    "array needs length",
    "declare const w: ^f32[];\nexport function f(i: i32): f32 { return w[i]; }",
    /needs a known length: bake its value or give it one in `sizes`/,
  ],
  ["reserved name", "declare const ^texture: f32;", /'texture' is reserved in GLSL or WGSL; rename it/],
  ["builtin as function", "export function ^step(P: vec2i): vec4f { return vec4f(0.0); }", /'step' is a builtin; rename it/],
  ["missing builtin as function", "function ^select(a: f32): f32 { return a; }", /'select' is a GLSL or WGSL builtin; rename it/],
  ["builtin as uniform", "declare const ^mix: f32;", /'mix' is a builtin; rename it/],
  ["declared twice", "declare const k: f32;\ndeclare const ^k: f32;", /'k' is declared twice/],
  ["module const from a uniform", "declare const k: f32;\nconst K = ^k;", /'k' is not a constant/],
  ["empty array", "const W = ^[];", /an empty array has no type/],
  ["module const shape", "const W = 1.0 ^> 0.0;", /module constant must be made of numbers/],
  ["struct named like a type", "interface ^f32 { a: f32; }", /'f32' can't name a struct/],
  ["reserved field", "interface C { ^sample: f32; }", /'sample' is reserved/],
  ["array field", "interface C { ^a: f32[]; }", /array fields are not supported: use separate fields/],
  ["empty struct", "interface ^C { }", /needs at least one field/],
  ["field twice", "interface ^C { a: f32; a: f32; }", /'C' has a field twice/],
  ["struct uniform", "interface C { a: f32; }\ndeclare const ^c: C;", /struct uniforms are not supported/],
  ["module const type", "const ^K: vec2f = 1.0;", /'K' is vec2f but its value is/],
  ["reserved parameter", "export function f(^filter: f32): f32 { return filter; }", /'filter' is reserved/],
  // Expressions
  ["number as bool", F("return !^1 ? 1.0 : 0.0;"), /expected a bool, found a number: compare it/],
  ["wrong return type", F("return ^v;"), /return: expected f32, found vec3f/],
  ["bool arithmetic", F("return (a ^> 0.0) + 1.0;"), /'\+' needs a number or vector, found bool/],
  ["f32 and i32", F("return a ^+ P.x;"), /can't mix f32 and i32 in '\+'; convert with f32\(\), i32\(\) or u32\(\)/],
  ["vector sizes", F("const q = v ^+ vec2f(1.0); return a;"), /vector sizes differ: vec3f and vec2f/],
  ["array literal in a function", F("const w = ^[1.0, 2.0]; return a;"), /only allowed in module constants: move it to the top level/],
  ["untyped object", F("const o = ^{ x: a }; return a;"), /an object here has no known type/],
  ["vector comparison", F("return v ^== v ? 1.0 : 0.0;"), /for vectors write equal\(a, b\)/],
  ["bool ordering", F("return (a > 0.0) ^< true ? 1.0 : 0.0;"), /bools can only be compared with == and !=/],
  ["?: sides", F("return a > 0.0 ^? a : v;"), /both sides of '\?:' must match: f32 and vec3f/],
  [
    "no such field",
    "interface C { color: f32; }\nexport function f(c: C): f32 { return c^.colour; }",
    /C has no field 'colour'; did you mean 'color'\?/,
  ],
  ["member of a scalar", F("return a^.x;"), /'\.x' needs a vector or struct, found f32/],
  ["mixed swizzle", F("return v^.xg.x;"), /mixes swizzle sets: use only xyzw or only rgba/],
  ["property-style builtin", F("return v^.length;"), /'\.length' isn't a property: write length\(v\)/],
  ["not a swizzle", F("return v^.q;"), /'\.q' is not a swizzle: use up to four of x, y, z, w/],
  ["swizzle past the end", "export function f(u: vec2f): f32 { return u^.z; }", /vec2f has no '\.z'/],
  ["index a scalar", F("return a^[0];"), /can't index f32/],
  ["object for a vector", "export function f(a: f32): vec2f { return ^{ x: a }; }", /return: expected vec2f, found an object/],
  ["object field missing", "interface C { a: f32; b: f32; }\nexport function f(x: f32): C { return ^{ a: x }; }", /missing field 'b' of C/],
  ["object extra field", "interface C { a: f32; }\nexport function f(x: f32): C { return { a: x, b: ^x }; }", /C has no field 'b'/],
  ["argument count", `function g(x: f32): f32 { return x; }\n${F("return ^g(a, a);")}`, /g\(\) takes 1 arguments, found 2/],
  ["builtin argument count", F("return ^pow(a);"), /pow\(\) takes 2 arguments, found 1/],
  ["scalar constructor", F("return ^f32(v);"), /f32\(\) takes a scalar/],
  [
    "constructor parts",
    F("const q = vec3f(^P, 1.0); return a;"),
    /vec3f\(\) needs f32 parts, found vec2i; convert each component with f32\(\)/,
  ],
  ["constructor count", F("const q = ^vec3f(a, a); return a;"), /vec3f\(\) needs 3 components, found 2/],
  ["dot of scalars", F("return ^dot(a, a);"), /dot\(\) takes two vectors/],
  ["normalize a scalar", F("return ^normalize(a);"), /normalize\(\) takes a vector/],
  ["cross of vec2", "export function f(u: vec2f): vec2f { return ^cross(u, u); }", /cross\(\) takes two vec3f/],
  ["unknown function", F("return ^smothstep(0.0, 1.0, a);"), /unknown function 'smothstep'; did you mean 'smoothstep'\?/],
  ["alias", F("return ^lerp(a, 1.0, 0.5);"), /unknown function 'lerp'; write mix/],
  ["missing builtin", F("return ^sinh(a);"), /'sinh': lockstep doesn't have it yet/],
  ["unknown name", F("const amout = a; return ^amount;"), /unknown name 'amount'; did you mean 'amout'\?/],
  ["function used as a value", `function g(x: f32): f32 { return x; }\n${F("return ^g;")}`, /'g' is a function; call it/],
  // Statements
  ["swizzle assignment", F("let u = v; u^.xy = vec2f(1.0); return a;"), /assign one component at a time/],
  ["indexed component", F("let u = v; u^[i32(a)] = 1.0; return a;"), /assign to a vector component by a literal index/],
  ["local array", F("let ^w: f32[]; return a;"), /local arrays are not supported: make it a module constant/],
  ["assign to an expression", F("(a ^+ a) = 1.0; return a;"), /can only assign to a variable or one of its parts/],
  ["assign a const", F("const x = a; ^x = 1.0; return x;"), /'x' can't be assigned \(declare it with let\)/],
  ["reserved local", F("let ^input = a; return input;"), /'input' is reserved/],
  ["local declared twice", F("let x = a; let ^x = a; return x;"), /'x' is declared twice/],
  ["local without type or value", F("let ^x; return a;"), /'x' needs a type or a value: let x = 0\.0; or let x: f32;/],
  ["compound assignment types", F("let i: i32 = 0; ^i += a; return a;"), /can't mix i32 and f32/],
  ["++ on a vector", F("let u = v; ^u++; return a;"), /'\+\+' needs a scalar/],
  [
    "value from a void function",
    "function g(x: f32) { ^return x; }",
    /g\(\) has no return type but returns a value: add one after the parameters/,
  ],
  ["bare return", F("^return;"), /f\(\) must return f32/],
  ["expression that does nothing", F("^a + 1.0; return a;"), /this expression does nothing/],
  ["break outside a loop", F("^break; return a;"), /'break' outside a loop/],
  ["missing return", "export function ^f(a: f32): f32 { if (a > 0.0) { return 1.0; } }", /f\(\) can reach its end without returning/],
  [
    "recursion",
    "function ^g(a: f32): f32 { return g(a); }\nexport function f(a: f32): f32 { return g(a); }",
    /g\(\) calls itself; shaders can't recurse/,
  ],
];

for (const [name, marked, message] of cases) {
  test(`error: ${name}`, () => {
    const caret = marked.indexOf("^");
    assert.ok(caret >= 0, "case has no ^ marker");
    const src = marked.slice(0, caret) + marked.slice(caret + 1);
    const before = src.slice(0, caret).split("\n");
    const line = before.length;
    const column = (before.at(-1)?.length ?? 0) + 1;
    let err: unknown;
    try {
      compile(src);
    } catch (e) {
      err = e;
    }
    assert.ok(err instanceof ShaderError, `expected a ShaderError, got ${err === undefined ? "a successful compile" : String(err)}`);
    assert.match(err.message.split("\n")[0] as string, message);
    assert.deepEqual([err.line, err.column], [line, column], `points at line ${err.line}, column ${err.column}`);
    assert.ok(err.frame.endsWith("^"), "has a code frame");
  });
}

test("bake errors name the value and have no position", () => {
  const src = "declare const k: f32;\nexport function f(a: f32): f32 { return a * k; }";
  for (const [bake, msg] of [
    [{ q: 1 }, /baked value 'q' has no 'declare const q'/],
    [{ k: Number.NaN }, /baked value 'k' is NaN/],
  ] as const) {
    const err = (() => {
      try {
        compile(src, { bake });
      } catch (e) {
        return e;
      }
    })();
    assert.ok(err instanceof ShaderError);
    assert.match(err.message, msg);
    assert.equal(err.line, undefined);
    assert.equal(err.frame, "");
  }
});

test("a baked value of the wrong size points at its declaration", () => {
  try {
    compile("declare const k: f32;", { bake: { k: [1, 2] } });
    assert.fail("compiled");
  } catch (e) {
    assert.ok(e instanceof ShaderError);
    assert.match(e.message, /baked value for 'k' has 2 numbers, f32 needs 1/);
    assert.deepEqual([e.line, e.column], [1, 15]);
  }
});

test("hex literals are numbers", () => {
  const out = compile("export function f(a: i32): i32 { return a + 0xff; }");
  assert.match(out.glsl, /255/);
});

test("the code frame shows the line and a caret under the column", () => {
  try {
    compile("export function f(a: f32): f32 {\n\treturn amount;\n}");
    assert.fail("compiled");
  } catch (e) {
    assert.ok(e instanceof ShaderError);
    assert.equal(e.frame, "  2 | \treturn amount;\n    | \t       ^");
    assert.equal(e.message, `unknown name 'amount' (line 2, column 9)\n${e.frame}`);
  }
});

test("an array passed to a constructor", () => {
  assert.throws(
    () => compile("const W = [1.0, 2.0];\nexport function f(a: f32): vec2f { return vec2f(W); }"),
    /vec2f\(\) takes scalars and vectors, not arrays: index the array/,
  );
});

test("WGSL's uniform limits say how to get past them", () => {
  const bool = "declare const b: bool;\nexport function f(a: f32): f32 { return b ? a : 0.0; }";
  assert.throws(() => compile(bool), /uniform bool 'b'.*bake it, use an i32, or leave WGSL out with targets: \["glsl", "js"\]/);
  assert.doesNotThrow(() => compile(bool, { targets: ["glsl", "js"] }));
  const arr = "declare const w: f32[];\nexport function f(i: i32): f32 { return w[i]; }";
  assert.throws(() => compile(arr, { sizes: { w: 4 } }), /uniform array 'w': bake it, or leave WGSL out/);
});

test("a grid texture of the wrong shape names the shape it needs", () => {
  const src = "declare function g(q: vec2i): f32;\nexport function f(P: vec2i): vec4f { return vec4f(g(P)); }";
  assert.throws(() => compile(src, { js: { textures: ["g"] } }), /texture 'g' must be a 'declare function g\(q: vec2i\): vec4f'/);
});
