import test from 'node:test';
import assert from 'node:assert/strict';
import * as Cesium from 'cesium';
import { getHamPassPlanner, passSummary } from './hamPassPlanner.js';
import { hamSpeechText } from './hamSpeech.js';

test('automatic pass refresh reuses the exact station, retains offline catalog age and pauses when OFF', async t => {
  const fetchedAt = Date.now() - 3600_000, requests = [];
  let fail = false, predictions = 0, updates = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    if (fail) throw new Error('offline');
    return { ok: true, json: async () => ({ satellites: [], orbitFreshness: { fetchedAt }, sources: [] }) };
  });
  const savedWorker = globalThis.Worker;
  globalThis.Worker = class {
    postMessage({ catalog, observer, options }) {
      predictions++;
      queueMicrotask(() => this.onmessage({ data: { result: {
        observer, passes: [], generatedAt: Date.now(), searchedThrough: Date.now() + 86400_000,
        orbitFreshness: { ...catalog.orbitFreshness, epochs: [Date.now() - 86400_000] }, sources: catalog.sources, minimumElevation: options.minimumElevation,
      } } }));
    }
    terminate() {}
  };
  t.after(() => { if (savedWorker === undefined) delete globalThis.Worker; else globalThis.Worker = savedWorker; });
  const viewer = { entities: new Cesium.EntityCollection(), scene: { requestRender() {} } }, planner = getHamPassPlanner(viewer);
  planner.onRefresh = () => updates++;
  try {
    await planner.plan({ latitude: 39.7392, longitude: -104.9903, heightM: 1600, satellite: 'SO-50' });
    const station = { ...planner.lastPlan.observer };
    await planner.refresh(true); assert.equal(updates, 1);
    assert.deepEqual(planner.lastPlan.observer, station);
    assert.ok(requests.every(url => url === '/api/space/ham/catalog'), 'no repeated geocoding or terrain requests');
    fail = true; await planner.refresh(true);
    assert.equal(planner.lastPlan.orbitFreshness.stale, true);
    assert.equal(planner.lastPlan.orbitFreshness.fetchedAt, fetchedAt);
    assert.match(planner.lastPlan.orbitFreshness.error, /offline/);
    const count = predictions; planner.setVisible(false); await planner.refresh(true); assert.equal(predictions, count);
  } finally { planner.destroy(); }
});
test('stale data warning reaches deterministic speech instead of being omitted by the model', () => {
  const now = Date.now(), point = { at: now + 3600_000, azimuth: 80, elevation: 30 };
  const plan = { observer: {}, generatedAt: now, searchedThrough: now + 86400_000,
    orbitFreshness: { fetchedAt: now - 4 * 86400_000, epochs: [now - 5 * 86400_000], stale: true },
    passes: [{ index: 1, name: 'SO-50', peak: point, operatingWindows: [{ start: point, end: point, seconds: 300 }], radios: [], reports: [] }] };
  const result = passSummary(plan);
  assert.match(hamSpeechText(result), /^Warning: refresh unavailable/);
  assert.match(hamSpeechText(result), /cannot be bounded/);
});
