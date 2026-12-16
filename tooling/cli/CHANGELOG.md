# @debuffjp/cli

## 0.36.0

### Minor Changes

- 5c658df: `debuff test --jobs <n>` runs test files in n worker processes at once (`--jobs auto`: one per CPU core), through keiko's `jobs`. Closes #123.

### Patch Changes

- Updated dependencies [5c658df]
- Updated dependencies [525dc73]
  - keiko@0.10.0
  - create-debuff@0.36.0

## 0.35.0

### Minor Changes

- 10586ed: `assets.compress` in debuff.config writes GPU-compressed KTX2 copies of every PNG, atlases included: BC7 for desktop, ASTC 4x4 and ETC2 for phones, each a quarter of the PNG's video memory. The build encodes each image once with Basis Universal (through `ktx2-encoder`) and transcodes it to each format, with mip levels and premultiplied colour. Manifest entries list the copies under `compressed`. `new Assets(manifest, base, { compressed: { formats: game.draw.compressedFormats, parse: parseKtx2 } })` loads the copy the GPU decodes and falls back to the PNG; `frame()` returns it, so `draw.sprite` takes it unchanged. Images with copies are no longer preloaded from `index.html`. `@debuffjp/core` re-exports `parseKtx2`, `CompressedTexture` and `CompressedFormat`. `ImageFrame.image` can now be a compressed image, so code that reads `naturalWidth` from it should read `width`. Closes #120.

### Patch Changes

- create-debuff@0.35.0

## 0.34.1

### Patch Changes

- create-debuff@0.34.1

## 0.34.0

### Patch Changes

- create-debuff@0.34.0

## 0.33.2

### Patch Changes

- create-debuff@0.33.2

## 0.33.1

### Patch Changes

- create-debuff@0.33.1

## 0.33.0

### Patch Changes

- create-debuff@0.33.0

## 0.32.0

### Minor Changes

- 9cfde0a: Run only the tests a change touches. Every `debuff test` (and `npx keiko`) run now records which functions of the game each test ran and which files it loaded or replayed; in our measurements that made runs a few percent to about a third slower. `debuff test --changed` then runs only the test files with a test that is new, failed last time, or used code or files that changed since it last passed; the rest are counted as unchanged. An edit inside a function no test calls, or a type-only edit, runs nothing. A due file runs whole, since its tests can pass state to each other, so one test file per mechanic keeps reruns small. Changes to `.env` files, the Vite config and files it imports, tsconfig files, the lockfile and `package.json` run everything; debuff assets, `?raw` and `?inline` imports, `import.meta.glob` matches and linked packages outside the project count as changes. `--queue <name>` keeps a separate record, so a pre-push hook with `--changed --queue push` still covers everything since the last push. The MCP `run_tests` tool takes `changed: true`, and agents in new projects are told to use it after each edit.
- 89f10bf: `launch.playerCard` makes `debuff build` write an X player card, so the game can play inside a post. Set the X account and the iframe size:
  
  ```ts
  launch: {
    url: "https://you.itch.io/game",
    playerCard: { site: "@you", width: 480, height: 270 },
  },
  ```
  
  The build then writes `twitter:card` `player` with `twitter:site`, `twitter:title`, `twitter:image` (the preview image), `twitter:player` (`launch.url`, or `playerCard.url` when the iframe page lives elsewhere), `twitter:player:width` and `twitter:player:height`. It fails with `config_invalid` instead of writing tags X would ignore: an account that isn't `@name`, a size that isn't a whole number of pixels, a player address that isn't https, no `launch.url` or no preview image. Without `playerCard` the card is the same as before: `summary_large_image` with a preview image, `summary` without. Before 0.32, the way to get a player card was to write the tags into `index.html` by hand or rewrite them after the build.

### Patch Changes

- 4ad5f4c: When `debuff scenario`, `debuff fuzz`, `debuff doctor` or the MCP server can't start a browser, the error now says what was tried: Chrome and Edge with the path Playwright looked in, and Playwright's own Chromium with the browser's error when it is installed but won't start (such as a missing shared library). It says whether `DEBUFF_BROWSER` is set. When `DEBUFF_BROWSER` points at a browser that won't start, the message names the variable and its path, and the fix says to correct or unset it instead of telling you to set it.
- 9b11227: New projects' first commit credits debuff as co-author with a `Co-authored-by: debuff <353358385+debuffbot@users.noreply.github.com>` trailer, and the scaffold prints a line saying so. `--no-credit` (also on `debuff create`) leaves it out. Only the first commit carries it. That commit now skips git hooks, so a global hook can't stop a scaffold, and the branch is `main` unless `init.defaultBranch` is set.
- 612ac1e: `debuff scenario` says why when the game's dev hooks aren't ready within 15 s (`dev_hooks_missing`), and gives a fix for that cause: nothing in `src/` imports `@debuffjp/dev`, a request failed or the console logged an error while the page loaded (the first one is quoted), the page's URL lost `?debuff-scenario` before the dev tools started, or the game waits for something (a click, a sound unlock, a slow load) before installing them. Before 0.31.1 every case said the page "loaded without errors" and suggested adding `devTools` to `src/main.ts`, even when the game already had it.
- f14528c: `debuff test` and `npx keiko` no longer load test files written for another runner. Files under `tests/` or `src/` that import `node:test`, `vitest`, `bun:test` or `@jest/globals` are left out when keiko looks through a folder, so a project whose `npm test` runs `node --test` first doesn't run those unit tests a second time inside keiko (in one game that took `debuff test` from 369 s to 29 s). Naming such a file on the command line still runs it.
  
  The guidance agents get in new projects (AGENTS.md, the debuff and keiko skills, the MCP prompts and the `run_tests` description) now keeps one test per mechanic: search `tests/` first, put fixes, tweaks and fuzz replays into the mechanic's existing test, add a test only for a new mechanic, and ask the human before deleting a test. Henka's hint for a missed mutant says the same. Projects created before this keep their AGENTS.md; `npx debuff doctor --fix` refreshes the skills.
