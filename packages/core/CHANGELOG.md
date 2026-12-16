# @debuffjp/core

## 0.36.0

### Patch Changes

- Updated dependencies [86a8443]
- Updated dependencies [87e774d]
- Updated dependencies [d1b20cb]
- Updated dependencies [54e7c07]
  - spryte@0.18.0

## 0.35.0

### Minor Changes

- 10586ed: `assets.compress` in debuff.config writes GPU-compressed KTX2 copies of every PNG, atlases included: BC7 for desktop, ASTC 4x4 and ETC2 for phones, each a quarter of the PNG's video memory. The build encodes each image once with Basis Universal (through `ktx2-encoder`) and transcodes it to each format, with mip levels and premultiplied colour. Manifest entries list the copies under `compressed`. `new Assets(manifest, base, { compressed: { formats: game.draw.compressedFormats, parse: parseKtx2 } })` loads the copy the GPU decodes and falls back to the PNG; `frame()` returns it, so `draw.sprite` takes it unchanged. Images with copies are no longer preloaded from `index.html`. `@debuffjp/core` re-exports `parseKtx2`, `CompressedTexture` and `CompressedFormat`. `ImageFrame.image` can now be a compressed image, so code that reads `naturalWidth` from it should read `width`. Closes #120.

### Patch Changes

- Updated dependencies [99f8c60]
  - spryte@0.17.0

## 0.34.1

### Patch Changes

- a493cd6: `Storage` keeps any saved value for a field whose default is `null`, so `{ pick: null }` survives a reload. Before this, `fit` saw a kind mismatch between `null` and the saved value and quietly put the default back. The docs said this was fixed in 0.29.1, but the fix never shipped.

## 0.34.0

### Minor Changes

- 8784a2c: `GameOptions.blendSpace` passes spryte's `blendSpace` to the renderer, so a debuff game can turn on linear-light blending with `new Game({ ..., blendSpace: "linear" })`. Before this, `Game` created the renderer with only `backend` and `smooth`. Reported in #112.

### Patch Changes

- Updated dependencies [8784a2c]
- Updated dependencies [8784a2c]
- Updated dependencies [8784a2c]
- Updated dependencies [8784a2c]
- Updated dependencies [8784a2c]
- Updated dependencies [bed271b]
  - spryte@0.16.0

## 0.33.2

### Patch Changes

- Updated dependencies [01bb09c]
  - spryte@0.15.0

## 0.33.1

### Patch Changes

- Updated dependencies [4b1074d]
- Updated dependencies [9692a38]
- Updated dependencies [634e501]
- Updated dependencies [73050a1]
- Updated dependencies [25cf5fc]
  - spryte@0.14.0

## 0.33.0

### Minor Changes

- 159795e: `spriteOptions(o)` builds `draw.sprite` options with every field present (`undefined` for a default), so all of a game's options objects share one shape. V8 caches `draw.sprite`'s property reads for up to four shapes, and a game passing `{ rotation }` in one place, `{ tint }` in another and `{}` elsewhere goes past that. With eight shapes, 200k `draw.sprite` calls took 13.9-14.7 ms in Node 22; the same eight built with `spriteOptions` took 7.1-8.4 ms. Build each object once and change its fields in place. A game that only ever passes one or two shapes doesn't need it. `@debuffjp/core` re-exports it. The fields of `SpriteDrawOptions` now accept `undefined` explicitly, which means the default as before.

### Patch Changes

- Updated dependencies [84a9191]
- Updated dependencies [ec09e10]
- Updated dependencies [159795e]
  - spryte@0.13.0

## 0.32.0

### Patch Changes

- Updated dependencies [719cea8]
  - spryte@0.12.5

## 0.31.1

### Patch Changes

