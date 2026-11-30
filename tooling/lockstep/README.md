# lockstep

Write a shader once in typed TypeScript. lockstep compiles it to GLSL ES 3.00 for WebGL2, WGSL for WebGPU, and a CPU twin in plain JavaScript that gives the same answers as the GPU. No dependencies, nothing added to your game at run time. MIT.

```bash
npm i -D @debuffjp/lockstep
```

```ts
// blur.gpu.ts
declare const strength: f32;
declare function fetchImage(q: vec2i): vec4f;

export function blur(P: vec2i): vec4f {
  let sum = vec4f(0.0);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      sum += fetchImage(P + vec2i(dx, dy));
    }
  }
  return mix(fetchImage(P), sum / 9.0, strength);
}
```

```ts
import { compile, cpu, textureReads } from "@debuffjp/lockstep";

const out = compile(source);
const reads = textureReads({ fetchImage: "image" }, { binding: 1 });

reads.glsl + out.glsl; // paste before your fragment shader's main()
out.wgsl + reads.wgsl; // the same for WebGPU

const twin = cpu(out.module, { strength: 0.75 }, reads.host({ image: pixels }, width, height));
twin.blur(new Float64Array(4), 10, 20); // what the GPU gives at (10, 20)
```

On WebGL2 and WebGPU this example matches the twin to within 9e-8 on every value: single-precision rounding.

Check that yourself with `@debuffjp/lockstep/verify`, which runs an entry on both GPU APIs in headless Chromium and on the twin, and reports every value that differs (needs `playwright-core`).

For your editor, add `/// <reference types="@debuffjp/lockstep/gpu" />` to a `.d.ts` next to your shaders, so `f32`, `vec2f`, `mix` and the rest resolve.

## Working on lockstep

`npm test` at the repository root runs the compiler's tests. Two more need a GPU and Playwright's Chromium (`npx playwright-core install chromium`), headless:

- `npm run test:gpu -w @debuffjp/lockstep`: the parity tests, on WebGL2 and WebGPU.
- `npm run fuzz -w @debuffjp/lockstep -- 2000`: random programs on both GPU APIs and the twin, each failure shrunk to the smallest program that still fails.

## Docs

- [Getting started](https://debuff.jp/lockstep/getting-started)
- [The language](https://debuff.jp/lockstep/language)
- [The CPU twin](https://debuff.jp/lockstep/cpu-twin)
- [Checking parity](https://debuff.jp/lockstep/verify)
- [API](https://debuff.jp/lockstep/api)

日本語のドキュメントは [debuff.jp/ja/lockstep](https://debuff.jp/ja/lockstep/) にあります。

## Licence

MIT
