# keiko

## 0.10.0

### Minor Changes

- 5c658df: `keiko --jobs <n>` (`jobs` in `runTests()`) runs test files in n worker processes at once, and `--jobs auto` starts one per CPU core. A file's tests stay together in one worker, in order, and files that took longest last time start first. The report, the `--json` output and the `--changed` queue are the same as a run in one process. A run with `.only` in any file stays in one process. Each worker pre-bundles into its own `node_modules/.vite/keiko-<n>`. The queue now records each test's duration. Closes #123.
- 525dc73: `expect(value).toMatchObject(subset)` passes when `value` has every key `subset` names, compared as `toEqual` does; other keys are ignored at any depth. Arrays need the same length, and a failure names the first path that differs.

## 0.9.0

### Minor Changes

- 9cfde0a: Run only the tests a change touches. Every `debuff test` (and `npx keiko`) run now records which functions of the game each test ran and which files it loaded or replayed; in our measurements that made runs a few percent to about a third slower. `debuff test --changed` then runs only the test files with a test that is new, failed last time, or used code or files that changed since it last passed; the rest are counted as unchanged. An edit inside a function no test calls, or a type-only edit, runs nothing. A due file runs whole, since its tests can pass state to each other, so one test file per mechanic keeps reruns small. Changes to `.env` files, the Vite config and files it imports, tsconfig files, the lockfile and `package.json` run everything; debuff assets, `?raw` and `?inline` imports, `import.meta.glob` matches and linked packages outside the project count as changes. `--queue <name>` keeps a separate record, so a pre-push hook with `--changed --queue push` still covers everything since the last push. The MCP `run_tests` tool takes `changed: true`, and agents in new projects are told to use it after each edit.

### Patch Changes

- f14528c: `debuff test` and `npx keiko` no longer load test files written for another runner. Files under `tests/` or `src/` that import `node:test`, `vitest`, `bun:test` or `@jest/globals` are left out when keiko looks through a folder, so a project whose `npm test` runs `node --test` first doesn't run those unit tests a second time inside keiko (in one game that took `debuff test` from 369 s to 29 s). Naming such a file on the command line still runs it.
  
  The guidance agents get in new projects (AGENTS.md, the debuff and keiko skills, the MCP prompts and the `run_tests` description) now keeps one test per mechanic: search `tests/` first, put fixes, tweaks and fuzz replays into the mechanic's existing test, add a test only for a new mechanic, and ask the human before deleting a test. Henka's hint for a missed mutant says the same. Projects created before this keep their AGENTS.md; `npx debuff doctor --fix` refreshes the skills.
- Updated dependencies [f14528c]
  - henka@0.1.1

## 0.8.1

### Patch Changes

- 4acdcf7: `afterEach` runs even when a `beforeEach` throws, as in Vitest and Jest. Before, a failing `beforeEach` skipped every `afterEach`, so their cleanup never ran. The test still fails with the `beforeEach` error.
- fe45024: A headless image whose `src` changes before the first load finishes only reports the latest one, as browsers do. Before, the earlier load could still set its size and fire `load` or `error`. An `XMLHttpRequest.send()` that throws straight away no longer leaves the page waiting for a load that never comes.
- 3ef4def: Driving a game after a later `play()` replaced it, or after its test ended, now throws "This game was replaced by a later play()". Before, the old game kept working against a closed page: it stepped a clock nothing used, so `until` timed out with a misleading message, or it drove another game's dev hooks.
- a4d2449: The generic driver lets go of a touch `pointerDown` that `touchUp(1)` ended. Before, it still thought the contact was held, so later `pointerMove` calls went to the ended touch and never reached the game.

## 0.8.0

### Minor Changes

- 67d5880: Add `keiko mutate`, which tests your tests. It pushes each param to the ends of its range (some test should fail), then runs with a different `Math.random()` seed and at 30 fps (every test should still pass), and lists what was missed or brittle in `mutants.out/`. Mutants are judged by henka, a new standalone package that keiko now depends on.

