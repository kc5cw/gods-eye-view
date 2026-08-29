import assert from 'node:assert/strict';
import test from 'node:test';
import { MapStackController } from './mapStackController.js';
import { _resetRenderGovernorForTest } from './renderGovernor.js';

function eventHarness() {
  const listeners = new Set();
  return {
    addEventListener(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    raise(value) {
      for (const listener of [...listeners]) listener(value);
    },
    get size() {
      return listeners.size;
    },
  };
}

function fakeTileset() {
  return {
    show: true,
    tileVisible: eventHarness(),
    tileFailed: eventHarness(),
    statistics: { numberOfTilesWithContentReady: 0 },
  };
}

function fakeViewer() {
  const added = [];
  const removed = [];
  return {
    added,
    removed,
    scene: {
      globe: { show: true },
      primitives: {
        add(value) { added.push(value); return value; },
        remove(value) { removed.push(value); return true; },
      },
      requestRender() {},
    },
    imageryLayers: {
      add() {},
      remove() {},
    },
  };
}

test.afterEach(() => {
  _resetRenderGovernorForTest();
});

test('photoreal remains selectable when a factory can retry a failed startup', () => {
  const viewer = fakeViewer();
  const withoutRetry = new MapStackController(viewer);
  const withRetry = new MapStackController(viewer, { googleTilesetFactory: async () => fakeTileset() });

  assert.equal(withoutRetry.isStackAvailable('photoreal'), false);
  assert.equal(withRetry.isStackAvailable('photoreal'), true);
  assert.equal(withRetry.getActiveId(), 'osm');
});

test('a retry replaces the stale Google tileset instead of re-showing it', async () => {
  const viewer = fakeViewer();
  const stale = fakeTileset();
  const replacement = fakeTileset();
  const controller = new MapStackController(viewer, {
    googleTileset: stale,
    googleTilesetFactory: async () => replacement,
  });
  controller._switchGen = 4;
  controller._photorealFailed = true;

  await controller._replaceGoogleTileset(4);

  assert.equal(controller.googleTileset, replacement);
  assert.equal(stale.show, false);
  assert.deepEqual(viewer.removed, [stale]);
  assert.deepEqual(viewer.added, [replacement]);
  assert.equal(controller._photorealFailed, false);
});

test('two distinct visible tiles complete photoreal warmup', async () => {
  const viewer = fakeViewer();
  const tileset = fakeTileset();
  const controller = new MapStackController(viewer, {
    googleTileset: tileset,
    photorealWarmupMs: 30,
  });
  controller._switchGen = 1;
  controller._activeId = 'photoreal';
  let fallback = null;
  controller.setStack = async (id) => { fallback = id; };

  controller._startPhotorealWarmup(1);
  tileset.tileVisible.raise({ id: 1 });
  tileset.tileVisible.raise({ id: 2 });
  await new Promise((resolve) => setTimeout(resolve, 45));

  assert.equal(fallback, null);
  assert.equal(controller._photorealFailed, false);
  assert.equal(tileset.tileVisible.size, 0);
  assert.equal(tileset.tileFailed.size, 0);
});

test('a stalled root tile falls back to OSM rather than leaving a beige globe', async () => {
  const viewer = fakeViewer();
  const tileset = fakeTileset();
  const errors = [];
  const controller = new MapStackController(viewer, {
    googleTileset: tileset,
    photorealWarmupMs: 20,
    onError: (message) => errors.push(message),
  });
  controller._switchGen = 1;
  controller._activeId = 'photoreal';
  let fallback = null;
  controller.setStack = async (id) => { fallback = id; };

  controller._startPhotorealWarmup(1);
  tileset.tileVisible.raise({ id: 'coarse-root-only' });
  await new Promise((resolve) => setTimeout(resolve, 300));

  assert.equal(fallback, 'osm');
  assert.equal(tileset.show, false);
  assert.equal(controller._photorealFailed, true);
  assert.match(errors[0], /no detailed tiles arrived/);
});
