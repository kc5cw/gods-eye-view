import test from 'node:test';
import assert from 'node:assert/strict';
import * as Cesium from 'cesium';
import { getSatelliteCoverage } from './satelliteCoverage.js';
const entry = { OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: 25544, EPOCH: new Date().toISOString().replace('Z', ''), MEAN_MOTION: 15.49, ECCENTRICITY: .0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 140, ARG_OF_PERICENTER: 100, MEAN_ANOMALY: 230, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 50000, BSTAR: .0001, MEAN_MOTION_DOT: .0001, MEAN_MOTION_DDOT: 0 };
test('coverage updates reuse ring entities and clear releases overlays/timer', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ satellites: [entry], source: 'test', sourceUrl: 'https://celestrak.org' }) });
  const viewer = { entities: new Cesium.EntityCollection(), scene: { requestRender() {} } };
  const coverage = getSatelliteCoverage(viewer);
  try {
    const result = await coverage.show({ satellite: 'ISS' }); assert.equal(result.count, 1);
    const first = coverage.footprints[0], total = viewer.entities.values.length;
    assert.equal(first.polyline.clampToGround.getValue(), false);
    assert.equal(first.polyline.positions.isConstant, false);
    assert.equal(first.polyline.arcType.getValue(), Cesium.ArcType.NONE);
    const initialPosition = first.polyline.positions.getValue()[0];
    assert.ok(Math.abs(Cesium.Cartographic.fromCartesian(initialPosition).height - 10000) < .01);
    for (let i = 0; i < 10; i++) coverage.update();
    assert.equal(coverage.footprints[0], first); assert.equal(viewer.entities.values.length, total);
    coverage.clear(); assert.equal(viewer.entities.values.length, 0);
  } finally { coverage.clear(); globalThis.fetch = originalFetch; }
});
test('clearing coverage cancels a pending catalog load before any overlay is added', async () => {
  const originalFetch = globalThis.fetch; let release;
  globalThis.fetch = () => new Promise(resolve => { release = resolve; });
  const viewer = { entities: new Cesium.EntityCollection(), scene: { requestRender() {} } };
  const coverage = getSatelliteCoverage(viewer);
  try {
    const pending = coverage.show({ satellite: 'ISS' }); coverage.clear();
    release({ ok: true, json: async () => ({ satellites: [entry] }) });
    assert.equal((await pending).cancelled, true); assert.equal(viewer.entities.values.length, 0);
  } finally { coverage.clear(); globalThis.fetch = originalFetch; }
});

test('automatic coverage refresh replaces elements in place, retains last-good data on failure, and pauses OFF', async t => {
  let current = { ...entry, EPOCH: new Date(Date.now() - 2 * 3600_000).toISOString() }, fail = false, calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++; if (fail) throw new Error('offline');
    return { ok: true, json: async () => ({ satellites: [current], group: 'amateur', orbitFetchedAt: Date.now() }) };
  });
  const viewer = { entities: new Cesium.EntityCollection(), scene: { requestRender() {} } }, coverage = getSatelliteCoverage(viewer);
  try {
    await coverage.show({ satellite: 'ISS' });
    const point = coverage.records[0].point, epoch = coverage.records[0].epochMs;
    current = { ...entry, EPOCH: new Date(Date.now() - 3600_000).toISOString() };
    await coverage.refresh(true);
    assert.ok(coverage.records[0].epochMs > epoch);
    assert.equal(coverage.records[0].point, point, 'no camera/selection or entity reset');
    assert.ok(coverage.records[0].previousSatrec);
    const fetchedAt = coverage.freshness.fetchedAt;
    fail = true; await coverage.refresh(true);
    assert.equal(coverage.freshness.fetchedAt, fetchedAt); assert.equal(coverage.freshness.stale, true);
    const count = calls; coverage.setVisible(false); await coverage.refresh(true);
    assert.equal(calls, count);
  } finally { coverage.clear(); }
});
