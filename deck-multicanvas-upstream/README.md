# deck.gl selective multi-canvas rendering comparison

A standalone, public-safe synthetic reproduction using real source builds. No maps, credentials, tile servers, private repositories or datasets are needed. All geometry is generated in `example.js`. The original sample source and generated geometry use the MIT license; dependency license texts are in `vendor/licenses/` and `vendor/LICENSE-deck.gl`.

## Run the included builds

1. Extract the complete ZIP into any ordinary user-owned folder.
2. With Node.js 22 or later, run `npm start` in the extracted folder. No install, administrator access or package download is needed.
3. Open <http://127.0.0.1:3062/> in a browser supporting WebGL2 and OffscreenCanvas.
4. Select stock or selective and 1, 12 or 30 canvases. Use the same browser, window size and `dpr` query setting for both modes (`dpr=1`, default, or `dpr=2`). Each canvas is 320 × 180 CSS pixels irrespective of viewport size.

`PORT=3063 npm start` selects a different loopback port if needed. On PowerShell, set `$env:PORT=3063` before `npm start`. Stop the server with Ctrl+C.

The UI includes a theme switch, independent drag/zoom, a deterministic 60-step pan on the last map, a delayed first-map overlay, counter reset and JSON export. Reload between independent trials. The delayed overlay is intentionally pending until released; red markers must appear on the first map while the last map pans.

## Compare

Use `?mode=stock&count=12&dpr=1`, then `?mode=selective&count=12&dpr=1`; repeat with counts 1 and 30. Wait for initial rendering to settle. Run the 60-step pan at least three times on freshly loaded pages. Record all trials and browser/hardware details, including outliers.

The browser API is `window.repro`:

```js
await repro.settle();
const cameraOnly = await repro.runPan();
// Fresh reload first if delayed arrival was already released:
const asynchronous = await repro.runPan({releaseAtStep:30});
repro.snapshot();
repro.pixels(); // One data URL per presentation canvas; compare equal cases.
```

Counters wrap the actual Deck screen render call and each presentation context's `present` call. They do not wrap picking renders. WebGL context creation/loss is observed from before Deck initialization, including OffscreenCanvas. Counts are lifetime totals until reset; the pan resets counters after initial loading settles. Per-canvas counts expose unintended redraws. Counters can be zero for a canvas that correctly retains its existing image.

`renderJsMs` and `presentJsMs` are cumulative synchronous JavaScript call durations. They are **not GPU execution time or input-to-display latency**. `frameP95Ms` is an rAF interval during the scripted sequence; `gestureAndSettleMs` includes the fixed settling period. Neither is a direct input latency measurement. No GPU memory claim is made. `lost` is the lifetime number of observed WebGL context-loss events. `pixels()` permits independent rendered/blank checks; counters alone do not establish visual correctness.

## Source provenance and rebuilding

Both modes explicitly select `deviceProps: {type: 'webgl'}` through deck.gl v10's bundled official WebGL2 adapter. This avoids its best-available WebGPU default and keeps backend selection equal; `snapshot().deviceType` records the actual backend.

Stock uses [upstream base `233467e3290c6c44dfcc9ef76a8de47e4c9e8c9b`](https://github.com/visgl/deck.gl/tree/233467e3290c6c44dfcc9ef76a8de47e4c9e8c9b) (10.0.0-rc.1 source). Candidate source revision is `8051f4fb9f2745825efa4b5a7808e138d7dcbce6`; the included patch reconstructs its runtime changes from that public upstream base, without access to any fork. `vendor/stock-manifest.json` and `vendor/candidate-manifest.json` record exact source revision, source patch hash, esbuild version, input-file hashes and bundled dependency versions. The candidate differs by `candidate.patch`; it is not a string-patched distribution bundle. The sample opts into `_selectiveRedraw` and declares `_layerViewIds`; both builds use identical independent cameras and `layerFilter`.

To rebuild using public source, install Git, Node.js 22+ and the repository's pinned Yarn (ordinary user installation suffices):

```sh
git clone https://github.com/visgl/deck.gl.git deck-source
cd deck-source
git checkout 233467e3290c6c44dfcc9ef76a8de47e4c9e8c9b
corepack yarn install --immutable
cd ../deck-multicanvas-upstream
node scripts/build.mjs ../deck-source stock
git -C ../deck-source apply "$PWD/candidate.patch"
node scripts/build.mjs ../deck-source candidate
```

The included `vendor/upstream-yarn.lock` preserves the exact dependency lockfile used. The upstream installation can download optional browser tooling; it is unnecessary for running the ZIP. Building requires public package registry access, running does not. Bundling imports the source-tree esbuild, resolves deck.gl workspace imports directly to source, and retains dependency notices. `candidate.patch` contains only source changes, without private context.

`python3 scripts/package.py` produces a ZIP with fixed timestamps and an explicit allowlist, excluding local browser results, caches and dependencies. Rebuilding with the same Node/esbuild/platform and locked dependency inputs is expected to reproduce the same bundle; compare the manifests and ZIP SHA-256 rather than assuming equality across toolchains.

## Verification boundary

This sample measures a deliberately isolated camera workload and a synthetic delayed data arrival. It does not establish application lifecycle correctness or every effect, widget, transition or asynchronous tile case. See the contribution's source tests and independently recorded browser results for broader coverage. Historical 9.4.2 numbers are not measurements of these upstream builds.
