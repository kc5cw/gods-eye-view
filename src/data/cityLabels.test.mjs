import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  cityLabelZoomForHeight,
  createCityLabelsLayer,
  mergeCityRows,
  selectCityLabelRecords,
} from './cityLabels.js';

const rows = [
  ['Denver', -104.98596, 39.74113, 2313000, 3.7, 1, 1],
  ['Austin', -97.74472, 30.2689, 1161000, 5.1, 1, 1],
  ['Tiny Town', -104.8, 39.8, 1000, 10, 9, 0],
  ['Paris', 2.35, 48.86, 11000000, 1.7, 1, 2],
];

test('bundled Natural Earth pack is bounded and carries exact provenance', async () => {
  const file = new URL('./local_data/natural_earth/cities.json', import.meta.url);
  const raw = await readFile(file, 'utf8');
  const pack = JSON.parse(raw);
  assert.ok(raw.length < 350_000);
  assert.equal(pack.meta.commit, 'ca96624a56bd078437bca8184e78163e5039ad19');
  assert.equal(pack.meta.license, 'public domain');
  assert.equal(pack.cities.length, 7342);
  assert.deepEqual(
    pack.cities.find((row) => row[0] === 'Denver')?.slice(0, 3),
    ['Denver', -104.98596, 39.74113],
  );
  assert.ok(pack.cities.every((row) => String(row[0]).trim().length > 0));
});

test('bundled Census pack includes Castle Rock with current population rank', async () => {
  const file = new URL('./local_data/census/us_places.json', import.meta.url);
  const raw = await readFile(file, 'utf8');
  const pack = JSON.parse(raw);
  assert.ok(raw.length < 2_500_000);
  assert.equal(pack.cities.length, 32350);
  assert.deepEqual(pack.cities.find((row) => row[0] === 'Castle Rock' && row[7] === 'CO'), [
    'Castle Rock', -104.852922, 39.376194, 83815, 6.5, 7, 0, 'CO', '0812415',
  ]);
});

test('joined place packs prefer richer later rows without delaying display', () => {
  assert.deepEqual(mergeCityRows(
    [['Denver', -104.98, 39.74, 700000, 3.7, 1, 1]],
    [['Denver', -104.99, 39.75, 729000, 5.5, 2, 1, 'CO', '0820000']],
  ), [['Denver', -104.99, 39.75, 729000, 3.7, 2, 1, 'CO', '0820000']]);
});

test('label zoom increases as the camera approaches the ground', () => {
  assert.ok(cityLabelZoomForHeight(40_000) > cityLabelZoomForHeight(400_000));
  assert.ok(cityLabelZoomForHeight(400_000) > cityLabelZoomForHeight(4_000_000));
});

test('selection uses Natural Earth zoom and the current viewport without losing capitals', () => {
  const colorado = { west: -110, south: 36, east: -101, north: 42 };
  assert.deepEqual(
    selectCityLabelRecords(rows, { heightM: 400_000, rectangle: colorado }).map((city) => city.name),
    ['Denver'],
  );
  assert.deepEqual(
    selectCityLabelRecords(rows, { heightM: 20_000, rectangle: colorado }).map((city) => city.name),
    ['Denver', 'Tiny Town'],
  );
  assert.deepEqual(
    selectCityLabelRecords(rows, { heightM: 4_000_000, rectangle: null }).map((city) => city.name),
    ['Paris', 'Denver'],
  );
});

test('city layer publishes labels on enable, refreshes after camera movement and clears on disable', async () => {
  const calls = { entries: [], visible: [], cleared: 0 };
  let moveEnd = null;
  const viewer = {
    camera: {
      positionCartographic: { height: 400_000 },
      computeViewRectangle: () => null,
      moveEnd: { addEventListener(listener) { moveEnd = listener; return () => { moveEnd = null; }; } },
    },
    scene: { globe: { ellipsoid: {} } },
  };
  const layer = createCityLabelsLayer({
    loadCities: async () => rows,
    overlayHost: {
      setEntries: (_id, entries) => calls.entries.push(entries),
      setVisible: (_id, visible) => calls.visible.push(visible),
      clearSource: () => { calls.cleared++; },
    },
  });
  layer.init(viewer);
  await layer.enable();
  assert.deepEqual(calls.entries.at(-1).map((entry) => entry.title), ['Paris', 'Denver', 'Austin']);
  assert.equal(typeof moveEnd, 'function');
  moveEnd();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(calls.entries.length >= 2);
  layer.disable();
  assert.equal(moveEnd, null);
  assert.equal(calls.cleared, 1);
  assert.deepEqual(calls.visible, [false, true, false]);
});
