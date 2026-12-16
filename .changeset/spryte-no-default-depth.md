---
"spryte": minor
---

The canvas no longer gets a depth buffer it never uses. WebGL's default gave every spryte canvas one (usually 24 bits, about 4 bytes per pixel: some 12 MB on a 1170 × 2532 phone screen), and Chrome cleared it every frame. A game that sets up its own depth tests through `draw.raw` passes the new `depth: true` option to `createRenderer` to keep it.
