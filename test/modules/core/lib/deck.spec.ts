// deck.gl
// SPDX-License-Identifier: MIT
// Copyright (c) vis.gl contributors

import {test, expect, vi} from 'vitest';
import {Deck, log, MapView, WebMercatorViewport} from '@deck.gl/core';
import {ScatterplotLayer} from '@deck.gl/layers';
import {TileLayer} from '@deck.gl/geo-layers';
import RedrawScope from '../../../../modules/core/src/lib/redraw-scope';
import DeckGL from '../../../../modules/core/src/scripting/deckgl';
import type {WidgetManager} from '../../../../modules/core/src/lib/widget-manager';
import {FullscreenWidget} from '@deck.gl/widgets';
import {device} from '@deck.gl/test-utils/vitest';
import type {CanvasContext, CanvasContextProps, PresentationContext} from '@luma.gl/core';
import {Device, luma} from '@luma.gl/core';
import {webgl2Adapter} from '@luma.gl/webgl';
import {sleep} from './async-iterator-test-utils';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

function createPickingInfo(props = {}) {
  return {
    x: 0,
    y: 0,
    coordinate: [0, 0],
    layer: null,
    viewport: null,
    ...props
  };
}

function createPointPickResult(props = {}) {
  return {
    result: [createPickingInfo(props)],
    emptyInfo: createPickingInfo()
  };
}

function createMockCanvasContext(props: Partial<CanvasContext> = {}): CanvasContext {
  const canvasContext = device.getDefaultCanvasContext();
  return {
    canvas: canvasContext.canvas,
    getCSSSize: canvasContext.getCSSSize.bind(canvasContext),
    getDrawingBufferSize: canvasContext.getDrawingBufferSize.bind(canvasContext),
    cssToDeviceRatio: canvasContext.cssToDeviceRatio.bind(canvasContext),
    cssToDevicePixels: canvasContext.cssToDevicePixels.bind(canvasContext),
    setProps: () => {},
    props: canvasContext.props as CanvasContextProps,
    ...props
  } as CanvasContext;
}

async function waitForRender(deck: Deck<any>): Promise<void> {
  await new Promise<void>(resolve => {
    const onAfterRender = deck.props.onAfterRender;
    deck.setProps({
      onAfterRender: (...args) => {
        onAfterRender?.(...args);
        resolve();
      }
    });
  });
}

/** Release test-owned WebGL contexts before Chromium evicts the shared test device. */
function finalizeOwnedDeck(deck: Deck<any>): void {
  const ownedDevice = deck.device;
  deck.finalize();
  ownedDevice?.loseDevice();
  ownedDevice?.destroy();
}

const webglTest = device.type === 'webgl' ? test : test.skip;

const gpuDebugTestCases = [
  {name: 'default', props: {}, expected: false},
  {name: 'enabled', props: {debug: true}, expected: true},
  {name: 'device override off', props: {debug: true, deviceProps: {debug: false}}, expected: false},
  {name: 'device override on', props: {debug: false, deviceProps: {debug: true}}, expected: true},
  {
    name: 'device override unset',
    props: {debug: true, deviceProps: {debug: undefined}},
    expected: true
  }
];

webglTest.each(gpuDebugTestCases)('Deck#GPU debug $name', async ({props, expected}) => {
  const defaultDebug = Device.defaultProps.debug;
  let deck: Deck | undefined;
  try {
    Device.defaultProps.debug = !expected;
    deck = new Deck({
      width: 1,
      height: 1,
      viewState: {longitude: 0, latitude: 0, zoom: 0},
      ...props
    });
    await waitForRender(deck);
    expect(deck.device!.props.debug).toBe(expected);
  } finally {
    Device.defaultProps.debug = defaultDebug;
    if (deck) finalizeOwnedDeck(deck);
  }
});

webglTest.each(gpuDebugTestCases)(
  'Deck#GPU debug $name forwards to attached context',
  async ({props, expected}) => {
    const defaultDebug = Device.defaultProps.debug;
    let deck: Deck | undefined;
    try {
      Device.defaultProps.debug = !expected;
      const canvas = document.createElement('canvas');
      deck = new Deck({
        gl: canvas.getContext('webgl2'),
        width: 1,
        height: 1,
        viewState: {longitude: 0, latitude: 0, zoom: 0},
        ...props
      });
      await waitForRender(deck);
      expect(deck.device!.props.debug).toBe(expected);
    } finally {
      Device.defaultProps.debug = defaultDebug;
      if (deck) finalizeOwnedDeck(deck);
    }
  }
);

test('Deck#constructor', async () => {
  const callbacks = {
    onDeviceInitialized: 0,
    onWebGLInitialized: 0,
    onBeforeRender: 0,
    onResize: 0,
    onLoad: 0
  };

  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      viewState: {
        longitude: 0,
        latitude: 0,
        zoom: 0
      },

      layers: [],

      onDeviceInitialized: () => callbacks.onDeviceInitialized++,
      onWebGLInitialized: () => callbacks.onWebGLInitialized++,
      onBeforeRender: () => callbacks.onBeforeRender++,
      onResize: () => callbacks.onResize++,

      onAfterRender: () => {
        try {
          expect(callbacks.onDeviceInitialized, 'onDeviceInitialized called').toBe(1);
          expect(callbacks.onWebGLInitialized, 'onWebGLInitialized called').toBe(
            device.type === 'webgl' ? 1 : 0
          );
          expect(callbacks.onLoad, 'onLoad called').toBe(1);
          expect(callbacks.onResize, 'onResize called').toBe(1);
          expect(callbacks.onBeforeRender, 'first draw').toBe(1);

          deck.finalize();
          expect(deck.layerManager, 'layerManager is finalized').toBeFalsy();
          expect(deck.viewManager, 'viewManager is finalized').toBeFalsy();
          expect(deck.deckRenderer, 'deckRenderer is finalized').toBeFalsy();
          resolve();
        } catch (error) {
          reject(error);
        }
      },

      onLoad: () => {
        try {
          callbacks.onLoad++;

          expect(deck.layerManager, 'layerManager initialized').toBeTruthy();
          expect(deck.viewManager, 'viewManager initialized').toBeTruthy();
          expect(deck.deckRenderer, 'deckRenderer initialized').toBeTruthy();
        } catch (error) {
          reject(error);
        }
      }
    });
  });

  console.log('Deck constructor did not throw');
});

test('Deck wires mjolnir requireFailure between recognizers', async () => {
  // Regression guard: deck.gl previously emitted `requestFailure` instead of
  // `requireFailure`, which mjolnir silently dropped — so pinch/pan/click no
  // longer waited for their blocking recognizer to fail.
  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,
      viewState: {longitude: 0, latitude: 0, zoom: 0},
      layers: [],
      controller: true,
      onLoad: () => {
        try {
          const recognizers = (deck as any).eventManager?.manager?.recognizers ?? [];
          const requiredFailures = (event: string): string[] =>
            (recognizers.find(r => r.options.event === event)?.requireFail ?? []).map(
              (r: any) => r.options.event
            );

          expect(requiredFailures('pinch'), 'pinch waits for multipan').toContain('multipan');
          expect(requiredFailures('pan'), 'pan waits for multipan').toContain('multipan');
          expect(requiredFailures('click'), 'click waits for dblclick').toContain('dblclick');

          const multipan = recognizers.find(r => r.options.event === 'multipan');
          const pinch = recognizers.find(r => r.options.event === 'pinch');
          expect(multipan.options.direction, 'multipan accepts movement in any direction').toBe(15);
          expect(multipan.options.trackpad, 'multipan recognizes trackpad swipes').toBe(true);
          expect(pinch.options.trackpad, 'pinch recognizes trackpad pinch').toBe(true);

          deck.finalize();
          resolve();
        } catch (error) {
          reject(error);
        }
      }
    });
  });
});