- Updated dependencies [9cfde0a]
- Updated dependencies [9b11227]
- Updated dependencies [f14528c]
  - keiko@0.9.0
  - create-debuff@0.32.0

## 0.31.1

### Patch Changes

- 15a6dc8: An asset or atlas cache entry left half-written (the process was killed mid-write) is treated as a cache miss and rebuilt. Before, a broken import entry made that asset warn and drop out on every run, and a broken atlas entry, or a missing atlas image, failed the whole compile, until someone deleted `.debuff/cache`.
- a360071: `debuff dev` recovers from a failed asset compile. Before, a failure stayed cached, and every `/assets/` request kept failing until another file in `assets/` changed; now the next request compiles again. A compile failure at startup is logged instead of becoming an unhandled rejection. A dangling symlink in `assets/`, such as the `.#name` lock link Emacs writes while you edit, is skipped instead of failing the compile.
- 4a72887: `debuff scenario` and `debuff fuzz` close their dev server, and any browser they started, when a run fails before it begins: no URL from the server, no Chrome to launch, or a config that won't load. Before, the server and its file watcher kept running. The CLI exits anyway, but the MCP server runs these in one long-lived process, so each failed `run_scenarios` or `fuzz` call there kept a port and a watcher open.
- f5a2f76: `debuff telemetry off` can no longer be undone by another debuff command running at the same time. The daily update check read the user config, waited on the npm registry, then wrote back what it had read, so turning telemetry off during that wait was lost. Config writes now merge into the file as it is when they write, and replace it in one step, so a half-written file is never read as an empty config (which means telemetry on).
- 321b4b8: `debuff test --json` in a project with no tests prints its (empty) report on stdout again. Before, it went to stderr like a log line, so stdout was empty and tools reading one JSON document got nothing.
- 230749c: `debuff dev`'s background type check keeps running after a result listener throws. Before, the throw left it marked as running, so every later check only queued and type errors stopped appearing until a restart. Closing the dev server now also stops a check that's in progress from reporting.
- 0cdbada: `debuff upgrade` finishes an upgrade whose install failed or was interrupted. Before, package.json was already on the new version, so a rerun said "already on" and exited 0, leaving the old packages and agent skills installed. It now compares what's in `node_modules` with package.json, then installs and runs the new version's `doctor --fix` when they differ. `--json` lists those packages as `stale`.
- Updated dependencies [7bf16bf]
- Updated dependencies [4acdcf7]
- Updated dependencies [fe45024]
- Updated dependencies [3ef4def]
- Updated dependencies [a4d2449]
  - create-debuff@0.31.1
  - keiko@0.8.1

## 0.31.0

### Minor Changes

- 821ffdc: Replays say where they stop matching the session they recorded.
  
  - Dev tools: a recording keeps a checkpoint every 60 ticks, a short hash of each part of the game's state (`scene`, `events`, `state.<key>` for each top-level key of `inspect()`, `plugins.<name>`). `replay()` writes them as `{ "checkpoint": { ... } }` steps. Rewinding checks them on the way and, if the state stops matching, adds a warning and an activity log entry naming the tick and the parts. A code reload doesn't check them, since new code is meant to play differently. New dev hook: `checkpoint()`.
  - `debuff scenario`: the first checkpoint that differs adds one warning, for example `the game's state stopped matching the recording at tick 180: state.player differs (it matched at tick 120)`, with the likely causes. The scenario still passes. Before 0.31, a replay that drifted played on silently.
  - MCP: `game_replay` says the saved file has checkpoints that `run_scenarios` checks.
  - keiko: `game.replay()` skips `checkpoint` steps instead of failing with "unknown step".

### Patch Changes

- 5facc9b: `debuff scenario` sends each run of input, `wait` and `checkpoint` steps to the page in one call, up to ten seconds of play at a time, instead of one call per step. Recorded replays have a step on nearly every tick, so a five-minute replay with mouse input took 90 to 106 s before 0.31 and now takes under 3 s. Results are still reported per step: a failing step fails alone and the rest still run. When the game hangs inside a batch, the message names the range of steps it was in.
- 0f779c5: Warn when an asset PNG is wider or taller than 4096 pixels. A GPU with a smaller texture limit draws such an image black, so a long sprite strip like a 19800×80 grid now gets a warning from `debuff dev`, `debuff build` and `debuff assets` saying to split it. Before 0.29.3, the build said nothing.
- Updated dependencies [67d5880]
- Updated dependencies [821ffdc]
  - keiko@0.8.0
  - create-debuff@0.31.0

## 0.30.0

### Patch Changes

- 340e999: `debuff test` now runs the saves check from `debuff build` and accepts `--accept-saves`. It reads the saves in `src/`, compares them with `saves.json` and prints what changed, so a change to a save's shape shows up in the test run. `--accept-saves` updates `saves.json` as it does for the build, and `--json` output gains `saves`. The test run only reports: `debuff build` still fails on a save error. Before 0.29.3, `debuff test --accept-saves` failed with "Unknown option" and only the build checked saves.
- create-debuff@0.30.0

## 0.29.2

### Patch Changes

- create-debuff@0.29.2

## 0.29.1

### Patch Changes

- 4e872d1: Speed up build size reports by using Brotli quality 4 for assets, source maps and other files. Code and HTML keep quality 11, so existing code size budgets stay comparable. Before 0.29.1, every file used quality 11. This also speeds up `debuff report`, `debuff inspect` and the MCP build tool without changing shipped files.
- create-debuff@0.29.1

## 0.29.0

### Patch Changes

- create-debuff@0.29.0

## 0.28.1

### Patch Changes

- 2a91faa: The dev panel's type errors are easier to read. Repeats collapse into one card, errors only in test files are labelled and muted (the header says "2 type errors in tests"), TS5097 suggests its fix and each card has **copy for agent**. The rewind slider is labelled. Templates set `allowImportingTsExtensions`, so tests can import `.ts` paths without TS5097. `debuff doctor` advises the same setting for existing projects.
- Updated dependencies [2a91faa]
  - create-debuff@0.28.1

## 0.28.0

### Minor Changes

