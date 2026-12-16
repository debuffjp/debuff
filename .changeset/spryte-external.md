---
"spryte": minor
---

`draw.external(run)` runs raw GPU code in the middle of a frame, in draw order. On WebGL2, spryte submits what's queued, unbinds its sampler objects, calls `run` with the raw context, then binds again its program, vertex array, blend state, destination, viewport, clip and the GL state it keeps fixed. Code that draws with its own GL state, such as three.js rendering on the same context, fits between two sprites. On Canvas 2D, `run` gets the context between `save()` and `restore()`.

`draw.lend(key, texture, width, height, { flipY })` draws a GL texture spryte doesn't own, such as a three.js render target's texture, wherever an image goes: `key` is a new `ExternalTexture`. spryte never uploads to or deletes the texture. `flipY: true` is for textures rendered into a framebuffer, which are stored bottom row first; source rectangles still count from the top left. Lending again replaces the texture, and `draw.invalidate(key)` forgets it. Canvas 2D skips lent textures.

A guide (debuff.jp `/spryte/three-js`) and `examples/three` show three.js rendering into a `WebGLRenderTarget` inside `draw.external` and drawn with `draw.lend`. three.js is a dependency of the example only. `@debuffjp/core` games reach both through `game.draw` with no core change, and import `ExternalTexture` from `spryte`. Core pins spryte exactly, so the release that ships this needs core's `spryte` pin moved to the new version.