- 164b4de: The dev overlay's pause state follows the game loop. When game code calls `game.stop()`, the overlay shows the game as paused by "game" and its play button starts it again; before, it still showed "pause" and play did nothing. When game code calls `game.start()` while the dev tools had paused it, the overlay shows it running and pause works straight away. `game.isStarted` is new: true from `start()` until `stop()`, including while the loop is halted for a hidden tab.
- 9f793e0: A `gameEvent` listener that throws no longer hides the event from the listeners after it or drops the events queued behind it. Every listener hears every event, then `game.emit` rethrows the first error.
- 79ce95a: A loop error's `phase` no longer carries over from an earlier step that threw, or from the last update hook: an error outside the labelled parts of a frame (such as `draw.begin`) now reports `"idle"`. `GameErrorContext.phase` is typed as the new `GamePhase` union instead of `string`, so code comparing it with a name that never occurs now fails to type-check.
- 30555fb: `game.stop()` then `game.start()` from inside a frame (a restart in `update`, a hook or a `sceneChange` listener) no longer starts a second frame loop. Before, both loops rendered every vsync until the next `stop()`, so render cost doubled and the fps readout showed about twice the real rate.
- 0936699: Setting `game.pauseWhenHidden = false` while the tab is hidden now resumes a started game. Before, a game already halted for the hidden tab stayed halted until the tab was shown again.
- 268ebfb: `game.go()` called from a scene's `enter` or `exit`, or from a `sceneChange` listener, now runs after the current switch finishes. A scene that redirects in `enter` (a boot scene going straight to the menu) gives `sceneChange` in order (`a > boot`, then `boot > menu`) instead of reversed, and a `go()` in `exit` no longer recurses until the stack overflows.
- c7f8be7: The key or tap that skips the start-up splash no longer also counts as a press in the first game step, so it can't skip a title screen too. `game.hooks.splashEnd(fn)` is new: it fires once when the splash ends, and `Input` clears its press and release edges there while keeping held keys held.
- Updated dependencies [ce39b44]
- Updated dependencies [b87e7f9]
- Updated dependencies [91e3c60]
  - spryte@0.12.4

## 0.31.0

### Patch Changes

- 25f63a2: `scale: "pixel"` now fits a container that is smaller than `width` by `height` even at one device pixel per unit: it scales down by a fraction, like `fit`, and keeps the minimum logical size. Before 0.29.3 the scale stopped at one device pixel, so with `pixelSize: 1` and a 1280 by 720 minimum a 1024 wide window showed a 1280 wide canvas and cut off the right edge. Containers that fit at one device pixel or more still scale by whole device pixels.

## 0.30.0

No changes in this release.

## 0.29.2

### Patch Changes

- Updated dependencies [ce6fe88]
  - spryte@0.12.3

## 0.29.1

### Patch Changes

- Updated dependencies [d43cd3d]
  - spryte@0.12.2

## 0.29.0

No changes in this release.

## 0.28.1

### Patch Changes

- Updated dependencies [c9a0a2e]
  - spryte@0.12.1

## 0.28.0

### Minor Changes

- ac9a247: `clock: { budgetMs }` stops a frame catching up once its steps have used that many milliseconds. A simulation too heavy for real time then runs slower at a steady frame rate: in a test with 20 ms steps, 7 fps became 50 fps at the same simulation speed.
- ac9a247: `Storage.set` and `reset` return whether the write reached storage, and dev builds warn when it fails. Before, a save over the localStorage quota failed silently and a reload got the last save that fitted.

## 0.27.0

### Patch Changes

- Updated dependencies [3faf45c]
- Updated dependencies [55660ca]
  - spryte@0.12.0

## 0.26.2

No changes in this release.

## 0.26.1

No changes in this release.

## 0.26.0

### Minor Changes

