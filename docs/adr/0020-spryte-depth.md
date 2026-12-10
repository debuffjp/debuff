# ADR 0020: Depth modes in spryte, opt-in and off the common path

- Status: accepted (Greg agreed to every proposal on 2026-12-10)
- Date: 2026-12-10
- Related: ADR 0013 (spryte), ADR 0018 (sprite pool), debuffjp/debuff#132 (no depth buffer unless asked), #134 (fresh storage per batch), #133 (the depth spike, not for merging)

## Context

spryte draws in call order. A game whose sprites overlap in depth (isometric cities, rooms with furniture, anything where a person walks behind a wall and in front of another) sorts on the CPU and splits art until a sort key exists for every case. Two of the games built on spryte show what that costs:

- **The Deck:** about 500 lines and 40 hand-tuned keys of draw ordering, and furniture cut into 16 px strips so the keys can place each strip.
- **citivarium:** whole diagonals redrawn, trains drawn "a diagonal late", people left out behind buildings rather than hidden, and chunk caches in render targets of up to about 270 MB (`src/render/iso.ts:487, 733, 910, 1025`).

Sort keys can't express interpenetration (a person in a chair, a car in a tunnel), and every asset needs offsets. A depth buffer can. spryte's rule for new features (`packages/spryte/docs/architecture.md`, "Not yet") is that one lands when a real game needs it and a benchmark shows it doesn't cost the common path. The roadmap adds that optional features are imported functions taking the `Draw`, so games that don't use them don't ship them.

Other engines agree on the shape. Bevy 0.15+ splits 2D drawing into `Opaque2d`, `AlphaMask2d` and `Transparent2d` (`AlphaMode2d` Opaque, Mask and Blend); Heaps' `ZGroup` draws opaque front to back with alpha kill, then transparent back to front. In both, painter's order stays the default and depth is opt-in, and translucent sprites are tested but never written. LÖVE and MonoGame expose only the depth state and leave the shaders to each game. PixiJS, Phaser, Godot 2D and Unity 2D use sort keys only. No engine fixes soft edges beyond cutout plus a blended pass in the game's order.

### The spike (#133)

#133 added an experimental `depth(draw, mode, { range }, fn)` with the three modes below, a per-sprite `depth` option and `spryte_depth()` / `spryte_setDepth(d)` for custom shaders. `examples/depth` draws one isometric city six ways and times them on the device. Frame time in ms, at 3x resolution (Mali 3237 × 6048, iPhone 3537 × 6318):

| Variant | Mali-G715 | iPhone, iOS 18.7 | Draws |
| --- | --- | --- | --- |
| today: CPU sort, everything blended | 16.8 | 17 | 1 |
| depth: three modes, no sort | 16.8 | 17 | 3 |
| perpixel: box depth through `gl_FragDepth` | 16.8 | 17 | 4 |
| nodiscard: cutouts drawn as opaque | 16.8 | 17 | 3 |
| flushes: ~200 blend switches, no depth | 117.5 | 22 | 203 |
| interleaved: a mode switch around every glass pane | 151.2 | 32 | 252 |

JavaScript per frame on the Mali phone: today 7.9 ms, depth 4.0 ms, because there is no CPU sort.

What the numbers say and don't:

