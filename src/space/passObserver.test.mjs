import test from 'node:test';
import assert from 'node:assert/strict';
import { representativePoint, pointInArea, addressCandidates, chooseAddress, maidenhead, maidenheadCenter } from './passObserver.js';
const polygon = rings => ({ type: 'Polygon', coordinates: rings });
test('Maidenhead grid uses field, square and subsquare at global boundaries', () => {
  assert.equal(maidenhead(0, 0), 'JJ00aa');
  assert.equal(maidenhead(51.5, -0.12), 'IO91wm');
  assert.equal(maidenhead(39.7392, -104.9903), 'DM79mr');
  assert.match(maidenhead(90, 180), /^[A-R]{2}[0-9]{2}[a-x]{2}$/);
  assert.equal(maidenhead(0, -180), maidenhead(0, 180));
  assert.throws(() => maidenhead(91, 0));
});
test('Maidenhead fields and subsquares resolve to their geographic centres', () => {
  assert.deepEqual(maidenheadCenter('DM79'), { latitude: 39.5, longitude: -105, locator: 'DM79' });
  const denver = maidenheadCenter('DM79mr');
  assert.ok(Math.abs(denver.latitude - 39.7291666667) < 1e-8);
  assert.ok(Math.abs(denver.longitude - -104.9583333333) < 1e-8);
  assert.match(String(maidenheadCenter('EN31GQ67BP').latitude), /^41\./);
  assert.throws(() => maidenheadCenter('ZZ99'));
});
test('interior station point avoids holes, concave notches, islands and dateline errors', () => {
  const geometries = [
    polygon([[[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]], [[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]]),
    polygon([[[0, 0], [10, 0], [10, 10], [8, 10], [8, 2], [2, 2], [2, 10], [0, 10], [0, 0]]]),
    polygon([[[179, 0], [-179, 0], [-179, 5], [179, 5], [179, 0]]]),
    { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[10, 10], [20, 10], [20, 20], [10, 20], [10, 10]]]] },
  ];
  for (const g of geometries) { const p = representativePoint(g); assert.ok(pointInArea(p, g)); assert.ok(p[0] >= -180 && p[0] <= 180); }
  assert.ok(Math.abs(representativePoint(geometries[2])[0]) > 179);
  assert.ok(representativePoint(geometries[3])[0] > 10);
  assert.throws(() => representativePoint({ type: 'Point', coordinates: [1, 2] }));
});
test('address candidates retain house numbers and reject ambiguous / non-house matches', () => {
  const f = (house, lon) => ({ geometry: { type: 'Point', coordinates: [lon, 39] }, properties: { housenumber: house, street: 'Main Street', city: 'Denver', state: 'Colorado' } });
  const all = addressCandidates([f('100', -105), f('100', -104), f(null, -103)]);
  assert.equal(all.length, 3); assert.equal(chooseAddress(all, '100 Main Street'), null);
  assert.equal(chooseAddress(all.slice(0, 1), '100 Main Street').longitude, -105);
  assert.equal(chooseAddress(all.slice(2), '100 Main Street'), null);
  assert.equal(chooseAddress(all, '999 Main Street'), null);
  assert.equal(chooseAddress(all.slice(0, 1), '100 Unrelated Avenue'), null);
});
