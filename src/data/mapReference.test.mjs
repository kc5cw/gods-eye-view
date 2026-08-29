import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createMapReferenceLayer, selectMapReferenceLabels } from './mapReference.js';

const pack = {
  countries: [['United States of America', -100, 38, 1.7, 2, 340000000, [[[-110, 30], [-90, 30]]]]],
  states: [
    ['Colorado', 'United States of America', -105.5, 39, 4, 2, [[[-109, 37], [-102, 37]]]],
    ['Texas', 'United States of America', -99, 31, 4, 2, [[[-106, 26], [-93, 26]]]],
  ],
};

test('Natural Earth reference pack is compact, complete and pinned', async () => {
  const raw = await readFile(new URL('./local_data/natural_earth/map_reference.json', import.meta.url), 'utf8');
  const bundled = JSON.parse(raw);
  assert.ok(raw.length < 1_700_000);
  assert.equal(bundled.meta.commit, 'ca96624a56bd078437bca8184e78163e5039ad19');
  assert.equal(bundled.meta.license, 'public domain');
  assert.equal(bundled.countries.length, 240);
  assert.equal(bundled.states.length, 294);
  assert.ok(bundled.states.some((row) => row[0] === 'Colorado'));
  assert.ok([...bundled.countries, ...bundled.states].every((row) => row[6].every((path) => path.length >= 4)));
});

test('country labels precede state labels and states appear only at regional zoom', () => {
  assert.deepEqual(selectMapReferenceLabels(pack, { heightM: 8_000_000 }).map((row) => row.name), ['United States of America']);
  assert.deepEqual(
    selectMapReferenceLabels(pack, { heightM: 300_000, rectangle: { west: -110, south: 36, east: -95, north: 42 } }).map((row) => row.name),
    ['United States of America', 'Colorado'],
  );
});

test('map reference layer builds boundaries, refreshes labels and tears down cleanly', async () => {
  const calls = { entries: [], visible: [], removed: [], lineSets: [] };
  let moveEnd = null;
  const viewer = {
    camera: {
      positionCartographic: { height: 300_000 },
      computeViewRectangle: () => null,
      moveEnd: { addEventListener(listener) { moveEnd = listener; return () => { moveEnd = null; }; } },
    },
    scene: {
      globe: { ellipsoid: {} }, requestRender() {},
      primitives: { remove(value) { calls.removed.push(value); } },
    },
  };
  const layer = createMapReferenceLayer({
    loadPack: async () => pack,
    buildLines: (_viewer, rows) => { const lines = { rows, show: true }; calls.lineSets.push(lines); return lines; },
    overlayHost: {
      setEntries: (_id, entries) => calls.entries.push(entries),
      setVisible: (_id, visible) => calls.visible.push(visible),
      clearSource() {},
    },
  });
  layer.init(viewer);
  await layer.enable();
  assert.equal(calls.lineSets.length, 2);
  assert.deepEqual(calls.entries.at(-1).map((entry) => entry.title), ['United States of America', 'Colorado', 'Texas']);
  assert.equal(typeof moveEnd, 'function');
  layer.disable();
  assert.equal(moveEnd, null);
  assert.equal(calls.removed.length, 2);
  assert.deepEqual(calls.visible, [false, true, false]);
});
