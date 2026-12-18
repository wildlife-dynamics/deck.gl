# Recorded synthetic benchmark

Candidate `8051f4fb9f2745825efa4b5a7808e138d7dcbce6`; upstream base `233467e3290c6c44dfcc9ef76a8de47e4c9e8c9b`.
Chromium 123.0.6312.105, Apple M1 Max, macOS 27.2 (Darwin 27.2.0 arm64), WebGL2. Each canvas has 320 × 180 backing pixels at DPR 1. Three fresh-page trials per mode/count, 60 deterministic camera updates after initialization settles.

| Canvases | Stock render/present calls | Stock render JS median ms | Selective render/present calls | Selective render JS median ms |
| --- | ---: | ---: | ---: | ---: |
| 1 | 60 | 41.3 | 60 | 42.3 |
| 12 | 720 | 168.5 | 60 | 35.8 |
| 30 | 1800 | 304.1 | 60 | 35.9 |

All three trials have identical call counts within each case. Initial and post-pan pixel hashes match between modes on every canvas in each paired trial. Every measured case creates one WebGL context, loses none and records no errors. Actual native pointer drag on view-06 changes only that camera in both modes.

One additional delayed-arrival trial at 12 canvases produces 720 stock and 71 selective renders/presentations. Post-arrival pixels match between modes; this deliberately requires a conservative background redraw. This report does not claim a 30-canvas delayed-arrival measurement.

Full per-trial durations, rAF intervals, camera states, context observations, pixel hashes and pixel statistics are in `benchmark-results.json`. Stock bundle SHA-256 `7ba6d065a5b13c7f648f8c2dbb5b08d1461e45c297b1b3bc986b2b6ea4ee7894`; candidate `d5c84039e1955dcad352870d9c7742db0ef09622a61e0db668903b2508bd60e9`.

Synchronous render/present call durations measure JavaScript CPU submission, not GPU execution or display latency. Scripted duration includes fixed scheduling/settling. rAF intervals are a responsiveness proxy. No GPU-memory or cross-browser compatibility conclusion is claimed. This synthetic example does not replace source regression tests for tiles, effects, widgets or lifecycle behavior.

The implementation and these materials were prepared with AI assistance.
