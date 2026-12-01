// Runs four expressions over the fuzz inputs on every target and prints the cells where WebGL2 differs:
// node fuzz/probe.mts "<r0>" "<r1>" "<r2>" "<r3>"  (r0, r1 f32; r2 i32; r3 u32)
import { verify } from "../src/verify.ts";
import { source } from "./gen.ts";

const [a, b, c, d] = process.argv.slice(2) as [string, string, string, string];
const src = source([a, b, c, d].map((text, k) => ({ ty: k < 2 ? "f" : k === 2 ? "i" : "u", text })) as never);
const r = await verify({ source: src, entry: "fz", width: 16, height: 8, tolerance: Number.POSITIVE_INFINITY, f32: true });
for (const t of ["webgl2", "webgpu"] as const) {
  const bad = new Map<number, string>();
  r.cpu.forEach((c, i) => {
    const g = r[t]?.values?.[i] as number;
    if (Math.abs(g - c) > 1e-3 * (1 + Math.abs(c)) && !bad.has(i & 3))
      bad.set(i & 3, `r${i & 3} at (${(i >> 2) % 16}, ${(i >> 2) >> 4}): gpu ${g}, cpu ${c}`);
  });
  console.log(t, r[t]?.error ?? ([...bad.values()].join("; ") || "all agree"));
}
