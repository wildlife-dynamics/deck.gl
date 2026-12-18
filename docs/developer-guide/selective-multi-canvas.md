# Selective multi-canvas redraw (experimental)

The default Deck 9.4.2 rendering contract is unchanged. Opt in only for independent
views with exactly one viewport per presentation canvas. `_canvases` requires
WebGL2 and OffscreenCanvas; use the existing single-canvas renderer when unavailable.

```js
new Deck({
  _canvases: [leftCanvas, rightCanvas],
  views: [new MapView({id: 'left', canvasId: leftCanvas.id}),
          new MapView({id: 'right', canvasId: rightCanvas.id})],
  _selectiveRedraw: true,
  _layerViewIds: {'left-points': 'left', 'right-points': 'right'},
  layers,
  layerFilter: ({layer, viewport}) => rootOwner(layer) === viewport.id,
  viewState: {left: leftCamera, right: rightCamera}
});
```

`_layerViewIds` declares exclusive root-layer ownership. Sublayers inherit ownership
through their parent chain. Keep layer IDs unique. The application must filter
owned layers to their declared viewport for both rendering and picking. A shared
layer must remain unowned, which conservatively disables selective redraw.

Submit camera-only changes as `deck.setProps({viewState: nextKeyedViewState})`.
The engine compares keyed view states and tracks every changed view until redraw.
Internally controlled cameras are tracked too. Single-view/global camera shapes,
mutating existing camera objects, or mixing other props disable the optimization.
Use immutable keyed camera states.

Only one proven camera owner and its synchronous viewport-driven layer updates
can select one canvas. Global/mixed/unknown invalidations, asynchronous layer/data
arrival, attribute transitions, layer replacement, resize, effects, explicit redraw,
animation, custom rendering, missing ownership and ambiguous canvas mappings use
the complete draw loop. Picking, widget viewport lists, and before/after render
callbacks preserve their normal global contract. Framebuffer/export draws always
use the complete requested render target. No capability or performance claim is
made for additional browser/device combinations without running their tests.

## Build and maintenance

The patch branch starts at the v9.4.2 tag commit
`db4bbe3232f4e513c647b572fb4c209e27b6624f`. Do not replace this base with fork
master: it tracks a different major version. No npm publication is needed.

From a clean checkout, use Node 24.22.1 and Yarn Classic 1.22.22:

```sh
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 PUPPETEER_SKIP_DOWNLOAD=1 yarn install --frozen-lockfile --ignore-scripts
node scripts/build-selective-artifact.mjs
```

The script runs the repository's complete build and emits a browser Jupyter bundle,
license, and manifest under ignored `artifacts/selective-redraw/`. The manifest
records source revision, dirty state, source and lockfile hashes, build tools,
byte size and bundle SHA256. Consumers must pin the exact bundle bytes and manifest,
verify the SHA256, and reject a dirty build for release. Bundle generation uses
workspace source builds; it does not modify the published release bytes.
The source map is omitted from the distributable. Preserve bundle license notices.

Before changing the pinned version, rebase the source patch onto the selected
release tag, inspect changed invalidation/layer/render paths, rebuild twice from
clean checkouts and compare bundle hashes. Run the source, multi-canvas, layer,
picking and render suites. Verify actual browser visuals and render/present counts
with synthetic data at equal size/DPR, including asynchronous background arrival.
Conservative fallback is a correctness condition and must not be removed to improve
counts. A lost shared context affects every presentation canvas; lifecycle/recovery
handling remains the host application's responsibility.
