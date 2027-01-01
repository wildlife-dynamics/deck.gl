# Corrected 9.4.2 selective redraw distribution

This branch contains the browser distribution, not the source development tree.
`manifest.json` identifies the exact source commit and build tools. The artifact
commit and annotated release tag identify the distribution separately.

## Reproduce the build

Check out the manifest's `sourceRevision` from this repository into two separate
clean directories. Use Node 24.22.1 and Yarn Classic 1.22.22 in each directory:

```sh
PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 PUPPETEER_SKIP_DOWNLOAD=1 yarn install --frozen-lockfile --ignore-scripts
node scripts/build-selective-artifact.mjs /absolute/output/directory
```

Use a different output directory for each build, outside its source checkout.
Compare the emitted bundle and manifest byte for byte. Require `sourceDirty: false`.
Preserve the license and embedded dependency notices. The earlier
`v9.4.2-optimized-shared-context` tag remains unchanged.

## Run the standalone example

No npm install or private service is required. From this distribution checkout:

```sh
node example/serve.mjs
```

Open `http://127.0.0.1:3068/?mode=selective&count=12`.
Choose 1, 12 or 30 canvases and stock or selective mode. Synthetic points and
paths are deterministic. Every view uses 320 x 180 CSS pixels and DPR 1 by default;
`dpr=2` changes all views equally. The stock bundle is pinned to Jupyter 9.4.2
and its SHA-384 in `example/stock.json`. Both runtimes use integrity-enabled
anonymous script loading. Internet access is required for stock mode.

After publication, append `&published=1` to load the new tagged manifest and
bundle directly from jsDelivr, with SHA-384 SRI from that manifest. This is a
separate verification from running the local bundle. Before publication this
mode is expected to fail; do not count local results as CDN verification.
The tag's repository-relative bundle path is the repository root.

The buttons exercise isolated warm pan and delayed background arrival during
another map's pan. Reload between one-time delayed-arrival trials. The console
API `window.repro` provides `settle()`, `runPan()`, `snapshot()`, `pixels()`,
`toggle(boolean)` and `force()`. Compare snapshots and pixels between matching
stock/selective inputs and immediately before/after a forced full redraw.
The Jupyter bundle exports Deck, not the scripting DeckGL class. Scripting
argument forwarding is verified by source regressions, not this published bundle.

Counters instrument internal rendering and presentation methods for this pinned
version only. Timing is synchronous JavaScript submission, not GPU time or
visible latency. Canvas screenshots are observations, not automatic pixel
assertions. Source regressions cover cached tiles and invalidation edge cases;
the standalone synthetic example does not replace those tests.

## Verification status

Two independent clean checkouts of the manifest source revision were installed
with the frozen lockfile offline, then built with the pinned toolchain. Both full
builds passed. Bundle, manifest and license compared byte for byte identically.
Both source checkouts remained clean. Independent browser checks, tagged CDN
fetch, CORS and published SRI checks remain pending. This is a local candidate,
not a published or independently verified release.