test('Deck#getEventManager resolves the default manager for views', async () => {
  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,
      views: [new MapView({id: 'main'}), new MapView({id: 'overlay', canvasId: 'overlay'})],
      viewState: {
        main: {longitude: 0, latitude: 0, zoom: 0},
        overlay: {longitude: 0, latitude: 0, zoom: 0}
      },
      layers: [],
      onLoad: () => {
        try {
          const eventManager = (deck as any).eventManager;
          const destroyEventManager = vi.spyOn(eventManager, 'destroy');
          expect(deck.getEventManager()).toBe(eventManager);
          expect(deck.getEventManager('main')).toBe(eventManager);
          expect(deck.getEventManager('overlay')).toBe(eventManager);
          expect(Object.keys((deck as any).eventManagers)).toEqual(['default-canvas']);

          deck.setProps({width: 2});
          expect(
            deck.getEventManager(),
            'ordinary updates preserve the single-canvas manager'
          ).toBe(eventManager);
          expect(
            destroyEventManager,
            'ordinary updates do not destroy existing listeners'
          ).not.toHaveBeenCalled();

          deck.finalize();
          expect(
            destroyEventManager,
            'finalization releases the single-canvas manager'
          ).toHaveBeenCalledTimes(1);
          resolve();
        } catch (error) {
          reject(error);
        }
      }
    });
  });
});

test('Deck#abort', async () => {
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 0},
    onError: err => {
      expect(err, 'Deck encounters error').toBeFalsy();
    }
  });

  deck.finalize();

  await sleep(50);

  console.log('Deck initialization aborted');
});

test('Deck#canvas context resize drives Deck dimensions', async () => {
  const resizeEvents: Array<{
    dimensions: {width: number; height: number};
    canvasContext?: CanvasContext;
  }> = [];
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 0},
    layers: [],
    onResize: (dimensions, canvasContext) => resizeEvents.push({dimensions, canvasContext})
  });

  await waitForRender(deck);

  const nextSize: [number, number] = [17, 19];
  const canvasContext = createMockCanvasContext({getCSSSize: () => nextSize});

  try {
    resizeEvents.length = 0;

    // Call the internal resize hook directly so the test verifies Deck's reaction to luma state.
    // @ts-expect-error testing private resize hook
    deck._onCanvasContextResize(canvasContext);

    expect(deck.width, 'Deck width comes from canvas context CSS size').toBe(nextSize[0]);
    expect(deck.height, 'Deck height comes from canvas context CSS size').toBe(nextSize[1]);
    expect(resizeEvents[0]?.dimensions, 'Deck onResize fires from canvas context resize').toEqual({
      width: nextSize[0],
      height: nextSize[1]
    });
    expect(resizeEvents[0]?.canvasContext, 'Deck onResize receives canvas context').toBe(
      canvasContext
    );
    expect(deck.needsRedraw(), 'resize invalidates redraw').toBeTruthy();
  } finally {
    deck.finalize();
  }
});

webglTest('Deck#attached gl resize syncs canvas context drawing buffer', async () => {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const gl = canvas.getContext('webgl2');
  expect(gl, 'WebGL2 context is created').toBeTruthy();

  const resizeEvents: Array<{
    dimensions: {width: number; height: number};
    canvasContext?: CanvasContext;
  }> = [];
  const deck = new Deck({
    gl,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 0},
    layers: [],
    onResize: (dimensions, canvasContext) => resizeEvents.push({dimensions, canvasContext})
  });

  await waitForRender(deck);

  const canvasContext = deck.device!.getDefaultCanvasContext();
  const originalSetDrawingBufferSize = canvasContext.setDrawingBufferSize.bind(canvasContext);
  const calls: Array<[number, number]> = [];

  try {
    canvasContext.setDrawingBufferSize = (width: number, height: number) => {
      calls.push([width, height]);
      originalSetDrawingBufferSize(width, height);
    };
    canvas.width = 37;
    canvas.height = 41;
    resizeEvents.length = 0;

    deck.device!.props.onResize?.(canvasContext, {oldPixelSize: [1, 1]});

    expect(calls, 'attached gl resize updates drawing buffer').toEqual([[37, 41]]);
    expect(canvasContext.getDrawingBufferSize(), 'drawing buffer tracks external canvas').toEqual([
      37, 41
    ]);
    expect(resizeEvents, 'Deck onResize only fires when CSS size changes').toEqual([]);
    expect(deck.needsRedraw(), 'drawing buffer resize invalidates redraw').toBeTruthy();
  } finally {
    canvasContext.setDrawingBufferSize = originalSetDrawingBufferSize;
    deck.finalize();
  }
});

test('Deck#useDevicePixels forwards to canvas context', async () => {
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 0},
    layers: []
  });

  await waitForRender(deck);

  let useDevicePixels: boolean | number | undefined;
  const canvasContext = createMockCanvasContext({
    setProps: (props: CanvasContextProps) => {
      useDevicePixels = props.useDevicePixels;
    }
  });

  try {
    // @ts-expect-error testing private canvas context setter
    deck._setCanvasContext(canvasContext);

    // Deck.setProps should only forward the preference into luma's canvas context.
    deck.setProps({useDevicePixels: false});
    expect(useDevicePixels, 'canvas context useDevicePixels updated').toBe(false);

    // Numeric overrides should flow through unchanged so luma can size the drawing buffer.
    deck.setProps({useDevicePixels: 2});
    expect(useDevicePixels, 'numeric DPR override is forwarded').toBe(2);
  } finally {
    deck.finalize();
  }
});

test('Deck#provided device resize callback drives Deck dimensions', async () => {
  const originalOnResize = device.props.onResize;
  let lowerLevelOnResizeCalls = 0;
  device.props.onResize = () => lowerLevelOnResizeCalls++;

  const resizeEvents: Array<{
    dimensions: {width: number; height: number};
    canvasContext?: CanvasContext;
  }> = [];
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 0},
    layers: [],
    onResize: (dimensions, canvasContext) => resizeEvents.push({dimensions, canvasContext})
  });

  await waitForRender(deck);

  const nextSize: [number, number] = [23, 29];
  const canvasContext = createMockCanvasContext({getCSSSize: () => nextSize});

  try {
    // @ts-expect-error testing private canvas context setter
    deck._setCanvasContext(canvasContext);
    resizeEvents.length = 0;
    lowerLevelOnResizeCalls = 0;

    deck.device!.props.onResize?.(canvasContext, {oldPixelSize: [1, 1]});

    expect(deck.width, 'Deck width is refreshed from provided device resize').toBe(nextSize[0]);
    expect(deck.height, 'Deck height is refreshed from provided device resize').toBe(nextSize[1]);
    expect(resizeEvents[0]?.dimensions, 'Deck onResize fires from provided device resize').toEqual({
      width: nextSize[0],
      height: nextSize[1]
    });
    expect(resizeEvents[0]?.canvasContext, 'Deck onResize receives canvas context').toBe(
      canvasContext
    );
    expect(
      lowerLevelOnResizeCalls,
      'Deck owns the lower-level luma onResize callback while active'
    ).toBe(0);
  } finally {
    deck.finalize();
    device.props.onResize = originalOnResize;
  }
});

test('Deck#no views', async () => {
  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      viewState: {longitude: 0, latitude: 0, zoom: 0},
      views: [],
      layers: [],

      onAfterRender: () => {
        try {
          expect(deck.deckRenderer.renderCount, 'DeckRenderer did not render').toBe(0);
          deck.finalize();
          resolve();
        } catch (error) {
          reject(error);
        }
      }
    });
  });

  console.log('Deck constructor did not throw');
});

webglTest('Deck#rendering, picking, logging', async () => {
  // Test logging functionalities
  log.priority = 4;

  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      viewState: {
        longitude: 0,
        latitude: 0,
        zoom: 12
      },

      layers: [
        new ScatterplotLayer({
          data: [{position: [0, 0]}, {position: [0, 0]}],
          radiusMinPixels: 100,
          pickable: true
        })
      ],

      onAfterRender: () => {
        try {
          const info = deck.pickObject({x: 0, y: 0});
          expect(info && info.index, 'Picked object').toBe(1);

          let infos = deck.pickMultipleObjects({x: 0, y: 0});
          expect(infos.length, 'Picked multiple objects').toBe(2);

          infos = deck.pickObjects({x: 0, y: 0, width: 1, height: 1});
          expect(infos.length, 'Picked objects').toBe(1);

          deck.finalize();
          log.priority = 0;
          resolve();
        } catch (error) {
          log.priority = 0;
          reject(error);
        }
      }
    });
  });
});