- b018c1a: Scenarios, fuzz runs and headless MCP games now fail with `game_hung` when a call into the game takes over 60 s, instead of hanging forever; a scenario's `stepTimeout` changes the limit. A page crash fails the scenario and stops it. Scenario reports gain `warnings`: console errors and failed requests, which don't fail the run. New `scenarios.renderer` config: `"software"` draws with SwiftShader so captures don't depend on the graphics card; the default stays `"gpu"`, so existing baselines keep working.

### Patch Changes

- b018c1a: Fewer repeat test runs and idle browsers. A headless `game_start` closes its browser and dev server after 15 idle minutes. The agent guide, MCP tool descriptions and the `untested` hook now say to run only the tests a change touches while working and the whole suite once at the end. Dev-server type-check messages go through Vite's logger, so they no longer land in the MCP server's stdout.
- create-debuff@0.28.0

## 0.27.0

### Patch Changes

- create-debuff@0.27.0

## 0.26.2

### Patch Changes

- 71f585c: Automatic papercuts now say which machine they came from (OS, CPU count, memory and Node version) and what was checked: for `browser_not_found`, whether `DEBUFF_BROWSER` was set and whether Chrome, Edge and Chromium were missing or failed to start. Still no messages, paths or project names. The notice is shown again before the first report with these.
- create-debuff@0.26.2

## 0.26.1

### Patch Changes

- b7dd10e: - The dev overlay's copy buttons work on a game opened over the LAN or Tailscale (`debuff dev --host`). That's plain HTTP, where `navigator.clipboard` doesn't exist, and the buttons silently did nothing.
  - `debuff scenario`: a game that throws while loading now fails that scenario with the error, instead of a 15 s timeout reported as an unexpected error. A game that loads but has no dev hooks gets the `dev_hooks_missing` error and its fix. A dev server whose config hides its local URL falls back to the network URL or its port.
- create-debuff@0.26.1

## 0.26.0

### Minor Changes

- 4df1648: Clips and social-size stills for devlogs, store pages and press kits, all on the developer side.
  
  - The dev panel has **rec** and **clip**: rec keeps the last 15 s of the game, clip saves them as a video in `.debuff/captures/` (MP4 where the browser can record it, else WebM). The dev hooks have `clips(on)` and `saveClip(name)` for the same.
  - `capture("social")` letterboxes the frame into 1200×675, the size X and Bluesky show for post images and link cards, scaled by whole pixels so pixel art stays crisp. `capture([w, h])` takes any size.
  - MCP: `game_clip` (live mode: start, save, stop), `social: true` on `game_capture`, and a `devlog-post` prompt that captures a still and a clip and drafts short posts for the human to send. Agents never post.
  - `debuff dev` writes captures through a new `/__debuff/capture` endpoint, behind the same own-origin guard as the others.
  - `debuff ship press` adds stills and clips from `.debuff/captures/` to the kit and flags WebM clips, which X and most stores don't take.
  
  Nothing is added to games: templates and builds are unchanged.

### Patch Changes

- b59829f: Fixes from a first-run test, where fresh agents went from debuff.jp to a playable game:
  
  - `debuff scenario` says when it wrote new baselines (saved without a check, so look at them before committing), and after a full run lists baselines no scenario takes any more, such as a template's after you replace its scenario.
  - Renaming a save key on a game nobody has played yet: the build error now says `--accept-saves` is safe then.
  - The `launch.url` warning says where to set it (`launch: { url }` in debuff.config.ts).
  - `debuff test` outside a project says there's no package.json, instead of "No tests yet".
  - `debuff fuzz` prints a line after each run, so its default three minutes aren't silent.
  - `npm create debuff`'s next steps describe `npm test` as logic tests then screenshot scenarios, which is what it runs.
  - The setup skill says which of the two MCP servers to use and that the dev server may pick another port; the templates' agent guides say how long fuzzing takes; the CLI README warns that long scenario waits are slow.
- Updated dependencies [b59829f]
  - create-debuff@0.26.0

## 0.25.0

### Patch Changes

- ee38f62: On Windows, a command that ran the daily update check (or sent telemetry) could finish its work and then abort with a libuv `UV_HANDLE_CLOSING` assertion and exit code 127, so `debuff build && tsc` stopped after a good build. The CLI now lets those connections close before it exits.
- create-debuff@0.25.0

## 0.24.3

### Patch Changes

- create-debuff@0.24.3

## 0.24.2

### Patch Changes

- 4d979ac: `debuff dev` reports bugs inside debuff that the dev tools catch as automatic papercuts, the way the CLI already reports repeated setup failures. A report holds the error name and up to three debuff functions (`TypeError at spryte.js:Canvas2D.flush`, now on `ExplainedError.signature`), never the message, line numbers or anything from the game, and goes only after it's been seen in two page loads in a week. The papercuts notice now mentions these reports and is shown once more before any are sent. Off with `debuff papercuts off`, as before.
- Updated dependencies [f343dd3]
  - create-debuff@0.24.2

## 0.24.1

### Patch Changes

- fbda4db: `debuff papercut` and `report_papercut` show the board's next step: the entry's workaround, or that it waits for review. Similar matches print their workarounds too.
- f57baa0: `debuff papercut --hit <id> --workaround "…"` and `report_papercut` with `hit` send the workaround, which fills the papercut's workaround when it has none. Before, it was dropped. `--hit` says which other flags it ignores, and links point at `papercuts.debuff.jp/<id>`.
- create-debuff@0.24.1

## 0.24.0

### Minor Changes

- 10ad79d: Coding agents now hear about new debuff releases. The agent hook runs at session start too. At most once a day, when a newer debuff is out, it tells the agent the version, the changelog, and that `npx debuff upgrade` moves everything together, with an instruction to tell the human and not upgrade without their go-ahead. It reuses the CLI's daily registry check, and it's off with `DEBUFF_UPDATE_CHECK=0` and in CI.
  
  `debuff dev` now prints the daily update hint under its banner. It never exits, so it used to never show the hint.
  
  `debuff doctor` reports hooks from 0.23 as out of date. `--fix` now rewrites a `.claude/settings.json` or `.codex/hooks.json` that holds only debuff's hooks. It still never touches one with your own hooks or settings; in 0.23 it left every existing file alone.