### Patch Changes

- 821ffdc: Replays say where they stop matching the session they recorded.
  
  - Dev tools: a recording keeps a checkpoint every 60 ticks, a short hash of each part of the game's state (`scene`, `events`, `state.<key>` for each top-level key of `inspect()`, `plugins.<name>`). `replay()` writes them as `{ "checkpoint": { ... } }` steps. Rewinding checks them on the way and, if the state stops matching, adds a warning and an activity log entry naming the tick and the parts. A code reload doesn't check them, since new code is meant to play differently. New dev hook: `checkpoint()`.
  - `debuff scenario`: the first checkpoint that differs adds one warning, for example `the game's state stopped matching the recording at tick 180: state.player differs (it matched at tick 120)`, with the likely causes. The scenario still passes. Before 0.31, a replay that drifted played on silently.
  - MCP: `game_replay` says the saved file has checkpoints that `run_scenarios` checks.
  - keiko: `game.replay()` skips `checkpoint` steps instead of failing with "unknown step".

## 0.7.0

### Minor Changes

- efec916: The dev hooks' `pointerDown(x, y, kind?)` and `tap(x, y, kind?)` take what is pressing: `"mouse"` (the default, as before), `"touch"` or `"pen"`. The game sees it in `pointer.kind`. A touch or pen press is contact 1 in `pointer.touches` and the primary pointer, and a mouse press is only the primary pointer, so a dev drag no longer looks like both a mouse and a touch. Scenarios take `{ "pointerDown": [x, y, "touch"] }` and `{ "tap": [x, y, "pen"] }`, and keiko's `game.pointerDown(x, y, "touch")` does the same, through the dev hooks or as real touch events.
- 8e669fe: Tests and scenarios can press the right mouse button, scroll the wheel and touch with several fingers, all through the same paths as real input.
  
  - keiko: `game.press("PointerRight")` (and `"PointerMiddle"`), `game.wheel(dy, dx?)`, and `game.touchDown(id, x, y)`, `touchMove(id, x, y)` and `touchUp(id)`. debuff games are driven through their dev hooks. Other games get real DOM events: mouse button presses (a button pressed while another is held arrives as a `pointermove`, as in browsers, and the right button fires `contextmenu`), `wheel` events, and `pointerType: "touch"` pointer events with touch events. `game.replay()` plays the new scenario steps.
  - Dev hooks: `wheel(dy, dx?)`, `touchDown(id, x, y, kind?)`, `touchMove(id, x, y)` and `touchUp(id)`. Recorded replays keep wheel scrolls and touches, so a session played on a phone replays exactly. They need `@debuffjp/input` 0.16 and say so on older versions.
  - Scenarios: `{ "wheel": dy }` or `{ "wheel": [dy, dx] }`, `{ "touchDown": [id, x, y] }` (`[id, x, y, "pen"]` for a pen), `{ "touchMove": [id, x, y] }` and `{ "touchUp": id }`.

### Patch Changes

- 812b958: Without debuff, `touchDown(id, ...)` now sends `pointerId` id + 2, so a finger never shares the mouse's pointerId 1. Touch events keep the id you passed.
- 70a00c9: npm homepage links to the package's page on debuff.jp.
- b87c265: Scenario fixes in `debuff scenario` and keiko's `game.replay()`:
  
  - `{ "tap": "KeyT" }` taps the key for one step, as keiko's `game.tap("KeyT")` does. Before, `debuff scenario` silently spread the string into `tap(x, y)`, and keiko pressed the wrong key. The schema accepts a key code. A `tap` that is neither a code nor a point fails with an explanation.
  - `{ "expect": { "state.x": 0 } }` (and the same in `until`) fails with `state.x: expected a comparison object like { "eq": 0 }, got 0`, instead of a TypeError or a silent pass. An object with none of `eq`, `gt`, `gte`, `lt`, `lte` and `approx` is reported the same way.