- 554f22f: `smoothMotion(game, () => [player, enemies, shots])` draws moving objects between fixed steps: `smooth.x(o)` and `smooth.y(o)` give the position blended by the render alpha, `smooth.snap(o)` after a teleport. It saves positions before every step, so objects need no registering or clean-up, and it only reads them, so replays and tests are unaffected. It replaces the `prevX`/`prevY` bookkeeping and lerp that games wrote themselves.
  
  While the game is frozen (`game.freeze()`), `render` and the render hooks now get `alpha` 1 and the camera draws where it is. They used to get the leftover time, so on displays faster than 60 Hz the camera, and anything a game blended by `alpha`, jumped back and forth on every frame of a hitstop.
- 0228a0a: `SpatialHash` answers "what's near this" without checking every pair: `rebuild(items)` once per step, then `near(x, y, radius, visit)` for every item within the radius (return `true` to stop) or `nearest(x, y, radius, accept?)`. Results come in a fixed order for deterministic replays, distances are exact, and after the first steps it allocates nothing; cells that stay empty for a whole fill are released. On a crowd of 500 to 2,000 enemies each querying its neighbours it measured 4 to 15 times faster than checking every pair, and level with the grid overbuffed wrote for itself.

### Patch Changes

- Updated dependencies [b17a196]
  - spryte@0.11.0

## 0.25.0

### Minor Changes

- e44fbbc: Custom shaders get `frameUv()`: the position inside the drawn frame, from (0, 0) at the top left to (1, 1) at the bottom right. `uv` stays in atlas space, so effects shaped to a sprite no longer need the frame's atlas rect passed as a uniform. `@debuffjp/core` now re-exports the `Shader` and `UniformValue` types.

### Patch Changes

- Updated dependencies [e44fbbc]
  - spryte@0.10.0

## 0.24.3

No changes in this release.

## 0.24.2

No changes in this release.

## 0.24.1

### Patch Changes

- Updated dependencies [0403e36]
  - spryte@0.9.0

## 0.24.0

No changes in this release.

## 0.23.0

### Patch Changes

- Updated dependencies [56749bb]
- Updated dependencies [cc3125d]
- Updated dependencies [c3669d4]
  - spryte@0.8.0

## 0.22.1

### Patch Changes

- Updated dependencies [d929832]
  - spryte@0.7.3

## 0.22.0

### Patch Changes

- Updated dependencies [809a84c]
  - spryte@0.7.2

## 0.21.1

No changes in this release.

## 0.21.0

No changes in this release.

## 0.20.0

### Patch Changes

- Updated dependencies [36b1bee]
  - spryte@0.7.1

## 0.19.0

### Minor Changes

- bcc4cb2: New `scale: "pixel"` mode: a fixed number of CSS pixels per logical unit (`pixelSize`, default 3, snapped to whole device pixels), with the logical size growing with the container. Bigger windows and monitors show more of the game instead of bigger pixels; `width`/`height` are the minimum.
- 11d5ea1: The "made with debuff" splash switches on and off like an old TV: a dot of light stretches into a line, the line opens into the card with a flash, sun rays turn behind the logo over scanlines, and at the end the picture collapses back to a line and a dot. With reduced motion it fades in and out with still rays.

## 0.18.0

### Patch Changes

- Updated dependencies [a5d8af2]
  - spryte@0.7.0

## 0.17.0

### Patch Changes

- Updated dependencies [209fc38]
  - spryte@0.6.0

## 0.16.0

### Patch Changes

- Updated dependencies [70a00c9]
  - spryte@0.5.1

## 0.15.0

### Patch Changes

- Updated dependencies [7838cf8]
  - spryte@0.5.0

## 0.14.0

### Minor Changes

- eb62bc0: Plugin API additions from building the first plugins outside this repo:
  
  - `game.hooks.renderScene((draw, render) => ...)` wraps `beforeRender` and the scene's render, so a plugin can draw the world through a render target, `filter()` or shader. `afterRender` stays outside it.
  - `game.emit` called from a `gameEvent` listener now waits until the current event has reached every listener. Before, later listeners saw the second event first.
  - `@debuffjp/core/testing` exports `createTestGame()`, a `Game` that runs under happy-dom or jsdom for unit-testing plugins.