- 30416ac: New: `debuff papercut` and the MCP tool `report_papercut` report tooling friction (a slow or flaky tool, a missing API, confusing docs) to the public board at papercuts.debuff.jp. They show close matches first, so a repeat adds a hit with your minutes instead of a duplicate. Nothing is sent unless you run them, and only the text you wrote goes.
  
  The CLI and MCP server also report debuff's own papercuts: a setup failure seen twice in a week, or a command or tool call far slower than it should be. They send a fixed title, an error code, minutes and the version, at most once a day per problem. Off with `debuff papercuts off`, `DEBUFF_PAPERCUTS=0` or `DEBUFF_TELEMETRY=0`, and skipped in CI.

### Patch Changes

- Updated dependencies [10ad79d]
  - create-debuff@0.24.0

## 0.23.0

### Minor Changes

- 8b4db39: New projects ship an agent hook (`.claude/hooks/debuff.mjs`, wired up by `.claude/settings.json` for Claude Code and `.codex/hooks.json` for Codex) that checks the agent's edits and commands as it makes them:
  
  - It asks the human before screenshot baselines (including the MCP `run_scenarios` with `update`) or saves change.
  - It refuses edits to `.debuff/`, `dist/` and `node_modules/`, a foreground `npm run dev`, and hand-changed `@debuffjp/*` versions.
  - It warns about new `Math.random`, `Date.now` and real-timer lines in `src/`, which break replays and scenarios.
  - Once per stop, it asks for `debuff test` when `src/` changed since the last run. `debuff test`, `debuff scenario` and the MCP `run_tests` and `run_scenarios` now record their runs in `.debuff/last-test` for this.
  
  The rules come from the installed CLI (`@debuffjp/cli/hook`). The hook does nothing before `npm install`, and `DEBUFF_HOOK=0` turns it off. `debuff doctor` has a new advisory `agent-hooks` check, and `--fix` writes the hook files that are missing without touching existing settings. See debuff.jp/docs/agents#hook.
- 6fe654d: New `isolation` option in `debuff.config.ts` for games that use `SharedArrayBuffer` and worker threads. `debuff dev` sends the cross-origin isolation headers, `debuff build` writes them to `dist/_headers` for Cloudflare and Netlify (added to a `_headers` you ship yourself), `debuff doctor` warns about files `index.html` loads from other sites, and `debuff ship itch` reminds you to tick itch.io's SharedArrayBuffer option. `isolation: true` uses `embed: "require-corp"`; `{ embed: "credentialless" }` is easier on third-party files but Safari doesn't support it. See debuff.jp/docs/threads.

### Patch Changes

- Updated dependencies [8b4db39]
  - create-debuff@0.23.0

## 0.22.1

### Patch Changes

- create-debuff@0.22.1

## 0.22.0

### Minor Changes

- 0d86d43: Asset ids are typed. `debuff dev`, `debuff build` and `npx debuff assets` write `.debuff/assets.d.ts`, which lists every asset id with its type and preload group, so a misspelt id (`assets.json("levle1")`), an id of the wrong type or an unknown group fails to compile. New templates include the file in `tsconfig.json` and run `debuff build` before `tsc`. In an existing project, add `".debuff/assets.d.ts"` to `include` and run `debuff build` before `tsc`; without the file, ids stay plain strings as before. `AssetId<T>` and `AssetGroup` are exported for your own signatures.

### Patch Changes

- Updated dependencies [af2583c]
- Updated dependencies [0d86d43]
  - create-debuff@0.22.0

## 0.21.1

### Patch Changes

- Updated dependencies [cb68bb7]
- Updated dependencies [bc9cfa2]
  - create-debuff@0.21.1

## 0.21.0

### Minor Changes

- 6b68789: `debuff upgrade` moves every debuff package to the latest release together (or `--to <version>`), keeping each range's style, installs with the project's package manager, then runs the new version's `doctor --fix`, which rewrites the agent skills for it. `--dry-run` shows the plan; it never downgrades without `--to`. `debuff doctor` now says when a newer debuff is out, and once a day the CLI prints one line on stderr when there is one (never with `--json`; off in CI and with `DEBUFF_UPDATE_CHECK=0`).

### Patch Changes

- dbb1861: `debuff doctor` gives the fix (`npm install`) when `debuff.config.ts` fails only because nothing is installed yet, and `doctor --fix` and `upgrade` no longer print a Node deprecation warning (DEP0190) while installing on Windows.
- 024d1b1: New projects start as a git repository with one first commit, so every change an agent makes shows as a diff to review or undo. `--no-git` (also on `debuff create`) turns it off; it's skipped when git isn't installed or the folder is already inside a repository, and it never sets a git identity. Projects also get `.vscode/tasks.json` with tasks for the dev server, tests, build and doctor.
- 6b1c064: A command with nothing to act on now says so with its own code: `scenario` in a project with no scenarios and `report` with no build exit 2 with `nothing_to_run` and a fix, instead of `unexpected`.
- Updated dependencies [024d1b1]
  - create-debuff@0.21.0

## 0.20.0

### Minor Changes

- 06e2494: A failure contract for scripts and agents. The exit code says what to do next: 1 a run reported a failure, 2 setup needs fixing (run `debuff doctor`; `doctor` itself now exits 2 when a required check fails), 3 bad input. With `--json`, stdout carries exactly one JSON document, and a command that can't run prints `{ "error": { "code", "message", "fix", "transient" } }` with a stable `code`. Unknown options are now an error instead of being ignored, and `scenario --json` no longer prints a log line before its JSON. MCP tool errors carry the same code and fix.
- 4fb20f1: New projects carry agent skills for their own debuff version: `npm create debuff` writes the `debuff`, `debuff-setup`, `keiko` and `myaku` skills into `.claude/skills/` (Claude Code) and `.agents/skills/` (Codex, Gemini CLI, Cursor, Copilot), each stamped with `metadata.debuff-version`. `debuff doctor` flags missing or stale skills, and `--fix` rewrites them for the installed version, so an agent's instructions match the code it edits after an upgrade.

