# Recorded synthetic benchmark

Candidate `260438b299c56960bc3bff1343b20bfeb733712c`; upstream base `233467e3290c6c44dfcc9ef76a8de47e4c9e8c9b`.
Chromium 123.0.6312.105, Apple M1 Max, macOS 27.2, WebGL2. Each canvas has 320 × 180 backing pixels at DPR 1. Three fresh-page trials per mode/count, 60 deterministic camera updates after initialization settles.

| Canvases | Stock render/present calls | Stock render JS median ms | Selective render/present calls | Selective render JS median ms |
| --- | ---: | ---: | ---: | ---: |
| 1 | 60 | 46.0 | 60 | 44.3 |
| 12 | 720 | 139.7 | 60 | 32.8 |
| 30 | 1800 | 290.3 | 60 | 32.3 |

All three trials have identical call counts within each case. Initial and post-pan pixel hashes match between modes on every canvas. All 22 runs create one WebGL context, lose none and record no errors. Actual pointer drag on view-06 changes only that camera in both modes.

A delayed-data trial at 12 canvases produces 720 stock and 71 selective render/presentation calls. Only maps 1 and 12 change pixels; map 1 has 1,417 red pixels, zero elsewhere. No 30-canvas delayed-data measurement is claimed.

`benchmark-results.json` contains per-trial durations, rAF intervals, camera states, context observations and pixel hashes. `clean-zip-smoke.json` records exact-archive smoke from the same independent browser session. All downloaded bundle hashes match the archive. Clean extraction renders 12 nonblank maps with stock/candidate pixel parity, independent pointer control and delayed-data updates.

Stock runtime SHA-256 `7ba6d065a5b13c7f648f8c2dbb5b08d1461e45c297b1b3bc986b2b6ea4ee7894`; candidate `97404ebe74a4fba0ed290823a3121bbcc510bff5fed9327503309c15886913f4`.
ZIP SHA-256 `f5d3b67e38b0d75d90014141b3defc3adb965b059e399efc6c010a9c4b6e48e1`.

Synchronous render/present durations measure JavaScript CPU submission, not GPU execution or display latency. Scripted duration includes fixed scheduling/settling. rAF intervals are a responsiveness proxy. No GPU-memory or cross-browser compatibility conclusion is claimed. This synthetic example does not replace source regression tests for tiles, effects, widgets or lifecycle behavior.

Prepared with AI assistance.