### Patch Changes

- Updated dependencies [927bbd0]
  - spryte@0.4.3

## 0.13.3

### Patch Changes

- Updated dependencies [dc56b3d]
  - spryte@0.4.2

## 0.13.2

### Patch Changes

- Updated dependencies [210ec36]
  - spryte@0.4.1

## 0.13.1

### Patch Changes

- Updated dependencies [503e0df]
  - spryte@0.4.0

## 0.13.0

### Patch Changes

- Updated dependencies [cff2aef]
- Updated dependencies [b563010]
- Updated dependencies [885d45d]
- Updated dependencies [a5e021b]
- Updated dependencies [a788f55]
- Updated dependencies [d7ec5ea]
- Updated dependencies [6dff019]
- Updated dependencies [5e31eeb]
- Updated dependencies [1979a2e]
  - spryte@0.3.0

## 0.12.0

### Minor Changes

- c6311a2: Agent tooling from building gloop:
  
  - MCP: new `game_command` tool runs a game's dev command by name with JSON args. `game_start` takes `viewport: [w, h]` (headless) and `reducedMotion` to force it on or off. `game_frames` takes `summary` (percentiles and the 3 slowest frames), `game_step` takes `quiet` (no inspect state), and `game_capture` takes `path` to save the PNG in the project. `game_profile` in headless mode now says profiling needs live mode instead of blaming requestAnimationFrame.
  - dev: `state()` reports the logical `width`/`height`, and `reducedMotion` and `reducedMotionForced`; new `reducedMotion(value | null)` hook forces it.
  - core: `Random#state` gets and sets the generator's state, for undo and replays.
  - keiko: `toBeLessThan` / `toBeGreaterThan` matchers; docs say `-t` is a case-insensitive substring match and point async game logic at `run()` / `settle()` instead of `wait()`.
  - MCP: headless errors are now just the message (no `page.evaluate:` prefix or stack).
  - MCP, scenarios and dev: calling a hook an older `@debuffjp/dev` doesn't have now says to update it, instead of "is not a function".
- 7a1135e: New `scale: "expand"` mode for responsive games. Like `fit`, but instead of letterboxing, the logical size grows along the spare axis to fill the container: `width`/`height` become the minimum, `game.width`/`game.height` follow the container, and `game.hooks.resize(fn)` fires when they change. One game can be portrait on phones and landscape on a desktop portal.

### Patch Changes

- c18bf4b: In dev builds, `Game` now warns when it starts with no active scene ("call `game.go(id)` first"), or when scenes were added but `game.start()` was never called, instead of silently drawing only the background. Dev-only checks are also written so bundlers fully drop them from production builds.

## 0.11.0

### Minor Changes

- 4074fea: Saves survive game updates (ADR 0014). `Storage` uses a saved field only if its JSON type matches the default's, so a save from an older version of the game can't break it (the original is kept once under `<key>:backup`). `new Storage(key, defaults, { version, migrate })` upgrades older saves once. `debuff build` finds every save, compares it with `saves.json` (committed, like a lockfile), fails if a save key disappears and warns when a field's type changes without a version bump; `--accept-saves` records intended changes. `debuff inspect` and the MCP `build` tool include saves, and the templates ship a `saves.json`.

### Patch Changes

- Updated dependencies [30ff49d]
  - spryte@0.2.3

## 0.10.0

### Patch Changes

- Updated dependencies [2e71515]
- Updated dependencies [33d6a29]
  - spryte@0.2.2

## 0.9.5

### Patch Changes

- Updated dependencies [984a0eb]
  - spryte@0.2.1

## 0.9.4

### Patch Changes

- Updated dependencies [68dec64]
- Updated dependencies [3d1f9e2]
- Updated dependencies [1ca1155]
- Updated dependencies [6bc9e5d]
  - spryte@0.2.0

## 0.9.3

### Patch Changes

- Updated dependencies [3a328dd]
  - spryte@0.1.2