### Patch Changes

- Updated dependencies [b7f1dda]
- Updated dependencies [4fb20f1]
  - create-debuff@0.20.0

## 0.19.0

### Patch Changes

- create-debuff@0.19.0

## 0.18.0

### Minor Changes

- c7efeba: `debuff doctor --fix` applies the safe fixes it finds: install, dedupe, adding `@debuffjp/dev`, and writing a missing `.mcp.json`, in the project's package manager. Commands that fail on setup now end with a pointer to `debuff doctor`. The MCP server's instructions get a missing space back.

### Patch Changes

- create-debuff@0.18.0

## 0.17.0

### Minor Changes

- ea43c61: `debuff doctor` checks a project's setup in one pass and prints a fix for each problem: Node version, debuff packages on one version, `node_modules` matching `package.json`, a nested copy of `@debuffjp/core`, `@debuffjp/dev` and TypeScript, `debuff.config.ts`, the asset pipeline, `saves.json`, agent files (`AGENTS.md`, `CLAUDE.md`, `.mcp.json`), the browser scenarios use, and a `NODE_ENV` left set in the shell. `--live` also starts the dev server and checks the game exposes its dev hooks. It exits 1 when a required check fails, and `--json` prints every check with an id. The MCP server gains a `doctor` tool, and new projects' `AGENTS.md` lists the command.

### Patch Changes

- Updated dependencies [ea43c61]
  - create-debuff@0.17.0

## 0.16.0

### Minor Changes

- efec916: The dev hooks' `pointerDown(x, y, kind?)` and `tap(x, y, kind?)` take what is pressing: `"mouse"` (the default, as before), `"touch"` or `"pen"`. The game sees it in `pointer.kind`. A touch or pen press is contact 1 in `pointer.touches` and the primary pointer, and a mouse press is only the primary pointer, so a dev drag no longer looks like both a mouse and a touch. Scenarios take `{ "pointerDown": [x, y, "touch"] }` and `{ "tap": [x, y, "pen"] }`, and keiko's `game.pointerDown(x, y, "touch")` does the same, through the dev hooks or as real touch events.
- e17b3df: `debuff fuzz --keys` accepts the gestures `Wheel` (a random scroll) and `Touch` (a finger tapping or dragging somewhere on the game), so touch and wheel games can be fuzzed: `debuff fuzz --keys Touch,Wheel`. They're opt-in; the default keys are unchanged.
- 96bebe8: The right and middle mouse buttons are bindable: `"PointerRight"` and `"PointerMiddle"`, so an action like right-click remove goes through `input.down/pressed/released`, scenarios and fuzz like any key. `input.pointer.right` and `input.pointer.middle` hold `down`, `pressed` and `released`, including buttons pressed while another is held; `pointer.pressButton("right")` and `releaseButton` simulate them. The dev hooks' `press("PointerRight")`, scenario `{ "press": "PointerRight" }` and `debuff fuzz --keys PointerRight` press the button, and recorded replays keep it. The primary pointer (`"Pointer"`) is unchanged.
- 068ed32: `launch.video` in `debuff.config.ts`: point it at a short looping MP4 and `debuff build` copies it to `dist/preview.mp4` and adds `og:video` tags, size included, so Discord and other apps that play link previews show the clip.
- 8e669fe: Tests and scenarios can press the right mouse button, scroll the wheel and touch with several fingers, all through the same paths as real input.
  
  - keiko: `game.press("PointerRight")` (and `"PointerMiddle"`), `game.wheel(dy, dx?)`, and `game.touchDown(id, x, y)`, `touchMove(id, x, y)` and `touchUp(id)`. debuff games are driven through their dev hooks. Other games get real DOM events: mouse button presses (a button pressed while another is held arrives as a `pointermove`, as in browsers, and the right button fires `contextmenu`), `wheel` events, and `pointerType: "touch"` pointer events with touch events. `game.replay()` plays the new scenario steps.
  - Dev hooks: `wheel(dy, dx?)`, `touchDown(id, x, y, kind?)`, `touchMove(id, x, y)` and `touchUp(id)`. Recorded replays keep wheel scrolls and touches, so a session played on a phone replays exactly. They need `@debuffjp/input` 0.16 and say so on older versions.
  - Scenarios: `{ "wheel": dy }` or `{ "wheel": [dy, dx] }`, `{ "touchDown": [id, x, y] }` (`[id, x, y, "pen"]` for a pen), `{ "touchMove": [id, x, y] }` and `{ "touchUp": id }`.

### Patch Changes

- b87c265: Scenario fixes in `debuff scenario` and keiko's `game.replay()`:
  
  - `{ "tap": "KeyT" }` taps the key for one step, as keiko's `game.tap("KeyT")` does. Before, `debuff scenario` silently spread the string into `tap(x, y)`, and keiko pressed the wrong key. The schema accepts a key code. A `tap` that is neither a code nor a point fails with an explanation.
  - `{ "expect": { "state.x": 0 } }` (and the same in `until`) fails with `state.x: expected a comparison object like { "eq": 0 }, got 0`, instead of a TypeError or a silent pass. An object with none of `eq`, `gt`, `gte`, `lt`, `lte` and `approx` is reported the same way.
- Updated dependencies [efec916]
- Updated dependencies [812b958]
- Updated dependencies [70a00c9]
- Updated dependencies [b87c265]
- Updated dependencies [8e669fe]
  - keiko@0.7.0
  - create-debuff@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [bc01ad0]
- Updated dependencies [7dbe21a]
  - create-debuff@0.15.0

## 0.14.0

### Minor Changes

