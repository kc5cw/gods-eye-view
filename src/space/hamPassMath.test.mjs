import test from 'node:test';
import assert from 'node:assert/strict';
import { predictHamPasses, lookAt, dopplerRadio, validateObserver, isSunlit } from './hamPassMath.js';
import { orbitRecord } from './satelliteCoverageMath.js';
import { jday, sunPos } from 'satellite.js';

// Synthetic, explicitly non-operational orbital fixture, not a current ISS TLE.
const orbit = { OBJECT_NAME: 'TEST ISS', NORAD_CAT_ID: 25544, EPOCH: '2026-08-27T12:00:00.000000', MEAN_MOTION: 15.49, ECCENTRICITY: .0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 140.5, ARG_OF_PERICENTER: 100, MEAN_ANOMALY: 230, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 50000, BSTAR: .0001, MEAN_MOTION_DOT: .0001, MEAN_MOTION_DDOT: 0 };
const station = { latitude: 39.7392, longitude: -104.9903, heightM: 1600 };
const radio = { category: 'fm', uplinkLow: 145990000, uplinkHigh: 145990000, downlinkLow: 437800000, downlinkHigh: 437800000 };
const satellite = { orbit, name: 'ISS', aliases: ['ISS'], noradId: '25544', radios: [radio], reports: [] };
const catalog = { satellites: [satellite], sources: [], warnings: [] };
const startAt = Date.parse('2026-08-27T12:00:00Z');
let baseline;
test('next ten passes are chronologically ordered with root-refined horizon/mask crossings', () => {
  baseline = predictHamPasses(catalog, station, { startAt });
  assert.equal(baseline.passes.length, 10);
  assert.equal(new Set(baseline.passes.map(p => p.peak.at)).size, 10);
  for (const [i, p] of baseline.passes.entries()) {
    assert.ok(p.aos.at < p.usefulStart.at && p.usefulStart.at < p.peak.at && p.peak.at < p.usefulEnd.at && p.usefulEnd.at < p.los.at);
    assert.ok(Math.abs(p.aos.elevation) < .05); assert.ok(Math.abs(p.los.elevation) < .05);
    assert.ok(Math.abs(p.usefulStart.elevation - 10) < .05); assert.ok(Math.abs(p.usefulEnd.elevation - 10) < .05);
    assert.ok(p.peak.elevation >= 10 && p.peak.elevation <= 90);
    assert.ok(p.aos.rangeRateKmS < 0); assert.ok(p.los.rangeRateKmS > 0);
    assert.ok(p.durationSeconds < 1800 && p.durationSeconds > 60);
    assert.ok(p.samples.every(s => s.azimuth >= 0 && s.azimuth < 360 && s.rangeKm > 0));
    if (i) assert.ok(p.usefulStart.at >= baseline.passes[i - 1].usefulStart.at);
  }
});
test('in-progress pass is retained but a completed pass is not', () => {
  const p = baseline.passes[0];
  const during = predictHamPasses(catalog, station, { startAt: p.peak.at, days: 1 });
  assert.equal(during.passes[0].ongoing, true); assert.ok(Math.abs(during.passes[0].peak.at - p.peak.at) < 1000);
  const after = predictHamPasses(catalog, station, { startAt: p.usefulEnd.at + 1000, days: 1 });
  assert.ok(after.passes.every(next => next.peak.at > p.peak.at));
});
test('Doppler sign is correct for uplink and downlink, including zero range rate', () => {
  const toward = dopplerRadio(radio, -7), away = dopplerRadio(radio, 7);
  assert.ok(toward.rxCenterHz > radio.downlinkLow && toward.txCenterHz < radio.uplinkLow);
  assert.ok(away.rxCenterHz < radio.downlinkLow && away.txCenterHz > radio.uplinkLow);
  assert.equal(dopplerRadio(radio, 0).rxShiftHz, 0);
  assert.equal(dopplerRadio(radio, 0).txShiftHz, 0);
  assert.throws(() => dopplerRadio(radio, NaN));
});
test('global ordering merges satellites; radio variants do not duplicate a pass', () => {
  const second = { ...satellite, noradId: '999', name: 'TEST TWO', aliases: ['TWO'], orbit: { ...orbit, NORAD_CAT_ID: 999, MEAN_ANOMALY: 180 }, radios: [radio, { ...radio, category: 'linear' }] };
  const plan = predictHamPasses({ ...catalog, satellites: [satellite, second] }, station, { startAt });
  assert.equal(plan.passes.length, 10); assert.equal(new Set(plan.passes.map(p => p.noradId)).size, 2);
  assert.equal(new Set(plan.passes.map(p => `${p.noradId}:${p.peak.at}`)).size, 10);
  const linear = predictHamPasses({ ...catalog, satellites: [satellite, second] }, station, { startAt, mode: 'linear', days: 1 });
  assert.ok(linear.passes.every(p => p.noradId === '999' && p.radios.length === 1));
});
test('sunlight constraint clips operating windows and rejects eclipse-only windows', () => {
  const plan = predictHamPasses({ ...catalog, satellites: [{ ...satellite, operating: { sunlightOnly: true } }] }, station, { startAt });
  for (const p of plan.passes) for (const w of p.operatingWindows) {
    assert.ok(w.start.at >= p.usefulStart.at - 1 && w.end.at <= p.usefulEnd.at + 1);
    assert.equal(lookAt(orbitRecord(orbit), (w.start.at + w.end.at) / 2, station).sunlit, true);
  }
  const sun = sunPos(jday(new Date(startAt))).rsun, n = Math.hypot(...sun);
  const pos = scale => ({ x: sun[0] / n * scale, y: sun[1] / n * scale, z: sun[2] / n * scale });
  assert.equal(isSunlit(pos(7000), startAt), true); assert.equal(isSunlit(pos(-7000), startAt), false);
});
test('bounds, stale elements, unreachable observers and GEO never invent passes', () => {
  assert.throws(() => validateObserver({ ...station, latitude: 91 }));
  assert.throws(() => predictHamPasses(catalog, station, { startAt, days: 8 }));
  assert.throws(() => predictHamPasses(catalog, station, { startAt, count: 11 }));
  assert.throws(() => predictHamPasses(catalog, station, { startAt, satellite: 'nonexistent' }));
  const stale = predictHamPasses(catalog, station, { startAt: startAt + 15 * 86400_000 });
  assert.equal(stale.passes.length, 0); assert.equal(stale.skipped.length, 1);
  const unreachable = predictHamPasses(catalog, { ...station, latitude: 89 }, { startAt, days: 1 });
  assert.equal(unreachable.passes.length, 0); assert.equal(unreachable.incomplete, true);
  const geo = predictHamPasses({ ...catalog, satellites: [{ ...satellite, orbit: { ...orbit, MEAN_MOTION: 1.0027 } }] }, station, { startAt });
  assert.equal(geo.passes.length, 0); assert.equal(geo.continuous.length, 1);
});
test('date-line observer and zero elevation mask produce finite predictions', () => {
  const plan = predictHamPasses(catalog, { ...station, latitude: -20, longitude: 179.99 }, { startAt, days: 2, minimumElevation: 0 });
  assert.ok(plan.passes.length > 0);
  for (const p of plan.passes) assert.equal(p.aos.at, p.usefulStart.at);
});