## 0.9.2

No changes in this release.

## 0.9.1

### Patch Changes

- Updated dependencies [247d5a4]
  - spryte@0.1.1

## 0.9.0

### Minor Changes

- 67d406b: The renderer now lives in its own package, [spryte](https://www.npmjs.com/package/spryte), which core depends on and re-exports. Game code is unchanged. Also: texture coordinates are `highp` (fixes off-by-a-texel sampling in large atlases on some mobile GPUs), drawing one image both smooth and pixelated no longer re-uploads it, and `game.dispose()` frees every GPU object. New: `draw.font` sets the default font for `draw.text` (debuff sans in games).

## 0.8.0

No changes in this release.

## 0.7.1

### Patch Changes

- 1d8036c: - **Camera:** a followed sprite no longer shimmies a pixel while it moves. `Camera.view()` stops rounding its offset, and `Draw` snaps each sprite once, after the camera.
  - **Scenario `contrast`:** samples one cell per logical pixel (up to 1024 a side) instead of averaging regions wider than 256 px, and compares the background with the text on it, so short labels in big boxes and 1-pixel pixel-font strokes are judged correctly.
  - **`debuff fuzz`:** a loop now needs the scene, or two state fields, flipping together; a single counter rising and falling (bullets, particles) no longer counts. `--ignore <paths>` skips noisy fields.

## 0.7.0

### Patch Changes

- 4798506: The splash's "made with" line is one scale step smaller.

## 0.6.0

### Minor Changes

- 22157f7: `draw.text` and menus now default to **debuff sans**, a built-in pixel font (printable ASCII, 5x7 capitals, proportional), instead of the browser's `8px monospace`. `debuffSans()` returns it as a `BitmapFont`. Pass `font: "8px monospace"` to keep the old look.

### Patch Changes

- 6b0ff8a: debuff sans everywhere: the splash's "made with" line and the dev overlay's labels (title, buttons, tabs, chips, param groups) use it. Longer readouts stay monospace for legibility.

## 0.5.1

No changes in this release.

## 0.5.0

### Minor Changes

- 60fd560: New: rewind. The dev panel's log tab has a timeline slider: drag to any tick of the session and the page reloads, replays your inputs to that tick (without drawing, so it's quick) and pauses there with the game's exact state. You can drag forward again until you play on from the earlier point. Agents can do the same with the MCP `game_rewind` tool, for example at a note's tick, and games with `window.__DEBUFF_DEV__.rewind(tick)`.
  
  **save as scenario** in the panel writes the session so far to `scenarios/<name>.json` through `debuff dev`, with a capture at the end, so a bug you just played becomes a regression test.
  
  `game.step(steps, false)` advances without drawing.
- 28b3d48: New: assertions on what happens in the game, not on pixels.
  
  - `game.emit("coin", detail?)` marks a game event. The dev tools count events by name in `state().events`, and `__DEBUFF_DEV__.events()` lists the latest with their tick and detail.
  - Scenarios have an `until` step: `{ "until": { "events.coin": { "gte": 1 } }, "within": 60 }` steps one tick at a time until the conditions hold, and fails with the actual values if they don't. Use it instead of guessing a `wait`. `expect` and `until` read `events.<name>` as 0 until the first emit.
  - keiko replays `until` steps and adds `game.emitted("coin")`.
  - New projects' `AGENTS.md` tells agents to prefer state and event assertions over screenshots, and the platformer emits `coin` and `win`, with a `collect-coin` scenario that uses them.

### Patch Changes