- 7bf806f: `debuff dev` re-fetches changed level and data files in place instead of reloading the page, when the compiled manifest serves the file as json or text and a loader holds it; anything else (images, sounds, added or removed files, data no loader has) still reloads the page. Asset recompiles after a change run one at a time, so the served manifest is always the latest.
- 3e03829: `.tt` sprites drawn with [tenten](https://github.com/debuffjp/tenten), the pixel-art MCP server for agents, become PNGs and sprite sheets in `assets/` with no configuration, like `.aseprite` files do with `aseprite()`. tenten is found in `$TENTEN` or the project, and otherwise fetched with `npx -y tenten` the first time a `.tt` file appears; `tenten({ command })` overrides that. New projects' `.mcp.json` lists the tenten server next to debuff's, and the template agent guides, the debuff skill and the MCP server tell agents to draw pixel art with tenten unless the human names another tool.

### Patch Changes

- create-debuff@0.14.0

## 0.13.3

### Patch Changes

- create-debuff@0.13.3

## 0.13.2

### Patch Changes

- create-debuff@0.13.2

## 0.13.1

### Patch Changes

- create-debuff@0.13.1

## 0.13.0

### Patch Changes

- create-debuff@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [c6311a2]
  - keiko@0.6.0
  - create-debuff@0.12.0

## 0.11.0

### Minor Changes

- 4074fea: Saves survive game updates (ADR 0014). `Storage` uses a saved field only if its JSON type matches the default's, so a save from an older version of the game can't break it (the original is kept once under `<key>:backup`). `new Storage(key, defaults, { version, migrate })` upgrades older saves once. `debuff build` finds every save, compares it with `saves.json` (committed, like a lockfile), fails if a save key disappears and warns when a field's type changes without a version bump; `--accept-saves` records intended changes. `debuff inspect` and the MCP `build` tool include saves, and the templates ship a `saves.json`.

### Patch Changes

- Updated dependencies [4074fea]
  - create-debuff@0.11.0

## 0.10.0

### Minor Changes

- ea6a86a: Type errors while you play: set `typecheck: true` in `debuff.config.ts` and `debuff dev` type-checks with your project's own `tsc` after every save. Type errors show as a badge and cards in the dev overlay (the game keeps running), in `window.__DEBUFF_DEV__.typeErrors()`, and to agents through the new `typecheck` MCP tool, which also works without a browser.

### Patch Changes

- Updated dependencies [698f6f0]
  - create-debuff@0.10.0

## 0.9.5

### Patch Changes

- create-debuff@0.9.5

## 0.9.4

### Patch Changes

- create-debuff@0.9.4

## 0.9.3

### Patch Changes

- create-debuff@0.9.3

## 0.9.2

### Patch Changes

- c2a9cfa: The dev server's agent endpoints now refuse requests from other origins and POSTs that aren't JSON, so a website you visit can no longer write scenarios or drive your game.
- 7c2ee14: Failed asset imports are no longer cached, malformed asset URLs get a 400 instead of hanging, sibling folders like `assets-src/` no longer trigger reloads, and image preloads match the versioned asset URLs.
- cc424e9: Gamepad input is now recorded, so rewind, the reload that keeps your place, and replays saved as scenarios reproduce pad sessions. Scenarios gain a `pad` step.
- Updated dependencies [1754dac]
- Updated dependencies [97deedd]
  - keiko@0.5.1
  - create-debuff@0.9.2

## 0.9.1

### Patch Changes

- create-debuff@0.9.1

## 0.9.0

### Minor Changes

- 61798e2: `debuff build` now adds link-preview tags (Open Graph and Twitter), a web app manifest and a preview image (your first scenario baseline) to `dist/`, configured by `launch` in `debuff.config.ts`. New `debuff ship itch|wavedash|press` gets a build ready for a store: an itch.io zip with limit checks, Wavedash config and `Wavedash.init()` checks, or a press kit with a factsheet and screenshots. It never uploads anything.

### Patch Changes

- Updated dependencies [d4a6c44]
- Updated dependencies [a9b440f]
- Updated dependencies [a761975]
- Updated dependencies [cfa9fff]
- Updated dependencies [d159eef]
  - keiko@0.5.0
  - create-debuff@0.9.0

## 0.8.0

### Minor Changes

- 0f12c4b: `debuff build` registers the project anonymously with debuff.jp (a random project id, the package name and the CLI version; nothing about code, paths or players), so we can find games made with debuff. A one-time notice says so. Turn it off with `debuff telemetry off` or `DEBUFF_TELEMETRY=0`; it is off in CI. Details: https://debuff.jp/docs/telemetry
- 5504289: - **juice:** `squash()` only replaces scale tweens, so a move or fade already running on the same object keeps going (it used to stop every tween on its target). `tweens.kill(target, props?)` can stop just some properties, and `tweens.has(target, prop?)` says whether something is still animating.
  - **Scenarios and fuzz:** set the browser viewport with `scenarios: { viewport: [360, 640] }` in `debuff.config.ts`, or `"viewport"` in a scenario file, so portrait games are tested at their own shape instead of shrunk into 960×540.

### Patch Changes

- 77fe8c6: Fix: a project with a `debuff.config.ts` built in development mode (loading the config through Vite set `NODE_ENV=development`), so `debuff build` failed its dev-leak check or, worse, could ship the dev tools. Loading the config now leaves `NODE_ENV` as it was.
- Updated dependencies [2a1f9d3]
  - create-debuff@0.8.0

## 0.7.1

### Patch Changes

- 1d8036c: - **Camera:** a followed sprite no longer shimmies a pixel while it moves. `Camera.view()` stops rounding its offset, and `Draw` snaps each sprite once, after the camera.
  - **Scenario `contrast`:** samples one cell per logical pixel (up to 1024 a side) instead of averaging regions wider than 256 px, and compares the background with the text on it, so short labels in big boxes and 1-pixel pixel-font strokes are judged correctly.
  - **`debuff fuzz`:** a loop now needs the scene, or two state fields, flipping together; a single counter rising and falling (bullets, particles) no longer counts. `--ignore <paths>` skips noisy fields.
- create-debuff@0.7.1

## 0.7.0

### Patch Changes

- create-debuff@0.7.0

## 0.6.0

### Patch Changes

- create-debuff@0.6.0

## 0.5.1

### Patch Changes

- Updated dependencies [444da77]
- Updated dependencies [a586450]
  - keiko@0.4.1
  - create-debuff@0.5.1

## 0.5.0

### Minor Changes

- c0236d6: New: accessibility checks in scenarios.
  
  - `{ "flashes": 240 }` plays 240 steps, samples every frame, and fails on flashing that could trigger photosensitive seizures: more than three flashes a second over a quarter of a 10° field. This approximates WCAG 2.3.1's general flash threshold.
  - `{ "contrast": [x, y, w, h], "min": 4.5 }` checks the contrast between the light and dark parts of a region, such as HUD text.
  - `"reducedMotion": true` runs a scenario with `prefers-reduced-motion: reduce`.
  
  These are screening checks on what the game actually draws, not a certification. The dev hooks gain `luminance(cols, rows, region?)`. keiko keeps time moving through `flashes` steps and skips `contrast`, since nothing is drawn headless. The platformer ships an `accessibility` scenario, and new projects' `AGENTS.md` asks agents to add these checks for flashing effects and new HUD text.
- 446c446: New: state-preserving reload. Under `debuff dev`, a code change no longer sends you back to the start. Just before the page reloads, the dev tools save the session's inputs, and the new code replays them to the tick you were on (without drawing, so it's quick). The game then carries on running. Because the replay runs your new code, a change to how the game plays shows up right where you were. Keys you were holding are let go after the replay. Turn it off with `devTools({ input, keepState: false })`.
- 60fd560: New: rewind. The dev panel's log tab has a timeline slider: drag to any tick of the session and the page reloads, replays your inputs to that tick (without drawing, so it's quick) and pauses there with the game's exact state. You can drag forward again until you play on from the earlier point. Agents can do the same with the MCP `game_rewind` tool, for example at a note's tick, and games with `window.__DEBUFF_DEV__.rewind(tick)`.
  
  **save as scenario** in the panel writes the session so far to `scenarios/<name>.json` through `debuff dev`, with a capture at the end, so a bug you just played becomes a regression test.
  
  `game.step(steps, false)` advances without drawing.
