import test from 'node:test';
import assert from 'node:assert/strict';
import { choosePlace } from './placeCandidates.js';
const place = (name, state, id, value = 'city') => ({ geometry: { type: 'Point', coordinates: [-105, 39] }, properties: { name, state, country: 'United States', countrycode: 'US', osm_id: id, osm_type: 'R', osm_value: value } });
test('city lookup uses exact name and requested state, not the first geocoder hit', () => {
  const co = place('Denver', 'Colorado', 1), other = place('Denver', 'Indiana', 2);
  assert.equal(choosePlace([other, co], 'Denver, Colorado', 'city'), co);
  assert.throws(() => choosePlace([other, co], 'Denver', 'city'), /Ambiguous/);
  assert.throws(() => choosePlace([place('University of Denver', 'Colorado', 3, 'university')], 'Denver, Colorado', 'city'), /No exact/);
});
test('park lookup does not substitute a visitor center, city or partial name', () => {
  const park = place('Yellowstone National Park', 'Wyoming', 1, 'national_park');
  assert.equal(choosePlace([park], 'Yellowstone National Park', 'park'), park);
  assert.throws(() => choosePlace([park], 'Yellowstone', 'park'), /No exact/);
});
