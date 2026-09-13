import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocalCityQuery, resolveLocalCity } from './localPlaceSearch.js';

test('parses state abbreviations and full names without accepting street addresses', () => {
  assert.deepEqual(parseLocalCityQuery('Castle Rock, CO'), { name: 'castle rock', state: 'CO' });
  assert.deepEqual(parseLocalCityQuery('Castle Rock Colorado'), { name: 'castle rock', state: 'CO' });
  assert.deepEqual(parseLocalCityQuery('city of Castle Rock, Colorado'), { name: 'castle rock', state: 'CO' });
  assert.equal(parseLocalCityQuery('100 Wilcox St, Castle Rock, CO'), null);
});

test('resolves Castle Rock from the bundled Census pack with city framing', async () => {
  const result = await resolveLocalCity('Castle Rock, CO');
  assert.ok(result);
  assert.equal(result.formatted_address, 'Castle Rock, CO, USA');
  assert.equal(result.source, 'U.S. Census Bureau');
  assert.deepEqual(result.types, ['locality', 'political']);
  assert.deepEqual(result.geometry.location, { lat: 39.376194, lng: -104.852922 });
  assert.ok(result.geometry.viewport.southwest.lat < result.geometry.location.lat);
  assert.ok(result.geometry.viewport.northeast.lng > result.geometry.location.lng);
});

test('state disambiguation selects the requested Springfield', async () => {
  const illinois = await resolveLocalCity('Springfield, IL');
  const missouri = await resolveLocalCity('Springfield Missouri');
  assert.equal(illinois.formatted_address, 'Springfield, IL, USA');
  assert.equal(missouri.formatted_address, 'Springfield, MO, USA');
  assert.notDeepEqual(illinois.geometry.location, missouri.geometry.location);
});

test('an unqualified world city prefers the globally important bundled match', async () => {
  const paris = await resolveLocalCity('Paris', { latitude: 39.4, longitude: -104.9 });
  assert.equal(paris.formatted_address, 'Paris');
  assert.ok(Math.abs(paris.geometry.location.lng - 2.35) < 0.2);
});