- 28b3d48: New: assertions on what happens in the game, not on pixels.
  
  - `game.emit("coin", detail?)` marks a game event. The dev tools count events by name in `state().events`, and `__DEBUFF_DEV__.events()` lists the latest with their tick and detail.
  - Scenarios have an `until` step: `{ "until": { "events.coin": { "gte": 1 } }, "within": 60 }` steps one tick at a time until the conditions hold, and fails with the actual values if they don't. Use it instead of guessing a `wait`. `expect` and `until` read `events.<name>` as 0 until the first emit.
  - keiko replays `until` steps and adds `game.emitted("coin")`.
  - New projects' `AGENTS.md` tells agents to prefer state and event assertions over screenshots, and the platformer emits `coin` and `win`, with a `collect-coin` scenario that uses them.

### Patch Changes

- 437f2ac: Two fewer dependencies: terminal colours (`picocolors`) and argument parsing (`cac`) are now small built-in modules with the same behaviour, including `NO_COLOR`/`FORCE_COLOR` and the flag syntax plugin commands use.
- 1f17bac: Smaller startup: the splash and the Canvas 2D fallback load on demand, so WebGL2 browsers never download the fallback and games without the splash never download it. The starter's startup code drops from 14.1 to 13.3 kB brotli. `debuff build` reports code at startup separately from code loaded on demand.
- Updated dependencies [c0236d6]
- Updated dependencies [437f2ac]
- Updated dependencies [b37f2d9]
- Updated dependencies [28b3d48]
  - keiko@0.4.0
  - create-debuff@0.5.0

## 0.4.0

### Patch Changes

- Updated dependencies [793eab1]
- Updated dependencies [27d109a]
  - create-debuff@0.4.0
  - keiko@0.3.1

## 0.3.3

### Patch Changes

- Updated dependencies [3da761c]
  - keiko@0.3.0
  - create-debuff@0.3.3

## 0.3.2

### Patch Changes

- Updated dependencies [28f9d49]
  - keiko@0.2.0
  - create-debuff@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [d359aa1]
  - keiko@0.1.1
  - create-debuff@0.3.1

## 0.3.0

### Minor Changes