## 0.6.0

### Minor Changes

- c6311a2: Agent tooling from building gloop:
  
  - MCP: new `game_command` tool runs a game's dev command by name with JSON args. `game_start` takes `viewport: [w, h]` (headless) and `reducedMotion` to force it on or off. `game_frames` takes `summary` (percentiles and the 3 slowest frames), `game_step` takes `quiet` (no inspect state), and `game_capture` takes `path` to save the PNG in the project. `game_profile` in headless mode now says profiling needs live mode instead of blaming requestAnimationFrame.
  - dev: `state()` reports the logical `width`/`height`, and `reducedMotion` and `reducedMotionForced`; new `reducedMotion(value | null)` hook forces it.
  - core: `Random#state` gets and sets the generator's state, for undo and replays.
  - keiko: `toBeLessThan` / `toBeGreaterThan` matchers; docs say `-t` is a case-insensitive substring match and point async game logic at `run()` / `settle()` instead of `wait()`.
  - MCP: headless errors are now just the message (no `page.evaluate:` prefix or stack).
  - MCP, scenarios and dev: calling a hook an older `@debuffjp/dev` doesn't have now says to update it, instead of "is not a function".

## 0.5.1

### Patch Changes

- 1754dac: `-t/--filter` no longer hides test files that fail to load, and a filter that matches no tests now fails. A test that times out can no longer close the next test's page when it calls `play()` late.
- 97deedd: Commented-out scripts are no longer booted, failures keep their file and line under paths with parentheses, test files outside the project get a clear error, duplicates run once, durations like `1e3ms` work, and `page` accepts backslashes. Needs Node 22.4 or later.

## 0.5.0

### Minor Changes

- cfa9fff: Start testing an existing game in a minute. `npx keiko init` writes a first test for the engine your project uses and prints a starter `window.__KEIKO__` hook. `game.engine` reads the active scene and the pressable, on-screen objects straight from Phaser 3 or PixiJS 8, with no hook. `await game.tapWhenReady(find)` waits for a button to appear and stop moving before tapping it.

### Patch Changes

- d4a6c44: Clearer failures: a `test.deterministic` divergence between runs with different seeds suggests `{ sameSeed: true }` when the game takes its randomness from `Math.random()`, and an `until()` or `eventually()` that times out with the state unchanged since the last pointer `tap()` says the tap may have missed or landed before its target took input.
- a9b440f: The first game in a run gets 60 s to load instead of 10 s, so a cold Vite dependency pre-bundle no longer fails it.
- a761975: keiko: `new Date()` and `Date()` now run on the virtual clock, not just `Date.now()`. `test.deterministic` now gives its second run a different date as well as a different seed, as documented. A pointer press at a new position now moves the pointer there first, as in a browser, so engines that only track the position on moves (KAPLAY) see the right spot. myaku: corrections to the README. Both packages are now checked against real Phaser 3 and 4, PixiJS, KAPLAY, Excalibur and three.js with a local suite (`npm run compat`).

## 0.4.1

### Patch Changes

- 444da77: `npx keiko` runs debuff projects: it loads debuff's Vite plugin from the project's `@debuffjp/cli` (or says to install it), and a JSON fetch answered with index.html now says so instead of `Unexpected token '<'`.
- a586450: Tests no longer hang forever when a game imports a dependency Vite has not pre-bundled yet. Vite's dependency optimizer now gets real timers, and a boot that never settles fails with an error after its timeout instead of waiting forever.

## 0.4.0

### Minor Changes

