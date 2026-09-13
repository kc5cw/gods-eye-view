import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boundaryViewport,
  localBoundaryQuery,
  parseLocalCityQuery,
  resolveLocalBoundary,
  resolveLocalCity,
} from './localPlaceSearch.js';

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

test('recognizes state, state-code and continent boundary asks', () => {
  assert.deepEqual(localBoundaryQuery('Arkansas'), { name: 'Arkansas', kind: 'state' });
  assert.deepEqual(localBoundaryQuery('AR'), { name: 'Arkansas', kind: 'state' });
  assert.deepEqual(localBoundaryQuery('state of Arkansas'), { name: 'Arkansas', kind: 'state' });
  assert.deepEqual(localBoundaryQuery('Europe'), { name: 'Europe', kind: 'continent' });
  assert.deepEqual(localBoundaryQuery('country of Japan'), { name: 'Japan', kind: 'country' });
});

test('derives a framing viewport from bundled boundary geometry', () => {
  const frame = boundaryViewport({
    type: 'Polygon',
    coordinates: [[[-94.6, 33.0], [-89.6, 33.0], [-89.6, 36.5], [-94.6, 36.5], [-94.6, 33.0]]],
  });
  assert.deepEqual(frame.viewport, {
    southwest: { lat: 33, lng: -94.60000000000002 },
    northeast: { lat: 36.5, lng: -89.60000000000002 },
  });
  assert.ok(Math.abs(frame.center.lat - 34.75) < 0.001);
});

test('resolves Arkansas through the same-origin bundled boundary endpoint', async () => {
  const calls = [];
  const result = await resolveLocalBoundary('Arkansas', {
    fetchImpl: async (url) => {
      calls.push(String(url));
      return {
        ok: true,
        json: async () => ({
          matched: true,
          label: 'Arkansas, United States of America',
          kind: 'state',
          source: 'Natural Earth',
          geometry: {
            type: 'Polygon',
            coordinates: [[[-94.6, 33], [-89.6, 33], [-89.6, 36.5], [-94.6, 36.5], [-94.6, 33]]],
          },
        }),
      };
    },
  });
  assert.match(calls[0], /^\/api\/geography\/boundary\?/);
  assert.equal(result.formatted_address, 'Arkansas, United States of America');
  assert.deepEqual(result.types, ['administrative_area_level_1', 'political']);
});