webglTest('Deck#multi-canvas presentation', async () => {
  const parent = document.createElement('div');
  document.body.appendChild(parent);

  const eventRootA = document.createElement('div');
  eventRootA.className = 'deck-events-root';
  parent.appendChild(eventRootA);
  const canvasA = document.createElement('canvas');
  canvasA.id = 'deck-test-canvas-a';
  canvasA.width = 64;
  canvasA.height = 64;
  canvasA.getBoundingClientRect = () => ({left: 10, top: 20}) as DOMRect;
  eventRootA.appendChild(canvasA);

  const eventRootB = document.createElement('div');
  eventRootB.className = 'deck-events-root';
  parent.appendChild(eventRootB);
  const canvasB = document.createElement('canvas');
  canvasB.id = 'deck-test-canvas-b';
  canvasB.width = 32;
  canvasB.height = 48;
  parent.getBoundingClientRect = () => ({left: 10, top: 20}) as DOMRect;
  canvasB.getBoundingClientRect = () => ({left: 310, top: 220}) as DOMRect;
  eventRootB.appendChild(canvasB);

  const leftWidget = new FullscreenWidget({id: 'left-fullscreen', viewId: 'left'});
  const rightWidget = new FullscreenWidget({id: 'right-fullscreen', viewId: 'right'});

  const deck = new Deck({
    parent,
    width: 64,
    height: 64,
    _canvases: [canvasA, canvasB],
    initialViewState: {
      left: {longitude: 0, latitude: 0, zoom: 1},
      right: {longitude: 10, latitude: 10, zoom: 1}
    },
    views: [new MapView({id: 'left'}), new MapView({id: 'right', canvasId: 'deck-test-canvas-b'})],
    layers: [],
    widgets: [leftWidget, rightWidget]
  });

  await waitForRender(deck);

  expect(deck.getCanvas()).toBe(canvasA);
  // @ts-expect-error testing private state
  expect(Object.keys(deck._canvasManager.targets)).toEqual([
    'deck-test-canvas-a',
    'deck-test-canvas-b'
  ]);
  // @ts-expect-error testing private state
  expect(deck.eventManagers['deck-test-canvas-a'].getElement()).toBe(eventRootA);
  // @ts-expect-error testing private state
  expect(deck.eventManagers['deck-test-canvas-b'].getElement()).toBe(eventRootB);
  expect(deck.getEventManager('left')?.getElement()).toBe(eventRootA);
  expect(deck.getEventManager('right')?.getElement()).toBe(eventRootB);
  // @ts-expect-error testing private state
  expect(deck.getCanvasContext('left')).toBe(
    deck._canvasManager.targets['deck-test-canvas-a'].presentationContext
  );
  // @ts-expect-error testing private state
  expect(deck.getCanvasContext('right')).toBe(
    deck._canvasManager.targets['deck-test-canvas-b'].presentationContext
  );
  expect(deck.getViewports({x: 0, y: 0, canvasId: 'deck-test-canvas-a'}).map(v => v.id)).toEqual([
    'left'
  ]);
  expect(deck.getViewports({x: 0, y: 0, canvasId: 'deck-test-canvas-b'}).map(v => v.id)).toEqual([
    'right'
  ]);
  const rightViewport = deck.getViewports().find(viewport => viewport.id === 'right');
  expect(rightWidget.widgetManager?.getCanvasBounds(rightViewport)).toEqual({
    x: 300,
    y: 200,
    width: 32,
    height: 48
  });

  const leftWidgetContainer = leftWidget.rootElement?.parentElement?.parentElement;
  const rightWidgetContainer = rightWidget.rootElement?.parentElement?.parentElement;
  expect(parent.contains(leftWidget.rootElement), 'left widget stays under the shared root').toBe(
    true
  );
  expect(parent.contains(rightWidget.rootElement), 'right widget stays under the shared root').toBe(
    true
  );
  expect(leftWidgetContainer?.style.left, 'left widget uses its canvas offset').toBe('0px');
  expect(leftWidgetContainer?.style.top, 'left widget uses its canvas offset').toBe('0px');
  expect(rightWidgetContainer?.style.left, 'right widget uses its canvas offset').toBe('300px');
  expect(rightWidgetContainer?.style.top, 'right widget uses its canvas offset').toBe('200px');
  expect(rightWidgetContainer?.style.width, 'right widget uses its viewport width').toBe('32px');
  expect(rightWidgetContainer?.style.height, 'right widget uses its viewport height').toBe('48px');

  // @ts-expect-error testing private state
  const eventManagers = deck.eventManagers;
  const viewports = deck.getViewports();
  deck.setProps({_canvases: [canvasA, canvasB]});
  // @ts-expect-error testing private state
  expect(deck.eventManagers).toBe(eventManagers);
  expect(deck.getViewports()).toBe(viewports);

  // @ts-expect-error testing private state
  const rightCanvasContext = deck._canvasManager.targets['deck-test-canvas-b'].presentationContext;
  const originalGetCSSSize = rightCanvasContext.getCSSSize.bind(rightCanvasContext);
  rightCanvasContext.getCSSSize = () => [80, 96];
  deck.device!.props.onResize?.(rightCanvasContext, {oldPixelSize: [32, 48]});
  expect(deck.width, 'secondary canvas resize preserves the default canvas width').toBe(64);
  expect(
    deck.getViewports().find(viewport => viewport.id === 'right')?.width,
    'secondary canvas resize rebuilds its viewport from the context CSS size'
  ).toBe(80);
  rightCanvasContext.getCSSSize = originalGetCSSSize;

  finalizeOwnedDeck(deck);
  parent.remove();
});

webglTest('Deck#multi-canvas recreates device-bound targets', async () => {
  const canvas = document.createElement('canvas');
  canvas.id = 'deck-test-device-canvas';
  canvas.width = 64;
  canvas.height = 64;
  document.body.appendChild(canvas);

  const deck = new Deck({
    width: 64,
    height: 64,
    _canvases: [canvas],
    initialViewState: {longitude: 0, latitude: 0, zoom: 1},
    layers: []
  });

  await waitForRender(deck);

  // @ts-expect-error testing private state
  const canvasManager = deck._canvasManager;
  const oldTarget = canvasManager.targets['deck-test-device-canvas'];
  const destroyPresentationContext = vi.spyOn(oldTarget.presentationContext, 'destroy');
  const replacementPresentationContext = {
    destroy: vi.fn()
  };
  const replacementDevice = {
    createPresentationContext: vi.fn(() => replacementPresentationContext)
  };

  canvasManager.syncCanvasEntries({
    device: replacementDevice,
    canvases: [canvas],
    useDevicePixels: true
  });

  expect(destroyPresentationContext).toHaveBeenCalledOnce();
  expect(replacementDevice.createPresentationContext).toHaveBeenCalledOnce();
  expect(canvasManager.targets['deck-test-device-canvas'].presentationContext).toBe(
    replacementPresentationContext
  );

  finalizeOwnedDeck(deck);
  canvas.remove();
});