- 28b3d48: New: assertions on what happens in the game, not on pixels.
  
  - `game.emit("coin", detail?)` marks a game event. The dev tools count events by name in `state().events`, and `__DEBUFF_DEV__.events()` lists the latest with their tick and detail.
  - Scenarios have an `until` step: `{ "until": { "events.coin": { "gte": 1 } }, "within": 60 }` steps one tick at a time until the conditions hold, and fails with the actual values if they don't. Use it instead of guessing a `wait`. `expect` and `until` read `events.<name>` as 0 until the first emit.
  - keiko replays `until` steps and adds `game.emitted("coin")`.
  - New projects' `AGENTS.md` tells agents to prefer state and event assertions over screenshots, and the platformer emits `coin` and `win`, with a `collect-coin` scenario that uses them.

### Patch Changes

- c0236d6: New: accessibility checks in scenarios.
  
  - `{ "flashes": 240 }` plays 240 steps, samples every frame, and fails on flashing that could trigger photosensitive seizures: more than three flashes a second over a quarter of a 10° field. This approximates WCAG 2.3.1's general flash threshold.
  - `{ "contrast": [x, y, w, h], "min": 4.5 }` checks the contrast between the light and dark parts of a region, such as HUD text.
  - `"reducedMotion": true` runs a scenario with `prefers-reduced-motion: reduce`.
  
  These are screening checks on what the game actually draws, not a certification. The dev hooks gain `luminance(cols, rows, region?)`. keiko keeps time moving through `flashes` steps and skips `contrast`, since nothing is drawn headless. The platformer ships an `accessibility` scenario, and new projects' `AGENTS.md` asks agents to add these checks for flashing effects and new HUD text.
- 437f2ac: Two fewer dependencies: terminal colours (`picocolors`) and argument parsing (`cac`) are now small built-in modules with the same behaviour, including `NO_COLOR`/`FORCE_COLOR` and the flag syntax plugin commands use.

## 0.3.1

### Patch Changes

- 27d109a: When `test.deterministic` finds the runs diverging, the error says whether the game was loading in the steps before (a load racing the frames, not game logic) and points to `eventually()`. `onStep` hooks receive whether a load was in flight.

## 0.3.0

### Minor Changes

- 3da761c: Runs real open-source Phaser 3 and PixiJS games: browser module resolution and dependency pre-bundling, inline Web Workers, `blob:` URLs, XHR loads, audio buffers, GLSL reflection and CSS-sized canvases. Adds `run()` and `eventually()` for games whose UI flows are async, and a `viewport` option.

## 0.2.0

### Minor Changes

- 28f9d49: keiko now runs games from every major web engine, verified against Phaser 4, PixiJS 8, KAPLAY, Excalibur and three.js:
  
  - **Timers on the virtual clock:** `setTimeout`, `setInterval` and `requestIdleCallback` wait on game time, so timer-driven gameplay steps deterministically. Nested zero-delay timers clamp like a browser's. Use the new `sleep(ms)` export to wait in real time inside a test.
  - **WebGL:** an inert WebGL 1/2 context, so WebGL-only engines boot (`play({ webgl: false })` to fall back to Canvas 2D).
  - **Pointer input:** the canvas reports a real size and events carry `pageX`/`offsetX`/`x`, so clicks land where they were aimed. Keys go to the focused element or the game canvas.
  - **Loading:** `play()` waits for the game's first requests to finish; `await game.settle()` waits for lazy loads. Games on the virtual clock get their first frame before the test starts. Images are real `<img>` elements; fonts and audio decoding work.
  - **`beforeEach` / `afterEach`**, folders as CLI arguments (`keiko tests/levels`), and errors raised between tests are reported instead of crashing the run.

## 0.1.1

### Patch Changes

- d359aa1: `npx keiko` exits cleanly on Windows (no libuv assertion after the run), and the package links to its own README as its homepage.

## 0.1.0

First release: fast, deterministic logic tests for web games. The real game runs in Node with no browser, on a virtual clock (`requestAnimationFrame`, `performance.now`, `Date.now`, seeded `Math.random`), driven through debuff's dev hooks, an optional `window.__KEIKO__`, or DOM events. `play`, `until`, `during`, `trace`, `test.sweep`, `test.deterministic`, `replay` and `expect`, with the `keiko` CLI.
