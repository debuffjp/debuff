import type { DepthMode } from "./backend.js";
import type { Draw } from "./draw.js";

export type { DepthMode } from "./backend.js";

/** Options for `depth()`. */
export interface DepthOptions {
  /** The depth values sprites pass, from far to near. Larger is nearer. Default [0, 1]. */
  range?: readonly [number, number];
}

/** The mode each Draw is in, so a nested depth() can restore the one around it. */
const current = new WeakMap<Draw, { mode: DepthMode; lo: number; hi: number }>();
let warned = false;

/**
 * Experimental, for measuring: draw `fn` against the canvas's depth buffer, so what's nearer hides what's behind
 * whatever the call order. Each sprite's `depth` option places it in `range` (larger nearer); rects and text sit at
 * the far end. Needs `createRenderer(canvas, { depth: true })`.
 *
 * - `opaque`: depth tested and written, blending off. For art with no see-through pixels, such as ground.
 * - `cutout`: as `opaque`, and pixels below half alpha are dropped, so they neither draw nor hide. Pixel art.
 * - `blend`: depth tested but not written, blended as usual. Glass, smoke, soft edges: draw these last, in your
 *   own back-to-front order, because they don't hide each other.
 *
 * spryte never reorders draws. Draw opaque, then cutout, then blend; within a mode, call order breaks ties.
 * A custom shader inside it may call `spryte_depth()` for the sprite's depth and `spryte_setDepth(d)` to set its
 * pixel's own (in range units), which costs early depth tests on most GPUs.
 *
 * Not yet: render targets (`into`, `mask`, `filter`), `draw.sprites`, shapes, `blendSpace: "linear"` and shared
 * mode. Recorded layers draw sprite by sprite inside it. On the Canvas 2D fallback `fn` runs in call order.
 */
export function depth(draw: Draw, mode: DepthMode, options: DepthOptions, fn: () => void): void {
  const backend = draw.backend;
  if (!backend.setDepth) {
    if (!warned && typeof console !== "undefined") console.warn("spryte: depth() draws in call order on the Canvas 2D fallback");
    warned = true;
    fn();
    return;
  }
  const [lo, hi] = options.range ?? [0, 1];
  const outer = current.get(draw);
  backend.setDepth(mode, lo, hi);
  current.set(draw, { mode, lo, hi });
  try {
    fn();
  } finally {
    if (outer) {
      backend.setDepth(outer.mode, outer.lo, outer.hi);
      current.set(draw, outer);
    } else {
      backend.setDepth(null, 0, 1);
      current.delete(draw);
    }
  }
}