webglTest('Deck#multi-canvas isolates shared event roots', async () => {
  const eventRoot = document.createElement('div');
  eventRoot.className = 'deck-events-root';
  document.body.appendChild(eventRoot);

  const canvasA = document.createElement('canvas');
  canvasA.id = 'deck-test-shared-event-root-a';
  canvasA.width = 64;
  canvasA.height = 64;
  eventRoot.appendChild(canvasA);

  const canvasB = document.createElement('canvas');
  canvasB.id = 'deck-test-shared-event-root-b';
  canvasB.width = 64;
  canvasB.height = 64;
  eventRoot.appendChild(canvasB);

  const deck = new Deck({
    width: 64,
    height: 64,
    _canvases: [canvasA, canvasB],
    initialViewState: {
      left: {longitude: 0, latitude: 0, zoom: 1},
      right: {longitude: 0, latitude: 0, zoom: 1}
    },
    views: [
      new MapView({id: 'left', canvasId: canvasA.id}),
      new MapView({id: 'right', canvasId: canvasB.id})
    ],
    layers: []
  });

  await waitForRender(deck);

  expect(deck.getEventManager('left')?.getElement()).toBe(canvasA);
  expect(deck.getEventManager('right')?.getElement()).toBe(canvasB);

  finalizeOwnedDeck(deck);
  eventRoot.remove();
});

test('Deck#multi-canvas configuration', () => {
  expect(
    () =>
      new Deck({
        canvas: document.createElement('canvas'),
        _canvases: [],
        layers: []
      })
  ).toThrow();
});

webglTest('Deck#multi-canvas picking routes by canvas', async () => {
  const canvasA = document.createElement('canvas');
  canvasA.id = 'deck-test-pick-canvas-a';
  canvasA.width = 64;
  canvasA.height = 64;
  canvasA.style.width = '64px';
  canvasA.style.height = '64px';
  document.body.appendChild(canvasA);

  const canvasB = document.createElement('canvas');
  canvasB.id = 'deck-test-pick-canvas-b';
  canvasB.width = 32;
  canvasB.height = 48;
  canvasB.style.width = '32px';
  canvasB.style.height = '48px';
  document.body.appendChild(canvasB);

  const deck = new Deck({
    width: 64,
    height: 64,
    _canvases: [canvasA, canvasB],
    initialViewState: {
      left: {longitude: 0, latitude: 0, zoom: 10},
      right: {longitude: 10, latitude: 10, zoom: 10}
    },
    views: [
      new MapView({id: 'left', canvasId: 'deck-test-pick-canvas-a'}),
      new MapView({id: 'right', canvasId: 'deck-test-pick-canvas-b'})
    ],
    layers: []
  });

  await waitForRender(deck);

  const syncCalls: any[] = [];
  const asyncCalls: any[] = [];
  const rectCalls: any[] = [];

  // @ts-expect-error test override
  deck.deckPicker.pickObject = opts => {
    syncCalls.push(opts);
    return createPointPickResult({
      layer: {id: opts.canvasId === 'deck-test-pick-canvas-b' ? 'right-layer' : 'left-layer'}
    });
  };
  // @ts-expect-error test override
  deck.deckPicker.pickObjectAsync = opts => {
    asyncCalls.push(opts);
    return Promise.resolve(
      createPointPickResult({
        layer: {id: opts.canvasId === 'deck-test-pick-canvas-b' ? 'right-layer' : 'left-layer'}
      })
    );
  };
  // @ts-expect-error test override
  deck.deckPicker.pickObjects = opts => {
    rectCalls.push(opts);
    return [
      createPickingInfo({
        layer: {id: opts.canvasId === 'deck-test-pick-canvas-b' ? 'right-layer' : 'left-layer'}
      })
    ];
  };

  expect(deck.pickObject({x: 32, y: 32})?.layer?.id).toBe('left-layer');
  expect(syncCalls[0].canvasId).toBe('deck-test-pick-canvas-a');
  expect(syncCalls[0].viewports.map(viewport => viewport.id)).toEqual(['left']);

  expect(deck.pickObject({x: 16, y: 24, canvasId: 'deck-test-pick-canvas-b'})?.layer?.id).toBe(
    'right-layer'
  );
  expect(syncCalls[1].canvasId).toBe('deck-test-pick-canvas-b');
  expect(syncCalls[1].viewports.map(viewport => viewport.id)).toEqual(['right']);

  expect(
    (await deck.pickObjectAsync({x: 16, y: 24, canvasId: 'deck-test-pick-canvas-b'}))?.layer?.id
  ).toBe('right-layer');
  expect(asyncCalls[0].canvasId).toBe('deck-test-pick-canvas-b');
  expect(asyncCalls[0].viewports.map(viewport => viewport.id)).toEqual(['right']);

  expect(
    deck.pickObjects({x: 16, y: 24, width: 1, height: 1, canvasId: 'deck-test-pick-canvas-b'})[0]
      ?.layer?.id
  ).toBe('right-layer');
  expect(rectCalls[0].canvasId).toBe('deck-test-pick-canvas-b');
  expect(rectCalls[0].viewports.map(viewport => viewport.id)).toEqual(['right']);

  finalizeOwnedDeck(deck);
  canvasA.remove();
  canvasB.remove();
});

webglTest('Deck#multi-canvas mode cannot be changed', async () => {
  const deck = new Deck({
    device,
    width: 64,
    height: 64,
    initialViewState: {longitude: 0, latitude: 0, zoom: 1},
    layers: []
  });

  await waitForRender(deck);

  expect(() => deck.setProps({_canvases: []})).toThrow();

  deck.finalize();
});

webglTest('Deck#multi-canvas clears orphaned canvases', async () => {
  const canvasA = document.createElement('canvas');
  canvasA.id = 'deck-test-orphan-canvas-a';
  canvasA.width = 64;
  canvasA.height = 64;
  document.body.appendChild(canvasA);

  const canvasB = document.createElement('canvas');
  canvasB.id = 'deck-test-orphan-canvas-b';
  canvasB.width = 64;
  canvasB.height = 64;
  document.body.appendChild(canvasB);

  const deck = new Deck({
    width: 64,
    height: 64,
    _canvases: [canvasA, canvasB],
    initialViewState: {
      left: {longitude: 0, latitude: 0, zoom: 1},
      right: {longitude: 10, latitude: 10, zoom: 1}
    },
    views: [
      new MapView({id: 'left', canvasId: 'deck-test-orphan-canvas-a'}),
      new MapView({id: 'right', canvasId: 'deck-test-orphan-canvas-b'})
    ],
    layers: []
  });

  await waitForRender(deck);

  // @ts-expect-error testing private state
  const targetA = deck._canvasManager.targets['deck-test-orphan-canvas-a'];
  // @ts-expect-error testing private state
  const targetB = deck._canvasManager.targets['deck-test-orphan-canvas-b'];
  const presentCalls = {a: 0, b: 0};
  const renderCalls: string[][] = [];
  const originalPresentA = targetA.presentationContext.present.bind(targetA.presentationContext);
  const originalPresentB = targetB.presentationContext.present.bind(targetB.presentationContext);
  const originalRenderLayers = deck.deckRenderer.renderLayers.bind(deck.deckRenderer);
  const beginRenderPass = vi.spyOn(deck.device!, 'beginRenderPass');

  targetA.presentationContext.present = () => {
    presentCalls.a++;
    originalPresentA();
  };
  targetB.presentationContext.present = () => {
    presentCalls.b++;
    originalPresentB();
  };
  // @ts-expect-error test override
  deck.deckRenderer.renderLayers = opts => {
    renderCalls.push(opts.viewports.map(viewport => viewport.id));
    originalRenderLayers(opts);
  };

  deck.setProps({
    views: [new MapView({id: 'left', canvasId: 'deck-test-orphan-canvas-a'})]
  });
  await waitForRender(deck);

  expect(renderCalls).toEqual([['left'], []]);
  expect(presentCalls).toEqual({a: 1, b: 1});
  const orphanClearPass = beginRenderPass.mock.calls
    .map(([renderPass]) => renderPass)
    .find(
      renderPass => renderPass.framebuffer === targetB.presentationContext.getCurrentFramebuffer()
    );
  expect(orphanClearPass?.framebuffer, 'orphan canvas clears its own framebuffer').toBe(
    targetB.presentationContext.getCurrentFramebuffer()
  );
  expect(orphanClearPass?.clearColor, 'orphan canvas clears stale color').toEqual([0, 0, 0, 0]);
  expect(orphanClearPass?.clearDepth, 'orphan canvas clears stale depth').toBe(1);
  beginRenderPass.mockRestore();

  finalizeOwnedDeck(deck);
  canvasA.remove();
  canvasB.remove();
});