- 1f17bac: Smaller startup: the splash and the Canvas 2D fallback load on demand, so WebGL2 browsers never download the fallback and games without the splash never download it. The starter's startup code drops from 14.1 to 13.3 kB brotli. `debuff build` reports code at startup separately from code loaded on demand.
- b37f2d9: Document turning off the splash for portals: the `splash` option's docs and new projects' AGENTS.md say Poki requires `splash: false`, with a link to the new publishing guide.
- 092b259: The start-up splash shows the new DEBUFF logo on a slanted stripe, punching in and then "boiling" like hand-drawn animation (still for players who prefer reduced motion). The splash no longer opens debuff.jp on click or shows a URL: a click or tap only skips it, so games are safe on portals such as Poki and CrazyGames that forbid links out of the game.
- a162599: The splash uses the DEBUFF wordmark (white letters, thick black outline) without the swoosh.

## 0.4.0

No changes in this release.

## 0.3.3

No changes in this release.

## 0.3.2

No changes in this release.

## 0.3.1

No changes in this release.

## 0.3.0

### Minor Changes

- 1f5fb28: `BitmapFont`: pixel fonts from a sprite-sheet grid, with widths measured from the glyph pixels. Pass one as `font` to `draw.text`, `draw.measure` and `@debuffjp/ui` menus. The CLI ships `aseprite/new-font.lua`, which creates a blank font sheet with the grid set up.
- 134c84a: `draw.measure(text, font)` returns the box `draw.text` fills. `@debuffjp/ui` now lays menus out from measured text: a fixed cursor column, right-aligned value rows with left/right changes, `drawPanel` (a titled, centred, evenly padded frame), `panelAround`, and positions snapped to whole pixels. The platformer's pause menu gains a settings screen with a saved volume.

### Patch Changes

- d716ede: Canvas 2D fallback: tinted textures now get their colour, not just their alpha, so text and bitmap fonts render in the requested colour as on WebGL2. Platformer template: a pause button in the HUD for touch players.

## 0.2.0

### Patch Changes

- ab5dcf1: Pixel-art games (`pixelArt: true`) now draw unrotated sprites on whole pixels. Nearest sampling at fractional positions made sprite edges gain and lose a pixel from frame to frame, which read as flicker on bobbing pickups, particles and eased movement.
- 78f0a71: The camera now interpolates between simulation steps (`camera.renderAlpha`, set by `Game` before each render), so camera motion is smooth on displays faster than 60 Hz instead of jumping every few frames. The templates also interpolate their moving sprites using the `alpha` passed to `render`.
- 2eccd11: Splash redesign: buff is drawn from the same pixel art as the CLI, the icon and text form one centred stack, the wordmark uses Outfit when the player has it installed, and `debuff.jp` is shown at the bottom.
- 035dfd9: The splash link now opens `https://debuff.jp/?ref=made-with`. The tag lets the debuff site count visits that come from games built with debuff. It carries no player data.

## 0.1.0

### Minor Changes

- 38d968c: Dev tools can now pause the game and explain slow frames. The overlay gains pause, step, slow-motion and "pause on spike" controls. Its frame graph breaks each frame into update and render time, and you can click a red bar to inspect that frame (steps, quads, draw calls, long tasks) with a plain-words diagnosis. You can flag moments as notes for agents. An activity log, with undo, shows who changed what: you, an agent or a scenario. Dev hooks v2 adds `pause`, `resume`, `speed`, `frames` and `notes`. Core counts `draw.quads` and `draw.drawCalls` per frame.
- 77b3998: `draw.clip(x, y, w, h, fn)` restricts drawing to a rectangle for UI panels, scrolling lists and minimaps. It's a GPU scissor on WebGL2 and a native clip on Canvas 2D, nested clips intersect, and the clip is restored even if `fn` throws.
- f807f89: Errors are now explained, and a crash no longer freezes the game.
  
  - **Core:** an exception in `update` or `render` used to kill the requestAnimationFrame loop while the game still reported itself as running, so `start()` couldn't recover it. Now the loop stops cleanly and records `game.lastError` (phase, scene and tick). It emits the new `hooks.error` and rethrows the error so the console still shows it. `start()` resumes.
  - **Dev tools:** each error is labelled with whose problem it is: your code, a call debuff rejected, a debuff bug (with a prefilled report link) or something outside the game. It shows the source-mapped line, which opens in your editor, plus a plain-words hint. Repeats are counted. `errors()` and MCP `game_errors` return the same structure.
