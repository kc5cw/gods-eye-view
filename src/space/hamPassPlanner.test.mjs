import test from 'node:test';
import assert from 'node:assert/strict';
import { getHamPassPlanner, passSummary } from './hamPassPlanner.js';
import { normalizeHamArgs, preserveSpokenHamSatellite } from './hamToolArgs.js';

test('numeric strings from local models normalize narrowly without bypassing bounds', () => {
  assert.deepEqual(normalizeHamArgs({ passIndex: '2', minimumElevation: '10', latitude: '-39.5', reportedOnly: 'true' }), { passIndex: 2, minimumElevation: 10, latitude: -39.5, reportedOnly: true });
  assert.equal(normalizeHamArgs({ passIndex: '2junk' }).passIndex, '2junk');
  assert.equal(normalizeHamArgs({ passIndex: '' }).passIndex, '');
  const planner = getHamPassPlanner({}); planner.lastPlan = { passes: [] };
  assert.throws(() => planner.details(normalizeHamArgs({ passIndex: '11' }).passIndex), /1–10/);
});
test('explicit spoken satellite survives local-model omission without guessing exclusions or locations', () => {
  assert.equal(preserveSpokenHamSatellite({ satellite: 'all' }, 'Show the next 10, so 50 satellite passes over Denver.').satellite, 'SO-50');
  assert.equal(preserveSpokenHamSatellite({}, 'Next passes for R S forty four.').satellite, 'RS-44');
  assert.equal(preserveSpokenHamSatellite({ satellite: 'all' }, 'All passes except SO-50.').satellite, 'all');
  assert.equal(preserveSpokenHamSatellite({ satellite: 'all' }, 'Show SO-50 and ISS passes.').satellite, 'all');
  assert.deepEqual(preserveSpokenHamSatellite({}, 'Next passes over Denver.'), { address: 'Denver' });
  assert.deepEqual(preserveSpokenHamSatellite({ outline: 'Denver', latitude: 0, longitude: 0 }, 'Next passes over Denver, Colorado.'), { address: 'Denver, Colorado' });
  assert.deepEqual(preserveSpokenHamSatellite({ address: 'invented' }, 'Next FM passes for the area I outlined.'), { outline: 'latest', mode: 'fm' });
  assert.deepEqual(preserveSpokenHamSatellite({}, 'Next passes from latitude 39, longitude -104.'), {});
  assert.deepEqual(preserveSpokenHamSatellite({}, 'Next passes over my house.'), {});
});

test('planner requires an explicit station initially, never silently uses camera/home', async () => {
  const planner = getHamPassPlanner({});
  await assert.rejects(planner.resolveObserver({}, [], AbortSignal.timeout(1000)), /Where will you operate/);
  await assert.rejects(planner.resolveObserver({ latitude: 1 }, [], AbortSignal.timeout(1000)), /both latitude/);
  assert.throws(() => planner.details(), /No current pass plan/);
});
test('drawn area annotations become interior station choices, not camera positions', async () => {
  const planner = getHamPassPlanner({});
  const annotations = [{ type: 'area', id: 'test', label: 'My field', ring: [[0, 0], [2, 0], [2, 2], [0, 2]], anchor: { lon: 1, lat: 1 } }];
  assert.equal(planner.areas(annotations).length, 1);
  const station = await planner.resolveObserver({ outline: 'latest' }, annotations);
  assert.equal(station.kind, 'outline'); assert.equal(station.longitude, 1); assert.equal(station.latitude, 1);
  await assert.rejects(planner.resolveObserver({ outline: 'unknown' }, annotations), /Choose one/);
});
test('ambiguous address yields selectable candidates instead of guessing', async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [1, 2].map(lon => ({ geometry: { type: 'Point', coordinates: [lon, 3] }, properties: { name: 'Springfield' } })) }) });
  try {
    const planner = getHamPassPlanner({});
    await assert.rejects(planner.resolveObserver({ address: 'Springfield' }, []), error => error.choices?.length === 2);
  } finally { globalThis.fetch = saved; }
});
test('named address wins over unsolicited model coordinates', async () => {
  const saved = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ features: [{ geometry: { type: 'Point', coordinates: [-104.98, 39.73] }, properties: { name: 'Denver', state: 'Colorado' } }] }) });
  try { const p = await getHamPassPlanner({}).resolveObserver({ address: 'Denver, Colorado', latitude: 0, longitude: 0 }, []); assert.equal(p.longitude, -104.98); }
  finally { globalThis.fetch = saved; }
});
test('stale or invalid pass follow-ups fail without returning old contact data', () => {
  const planner = getHamPassPlanner({}); planner.lastPlan = { passes: [{ los: { at: Date.now() - 1000 } }] };
  assert.throws(() => planner.details(1), /ended/);
  assert.throws(() => planner.details(11), /1–10/);
  assert.throws(() => planner.details(2), /No such pass/);
});
test('voice summary preserves ten visible passes but sends only the nearest; numbered details remain available', () => {
  const at = Date.now() + 3600_000, point = { at, azimuth: 120, elevation: 30, sunlit: true };
  const pass = { name: 'SO-50', noradId: '27607', index: 1, operatingWindows: [{ start: point, end: { ...point, at: at + 300_000 }, seconds: 300 }], peak: point, radios: [], reports: [] };
  const plan = { observer: { kind: 'coordinates' }, generatedAt: Date.now(), searchedThrough: at + 86400_000, passes: Array.from({ length: 10 }, (_, i) => ({ ...pass, index: i + 1 })) };
  const summary = passSummary(plan);
  assert.equal(summary.count, 10); assert.equal(summary.passes.length, 1); assert.equal(summary.fullListShownInHamRadio, true);
  assert.match(summary.spokenSummary, /Verify the current operating mode/);
  assert.equal(passSummary(plan, 2).passes[0].index, 2);
});