test('Deck#async picking', async () => {
  const deck = new Deck({
    device,
    width: 1,
    height: 1,

    viewState: {
      longitude: 0,
      latitude: 0,
      zoom: 12
    },

    layers: [
      new ScatterplotLayer({
        data: [{position: [0, 0]}, {position: [0, 0]}],
        radiusMinPixels: 100,
        pickable: true
      })
    ],
    onAfterRender: () => {}
  });

  await waitForRender(deck);
  expect(true, 'Deck rendered').toBe(true);

  const info = await deck.pickObjectAsync({x: 0, y: 0});
  expect(info && info.index, 'Async picked object').toBe(1);

  const rectInfos = await deck.pickObjectsAsync({x: 0, y: 0, width: 1, height: 1});
  expect(rectInfos.length, 'Async picked objects').toBe(1);

  deck.finalize();
});

webglTest('Deck#explicit sync picking unaffected by pickAsync', async () => {
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    pickAsync: 'async',
    viewState: {
      longitude: 0,
      latitude: 0,
      zoom: 12
    },
    layers: [
      new ScatterplotLayer({
        data: [{position: [0, 0]}, {position: [0, 0]}],
        radiusMinPixels: 100,
        pickable: true
      })
    ]
  });

  await waitForRender(deck);

  const info = deck.pickObject({x: 0, y: 0});
  expect(info && info.index, 'Explicit sync picking still uses the sync API').toBe(1);

  deck.finalize();
});

test('Deck#does not expose pickMultipleObjectsAsync', async () => {
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    layers: []
  });

  await waitForRender(deck);

  expect('pickMultipleObjectsAsync' in deck, 'Async deep-pick API is removed from Deck').toBe(
    false
  );

  deck.finalize();
});

webglTest('Deck#internal hover uses sync picking on WebGL auto mode', async () => {
  const hovered: number[] = [];
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    pickAsync: 'auto',
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    layers: [],
    onHover: info => hovered.push(info.index)
  });

  await waitForRender(deck);

  let syncCalls = 0;
  let asyncCalls = 0;

  // @ts-expect-error testing private method override
  deck._pick = () => {
    syncCalls++;
    return createPointPickResult({index: 2});
  };
  // @ts-expect-error testing private method override
  deck._pickAsync = () => {
    asyncCalls++;
    return Promise.resolve(createPointPickResult({index: 3}));
  };

  // @ts-expect-error testing private state injection
  deck._pickRequest = {
    mode: 'hover',
    x: 0,
    y: 0,
    radius: 0,
    event: {type: 'pointermove', offsetCenter: {x: 0, y: 0}}
  };

  // @ts-expect-error testing private method access
  deck._pickAndCallback();

  expect(syncCalls, 'sync internal picker is used').toBe(1);
  expect(asyncCalls, 'async internal picker is not used').toBe(0);
  expect(hovered, 'hover callback fires immediately with sync picking').toEqual([2]);

  deck.finalize();
});

test('Deck#async hover ignores stale results', async () => {
  const hovered: number[] = [];
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    pickAsync: 'async',
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    layers: [],
    onHover: info => hovered.push(info.index)
  });

  await waitForRender(deck);

  const firstPick = createDeferred<ReturnType<typeof createPointPickResult>>();
  const secondPick = createDeferred<ReturnType<typeof createPointPickResult>>();
  let asyncCalls = 0;

  // @ts-expect-error testing private method override
  deck._pickAsync = () => {
    asyncCalls++;
    return asyncCalls === 1 ? firstPick.promise : secondPick.promise;
  };

  // @ts-expect-error testing private state injection
  deck._pickRequest = {
    mode: 'hover',
    x: 0,
    y: 0,
    radius: 0,
    event: {type: 'pointermove', offsetCenter: {x: 0, y: 0}}
  };
  // @ts-expect-error testing private method access
  deck._pickAndCallback();

  // @ts-expect-error testing private state injection
  deck._pickRequest = {
    mode: 'hover',
    x: 1,
    y: 1,
    radius: 0,
    event: {type: 'pointermove', offsetCenter: {x: 1, y: 1}}
  };
  // @ts-expect-error testing private method access
  deck._pickAndCallback();

  secondPick.resolve(createPointPickResult({index: 22}));
  await sleep(0);
  firstPick.resolve(createPointPickResult({index: 11}));
  await sleep(0);

  expect(hovered, 'stale hover result is ignored').toEqual([22]);

  deck.finalize();
});

test('Deck#async pointerdown delays click callback until picking resolves', async () => {
  const clicked: number[] = [];
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    pickAsync: 'async',
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    layers: [],
    onClick: info => clicked.push(info.index)
  });

  await waitForRender(deck);

  const pointerDownPick = createDeferred<ReturnType<typeof createPointPickResult>>();

  // @ts-expect-error testing private method override
  deck._pickAsync = () => pointerDownPick.promise;

  // @ts-expect-error testing private method access
  deck._onPointerDown({offsetCenter: {x: 0, y: 0}});
  // @ts-expect-error testing private method access
  deck._onEvent({type: 'click', offsetCenter: {x: 0, y: 0}});

  expect(clicked, 'click callback is deferred while pointerdown picking is pending').toEqual([]);

  pointerDownPick.resolve(createPointPickResult({index: 7}));
  await sleep(0);

  expect(clicked, 'click callback uses resolved pointerdown picking info').toEqual([7]);

  deck.finalize();
});

test('Deck#controller pickPosition returns null in async mode', async () => {
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    pickAsync: 'async',
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    layers: []
  });

  await waitForRender(deck);

  // @ts-expect-error testing private method access
  expect(
    deck._pickPositionForController(0, 0),
    'controllers degrade gracefully in async mode'
  ).toBe(null);

  deck.finalize();
});

test('Deck#pickAsync sync on WebGPU reports an error', async () => {
  const errors: Error[] = [];
  const deck = new Deck({
    device,
    width: 1,
    height: 1,
    viewState: {longitude: 0, latitude: 0, zoom: 12},
    layers: [],
    onError: error => errors.push(error)
  });

  await waitForRender(deck);

  // @ts-expect-error testing private device override
  const fakeDevice = Object.create(deck.device);
  Object.defineProperty(fakeDevice, 'type', {value: 'webgpu'});
  Object.defineProperty(deck, 'device', {value: fakeDevice});

  deck.setProps({pickAsync: 'sync'});

  expect(errors.length, 'invalid sync-on-WebGPU configuration is reported').toBe(1);
  expect(
    errors[0].message.includes('`pickAsync: "sync"`'),
    'error message explains the invalid config'
  ).toBe(true);

  deck.finalize();
});
test('Deck#auto view state', async () => {
  let onViewStateChangeCalled = 0;

  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      views: [
        new MapView({id: 'default'}),
        new MapView({id: 'map'}),
        new MapView({id: 'minimap', viewState: {id: 'map', zoom: 12, pitch: 0, bearing: 0}})
      ],

      initialViewState: {
        longitude: 0,
        latitude: 0,
        zoom: 12
      },

      onViewStateChange: ({viewId, viewState}) => {
        onViewStateChangeCalled++;
        if (viewId === 'default') {
          // block view state change from the default view
          return {longitude: 0, latitude: 0, zoom: 12};
        }
        // use default (a.k.a. viewState)
        return null;
      },

      onLoad: () => {
        try {
          deck._onViewStateChange({
            viewId: 'default',
            viewState: {longitude: 0, latitude: 0, zoom: 11}
          });
          expect(onViewStateChangeCalled, 'onViewStateChange is called').toBe(1);
          expect(deck.getViewports()[0].longitude, 'default view state should not change').toBe(0);

          deck._onViewStateChange({
            viewId: 'map',
            viewState: {longitude: 1, latitude: 1, zoom: 11}
          });
          expect(onViewStateChangeCalled, 'onViewStateChange is called').toBe(2);
          expect(deck.getViewports()[0].longitude, 'default view state should not change').toBe(0);
          expect(deck.getViewports()[1].longitude, 'map longitude is updated').toBe(1);
          expect(deck.getViewports()[1].zoom, 'map zoom is updated').toBe(11);
          expect(deck.getViewports()[2].longitude, 'minimap longitude is updated').toBe(1);
          expect(deck.getViewports()[2].zoom, 'minimap zoom should not change').toBe(12);

          deck._onViewStateChange({
            viewId: 'minimap',
            viewState: {longitude: 2, latitude: 2, zoom: 12}
          });
          expect(onViewStateChangeCalled, 'onViewStateChange is called').toBe(3);
          expect(deck.getViewports()[1].longitude, 'map state should not change').toBe(1);
          expect(deck.getViewports()[2].longitude, 'minimap state should not change').toBe(1);

          deck.setProps({viewState: {longitude: 3, latitude: 3, zoom: 12}});
          deck._onViewStateChange({
            viewId: 'map',
            viewState: {longitude: 1, latitude: 1, zoom: 11}
          });
          expect(
            deck.getViewports()[0].longitude,
            'external viewState should override internal'
          ).toBe(3);
          expect(
            deck.getViewports()[1].longitude,
            'external viewState should override internal'
          ).toBe(3);

          deck.finalize();
          resolve();
        } catch (error) {
          reject(error);
        }
      }
    });
  });
});