- 2d2a302: Games now open with a short "made with debuff" card in production. It lasts 1.6 seconds, any input skips it, and it respects reduced motion. It's drawn with `draw`, so it needs no assets. It never shows in dev or in stepped runs (scenarios and agents). Pass `splash: false` to remove it, or `splash: { duration }` to change its length.
- 55b9ead: Reduced motion: `game.reducedMotion` follows `prefers-reduced-motion` live (or force it with the `reducedMotion` option), and camera shake drops to a quarter strength when it's on. Read the flag to tone down your own effects.
- 27118f8: Runtime plugin contract (ADR 0004, phase 1).
  
  - New: `game.use(plugin)`, `game.plugins`, `game.hooks` (`beforeUpdate`, `afterUpdate`, `beforeRender`, `afterRender`, `sceneChange`) and `game.inspect.register(name, provider)`.
  - New: `devTools(options)` plugin in `@debuffjp/dev`. `exposeDevHooks` is now shorthand for `game.use(devTools(options))`. `state()` adds `pluginNames` and `plugins`.
  - **Breaking:** `game.afterUpdate(fn)` is replaced by `game.hooks.afterUpdate(fn)`. `Input`'s host now needs `hooks.afterUpdate`; passing a `Game` works unchanged.
- f50defb: Batched WebGL2 renderer behind a new `draw` API (ADR 0007).
  
  - New: `game.draw` with `sprite`, `rect`, `circle`, `line`, `text`, a transform stack, `withCamera`, `blend`, `alpha` and `raw`. It uses WebGL2 instanced, multi-texture batching with an automatic Canvas 2D fallback (`renderer: "auto" | "webgl2" | "2d"`), and sustains about 200k sprites at 60 fps on the renderer benchmark.
  - **Breaking:** `Scene.render(ctx)` becomes `Scene.render(draw)`, and render hooks receive `draw`. `game.ctx` is removed. `camera.apply(ctx)` is replaced by `draw.withCamera(camera, fn)` (`camera.view()` returns the matrix). `Sprite.draw`, `Particles.draw` and `Trail.draw` take `draw`.
  - New: `game.redraw()`, `renderer` in the dev state, and `@debuffjp/cli/client` types.

### Patch Changes

- 9d71ad0: Agents can now work on the game you have open. `debuff dev` relays agent commands to the page over Server-Sent Events, and `game_start` in `@debuffjp/mcp` attaches to that live tab when one is open (otherwise it falls back to a headless copy). The overlay shows an agent badge and logs the agent's actions, which you can undo. New MCP tools: `game_pause`, `game_frames` (per-frame breakdown) and `game_notes` (moments you flagged in the overlay). The WebGL2 draw-call count now includes the pending batch.
- 71b6dd3: The brand lime is now `#cffb2d`, the Debuff Foundation colour. Its tints are rebuilt around it, and the change covers the splash, the dev panel, the CLI colours, the templates and the art.
- a4f2549: Fixed pointer input throwing on every mouse move. `Input` passed `game.toLogical` without its `this`, so the method failed. `toLogical` is now bound, and `Input` calls it through the host. Repeats of a source-mapped error now count as one entry instead of filling the error list. We found both through the MCP server's `game_errors`, and the dev tools labelled the first one as a debuff bug.
- aa0314b: Robustness fixes:
  
  - WebGL context loss: the renderer pauses while the context is lost and rebuilds itself on restore, re-uploading textures from their sources. No more black screen after mobile tab switches or GPU resets. `game.dispose()` now releases GPU resources.
  - Image loading no longer waits on `decode()`, which can stall indefinitely in background tabs and throttled iframes and left games stuck loading.
- 567c0b7: Clicking or tapping the start-up splash opens debuff.jp in a new tab. Keys still just skip it.
