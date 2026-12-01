---
"@debuffjp/lockstep": minor
---

First release. Write a shader once in a typed subset of TypeScript (floats, `i32` and `u32` integers with bit operations, vectors and structs) and get GLSL ES 3.00 for WebGL2, WGSL for WebGPU and a CPU twin in plain JavaScript that gives the same answers. `textureReads` writes texel fetches and filtered samples for all three. `@debuffjp/lockstep/verify` runs an entry on WebGL2 and WebGPU in headless Chromium and on the twin, and reports every value that differs. Errors point at the line and column and say what to write instead.