test('Deck#resourceManager', async () => {
  const layer1 = new ScatterplotLayer({
    id: 'scatterplot-global-data',
    data: 'deck://pins',
    getPosition: d => d.position
  });
  const layer2 = new ScatterplotLayer({
    id: 'scatterplot-shared-data-A',
    data: 'cities.json',
    getPosition: d => d.position
  });
  const layer3 = new ScatterplotLayer({
    id: 'scatterplot-shared-data-B',
    data: 'cities.json',
    getPosition: d => d.position
  });

  const deck = new Deck({
    device,
    width: 1,
    height: 1,

    viewState: {
      longitude: 0,
      latitude: 0,
      zoom: 0
    },

    layers: [layer1, layer2, layer3],

    onError: () => null
  });

  function update(props = {}) {
    return new Promise(resolve => {
      deck.setProps({
        ...props,
        onAfterRender: resolve
      });
    });
  }

  await update();
  // @ts-expect-error Accessing private member
  const {resourceManager} = deck.layerManager;
  expect(layer1.getNumInstances(), 'layer subscribes to global data resource').toBe(0);
  expect(resourceManager.contains('cities.json'), 'data url is cached').toBeTruthy();

  deck._addResources({
    pins: [{position: [1, 0, 0]}]
  });
  await update();
  expect(layer1.getNumInstances(), 'layer subscribes to global data resource').toBe(1);

  deck._addResources({
    pins: [{position: [1, 0, 0]}, {position: [0, 2, 0]}]
  });
  await update();
  expect(layer1.getNumInstances(), 'layer data is updated').toBe(2);

  await update({layers: []});
  await sleep(300);
  expect(resourceManager.contains('cities.json'), 'cached data is purged').toBeFalsy();

  deck._removeResources(['pins']);
  expect(resourceManager.contains('pins'), 'data resource is removed').toBeFalsy();

  deck.finalize();
});

test('Deck#getView with single view', async () => {
  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      views: new MapView({id: 'map'}),

      viewState: {
        longitude: 0,
        latitude: 0,
        zoom: 12
      },

      onLoad: () => {
        try {
          const mapView = deck.getView('map');
          expect(mapView, 'getView returns a view for valid id').toBeTruthy();
          expect(mapView?.id, 'getView returns the correct view').toBe('map');

          const unknownView = deck.getView('unknown');
          expect(unknownView, 'getView returns undefined for unknown id').toBeFalsy();

          deck.finalize();
          resolve();
        } catch (error) {
          reject(error);
        }
      }
    });
  });
});

test('Deck#getView with multiple views', async () => {
  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      views: [new MapView({id: 'map'}), new MapView({id: 'minimap'})],

      viewState: {
        longitude: 0,
        latitude: 0,
        zoom: 12
      },

      onLoad: () => {
        try {
          const mapView = deck.getView('map');
          expect(mapView, 'getView returns a view for valid id').toBeTruthy();
          expect(mapView?.id, 'getView returns the correct view').toBe('map');

          const minimapView = deck.getView('minimap');
          expect(minimapView, 'getView returns a view for second valid id').toBeTruthy();
          expect(minimapView?.id, 'getView returns the correct view').toBe('minimap');

          const unknownView = deck.getView('unknown');
          expect(unknownView, 'getView returns undefined for unknown id').toBeFalsy();

          deck.finalize();
          resolve();
        } catch (error) {
          reject(error);
        }
      }
    });
  });
});

test('Deck#props omitted are unchanged', async () => {
  const layer = new ScatterplotLayer({
    id: 'scatterplot-global-data',
    data: 'deck://pins',
    getPosition: d => d.position
  });

  const widget = new FullscreenWidget();

  // Initialize with widgets and layers.
  await new Promise<void>((resolve, reject) => {
    const deck = new Deck({
      device,
      width: 1,
      height: 1,

      viewState: {
        longitude: 0,
        latitude: 0,
        zoom: 0
      },

      layers: [layer],
      widgets: [widget],

      onLoad: () => {
        try {
          const {widgets, layers} = deck.props;
          expect(widgets && Array.isArray(widgets) && widgets.length, 'Widgets is set').toBe(1);
          expect(layers && Array.isArray(layers) && layers.length, 'Layers is set').toBe(1);

          // Render deck a second time without changing widget or layer props.
          deck.setProps({
            onAfterRender: () => {
              try {
                const {widgets: nextWidgets, layers: nextLayers} = deck.props;
                expect(
                  nextWidgets && Array.isArray(nextWidgets) && nextWidgets.length,
                  'Widgets remain set'
                ).toBe(1);
                expect(
                  nextLayers && Array.isArray(nextLayers) && nextLayers.length,
                  'Layers remain set'
                ).toBe(1);

                deck.finalize();
                resolve();
              } catch (error) {
                reject(error);
              }
            }
          });
        } catch (error) {
          reject(error);
        }
      }
    });
  });
});

