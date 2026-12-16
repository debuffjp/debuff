---
"spryte": minor
---

`depth(draw, mode, { range, at }, fn)` draws against a depth buffer, so what's nearer hides what's behind it whatever the call order: isometric scenes, walls in front of and behind people. Give sprites `{ depth }` (larger nearer), `draw.sprites` `each.depth`, and draw in three modes: `"opaque"` (written, no blending), `"cutout"` (pixels below half alpha dropped, the rest at full alpha) and `"blend"` (tested, not written, blended). spryte never reorders draws. Replayed layers keep their depths, shapes and text sit at the block's `at`, a custom shader can set each pixel's depth by defining `float depth(float d, vec2 uv)`, and render targets take `{ depth: "buffer", depthBits: 16 | 24 }`. Needs `createRenderer(canvas, { depth: true })`. The code loads with the first call: games that never use it grow by 140 bytes. See ADR 0020.