- Neither GPU saturated, even at 3x resolution. So depth, `discard` and `gl_FragDepth` cost nothing visible at this load. That isn't the same as free: under a fill-bound load, vendor guides say `discard` and `gl_FragDepth` lose early depth tests (Mali tests late, Adreno turns LRZ off for the draw, Apple treats both as punch-through).
- The `flushes` and `interleaved` slowdowns weren't depth. Every batch rewrote the start of one instance buffer while earlier batches still read it. #134 uploads each batch into fresh storage (`bufferData`, `STREAM_DRAW`): 200 breaks on the Mali phone went from 252.8 to 16.8 ms, and on the iPhone from 24 to 17 ms (1x) and 33 to 17 ms (3x).
- The sprite hot path didn't change: the only edit is `if (this.shader) this.userOf(o)` becoming `if (this.extras) this.extrasOf(o)`, and `WebGL2Backend.sprite` compiles to the same bytecode.
- The bundle did change. Measured on 2026-12-10 (rolldown, minified, brotli quality 11, entry chunk), a game importing only `createRenderer` goes from 17,322 to 18,559 bytes (+1,237, about 7%), because the depth programs, GLSL and state sit in `WebGL2Backend`, which every WebGL2 game loads. `depth()` itself adds 128 bytes. Decision 11 fixes this. (The first version of this ADR said +1,772 and 159: the spike was measured from a copy without its `package.json`, so `sideEffects: false` didn't apply and some unused code stayed in.)

## Decision

Add opt-in depth to spryte as below. Each decision gives the alternatives considered. The ones marked **Greg's call** were proposals the spike didn't settle; Greg agreed to each (see the last section).

### 1. An imported block, not a `Draw` method

```ts
import { createRenderer, depth } from "spryte";
const draw = createRenderer(canvas, { depth: true });

draw.begin("#000", w, h, dpr);      // clears depth with the colour
depth(draw, "cutout", { range: [0, 64] }, () => {
  for (const t of things) draw.sprite(t.image, t.x, t.y, { depth: t.wx + t.wy }); // larger is nearer
});
depth(draw, "blend", { range: [0, 64] }, () => draw.sprite(glass, gx, gy, { depth: gd, alpha: 0.4 }));
draw.end();                          // depth invalidated
```

`depth(draw, mode, { range, at }, fn)` runs `fn` in a mode and restores the one around it, like `mask()` and `filter()`. Blocks nest. A block left on by a throw is reset at the next `begin()`.

- Chosen: an import, for the roadmap's rule. Games that never call it don't load it (see decision 11).
- `draw.withDepth(...)`: matches `withShader` and is easier to find, but grows `Draw`, which every game loads. **Greg's call**; either works for the rest of this ADR.
- Set-and-forget state (`draw.depthMode(...)`, LÖVE's `setDepthMode`): no scope, so a forgotten reset leaks into the rest of the frame.
- Depth state and attachments only, as in LÖVE and MonoGame: the smallest core change, but every game rewrites the same shaders and none gets vertex-stage depth.

### 2. Three modes, and spryte never reorders

| Mode | Depth test | Depth write | Blending | Discard | For |
| --- | --- | --- | --- | --- | --- |
| `opaque` | yes | yes | off | no | ground, walls, solid tiles |
| `cutout` | yes | yes | off | below alpha 0.5 | pixel art, people, props, foliage |
| `blend` | yes | no | on | no | glass, smoke, soft edges, particles |

The game draws opaque, then cutout, then blend. Within a mode the depth function is `LEQUAL`, so at equal depth the later call wins, as in painter's order. Blended sprites don't hide each other, so the game draws them back to front itself, usually with a coarse sort it has anyway.

Kept pixels in `cutout` are written at full alpha (`rgb / a`, alpha 1). The spike wrote them as is with blending off, which on an opaque canvas darkens any pixel with alpha between 0.5 and 1. A pixel that hides what's behind by depth should hide it in colour too. Art with soft edges that must stay soft goes in `blend`.

- One mode that discards everything below 0.5, with blending on (the original plan): `discard` costs more than vertex depth on every tile GPU, so opaque art shouldn't pay it; Adreno stops writing LRZ until the next clear after one draw that blends and writes depth; and spryte's default `smooth: true` art gets jagged edges.
- Two modes, opaque and blend: pixel art then has to be either square or unsorted.
- spryte queues blended draws and sorts them: breaks "call order is draw order" and needs a retained queue, against immediate mode (ADR 0007).
- Alpha-to-coverage: spryte's context has no MSAA, so it would need a multisampled target and a blit.

### 3. One number per sprite, in its own stream

`draw.sprite(frame, x, y, { depth: d })`: `d` in the block's range units, larger nearer. A sprite without one sits at the block's `at`, which defaults to the far end. Outside a block, and on Canvas 2D, it's ignored.

The depth goes in its own per-instance stream (a `float` at attribute location 10) and the depth programs map it to `gl_Position.z = 1 - 2 * clamp((d - lo) / (hi - lo), 0, 1)`. Changing the range flushes, since it's a uniform. This keeps early depth tests on Apple, Mali, Adreno and PowerVR.

- Growing the 52-byte sprite instance for every draw: about 8% more upload for a value only depth blocks read. The same reasoning put `user` values in their own buffer (`docs/decisions.md`).
- One `depth` option that is 1, 3 or 4 numbers (constant, plane, custom box), as first planned: meaning by array length is fragile, and the 4-number form is shader data that `user` and `user2` already carry.
- A plane per sprite (GameMaker's Z-tilting): later, if a game needs it.
- A fixed 0 to 1 range: games would divide on every call. A range lets them pass world units (`wx + wy`) as they are.

`spriteOptions()` gains a `depth` field, so games that use it keep one options shape (ADR 0018 on V8's shape limit).

### 4. Per-pixel depth: an optional `depth()` function in the shader

A custom shader may define, beside `effect()`:

```glsl
highp float depth(highp float d, highp vec2 uv) // d: the sprite's depth; returns range units
```

spryte checks for it the way `Shader`'s constructor already checks for `effect()` (`/\bfloat\s+depth\s*\(/`) and only then compiles a variant whose `main()` ends with `gl_FragDepth = ...depth(v_depth, v_uv)...`. Shaders without it never write `gl_FragDepth` and keep early tests. `frameUv()`, `user()` and `user2()` give the function what it needs for boxes and slopes.

The spike's `spryte_depth()` / `spryte_setDepth(d)` is rejected, for two reasons from the GLSL ES 3.00 spec (section 7.2):

- A write to `gl_FragDepth` counts as static use wherever it appears, even in a function nobody calls. The spike puts `spryte_setDepth`'s body in every custom depth program, so unless the driver prunes it (not promised), every custom shader in a depth block loses early tests whether it sets depth or not.
- If a shader statically assigns `gl_FragDepth` and a path through it doesn't set it, the depth on that path is undefined. `spryte_setDepth` called inside an `if` hits exactly this.

A function that spryte calls once, on every path, has neither problem. It also matches `effect()`: the shader returns a value and spryte writes the output. The exact signature is open (**Greg's call**).

### 5. The buffer exists only when asked for

`createRenderer(canvas, { depth: true })`, from #132, which makes `depth: false` the default (24 unused bits per pixel before it, about 12 MB at 1170 × 2532, cleared by Chrome every frame). `depth()` without it throws with that fix in the message.

- Cleared with the colour in one `clear` at `begin()`, which tile GPUs turn into a load action; `begin(null)` clears depth alone.
- Thrown away with `invalidateFramebuffer` on the depth attachment at `end()` and after each target pass, so tile GPUs don't write it back to memory.
- The depth stream uploads the way #134 uploads instances: fresh storage per batch, and only for a batch where a sprite set a depth. Otherwise the attribute stays disabled and reads a constant, as `user` values do.

### 6. Render targets get depth on request

`draw.createTarget(w, h, { depth: "buffer" | "texture" })`:

- `"buffer"`: a `DEPTH_COMPONENT24` renderbuffer, for drawing into a target with `depth()` (a chunk cached once in depth order). Never read back.
- `"texture"`: a `DEPTH_COMPONENT24` texture (core in WebGL2, nearest only), so a cached layer can be drawn again later with its depth and live sprites tested against it. This is citivarium's case. Drawing a target back with its depth is step 3; this ADR fixes only that the data path is a depth texture read with `texelFetch` by a frag-depth program.

A target without the option has no depth, as now.

Memory: a 24-bit depth buffer takes 4 bytes per pixel on most GPUs (padded, or packed with stencil), a 16-bit one 2. A 2048 × 2048 target is 16 MB of colour plus 16 MB of depth at 24 bits or 8 MB at 16. citivarium's ~270 MB of chunk caches would grow by about 270 MB at 24 bits, 135 MB at 16. 16 bits gives 65,536 steps over the range: over a range of 4,096 that's 1/16 of a unit, enough for tile-level depth and too coarse for per-pixel box depth across a big map.

Proposal: 24 bits by default, and `depthBits: 16` on targets for big caches (**Greg's call**). The canvas can't choose: WebGL's `depth: true` asks for at least 16 bits, and Chromium gives 24 (measured with spryte's context attributes).

### 7. What else carries depth

- **`draw.record` / `draw.replay`:** a layer stores a depth stream when a recorded sprite had a depth, and replay inside `depth()` draws it in one batch as usual. Values are range units, so a replay under another range maps through the block's uniform. (The spike drew layers sprite by sprite inside a block.)
- **`draw.sprites`:** `each.depth` per copy and `options.depth` for all copies, with depth variants of the copies program. A 3D scatter plot of 100k points needs no CPU sort.
- **Shapes, lines, text and `mesh`:** they take the block's `at` (default: the far end) and don't get a per-call option. They are imports with their own option shapes, and adding depth to each grows all of them; a label over a unit nests a block with its `at`, which costs a batch break at most. A per-call option on `text` can come later. (**Greg's call**: the alternative is the spike's fixed far end with no `at`.)
- **`mask()` and `filter()` inside `depth()`:** what they wrap draws offscreen in call order, without depth (their targets have none), and the result composites at the block's `at`, tested and never written whatever the mode, because the composite is one quad over the whole destination, mostly transparent. `depth()` inside `mask()` or `filter()` throws in this version. (**Greg's call**: the alternative is throwing in both directions until a game asks.)
- **`withShader`:** inside or around a block, each custom shader gets its depth variants on first use (plain, discard, and with `depth()` defined, frag-depth for each).
- **`draw.pick`, when it lands:** inside depth blocks it returns the nearest tagged sprite, ties to the later call; outside, the topmost as planned.

### 8. Fallbacks

- **Canvas 2D:** the block runs in call order and warns once, as `withShader` does. Games that already draw in a coarse order look nearly right. Sorting a buffered block on the CPU there is possible later if someone asks.
- **Shared mode** (inside PixiJS or Phaser): `depth()` throws. The host owns the depth buffer and its state. Saving and restoring the host's depth state can come later.
- **`blendSpace: "linear"`:** drawing goes to an sRGB framebuffer and `end()` copies it to the canvas. With `depth: true` spryte then asks the context for no depth buffer and attaches a `DEPTH_COMPONENT24` renderbuffer to the sRGB framebuffer, so there is one depth buffer, where it's used. The spike refused this combination.

### 9. GPU rules

- `invariant gl_Position` in every vertex shader that writes depth. WebKit bug 293683 (iOS 18) gave two programs different depths for the same position, and equal depths flickered.
- `highp` for depth attributes, varyings and maths. `mediump` is fp16 on many phones.
- Separate programs for plain, discard and frag-depth. Drivers decide from the shader text, so a `discard` behind a uniform would tax every draw.
- No blending on draws that write depth (Adreno LRZ, Mali's prepass); `blend` mode never writes.
- One depth function (`LEQUAL`) for the whole frame. No `polygonOffset` for ties: its step is implementation-defined, and call order already breaks them.
- Clear depth with the colour at `begin()`; `invalidateFramebuffer` at `end()` and after each target pass.

### 10. Out of scope

- **Baked depth maps** (Pillars of Eternity, Diffusion): later, as a recipe on decision 4's hook. Browsers upload image pixels at 8 bits per channel, so a 16-bit map is packed into RG8 (high and low byte) and read with `texelFetch`: no filtering, no mipmaps, never KTX2-compressed. None of the 13 engines surveyed ships them built in.
- **A depth pre-pass into a float target:** rejected. Float blending is missing on iOS, every sprite draws twice, and no shipped user was found.
- **A topological sort of bounding boxes as a spryte helper:** cycles break it (13 to 21 boxes in cycles in a random test scene) and the naive version took 40 ms at 3,000 boxes. It stays a game's choice.
- Planes per sprite, stencil, and sorting inside spryte.

### 11. The depth code lives with `depth()`, not in the backend

The spike's +1,237 bytes go back out of the common bundle. The depth programs, their GLSL, `setDepth` and the depth stream move to a module that `depth()` imports and installs into the backend on first use. `WebGL2Backend` keeps only what the hot path needs: the `extras` check, the per-instance depth store and a slot for the installed code.

Gate: a game importing only `createRenderer` grows by at most 150 bytes brotli over `main`, measured as above.

- Keeping it in the backend: simpler, and 7% more startup code for every game, against the roadmap's rule. (**Greg's call** if the installed-module shape turns out awkward in `WebGL2Backend`.)

## Plan

Step 2 builds decisions 1 to 9 and 11 (from decision 6, target depth buffers only), on top of #132 and #134 once they merge, in 3 to 5 sessions. It lands only if:

- **2dbench** before and after (bunny, mixed, tilemap, particles; `npm run bench:renderer`, ADR 0013's method) shows no change outside noise for games that don't use depth, `test/v8-budget.test.ts` still passes, and the bundle gate in decision 11 holds.
- **`examples/depth` on phones** (the Mali-G715 and iPhone above, plus an Adreno phone, which no run has covered yet) keeps grouped opaque and cutout within about 10% of today's all-blended frame. The example gets a fill-bound load as well, so the cost of `discard` and `depth()` is measured instead of hidden under the refresh.
- **GPU pixel checks** in `browser-test` cover: each mode against painter's order (0 differing pixels), full-alpha cutout pixels, `depth()` splitting a sprite in front of and behind another, `each.depth`, replayed layers, target depth buffers, `blendSpace: "linear"`, the mask and filter composite, Canvas 2D call order and the shared-mode refusal.
- **Docs** follow the `write-docs` skill: JSDoc, `docs/api.md`, the agent cheat sheet, debuff.jp in English and Japanese, and a changeset. The first release marks the API experimental.

Step 3, depth textures on targets and drawing them back (decision 6), plus the baked-map recipe: 2 to 4 sessions, when citivarium's chunks or a game's baked art need it. Step 4, nearest-first `draw.pick`: with `draw.pick`. Session counts are estimates from reading the code.

## Consequences

- Games that don't call `depth()` get no depth buffer (#132), the same sprite hot path and at most 150 more bytes.
- Games that do can drop their CPU sort for opaque and cutout art: on the Mali phone that halved the frame's JavaScript (7.9 to 4.0 ms).
- Soft edges still need the game's own back-to-front order in `blend`. That is true of every engine surveyed.
- On Canvas 2D a depth scene draws in call order, so it can look wrong where the game relied on depth.
- spryte owns a second family of programs (plain, discard and frag-depth variants per custom shader), each of which needs pixel checks on real GPUs.

## Questions settled with Greg

Greg agreed to the proposed answer to each, on 2026-12-10:

1. An import, `depth(draw, ...)`, not a `draw.withDepth(...)` method. (Decision 1.)
2. The shader function is `highp float depth(highp float d, highp vec2 uv)`. (Decision 4.)
3. Targets get `depthBits: 16` as an option; 24 bits is the default. (Decision 6.)
4. Shapes, lines, text and `mesh` take the block's `at`, which defaults to the far end. (Decision 7.)
5. `mask()` and `filter()` inside a block composite as one quad at `at`, tested and not written; `depth()` inside them throws. (Decision 7.)
6. The depth code is installed by `depth()`, with the 150-byte gate. (Decision 11.)

Update, 2026-12-10: step 2 is built on `feat/spryte-depth`. The depth code is a subclass of `WebGL2Backend` that the first `depth()` call swaps in as the renderer's prototype (see `docs/decisions.md`), and a game importing only `createRenderer` grows by 140 bytes.