webglTest.each([
  {name: 'Deck', DeckClass: Deck},
  {name: 'DeckGL', DeckClass: DeckGL}
])('$name#selective multi-canvas invalidations and callbacks', async ({DeckClass}) => {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const canvases = ['left', 'right'].map(id => {
    const canvas = document.createElement('canvas');
    canvas.id = `selective-${id}`;
    canvas.width = 64;
    canvas.height = 64;
    parent.appendChild(canvas);
    return canvas;
  });
  let viewState = {
    left: {longitude: 0, latitude: 0, zoom: 1},
    right: {longitude: 10, latitude: 10, zoom: 1}
  };
  const makeLayers = () =>
    ['left', 'right'].map(
      id =>
        new ScatterplotLayer({
          id: `points-${id}`,
          data: [{position: [0, 0]}],
          getPosition: d => d.position,
          getRadius: 100000,
          getFillColor: [255, 0, 0]
        })
    );
  const before = vi.fn();
  const after = vi.fn();
  const deck = new (DeckClass as typeof Deck)({
    ...(DeckClass === DeckGL ? {container: parent, canvas: null, map: false} : {}),
    parent,
    width: 64,
    height: 64,
    useDevicePixels: false,
    _canvases: canvases,
    _selectiveRedraw: true,
    _layerViewIds: {'points-left': 'left', 'points-right': 'right'},
    views: ['left', 'right'].map(id => new MapView({id, canvasId: `selective-${id}`})),
    viewState,
    layers: makeLayers(),
    layerFilter: ({layer, viewport}) => layer.id === `points-${viewport.id}`,
    onBeforeRender: before,
    onAfterRender: after
  });
  try {
    await waitForRender(deck);
    // Drive deterministic frames after resource initialization; no animation races.
    // @ts-expect-error testing private state
    deck.animationLoop.stop();
    // @ts-expect-error testing private method
    const frame = () => deck._onRenderFrame();
    for (let i = 0; i < 5; i++) frame();
    const presents = canvases.map(canvas => {
      // @ts-expect-error testing private state
      return vi.spyOn(deck._canvasManager.targets[canvas.id].presentationContext, 'present');
    });
    // @ts-expect-error testing private state
    const widgetManager: WidgetManager = deck.widgetManager!;
    const widgets = vi.spyOn(widgetManager, 'onRedraw');
    const ownerAdds = vi.spyOn(RedrawScope.prototype, 'add');
    const reset = () => {
      presents.forEach(spy => spy.mockClear());
      before.mockClear();
      after.mockClear();
      widgets.mockClear();
      ownerAdds.mockClear();
    };
    const pan = () => {
      viewState = {
        ...viewState,
        right: {...viewState.right, longitude: viewState.right.longitude + 1}
      };
      deck.setProps({viewState});
    };
    reset();
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([0, 1]);
    expect(ownerAdds).toHaveBeenCalled();
    expect(before).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(widgets.mock.calls[0][0].viewports.map(viewport => viewport.id)).toEqual([
      'left',
      'right'
    ]);

    // Enabling tracking cannot hide camera changes queued while tracking was disabled.
    deck.setProps({_selectiveRedraw: false});
    frame();
    reset();
    viewState = {...viewState, left: {...viewState.left, longitude: 5}};
    deck.setProps({viewState});
    deck.setProps({_selectiveRedraw: true});
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
    frame();
    reset();
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([0, 1]);

    // Disabling tracking inside a callback must invalidate the already selected target.
    const originalViewState = viewState;
    for (const [changeLayers, reenable] of [
      [false, false],
      [true, false],
      [true, true]
    ]) {
      reset();
      before.mockImplementationOnce(() => {
        deck.setProps({
          _selectiveRedraw: false,
          ...(changeLayers ? {layers: makeLayers()} : {})
        });
        if (reenable) deck.setProps({_selectiveRedraw: true});
      });
      pan();
      frame();
      expect.soft(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
      frame();
      deck.setProps({_selectiveRedraw: true});
      frame();
      reset();
      pan();
      frame();
      expect(presents.map(spy => spy.mock.calls.length)).toEqual([0, 1]);
    }

    viewState = originalViewState;
    deck.setProps({viewState});
    frame();

    // Background state arrival must survive an unrelated camera update.
    reset();
    // @ts-expect-error testing private state
    deck.layerManager.getLayers()[0].setState({loaded: true});
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);

    reset();
    before.mockImplementationOnce(() => {
      // @ts-expect-error testing private state
      deck.layerManager.getLayers()[0].setState({arrivedDuringCallback: true});
    });
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
    frame();

    reset();
    before.mockImplementationOnce(() => deck.setProps({getCursor: () => 'wait'}));
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
    frame();

    reset();
    pan();
    deck.redraw('explicit global');
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
    reset();
    pan();
    deck.setProps({layers: makeLayers()});
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);

    reset();
    viewState = {
      left: {...viewState.left, longitude: 1},
      right: {...viewState.right, longitude: 20}
    };
    deck.setProps({viewState});
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);

    deck.setProps({_layerViewIds: {'points-right': 'right'}});
    frame();
    reset();
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);

    deck.setProps({_selectiveRedraw: false});
    frame();
    reset();
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);

    expect(ownerAdds).not.toHaveBeenCalled();

    // Two independently named views may share one camera state key.
    deck.setProps({
      _selectiveRedraw: true,
      _layerViewIds: {'points-left': 'left', 'points-right': 'right'},
      views: [
        new MapView({id: 'left', canvasId: canvases[0].id}),
        new MapView({id: 'right', canvasId: canvases[1].id, viewState: 'left'})
      ]
    });
    frame();
    reset();
    viewState = {...viewState, left: {...viewState.left, longitude: 15}};
    deck.setProps({viewState});
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);

    deck.setProps({
      views: ['left', 'right'].map(id => new MapView({id, canvasId: `selective-${id}`}))
    });
    deck._addDefaultEffect({
      id: 'shared-effect',
      props: {},
      setup() {},
      cleanup() {},
      preRender() {}
    });
    frame();
    reset();
    pan();
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
  } finally {
    vi.restoreAllMocks();
    finalizeOwnedDeck(deck);
    parent.remove();
  }
});

webglTest(
  'Deck#late tile arrival during another canvas pan preserves rendered contents',
  async () => {
    const parent = document.createElement('div');
    document.body.appendChild(parent);
    const canvases = ['late-left', 'late-right'].map(id => {
      const canvas = document.createElement('canvas');
      canvas.id = id;
      canvas.width = 64;
      canvas.height = 64;
      parent.appendChild(canvas);
      return canvas;
    });
    const delayed = createDeferred<{position: number[]}[]>();
    let requested = false;
    const tileLayer = new TileLayer({
      id: 'late-tiles',
      maxRequests: 0,
      minZoom: 0,
      maxZoom: 0,
      getTileData: () => {
        requested = true;
        return delayed.promise;
      },
      renderSubLayers: props =>
        new ScatterplotLayer(props, {
          getPosition: d => d.position,
          getRadius: 2000000,
          getFillColor: [255, 0, 0]
        })
    });
    let viewState = {
      'late-left': {longitude: 0, latitude: 0, zoom: 0},
      'late-right': {longitude: 10, latitude: 10, zoom: 0}
    };
    const deck = new Deck({
      parent,
      width: 64,
      height: 64,
      useDevicePixels: false,
      _canvases: canvases,
      _selectiveRedraw: true,
      _layerViewIds: {'late-tiles': 'late-left', 'right-points': 'late-right'},
      views: canvases.map(canvas => new MapView({id: canvas.id, canvasId: canvas.id})),
      viewState,
      layers: [
        tileLayer,
        new ScatterplotLayer({
          id: 'right-points',
          data: [{position: [10, 10]}],
          getPosition: d => d.position,
          getRadius: 2000000,
          getFillColor: [0, 255, 0]
        })
      ],
      layerFilter: ({layer, viewport}) => {
        while (layer.parent) layer = layer.parent;
        return viewport.id === (layer.id === 'late-tiles' ? 'late-left' : 'late-right');
      }
    });
    const pixels = (canvas: HTMLCanvasElement) => {
      const copy = document.createElement('canvas');
      copy.width = canvas.width;
      copy.height = canvas.height;
      const context = copy.getContext('2d')!;
      context.drawImage(canvas, 0, 0);
      return Array.from(context.getImageData(0, 0, copy.width, copy.height).data);
    };
    try {
      await waitForRender(deck);
      // @ts-expect-error deterministic manual frames
      deck.animationLoop.stop();
      // @ts-expect-error testing frame lifecycle
      const frame = () => deck._onRenderFrame();
      for (let i = 0; i < 5; i++) frame();
      expect(
        requested,
        JSON.stringify({
          selected: tileLayer.state.tileset?.selectedTiles?.map(t => t.index),
          viewports: deck.getViewports().map(v => ({
            id: v.id,
            width: v.width,
            height: v.height,
            zoom: (v as WebMercatorViewport).zoom
          })),
          state: Boolean(tileLayer.internalState)
        })
      ).toBe(true);
      expect(tileLayer.isLoaded).toBe(false);
      const emptyLeft = pixels(canvases[0]);
      const presents = canvases.map(canvas =>
        vi.spyOn(deck.getCanvasContext(canvas.id) as PresentationContext, 'present')
      );
      viewState = {...viewState, 'late-right': {...viewState['late-right'], longitude: 11}};
      deck.setProps({viewState});
      frame();
      expect(presents.map(spy => spy.mock.calls.length)).toEqual([0, 1]);
      presents.forEach(spy => spy.mockClear());

      delayed.resolve([{position: [0, 0]}]);
      await sleep(0);
      viewState = {...viewState, 'late-right': {...viewState['late-right'], longitude: 12}};
      deck.setProps({viewState});
      frame();
      expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 1]);
      for (let i = 0; i < 4; i++) {
        await sleep(0);
        frame();
      }
      expect(tileLayer.isLoaded).toBe(true);
      const selectivePixels = canvases.map(pixels);
      expect(selectivePixels[0]).not.toEqual(emptyLeft);
      const center = (32 * 64 + 32) * 4;
      expect(selectivePixels[0][center]).toBeGreaterThan(200);
      expect(selectivePixels[1][center + 1]).toBeGreaterThan(200);
      expect(
        deck.getViewports().map(viewport => (viewport as WebMercatorViewport).longitude)
      ).toEqual([0, 12]);

      // Compare every pixel against the stock complete presentation loop at the same cameras.
      deck.setProps({_selectiveRedraw: false});
      frame();
      expect(canvases.map(pixels)).toEqual(selectivePixels);
    } finally {
      vi.restoreAllMocks();
      finalizeOwnedDeck(deck);
      parent.remove();
    }
  }
);

