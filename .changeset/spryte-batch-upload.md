---
"spryte": patch
---

Frames with many batches no longer stall on Mali GPUs. Each batch used to rewrite the start of one instance buffer, which made the GPU finish the frame's earlier batches first: on a Mali-G715 phone, 200 batch breaks (blend, shader or clip changes, or more than 8 images) took 253 ms a frame. Each batch now gets fresh storage, as `draw.sprites`, shapes and lines already did, and the same frame holds the display's 16.8 ms refresh. Custom shaders' `user` values upload the same way.
