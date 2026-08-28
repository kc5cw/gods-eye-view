import test from 'node:test';
import assert from 'node:assert/strict';
import { coverageRadius, footprintRing, orbitRecord, subSatellitePoint, groundTrack, selectSatellites, EARTH_RADIUS_KM } from './satelliteCoverageMath.js';
import { geometryRings, splitDateline } from './geoMath.js';
const iss = { OBJECT_NAME: 'ISS (ZARYA)', NORAD_CAT_ID: 25544, EPOCH: '2026-08-27T12:00:00.000000', MEAN_MOTION: 15.49, ECCENTRICITY: .0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 140.5, ARG_OF_PERICENTER: 100, MEAN_ANOMALY: 230, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 50000, BSTAR: .0001, MEAN_MOTION_DOT: .0001, MEAN_MOTION_DDOT: 0 };
test('radio horizon matches spherical geometry and shrinks with elevation', () => {
  assert.ok(Math.abs(coverageRadius(400) - Math.acos(6371 / 6771)) < 1e-12);
  assert.ok(coverageRadius(400, 10) < coverageRadius(400));
  assert.ok(coverageRadius(400, 60) < coverageRadius(400, 10));
  assert.ok(coverageRadius(400, 90) < 1e-10);
  assert.throws(() => coverageRadius(-1)); assert.throws(() => coverageRadius(400, -1));
  assert.ok(coverageRadius(400) * EARTH_RADIUS_KM > 2000);
});
test('footprints close exactly and remain valid across poles/date line', () => {
  for (const [lon, lat] of [[179, 0], [-179, 70], [0, 89.99], [0, -89.99]]) {
    const ring = footprintRing(lon, lat, 400, 10);
    assert.deepEqual(ring[0], ring.at(-1));
    assert.ok(ring.every(p => p.every(Number.isFinite) && Math.abs(p[1]) <= 90));
    for (const line of splitDateline(ring)) for (let i = 1; i < line.length; i++) assert.ok(Math.abs(line[i][0] - line[i - 1][0]) <= 180);
  }
});
test('dateline crossing interpolates seam, invalid gaps never connect', () => {
  assert.deepEqual(splitDateline([[179, 0], [-179, 2]]), [[[179, 0], [180, 1]], [[-180, 1], [-179, 2]]]);
  assert.deepEqual(splitDateline([[0, 0], [1, 1], null, [2, 2], [3, 3]]), [[[0, 0], [1, 1]], [[2, 2], [3, 3]]]);
});
test('SGP4 ground projection moves in real time and refuses stale/invalid intervals', () => {
  const record = orbitRecord(iss), at = Date.parse(iss.EPOCH + 'Z');
  const p = subSatellitePoint(record, at), next = subSatellitePoint(record, at + 60_000);
  assert.ok(p[2] > 350 && p[2] < 500); assert.notDeepEqual(p, next);
  assert.equal(subSatellitePoint(record, at + 15 * 86400_000), null);
  assert.ok(groundTrack(record, at, at + 90 * 60_000).flat().length >= 90);
  assert.throws(() => groundTrack(record, at, at + 7 * 3600_000));
});
test('selection respects NORAD aliases, ambiguity and bounded amateur overview', () => {
  const entries = [iss, { OBJECT_NAME: 'SAUDISAT 1C', NORAD_CAT_ID: 27607 }, { OBJECT_NAME: 'TEST A', NORAD_CAT_ID: 123 }, { OBJECT_NAME: 'TEST B', NORAD_CAT_ID: 124 }];
  assert.equal(selectSatellites(entries, 'ISS')[0], iss);
  assert.equal(selectSatellites(entries, 'SO-50')[0].NORAD_CAT_ID, 27607);
  assert.equal(selectSatellites(entries, '27607')[0].NORAD_CAT_ID, 27607);
  assert.throws(() => selectSatellites(entries, 'TEST'), /Multiple/);
  assert.throws(() => selectSatellites(entries, ''), /Multiple|No satellite/);
  assert.equal(selectSatellites(entries, 'ham', 2).length, 2);
});
test('multipolygons preserve islands and holes and reject point/invalid outlines', () => {
  const ring = [[0, 0], [1, 0], [1, 1], [0, 0]];
  assert.equal(geometryRings({ type: 'MultiPolygon', coordinates: [[ring, ring], [ring]] }).length, 3);
  assert.throws(() => geometryRings({ type: 'Point', coordinates: [0, 0] }));
  assert.throws(() => geometryRings({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [2, 2]]] }));
});