webglTest(
  'Deck#selective owned device is released when finalized before async readiness',
  async () => {
    const canvas = document.createElement('canvas');
    canvas.id = 'late-owned-device';
    document.body.appendChild(canvas);
    const gate = createDeferred<void>();
    const created = createDeferred<Device>();
    const originalCreate = luma.createDevice.bind(luma);
    const create = vi.spyOn(luma, 'createDevice').mockImplementationOnce(async props => {
      const ownedDevice = await originalCreate(props);
      created.resolve(ownedDevice);
      await gate.promise;
      return ownedDevice;
    });
    const onLoad = vi.fn();
    const deck = new Deck({
      _canvases: [canvas],
      _selectiveRedraw: true,
      width: 64,
      height: 64,
      onLoad,
      views: [new MapView({id: canvas.id, canvasId: canvas.id})],
      layers: []
    });
    try {
      deck.finalize();
      const ownedDevice = await created.promise;
      const destroy = vi.spyOn(ownedDevice, 'destroy');
      expect(ownedDevice.isLost).toBe(false);
      gate.resolve();
      await vi.waitUntil(() => ownedDevice.isLost);
      expect(destroy).toHaveBeenCalledTimes(1);
      expect(onLoad).not.toHaveBeenCalled();
    } finally {
      gate.resolve();
      create.mockRestore();
      canvas.remove();
    }

    const externalCanvas = document.createElement('canvas');
    externalCanvas.id = 'external-device';
    document.body.appendChild(externalCanvas);
    const externalDevice = await originalCreate({
      type: 'webgl',
      adapters: [webgl2Adapter],
      createCanvasContext: {canvas: new OffscreenCanvas(64, 64)}
    });
    const destroyExternal = vi.spyOn(externalDevice, 'destroy');
    const external = new Deck({
      device: externalDevice,
      _canvases: [externalCanvas],
      _selectiveRedraw: true
    });
    external.finalize();
    await sleep(0);
    expect(destroyExternal).not.toHaveBeenCalled();
    expect(externalDevice.isLost).toBe(false);
    destroyExternal.mockRestore();
    externalDevice.loseDevice();
    externalDevice.destroy();
    externalCanvas.remove();
  }
);

webglTest('Deck#settled cached tile visibility only presents its owning canvas', async () => {
  const parent = document.createElement('div');
  document.body.appendChild(parent);
  const canvases = ['cached-left', 'cached-right'].map(id => {
    const canvas = document.createElement('canvas');
    canvas.id = id;
    canvas.style.width = '64px';
    canvas.style.height = '64px';
    parent.appendChild(canvas);
    return canvas;
  });
  const getTileData = vi.fn((tile: Parameters<TileLayer['getTileData']>[0]) => {
    const {bbox, index} = tile;
    if (!('west' in bbox)) throw new Error('Expected geographic tile bounds');
    const points: {position: number[]; color: number[]}[] = [];
    for (let longitude = -60; longitude <= 60; longitude += 5) {
      for (let latitude = -10; latitude <= 10; latitude += 5) {
        if (
          longitude >= bbox.west &&
          longitude < bbox.east &&
          latitude >= bbox.south &&
          latitude < bbox.north
        ) {
          points.push({
            position: [longitude, latitude],
            color: index.x ? [0, 0, 255] : [255, 0, 0]
          });
        }
      }
    }
    return Promise.resolve(points);
  });
  const tileLayer = new TileLayer({
    id: 'cached-tiles',
    minZoom: 1,
    maxZoom: 1,
    maxRequests: 0,
    maxCacheSize: 16,
    getTileData,
    renderSubLayers: props =>
      new ScatterplotLayer(props, {
        getPosition: d => d.position,
        getFillColor: d => d.color,
        getRadius: 200000
      })
  });
  let viewState = {
    left: {longitude: 0, latitude: 0, zoom: 1},
    right: {longitude: 10, latitude: 10, zoom: 1}
  };
  const deck = new Deck({
    parent,
    width: 64,
    height: 64,
    useDevicePixels: false,
    deviceProps: {type: 'webgl'},
    _canvases: canvases,
    _selectiveRedraw: true,
    _layerViewIds: {'cached-tiles': 'left', 'cached-right-points': 'right'},
    views: [
      new MapView({id: 'left', canvasId: canvases[0].id}),
      new MapView({id: 'right', canvasId: canvases[1].id})
    ],
    viewState,
    layers: [
      tileLayer,
      new ScatterplotLayer({
        id: 'cached-right-points',
        data: [{position: [10, 10]}],
        getPosition: d => d.position,
        getFillColor: [0, 255, 0],
        getRadius: 2000000
      })
    ],
    layerFilter: ({layer, viewport}) => {
      while (layer.parent) layer = layer.parent;
      return viewport.id === (layer.id === 'cached-tiles' ? 'left' : 'right');
    }
  });
  const pixels = (canvas: HTMLCanvasElement) =>
    Array.from(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data);
  const visibleTiles = () =>
    tileLayer.state
      .tileset!.tiles.filter(tile => tile.isVisible)
      .map(tile => tile.id)
      .sort();
  try {
    await waitForRender(deck);
    // @ts-expect-error deterministic manual frames
    deck.animationLoop.stop();
    // @ts-expect-error exercise normal frame lifecycle
    const frame = () => deck._onRenderFrame();
    await expect
      .poll(() => {
        frame();
        deck.redraw('initial resource readiness');
        const image = pixels(canvases[0]);
        return (
          tileLayer.isLoaded &&
          image.some((value, index) => index % 4 === 0 && value > 200) &&
          image.some((value, index) => index % 4 === 2 && value > 200)
        );
      })
      .toBe(true);
    for (let i = 0; i < 5; i++) frame();
    const beforeVisibility = visibleTiles();
    expect(beforeVisibility).toHaveLength(4);
    const requests = getTileData.mock.calls.length;
    const beforePixels = canvases.map(pixels);
    const presents = canvases.map(canvas =>
      vi.spyOn(
        deck.getCanvasContext(
          canvas.id === 'cached-left' ? 'left' : 'right'
        ) as PresentationContext,
        'present'
      )
    );
    viewState = {...viewState, left: {...viewState.left, longitude: 45}};
    deck.setProps({viewState});
    frame();
    expect(presents.map(spy => spy.mock.calls.length)).toEqual([1, 0]);
    for (let i = 0; i < 4; i++) frame();
    expect(presents[1]).not.toHaveBeenCalled();
    expect(getTileData).toHaveBeenCalledTimes(requests);
    expect(tileLayer.isLoaded).toBe(true);
    expect(visibleTiles()).toHaveLength(2);
    expect(visibleTiles()).not.toEqual(beforeVisibility);
    const selectivePixels = canvases.map(pixels);
    expect(selectivePixels[0]).not.toEqual(beforePixels[0]);
    expect(selectivePixels[1]).toEqual(beforePixels[1]);
    deck.redraw('full redraw pixel comparison');
    expect(canvases.map(pixels)).toEqual(selectivePixels);
  } finally {
    vi.restoreAllMocks();
    finalizeOwnedDeck(deck);
    parent.remove();
  }
});
