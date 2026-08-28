import test from 'node:test';
import assert from 'node:assert/strict';
import { lookupBoundary, mergeFeatures } from './geographyData.js';
const feature = (properties, x = 0) => ({ type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] } });
const countries = [feature({ NAME: 'Georgia', ADMIN: 'Georgia' }), feature({ NAME: 'Puerto Rico', ADMIN: 'Puerto Rico' })];
const states = [feature({ name: 'Colorado', admin: 'United States of America', iso_a2: 'US', iso_3166_2: 'US-CO' }), feature({ name: 'Georgia', admin: 'United States of America' })];
const regions = [feature({ NAME: 'EUROPE', FEATURECLA: 'Continent' })];
test('Colorado is resolved by name independently of current viewport', () => {
  const result = lookupBoundary('Colorado', 'state', countries, states, regions);
  assert.equal(result.matched, true); assert.match(result.label, /Colorado/);
  assert.equal(lookupBoundary('state of Colorado', 'auto', countries, states, regions).matched, true);
  assert.equal(lookupBoundary('Colorado, US', 'state', countries, states, regions).matched, true);
});
test('country/state ambiguity is explicit, territory and continent route separately', () => {
  assert.equal(lookupBoundary('Georgia', 'auto', countries, states, regions).ambiguous, true);
  assert.equal(lookupBoundary('Georgia', 'state', countries, states, regions).kind, 'state');
  assert.equal(lookupBoundary('Puerto Rico', 'territory', countries, states, regions).matched, true);
  assert.equal(lookupBoundary('Europe', 'continent', countries, states, regions).kind, 'continent');
  assert.equal(lookupBoundary('nowhere', 'country', countries, states, regions).matched, false);
});
test('adjacent polygons dissolve interior boundary without losing disconnected islands', () => {
  const geometry = mergeFeatures([feature({}, 0), feature({}, 1), feature({}, 5)]);
  assert.equal(geometry.type, 'MultiPolygon'); assert.equal(geometry.coordinates.length, 2);
});