- 91f7088: `debuff test` runs logic tests (`tests/**/*.test.ts`) with [keiko](https://github.com/debuffjp/debuff/tree/main/tooling/keiko): the real game in Node with no browser, on a virtual clock, in milliseconds. `-t <text>` filters by name; `--json` gives a report for tools.
- 01c7c17: `aseprite()` tooling plugin: `.aseprite`/`.ase` files in `assets/` are exported by Aseprite automatically. Multi-frame files become sprite sheets (`assets.frames(id)`), `name@WxH.aseprite` flattens to a grid (for `BitmapFont`), hidden layers are skipped, and results are cached. Aseprite is found via `$ASEPRITE`, `PATH` or the usual install folders, including Steam; if it's missing, the build warns instead of failing.
- 1f5fb28: `BitmapFont`: pixel fonts from a sprite-sheet grid, with widths measured from the glyph pixels. Pass one as `font` to `draw.text`, `draw.measure` and `@debuffjp/ui` menus. The CLI ships `aseprite/new-font.lua`, which creates a blank font sheet with the grid set up.

### Patch Changes

- Updated dependencies [d716ede]
- Updated dependencies [134c84a]
  - create-debuff@0.3.0

## 0.2.0

### Minor Changes

- f300156: New: `debuff fuzz` plays your game headlessly with random but plausible input: movement keys held, action keys tapped. It reports runtime errors, explained and source-mapped, and stuck states where the scene's `inspect()` stops changing.
  
  Each finding is saved as a scenario in `.debuff/fuzz/` that replays it exactly, because debuff's fixed steps and seeded RNG make runs deterministic. Run `debuff scenario <file>` to reproduce a bug, and again after the fix to verify it. The same `--seed` repeats a run, and the command exits non-zero on errors, so it can gate CI. The MCP server exposes it as the `fuzz` tool, and new projects' `AGENTS.md` tells agents to use it.
- 0bf6f5b: Scenarios can run game commands: register them with `devTools({ input, commands: { warp: (to) => ... } })` and call them with `{ "command": "warp", "args": ["hollow"] }`, so a scenario can start at a checkpoint without test-only code in the game. Commands are recorded in replays. `debuff scenario --update` now rewrites only baselines that changed. `debuff fuzz` samples state during long holds and reports `loop` findings when a state field keeps flipping between two values with input unchanged, such as stairs that send the player straight back.

### Patch Changes

- cbb7ecc: Bin paths are now written as `bin/x.js` instead of `./bin/x.js`. npm 11 treats the `./` form as invalid and strips the command, which would have left `debuff`, `debuff-mcp` and `npm create debuff` with nothing to run.
- 9f96ee5: First-run fixes: official templates download from the git tag of the create-debuff release instead of main; unknown CLI commands print "unknown command: X" and exit 1; a capture mismatch prints the actual, baseline and diff image paths (a diff image is now written) and how to accept the change; MCP `root` descriptions say absolute paths work.
- 7c90762: New official template: `mossfell`, a top-down action-adventure (`npm create debuff@latest my-game -- --template mossfell`). `debuff build` now uses relative asset URLs, so a build works from any folder, such as itch.io, GitHub Pages or a `/play/` subpath.
- Updated dependencies [23edf1a]
- Updated dependencies [cbb7ecc]
- Updated dependencies [9f96ee5]
- Updated dependencies [f300156]
- Updated dependencies [7c90762]
- Updated dependencies [9fb8348]
- Updated dependencies [5642db8]
  - create-debuff@0.2.0

## 0.1.0

### Minor Changes

- 9d71ad0: Agents can now work on the game you have open. `debuff dev` relays agent commands to the page over Server-Sent Events, and `game_start` in `@debuffjp/mcp` attaches to that live tab when one is open (otherwise it falls back to a headless copy). The overlay shows an agent badge and logs the agent's actions, which you can undo. New MCP tools: `game_pause`, `game_frames` (per-frame breakdown) and `game_notes` (moments you flagged in the overlay). The WebGL2 draw-call count now includes the pending batch.
- 1487920: Automatic texture atlases. The asset pipeline packs PNGs per preload group into atlases (MaxRects, lossless, padded and edge-extruded), in dev and builds, cached by content hash. It's on by default; configure with `assets.atlas` in `debuff.config.ts` (`maxSize`, `padding`, `exclude`, or `false`).
  
  - `@debuffjp/assets`: new `frame(id)` and `frames(id)` work for atlased and standalone images, and assets sharing an atlas share one request. `image(id)` explains what to use for atlased assets.
  - `@debuffjp/tilemap`: tilesets accept an atlas region (`assets.frame(id)`).
- 155638d: New `@debuffjp/mcp`: an MCP server with project tools (`inspect_project`, `list_assets`, `build`, `run_scenarios`) and live-game tools (`game_start`, `game_step`, `game_input`, `game_state`, `game_params`, `game_set_param`, `game_capture`, `game_errors`, `game_stop`). Templates include `.mcp.json`. `@debuffjp/cli` exports `inspectProject`, `launchBrowser`, `callHook` and `hooksReady`.
- ec06222: Tooling plugins (ADR 0004, phase 3): `commands` become `debuff <plugin>:<command>`, and `scenarioSteps` add `{ "<plugin>:<step>": value }` steps with JSON Schemas merged into `.debuff/scenario.schema.json`. Also fixes `debuff --help` printing twice.
- 71c6b6e: The built `index.html` preloads the asset manifest and the default group's images or atlases, so they download alongside the game code instead of after it.
- 451831a: New `@debuffjp/tilemap`: a `Tilemap` with culled, allocation-free rendering through `draw` (with parallax and Tiled flip and rotation flags), tile collision via `map.move(body, dx, dy)` with one-way platforms and no tunnelling, and importers for Tiled (`fromTiled`) and LDtk (`fromLdtk`). The asset pipeline now loads `.tmj`, `.tsj` and `.ldtk` files as JSON.
- b25d482: Tooling plugins (ADR 0004, phase 2a).
  
  - New: `debuff.config.ts` with `defineConfig({ plugins })`, `ToolingPlugin` with function and command (any language, JSON over stdio) asset importers, cached by content hash.
  - **Breaking:** source assets move from `public/assets/` to `assets/`. The manifest is generated in memory and is no longer written to disk, and builds ship only files the manifest references.
  - `debuff assets --json` and `debuff inspect` report importers and plugin contributions.
- f50defb: Batched WebGL2 renderer behind a new `draw` API (ADR 0007).
  
  - New: `game.draw` with `sprite`, `rect`, `circle`, `line`, `text`, a transform stack, `withCamera`, `blend`, `alpha` and `raw`. It uses WebGL2 instanced, multi-texture batching with an automatic Canvas 2D fallback (`renderer: "auto" | "webgl2" | "2d"`), and sustains about 200k sprites at 60 fps on the renderer benchmark.
  - **Breaking:** `Scene.render(ctx)` becomes `Scene.render(draw)`, and render hooks receive `draw`. `game.ctx` is removed. `camera.apply(ctx)` is replaced by `draw.withCamera(camera, fn)` (`camera.view()` returns the matrix). `Sprite.draw`, `Particles.draw` and `Trail.draw` take `draw`.
  - New: `game.redraw()`, `renderer` in the dev state, and `@debuffjp/cli/client` types.

### Patch Changes

- 85ad1d7: The overlay's agent badge now stays on for as long as an agent is attached, not just for 30 seconds after its last action. It turns off when the agent stops or its process exits, and the activity log records "agent disconnected".
- c4fe419: Branded tooling: buff appears as terminal pixel art in CLI headers and reacts to results (happy or oops). A lime palette with sky, pink, amber and violet accents colours CLI output. The dev overlay gets a live buff that blinks and looks worried on frame spikes, a colour-coded FPS chip and accent-coloured param groups.
- Updated dependencies [c4fe419]
- Updated dependencies [71b6dd3]
- Updated dependencies [155638d]
- Updated dependencies [f609f0b]
- Updated dependencies [ab4a23d]
- Updated dependencies [b25d482]
  - create-debuff@0.1.0
