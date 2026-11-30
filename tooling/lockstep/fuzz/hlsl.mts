// Prints ANGLE's translated HLSL for a probe shader (WEBGL_debug_shaders): node fuzz/hlsl.mts "<r0>" "<r2>"
import { compile } from "../src/index.ts";
import { launchBrowser } from "../src/verify.ts";
import { source } from "./gen.ts";

const [a, c] = process.argv.slice(2) as [string, string];
const glsl = compile(
  source([
    { ty: "f", text: a },
    { ty: "f", text: "0.0" },
    { ty: "i", text: c },
    { ty: "i", text: "0" },
  ] as never),
).glsl;
const fs = `#version 300 es\nprecision highp float;\nprecision highp int;\n${glsl}\nout vec4 o;\nvoid main() { o = fz(ivec2(gl_FragCoord.xy)); }`;
const browser = await launchBrowser();
const page = await browser.newPage();
await page.route("https://lockstep.verify/", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html>" }));
await page.goto("https://lockstep.verify/");
console.log(
  await page.evaluate((src: string) => {
    const gl = new OffscreenCanvas(1, 1).getContext("webgl2") as WebGL2RenderingContext;
    const s = gl.createShader(gl.FRAGMENT_SHADER) as WebGLShader;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getExtension("WEBGL_debug_shaders")?.getTranslatedShaderSource(s) ?? "no WEBGL_debug_shaders";
  }, fs),
);
await browser.close();
