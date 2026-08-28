import test from 'node:test';
import assert from 'node:assert/strict';
import { json2satrec } from 'satellite.js';
import { elementEpoch, orbitalFreshness, ageText, orbitDisagreement, disagreementText, ORBIT_MAX_MS } from './orbitalFreshness.js';

const now = Date.parse('2026-08-28T00:00:00Z'), day = 86400_000;
test('a new download cannot disguise an old element epoch', () => {
  const result = orbitalFreshness({ epochs: [now - 4 * day], fetchedAt: now, lastAttemptAt: now }, now);
  assert.equal(result.warning, true); assert.equal(result.label, 'OLD ELEMENTS');
  assert.match(result.details, /4 d 0 h/); assert.match(result.details, /less than 1 min ago/);
  assert.match(result.accuracy, /cannot be reliably stated/);
});
test('cache freshness, unknown metadata, offline status, expiry and future epochs are distinct', () => {
  const input = { epochs: [now - day], fetchedAt: now - 60000 };
  assert.equal(orbitalFreshness(input, now).warning, false);
  assert.equal(orbitalFreshness(input, now, true).label, 'BROWSER OFFLINE');
  assert.equal(orbitalFreshness({ ...input, stale: true }, now).label, 'REFRESH UNAVAILABLE');
  assert.equal(orbitalFreshness({ ...input, fetchedAt: now - 3 * 3600_000 }, now).label, 'REFRESH DUE');
  assert.equal(orbitalFreshness({ epochs: [NaN] }, now).label, 'AGE UNKNOWN');
  assert.equal(orbitalFreshness({ epochs: [now - ORBIT_MAX_MS - 1] }, now).expired, true);
  assert.equal(orbitalFreshness({ epochs: [now + 2 * day] }, now).expired, true);
  assert.equal(ageText(null), 'unknown');
});
test('OMM epoch is UTC even without a suffix and matches legacy TLE epoch', () => {
  assert.equal(elementEpoch({ EPOCH: '2026-08-28T00:00:00' }), now);
  assert.equal(elementEpoch({ EPOCH: '2026-08-28T02:00:00+02:00' }), now);
  assert.equal(elementEpoch({ line1: '1 25544U 98067A   26240.00000000  .00000000  00000-0  00000-0 0  9999' }), now);
});
test('two-set position disagreement is measured, never advertised as an error bound', () => {
  const base = { NORAD_CAT_ID: 25544, EPOCH: '2026-08-27T00:00:00', MEAN_MOTION: 15.49, ECCENTRICITY: .0004, INCLINATION: 51.63, RA_OF_ASC_NODE: 140, ARG_OF_PERICENTER: 100, MEAN_ANOMALY: 230, BSTAR: .0001, MEAN_MOTION_DOT: .0001, MEAN_MOTION_DDOT: 0 };
  const a = json2satrec(base), b = json2satrec({ ...base, EPOCH: '2026-08-26T00:00:00', MEAN_ANOMALY: 235 });
  const km = orbitDisagreement(a, b, now);
  assert.ok(km > 0 && Number.isFinite(km));
  assert.match(disagreementText(km), /NOT actual error or an upper bound/);
  assert.equal(orbitDisagreement(a, a, now), null);
  assert.equal(orbitDisagreement(a, b, now + 30 * day), null);
  assert.match(disagreementText(null), /unknown/);
});
