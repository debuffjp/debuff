// One program's results at one cell on every target: node fuzz/one.mts <seed> <x> <y> [chromium flags...]
import { launchBrowser, verify } from "../src/verify.ts";
import { program, source } from "./gen.ts";

const [seed, x, y] = process.argv.slice(2, 5).map(Number) as [number, number, number];
const browser = await launchBrowser(process.argv.slice(5));
const src = source(program(seed));
const r = await verify({ source: src, entry: "fz", width: 16, height: 8, tolerance: Number.POSITIVE_INFINITY, f32: true, browser });
const at = (v: ArrayLike<number> | undefined) => Array.from({ length: 4 }, (_, k) => v?.[(y * 16 + x) * 4 + k]);
console.log("twin", at(r.cpu), "webgl2", at(r.webgl2?.values), "webgpu", at(r.webgpu?.values));
await browser.close();
